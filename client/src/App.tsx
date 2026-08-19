import React, { useState, useEffect, useRef } from 'react';
import { useAudioRecorder } from './hooks/useAudioRecorder';
import { TranscriptMessage, HealthReport } from './types';
import HealthReportView from './components/HealthReportView';
import './App.css';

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
    <main className="app-shell">
      <div className="app-frame">
        <header className="app-header">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">+</div>
            <div>
              <p className="brand-name">Sahaay Health</p>
              <p className="brand-caption">Private voice intake</p>
            </div>
          </div>
          <span className="header-note">A calm place to be heard</span>
        </header>

        <section className="intro">
          <p className="eyebrow">Health intake assistant</p>
          <h1>Let&apos;s understand what&apos;s going on.</h1>
          <p>Share your symptoms naturally. We&apos;ll organize the conversation into a clear summary for your care team.</p>
        </section>
      
        {(micError || wsError) && <div className="error-box">{micError || wsError}</div>}

        <div className="workspace">
          <section className="panel transcript-panel">
            <div className="panel-header">
              <h2 className="panel-title">{report ? 'Intake report' : 'Live conversation'}</h2>
              <span className="panel-meta">{report ? 'Ready to review' : `${transcript.length} messages`}</span>
            </div>
            {report ? (
              <HealthReportView report={report} />
            ) : (
              <div className="transcript" aria-live="polite">
                {transcript.length === 0 ? (
                  <div className="empty-state">
                    <div className="empty-icon" aria-hidden="true">◉</div>
                    <p>Your conversation will appear here</p>
                    <small>Start a call when you&apos;re ready.</small>
                  </div>
                ) : transcript.map((msg, i) => (
                  <div key={i} className={`message-row ${msg.speaker}`}>
                    <div className="message">
                      <span className="message-label">{msg.speaker === 'user' ? 'You' : 'Assistant'}</span>
                      {msg.text}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <aside className="panel control-panel">
            <h2>{status === 'Idle' || status === 'Ended' ? 'Begin your intake' : 'Your intake is active'}</h2>
            <p className="control-copy">{status === 'Idle' || status === 'Ended' ? 'Choose a language and speak at your own pace.' : 'Take your time. The assistant is listening for your response.'}</p>
            <div className="status-card">
              <span className={`status-dot ${status.toLowerCase()}`} aria-hidden="true" />
              <div><span className="status-label">Current status</span><span className="status-value">{status}</span></div>
            </div>

            {status === 'Idle' || status === 'Ended' ? (
              <>
                <label className="field-label" htmlFor="language">Conversation language</label>
                <select id="language" className="language-select" value={language} onChange={(e) => setLanguage(e.target.value as 'en' | 'hi')}>
                  <option value="en">English</option>
                  <option value="hi">हिंदी (Hindi)</option>
                </select>
                <button className="primary-button" onClick={handleStartCall}>Start call</button>
              </>
            ) : (
              <div className="call-state">
                <p>Keep your microphone enabled and answer the assistant&apos;s questions naturally.</p>
                <button className="end-button" onClick={handleEndCall}>End call</button>
              </div>
            )}
          </aside>
        </div>
      </div>
    </main>
  );
}

export default App;
