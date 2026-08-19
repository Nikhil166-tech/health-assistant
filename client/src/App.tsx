import React, { useState, useEffect, useRef } from 'react';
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
    if (ws.current?.readyState === WebSocket.OPEN && !isPlaying.current) {
      ws.current.send(JSON.stringify({ type: 'AUDIO_CHUNK', data: chunkBase64 }));
    }
  });

  const playNextAudio = () => {
    if (audioQueue.current.length === 0) {
      isPlaying.current = false;
      setStatus('Listening');
      return;
    }
    isPlaying.current = true;
    const base64 = audioQueue.current.shift()!;
    const audio = new Audio(`data:audio/mp3;base64,${base64}`);
    audio.onended = () => playNextAudio();
    audio.play().catch(e => { console.error(e); playNextAudio(); });
  };

  const speakTextFallback = (text: string, language: 'en' | 'hi') => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language === 'hi' ? 'hi-IN' : 'en-US';
    utterance.onstart = () => setStatus('Speaking');
    utterance.onend = () => setStatus('Listening');
    window.speechSynthesis.speak(utterance);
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
          setStatus(payload.speaker === 'user' ? 'Thinking' : 'Listening');
          break;
        case 'AGENT_AUDIO_CHUNK':
          audioQueue.current.push(payload.data);
          if (!isPlaying.current) playNextAudio();
          setStatus('Speaking');
          break;
        case 'AGENT_TEXT_ONLY':
          speakTextFallback(payload.text, payload.language);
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
    <div style={{ maxWidth: '600px', margin: '0 auto', fontFamily: 'sans-serif', padding: '20px' }}>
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
          <button onClick={handleStartCall} style={{ padding: '10px 20px', cursor: 'pointer' }}>Start Call</button>
        </div>
      ) : (
        <div style={{ marginBottom: '20px', display: 'flex', gap: '10px', alignItems: 'center' }}>
          <div style={{ padding: '10px', background: '#e0e7ff', borderRadius: '4px' }}>
            Status: <strong>{status}</strong>
          </div>
          <button 
            style={{ padding: '10px 20px', cursor: 'pointer', background: '#ef4444', color: 'white', border: 'none', borderRadius: '4px' }} 
            onClick={handleEndCall}
          >
            End Call
          </button>
        </div>
      )}

      {report ? (
        <HealthReportView report={report} />
      ) : (
        <div>
          <h2>Live Transcript</h2>
          <div style={{ border: '1px solid #d1d5db', padding: '16px', borderRadius: '8px', minHeight: '300px', maxHeight: '400px', overflowY: 'auto' }}>
            {transcript.length === 0 && <p style={{ color: '#6b7280' }}>Conversation will appear here...</p>}
            {transcript.map((msg, i) => (
              <div key={i} style={{ marginBottom: '12px', textAlign: msg.speaker === 'user' ? 'right' : 'left' }}>
                <span style={{ 
                  display: 'inline-block',
                  padding: '8px 12px', 
                  borderRadius: '16px',
                  backgroundColor: msg.speaker === 'user' ? '#3b82f6' : '#f3f4f6',
                  color: msg.speaker === 'user' ? 'white' : 'black',
                  maxWidth: '80%'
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
