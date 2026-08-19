import { WebSocketServer, WebSocket } from 'ws';
import { Server } from 'http';
import { sessionStore } from '../session/sessionStore';
import { CallSession, ClientMessage } from '../types/callTypes';
import { processAudioForSTT } from '../services/sttService';
import { getNextQuestion } from '../services/llmService';
import { synthesizeSpeech } from '../services/ttsService';
import { generateHealthReport } from '../services/reportService';


export function setupWebSocket(server: Server) {
  const wss = new WebSocketServer({ server });

  wss.on('connection', (ws: WebSocket) => {
    const sessionId = Math.random().toString(36).substring(2, 15);
    
    // Create new session
    const session: CallSession = {
      id: sessionId,
      language: 'en',
      status: 'idle',
      currentStep: 'PATIENT_NAME',
      transcript: [],
      collectedData: {},
      startedAt: Date.now(),
    };
    
    sessionStore.set(sessionId, session);

    // To accumulate audio chunks until silence or user pause
    let audioBuffer: Buffer[] = [];
    let audioProcessing = Promise.resolve();

    const processAudioBatch = (buffer: Buffer[]) => {
      audioProcessing = audioProcessing.then(() => handleAudioProcessing(ws, sessionId, buffer));
      return audioProcessing;
    };
    
    ws.on('message', async (message: Buffer, isBinary: boolean) => {
      try {
        if (isBinary) {
          // It's an audio chunk
          audioBuffer.push(message);
          
          if (audioBuffer.length > 50) {
            const batch = audioBuffer;
            audioBuffer = [];
            await processAudioBatch(batch);
          }
        } else {
          const payload = JSON.parse(message.toString()) as ClientMessage;

          switch (payload.type) {
            case 'START_CALL':
              session.language = payload.language;
              session.status = 'listening';
              await sendInitialQuestion(ws, session);
              break;

            case 'AUDIO_CHUNK':
              // Handle base64 string chunks if sent as JSON
              if (typeof payload.data === 'string') {
                const b = Buffer.from(payload.data, 'base64'); console.log('Received audio chunk from client, size:', b.length); audioBuffer.push(b);
                if (audioBuffer.length >= 1) {
                   const batch = audioBuffer;
                   audioBuffer = [];
                   await processAudioBatch(batch);
                }
              }
              break;

            case 'END_CALL':
              if (audioBuffer.length > 0) {
                const batch = audioBuffer;
                audioBuffer = [];
                await processAudioBatch(batch);
              }
              await audioProcessing;
              await handleCallEnd(ws, sessionId);
              break;
          }
        }
      } catch (err) {
        console.error('WS Message Error:', err);
        ws.send(JSON.stringify({ type: 'ERROR', message: 'Failed to process message' }));
      }
    });

    ws.on('close', async () => {
      if (sessionStore.has(sessionId)) {
        await handleCallEnd(ws, sessionId); // ensure report is generated
        sessionStore.delete(sessionId);
      }
    });
  });
}

async function sendInitialQuestion(ws: WebSocket, session: CallSession) {
  const nextQuestion = session.language === 'hi'
    ? 'कृपया अपना नाम बताएं।'
    : 'Please tell me your name.';

  session.transcript.push({ speaker: 'agent', text: nextQuestion, timestamp: Date.now() });
  ws.send(JSON.stringify({ type: 'TRANSCRIPT_UPDATE', speaker: 'agent', text: nextQuestion }));

  try {
    session.status = 'speaking';
    const agentAudio = await synthesizeSpeech(nextQuestion, session.language);
    if (agentAudio.length > 0 && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'AGENT_AUDIO_CHUNK', data: agentAudio.toString('base64') }));
    } else if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'AGENT_TEXT_ONLY', text: nextQuestion, language: session.language }));
    }
  } catch (error) {
    console.error('Initial TTS error:', error);
  } finally {
    session.status = 'listening';
  }
}

async function handleAudioProcessing(ws: WebSocket, sessionId: string, buffer: Buffer[]) {
  const session = sessionStore.get(sessionId);
  if (!session || session.status === 'ended') return;

  session.status = 'thinking';
  
  try {
    const combinedAudio = Buffer.concat(buffer); console.log('Sending to Deepgram, total size:', combinedAudio.length);
    
    // 1. STT
    const transcriptText = await processAudioForSTT(combinedAudio, session.language);
    if (!transcriptText) {
      session.status = 'listening';
      return; // No speech detected
    }

    session.transcript.push({ speaker: 'user', text: transcriptText, timestamp: Date.now() });
    ws.send(JSON.stringify({ type: 'TRANSCRIPT_UPDATE', speaker: 'user', text: transcriptText }));

    // 2. LLM
    const { nextQuestion, nextStep, extractedData } = await getNextQuestion(session, transcriptText);
    
    session.currentStep = nextStep as any;
    Object.assign(session.collectedData, extractedData);
    session.transcript.push({ speaker: 'agent', text: nextQuestion, timestamp: Date.now() });
    ws.send(JSON.stringify({ type: 'TRANSCRIPT_UPDATE', speaker: 'agent', text: nextQuestion }));

    session.status = 'speaking';

    // 3. TTS
    const agentAudio = await synthesizeSpeech(nextQuestion, session.language);
    
    // Send audio chunks to client
    if (agentAudio.length > 0) {
      ws.send(JSON.stringify({ type: 'AGENT_AUDIO_CHUNK', data: agentAudio.toString('base64') }));
    } else {
      ws.send(JSON.stringify({ type: 'AGENT_TEXT_ONLY', text: nextQuestion, language: session.language }));
    }
    
    session.status = 'listening';
  } catch (error) {
    console.error('Pipeline error:', error);
    ws.send(JSON.stringify({ type: 'ERROR', message: 'Failed to process audio' }));
    session.status = 'listening';
  }
}

async function handleCallEnd(ws: WebSocket, sessionId: string) {
  const session = sessionStore.get(sessionId);
  if (!session || session.status === 'ended') return;

  session.status = 'ended';
  session.endedAt = Date.now();

  try {
    const report = await generateHealthReport(session);
    ws.send(JSON.stringify({ type: 'REPORT_GENERATED', report }));
    ws.send(JSON.stringify({ type: 'CALL_ENDED' }));
  } catch (error) {
    console.error('Report error:', error);
    ws.send(JSON.stringify({ type: 'ERROR', message: 'Failed to generate report' }));
  }
}
