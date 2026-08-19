const fs = require('fs');
const path = require('path');

const projectRoot = process.cwd();

const files = {
  // --- SERVER ---
  'server/package.json': `{
  "name": "health-voice-agent-server",
  "version": "1.0.0",
  "main": "dist/server.js",
  "scripts": {
    "start": "node dist/server.js",
    "dev": "ts-node-dev src/server.ts",
    "build": "tsc"
  },
  "dependencies": {
    "@deepgram/sdk": "^3.9.0",
    "cors": "^2.8.5",
    "dotenv": "^16.4.5",
    "elevenlabs": "^0.18.0",
    "express": "^4.19.2",
    "openai": "^4.47.1",
    "ws": "^8.17.0"
  },
  "devDependencies": {
    "@types/cors": "^2.8.17",
    "@types/express": "^4.17.21",
    "@types/node": "^20.12.12",
    "@types/ws": "^8.5.10",
    "ts-node-dev": "^2.0.0",
    "typescript": "^5.4.5"
  }
}`,
  'server/tsconfig.json': `{
  "compilerOptions": {
    "target": "ES2022",
    "module": "CommonJS",
    "rootDir": "./src",
    "outDir": "./dist",
    "esModuleInterop": true,
    "strict": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true
  },
  "include": ["src/**/*"]
}`,
  'server/.env.example': `PORT=3001
CLIENT_URL=http://localhost:5173

OPENAI_API_KEY=
DEEPGRAM_API_KEY=
ELEVENLABS_API_KEY=
`,
  'server/src/server.ts': `import express from 'express';
import http from 'http';
import cors from 'cors';
import { setupWebSocket } from './websocket/callHandler';
import { env } from './config/env';

const app = express();
app.use(cors({ origin: env.CLIENT_URL }));
app.use(express.json());

const server = http.createServer(app);

// Initialize WebSocket server
setupWebSocket(server);

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

server.listen(env.PORT, () => {
  console.log(\`Server running on port \${env.PORT}\`);
});
`,
  'server/src/config/env.ts': `import dotenv from 'dotenv';
dotenv.config();

export const env = {
  PORT: process.env.PORT || '3001',
  CLIENT_URL: process.env.CLIENT_URL || 'http://localhost:5173',
  OPENAI_API_KEY: process.env.OPENAI_API_KEY || '',
  DEEPGRAM_API_KEY: process.env.DEEPGRAM_API_KEY || '',
  ELEVENLABS_API_KEY: process.env.ELEVENLABS_API_KEY || '',
};
`,
  'server/src/types/callTypes.ts': `export interface CallSession {
  id: string;
  language: "en" | "hi";
  status: "idle" | "listening" | "thinking" | "speaking" | "ended";
  currentStep: "PATIENT_NAME" | "CHIEF_COMPLAINT" | "DURATION" | "SEVERITY" | "ASSOCIATED_SYMPTOMS" | "FOLLOW_UP" | "COMPLETE";
  transcript: TranscriptMessage[];
  collectedData: {
    patientName?: string;
    chiefComplaint?: string;
    duration?: string;
    severity?: string;
    associatedSymptoms?: string[];
  };
  startedAt: number;
  endedAt?: number;
}

export interface TranscriptMessage {
  speaker: "user" | "agent";
  text: string;
  timestamp: number;
}

export type ClientMessage =
  | { type: "START_CALL"; language: "en" | "hi" }
  | { type: "AUDIO_CHUNK"; data: ArrayBuffer | string }
  | { type: "END_CALL" };

export interface HealthReport {
  patientName: string | null;
  chiefComplaint: string | null;
  onsetDuration: string | null;
  severity: {
    score: number | null;
    description: string | null;
  };
  associatedSymptoms: string[];
  recommendedFollowUp: string | null;
  redFlags: string[];
  summary: string;
  completeness: "complete" | "partial";
}
`,
  'server/src/session/sessionStore.ts': `import { CallSession } from '../types/callTypes';

export const sessionStore = new Map<string, CallSession>();
`,
  'server/src/websocket/callHandler.ts': `import { WebSocketServer, WebSocket } from 'ws';
import { Server } from 'http';
import { sessionStore } from '../session/sessionStore';
import { CallSession, ClientMessage } from '../types/callTypes';
import { processAudioForSTT } from '../services/sttService';
import { getNextQuestion } from '../services/llmService';
import { synthesizeSpeech } from '../services/ttsService';
import { generateHealthReport } from '../services/reportService';
import { v4 as uuidv4 } from 'crypto';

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
    
    ws.on('message', async (message: Buffer, isBinary: boolean) => {
      try {
        if (isBinary) {
          // It's an audio chunk
          audioBuffer.push(message);
          
          if (audioBuffer.length > 50) {
            await handleAudioProcessing(ws, sessionId, audioBuffer);
            audioBuffer = []; // clear
          }
        } else {
          const payload = JSON.parse(message.toString()) as ClientMessage;

          switch (payload.type) {
            case 'START_CALL':
              session.language = payload.language;
              session.status = 'listening';
              break;

            case 'AUDIO_CHUNK':
              // Handle base64 string chunks if sent as JSON
              if (typeof payload.data === 'string') {
                audioBuffer.push(Buffer.from(payload.data, 'base64'));
                if (audioBuffer.length > 10) { // arbitrary threshold for flushing
                   await handleAudioProcessing(ws, sessionId, audioBuffer);
                   audioBuffer = [];
                }
              }
              break;

            case 'END_CALL':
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

async function handleAudioProcessing(ws: WebSocket, sessionId: string, buffer: Buffer[]) {
  const session = sessionStore.get(sessionId);
  if (!session || session.status === 'ended') return;

  session.status = 'thinking';
  
  try {
    const combinedAudio = Buffer.concat(buffer);
    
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
    ws.send(JSON.stringify({ type: 'AGENT_AUDIO_CHUNK', data: agentAudio.toString('base64') }));
    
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
`,
  'server/src/services/sttService.ts': `import { createClient } from '@deepgram/sdk';
import { env } from '../config/env';

const deepgram = createClient(env.DEEPGRAM_API_KEY || 'fake-key');

export async function processAudioForSTT(audioBuffer: Buffer, language: 'en' | 'hi'): Promise<string> {
  if (!env.DEEPGRAM_API_KEY) {
    console.warn("DEEPGRAM_API_KEY missing. Returning mock STT.");
    return "I have been experiencing a headache since yesterday.";
  }

  try {
    const { result, error } = await deepgram.listen.prerecorded.transcribeFile(
      audioBuffer,
      {
        model: 'nova-2',
        language: language === 'hi' ? 'hi' : 'en',
        smart_format: true,
      }
    );

    if (error) throw error;
    
    return result?.results?.channels[0]?.alternatives[0]?.transcript || '';
  } catch (err) {
    console.error('STT Error:', err);
    throw new Error('STT processing failed');
  }
}
`,
  'server/src/services/llmService.ts': `import OpenAI from 'openai';
import { env } from '../config/env';
import { CallSession } from '../types/callTypes';

const openai = new OpenAI({ apiKey: env.OPENAI_API_KEY || 'fake-key' });

export async function getNextQuestion(session: CallSession, latestUserInput: string) {
  if (!env.OPENAI_API_KEY) {
    console.warn("OPENAI_API_KEY missing. Returning mock LLM response.");
    return {
      nextQuestion: "How severe is it on a scale of 1 to 10?",
      nextStep: "SEVERITY",
      extractedData: { chiefComplaint: "headache" }
    };
  }

  const systemPrompt = \`
You are an empathetic health intake assistant.
Your purpose is to collect information from a user for a healthcare professional.
You are not a doctor and must not diagnose medical conditions.
Do not prescribe medication or provide definitive medical diagnoses.

Ask one short question at a time.
Maintain the context of the conversation.

Collect:
- Patient name
- Primary health concern
- Onset and duration
- Severity
- Associated symptoms
- Relevant follow-up information

Keep responses concise and conversational because the response will be converted to speech.
Do not repeat information the user has already provided.
If the user answers multiple questions in one response, extract all useful information and continue from the next missing intake field.
Be empathetic but professional.
If the user reports potentially serious or emergency symptoms, do not attempt to diagnose them. Encourage appropriate urgent medical attention.

Respond in the selected session language.
Selected language: \${session.language}

Current Intake Step to focus on: \${session.currentStep}

Based on the conversation, output a JSON object with:
- "nextQuestion": The next short question to ask the user.
- "nextStep": The intake step you are transitioning to (or staying on). Options: PATIENT_NAME, CHIEF_COMPLAINT, DURATION, SEVERITY, ASSOCIATED_SYMPTOMS, FOLLOW_UP, COMPLETE.
- "extractedData": Any data extracted from the user's latest input (e.g., {"chiefComplaint": "headache"}). Only include fields you confidently extracted.
\`;

  const messages: any[] = [
    { role: 'system', content: systemPrompt },
    ...session.transcript.map(msg => ({
      role: msg.speaker === 'user' ? 'user' : 'assistant',
      content: msg.text
    })),
    { role: 'user', content: latestUserInput }
  ];

  try {
    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages,
      response_format: { type: 'json_object' }
    });

    const parsed = JSON.parse(response.choices[0].message.content || '{}');
    return {
      nextQuestion: parsed.nextQuestion || "Could you tell me more about that?",
      nextStep: parsed.nextStep || session.currentStep,
      extractedData: parsed.extractedData || {}
    };
  } catch (err) {
    console.error('LLM Error:', err);
    throw new Error('Failed to get LLM response');
  }
}
`,
  'server/src/services/ttsService.ts': `import { env } from '../config/env';
import OpenAI from 'openai';

const openai = new OpenAI({ apiKey: env.OPENAI_API_KEY || 'fake-key' });

export async function synthesizeSpeech(text: string, language: 'en' | 'hi'): Promise<Buffer> {
  if (!env.OPENAI_API_KEY) {
    console.warn("API key missing. Returning empty buffer for TTS.");
    return Buffer.from('');
  }

  try {
    const response = await openai.audio.speech.create({
      model: 'tts-1',
      voice: 'alloy',
      input: text,
      response_format: 'mp3'
    });

    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  } catch (err) {
    console.error('TTS Error:', err);
    throw new Error('TTS synthesis failed');
  }
}
`,
  'server/src/services/reportService.ts': `import OpenAI from 'openai';
import { env } from '../config/env';
import { CallSession, HealthReport } from '../types/callTypes';

const openai = new OpenAI({ apiKey: env.OPENAI_API_KEY || 'fake-key' });

export async function generateHealthReport(session: CallSession): Promise<HealthReport> {
  const durationInSeconds = (session.endedAt! - session.startedAt) / 1000;
  
  if (durationInSeconds < 30 || session.transcript.length < 2) {
    return {
      patientName: session.collectedData.patientName || null,
      chiefComplaint: session.collectedData.chiefComplaint || null,
      onsetDuration: session.collectedData.duration || null,
      severity: { score: null, description: session.collectedData.severity || null },
      associatedSymptoms: session.collectedData.associatedSymptoms || [],
      recommendedFollowUp: null,
      redFlags: [],
      summary: "The intake ended before all required information could be collected.",
      completeness: "partial"
    };
  }

  if (!env.OPENAI_API_KEY) {
    console.warn("API key missing. Returning mock report.");
    return {
      patientName: "John Doe",
      chiefComplaint: "Headache",
      onsetDuration: "2 days",
      severity: { score: 7, description: "Throbbing" },
      associatedSymptoms: ["Nausea"],
      recommendedFollowUp: "Rest and hydration",
      redFlags: [],
      summary: "Mock report summary",
      completeness: "complete"
    };
  }

  const prompt = \`
Analyze the following healthcare intake transcript and extract structured information.
Transcript:
\${JSON.stringify(session.transcript)}

Collected Data so far:
\${JSON.stringify(session.collectedData)}

Return a JSON object matching this exact structure:
{
  "patientName": "Extracted name or null",
  "chiefComplaint": "Primary symptom or reason for call",
  "onsetDuration": "Duration of symptoms or null",
  "severity": { "score": 7, "description": "severe pain" }, // score is 1-10 or null
  "associatedSymptoms": ["List of other symptoms mentioned"],
  "recommendedFollowUp": "Follow up advice based on transcript or null",
  "redFlags": ["Any urgent items or red flags noted"],
  "summary": "Brief 2-3 sentence overview of the conversation",
  "completeness": "complete"
}
  \`;

  try {
    const response = await openai.chat.completions.create({
      model: 'gpt-4o',
      messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_object' }
    });

    return JSON.parse(response.choices[0].message.content || '{}') as HealthReport;
  } catch (err) {
    console.error('Report Error:', err);
    throw new Error('Failed to generate report');
  }
}
`,
  // --- CLIENT ---
  'client/package.json': `{
  "name": "health-voice-agent-client",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "react": "^18.3.1",
    "react-dom": "^18.3.1"
  },
  "devDependencies": {
    "@types/react": "^18.3.3",
    "@types/react-dom": "^18.3.0",
    "@vitejs/plugin-react": "^4.3.1",
    "typescript": "^5.2.2",
    "vite": "^5.3.1"
  }
}`,
  'client/vite.config.ts': `import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173
  }
})
`,
  'client/tsconfig.json': `{
  "compilerOptions": {
    "target": "ES2020",
    "useDefineForClassFields": true,
    "lib": ["ES2020", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noEmit": true,
    "jsx": "react-jsx",
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noFallthroughCasesInSwitch": true
  },
  "include": ["src"]
}
`,
  'client/index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Health Voice Agent</title>
    <style>
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; color: #1f2937; margin: 0; padding: 20px; }
      #root { max-width: 800px; margin: 0 auto; background: white; padding: 24px; border-radius: 8px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1); }
      button { background-color: #3b82f6; color: white; border: none; padding: 10px 16px; border-radius: 4px; cursor: pointer; font-size: 16px; }
      button:hover { background-color: #2563eb; }
      button:disabled { background-color: #9ca3af; cursor: not-allowed; }
      .end-btn { background-color: #ef4444; }
      .end-btn:hover { background-color: #dc2626; }
    </style>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
  'client/src/main.tsx': `import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
`,
  'client/src/types/index.ts': `export interface TranscriptMessage {
  speaker: 'user' | 'agent';
  text: string;
}

export interface HealthReport {
  patientName: string | null;
  chiefComplaint: string | null;
  onsetDuration: string | null;
  severity: {
    score: number | null;
    description: string | null;
  };
  associatedSymptoms: string[];
  recommendedFollowUp: string | null;
  redFlags: string[];
  summary: string;
  completeness: 'complete' | 'partial';
}
`,
  'client/src/hooks/useAudioRecorder.ts': `import { useState, useRef, useCallback } from 'react';

export function useAudioRecorder(onAudioChunk: (data: string) => void) {
  const [isRecording, setIsRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

  const startRecording = useCallback(async () => {
    try {
      setError(null);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = async (event) => {
        if (event.data.size > 0) {
          const reader = new FileReader();
          reader.readAsDataURL(event.data);
          reader.onloadend = () => {
            const base64data = reader.result?.toString().split(',')[1];
            if (base64data) onAudioChunk(base64data);
          }
        }
      };

      mediaRecorder.start(1000); // 1s chunks
      setIsRecording(true);
    } catch (err) {
      console.error('Microphone access denied or unsupported:', err);
      setError('Microphone access denied. Please allow microphone permissions.');
    }
  }, [onAudioChunk]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current.stream.getTracks().forEach((track) => track.stop());
      setIsRecording(false);
    }
  }, [isRecording]);

  return { isRecording, startRecording, stopRecording, error };
}
`,
  'client/src/App.tsx': `import React, { useState, useEffect, useRef } from 'react';
import { useAudioRecorder } from './hooks/useAudioRecorder';
import { TranscriptMessage, HealthReport } from './types';
import HealthReportView from './components/HealthReportView';

type CallStatus = 'Idle' | 'Listening' | 'Thinking' | 'Speaking' | 'Ended';

function App() {
  const [status, setStatus] = useState<CallStatus>('Idle');
  const [language, setLanguage] = useState<'en' | 'hi'>('en');
  const [transcript, setTranscript] = useState<TranscriptMessage[]>([]);
  const [report, setReport] = useState<HealthReport | null>(null);
  const [wsError, setWsError] = useState<string | null>(null);
  
  const ws = useRef<WebSocket | null>(null);
  const audioQueue = useRef<string[]>([]);
  const isPlaying = useRef(false);

  const { isRecording, startRecording, stopRecording, error: micError } = useAudioRecorder((chunkBase64) => {
    if (ws.current?.readyState === WebSocket.OPEN && status !== 'Ended') {
      ws.current.send(JSON.stringify({ type: 'AUDIO_CHUNK', data: chunkBase64 }));
    }
  });

  const playNextAudio = () => {
    if (audioQueue.current.length === 0) {
      isPlaying.current = false;
      return;
    }
    isPlaying.current = true;
    const base64 = audioQueue.current.shift()!;
    const audio = new Audio(\`data:audio/mp3;base64,\${base64}\`);
    audio.onended = () => playNextAudio();
    audio.play().catch(console.error);
  };

  const connectWs = () => {
    ws.current = new WebSocket('ws://localhost:3001');
    
    ws.current.onopen = () => {
      setWsError(null);
      ws.current?.send(JSON.stringify({ type: 'START_CALL', language }));
      startRecording();
      setStatus('Listening');
    };

    ws.current.onmessage = (event) => {
      const payload = JSON.parse(event.data);
      
      switch (payload.type) {
        case 'TRANSCRIPT_UPDATE':
          setTranscript(prev => [...prev, { speaker: payload.speaker, text: payload.text }]);
          setStatus(payload.speaker === 'user' ? 'Thinking' : 'Speaking');
          break;
        case 'AGENT_AUDIO_CHUNK':
          audioQueue.current.push(payload.data);
          if (!isPlaying.current) playNextAudio();
          setStatus('Listening'); // Go back to listening after queueing
          break;
        case 'REPORT_GENERATED':
          setReport(payload.report);
          break;
        case 'CALL_ENDED':
          setStatus('Ended');
          stopRecording();
          break;
        case 'ERROR':
          setWsError(payload.message);
          break;
      }
    };

    ws.current.onclose = () => {
      if (status !== 'Ended') {
        setStatus('Ended');
        stopRecording();
        setWsError('Connection to server lost.');
      }
    };
  };

  const handleStartCall = () => {
    setTranscript([]);
    setReport(null);
    setWsError(null);
    connectWs();
  };

  const handleEndCall = () => {
    if (ws.current?.readyState === WebSocket.OPEN) {
      ws.current.send(JSON.stringify({ type: 'END_CALL' }));
    }
    stopRecording();
    setStatus('Ended');
  };

  return (
    <div>
      <h1>Health Intake Assistant</h1>
      
      {(micError || wsError) && (
        <div style={{ color: 'red', padding: '10px', background: '#fee2e2', borderRadius: '4px', marginBottom: '10px' }}>
          {micError || wsError}
        </div>
      )}

      {status === 'Idle' || status === 'Ended' ? (
        <div style={{ marginBottom: '20px' }}>
          <select 
            value={language} 
            onChange={(e) => setLanguage(e.target.value as 'en' | 'hi')}
            style={{ marginRight: '10px', padding: '10px' }}
          >
            <option value="en">English</option>
            <option value="hi">हिंदी (Hindi)</option>
          </select>
          <button onClick={handleStartCall}>Start Call</button>
        </div>
      ) : (
        <div style={{ marginBottom: '20px' }}>
          <div style={{ display: 'inline-block', padding: '10px', background: '#e0e7ff', borderRadius: '4px', marginRight: '10px' }}>
            Status: <strong>{status}</strong>
          </div>
          <button className="end-btn" onClick={handleEndCall}>End Call</button>
        </div>
      )}

      {report ? (
        <HealthReportView report={report} />
      ) : (
        <div>
          <h2>Live Transcript</h2>
          <div style={{ border: '1px solid #d1d5db', padding: '16px', borderRadius: '8px', minHeight: '200px', maxHeight: '400px', overflowY: 'auto' }}>
            {transcript.length === 0 && <p style={{ color: '#6b7280' }}>Conversation will appear here...</p>}
            {transcript.map((msg, i) => (
              <div key={i} style={{ marginBottom: '12px', textAlign: msg.speaker === 'user' ? 'right' : 'left' }}>
                <span style={{ 
                  display: 'inline-block',
                  padding: '8px 12px', 
                  borderRadius: '16px',
                  backgroundColor: msg.speaker === 'user' ? '#3b82f6' : '#f3f4f6',
                  color: msg.speaker === 'user' ? 'white' : 'black'
                }}>
                  {msg.text}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
`,
  'client/src/components/HealthReportView.tsx': `import React from 'react';
import { HealthReport } from '../types';

export default function HealthReportView({ report }: { report: HealthReport }) {
  return (
    <div style={{ background: '#f8fafc', padding: '20px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
      <h2>Health Intake Report</h2>
      
      {report.completeness === 'partial' && (
        <div style={{ background: '#fef3c7', color: '#b45309', padding: '12px', borderRadius: '4px', marginBottom: '16px' }}>
          <strong>Partial Report:</strong> The intake ended before all required information could be collected.
        </div>
      )}

      <p><strong>Summary:</strong> {report.summary}</p>
      
      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '16px' }}>
        <tbody>
          <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
            <td style={{ padding: '8px', fontWeight: 'bold' }}>Patient Name</td>
            <td style={{ padding: '8px' }}>{report.patientName || 'N/A'}</td>
          </tr>
          <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
            <td style={{ padding: '8px', fontWeight: 'bold' }}>Chief Complaint</td>
            <td style={{ padding: '8px' }}>{report.chiefComplaint || 'N/A'}</td>
          </tr>
          <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
            <td style={{ padding: '8px', fontWeight: 'bold' }}>Onset & Duration</td>
            <td style={{ padding: '8px' }}>{report.onsetDuration || 'N/A'}</td>
          </tr>
          <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
            <td style={{ padding: '8px', fontWeight: 'bold' }}>Severity</td>
            <td style={{ padding: '8px' }}>
              {report.severity?.score ? \`\${report.severity.score}/10 \` : ''} 
              {report.severity?.description ? \`(\${report.severity.description})\` : ''}
              {!report.severity?.score && !report.severity?.description && 'N/A'}
            </td>
          </tr>
          <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
            <td style={{ padding: '8px', fontWeight: 'bold' }}>Associated Symptoms</td>
            <td style={{ padding: '8px' }}>
              {report.associatedSymptoms?.length > 0 ? report.associatedSymptoms.join(', ') : 'None noted'}
            </td>
          </tr>
          <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
            <td style={{ padding: '8px', fontWeight: 'bold' }}>Red Flags</td>
            <td style={{ padding: '8px', color: 'red' }}>
              {report.redFlags?.length > 0 ? report.redFlags.join(', ') : 'None'}
            </td>
          </tr>
          <tr>
            <td style={{ padding: '8px', fontWeight: 'bold' }}>Follow Up</td>
            <td style={{ padding: '8px' }}>{report.recommendedFollowUp || 'N/A'}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
`,
  'README.md': `# Health Voice Agent

This is an end-to-end voice-driven web application where a user can conduct a live health intake assessment with an AI agent.

## Architecture
\`\`\`text
React → WebSocket → Node.js → STT (Deepgram/Fallback) → LLM (OpenAI) → TTS (OpenAI/ElevenLabs) → React Audio
\`\`\`

## Tech Stack
- Frontend: React 18, TypeScript, Vite, Web Audio API
- Backend: Node.js 20, TypeScript, Express, WebSockets (\`ws\`)
- AI: OpenAI (LLM, Fallback TTS), Deepgram (STT)

## Setup

1. **Install Dependencies**
   \`\`\`bash
   cd client
   npm install
   cd ../server
   npm install
   \`\`\`

2. **Environment Variables**
   Create a \`.env\` file in the \`server\` directory:
   \`\`\`env
   PORT=3001
   CLIENT_URL=http://localhost:5173
   OPENAI_API_KEY=your_openai_key
   DEEPGRAM_API_KEY=your_deepgram_key
   ELEVENLABS_API_KEY=your_elevenlabs_key
   \`\`\`

3. **Running Locally**
   Start Backend:
   \`\`\`bash
   cd server
   npm run dev
   \`\`\`

   Start Frontend:
   \`\`\`bash
   cd client
   npm run dev
   \`\`\`

## Features
- **Conversation State**: The backend tracks a structured state machine to ensure it collects Patient Name, Chief Complaint, Duration, Severity, and Associated Symptoms.
- **Report Generation**: After a call ends, a complete or partial structured report is generated and displayed on the UI.
- **Failure Handling**: Audio APIs fail gracefully and the application will not crash if terminated early (< 30 seconds).

## Limitations
- This project provides basic STT buffering and chunking; production applications should utilize real-time streaming sockets directly to the STT provider.
- TTS playback waits for the full chunk.
- STT will fallback to mock data if API keys are missing for testing.
`
};

for (const [filePath, content] of Object.entries(files)) {
  const fullPath = path.join(projectRoot, filePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content.trim() + '');
}
console.log('Project generated successfully.');
