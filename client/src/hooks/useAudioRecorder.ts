import { useState, useRef, useCallback, useEffect } from 'react';

export function useAudioRecorder(onAudioChunk: (data: string) => void) {
  const [isRecording, setIsRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);

  const vadState = useRef({
    lastSpeakingTime: Date.now(),
    chunkStartTime: Date.now(),
    hasSpokenInThisChunk: false
  });

  const callbackRef = useRef(onAudioChunk);
  useEffect(() => {
    callbackRef.current = onAudioChunk;
  }, [onAudioChunk]);

  const forceSendChunk = useCallback(() => {
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current.start();
      const now = Date.now();
      vadState.current.hasSpokenInThisChunk = false;
      vadState.current.lastSpeakingTime = now;
      vadState.current.chunkStartTime = now;
    }
  }, []);

  const startRecording = useCallback(async () => {
    try {
      setError(null);
      const stream = await navigator.mediaDevices.getUserMedia({ 
        audio: {
          autoGainControl: true,
          noiseSuppression: true, // Helps filter out the fan
          echoCancellation: true
        } 
      });
      
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = async (event) => {
        if (event.data.size > 0) {
          const reader = new FileReader();
          reader.readAsDataURL(event.data);
          reader.onloadend = () => {
            const base64data = reader.result?.toString().split(',')[1];
            if (base64data) { 
              console.log('Captured mic chunk, bytes:', base64data.length); 
              callbackRef.current(base64data); 
            }
          }
        }
      };
      
      mediaRecorder.start();

      const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
      audioContextRef.current = audioContext;
      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.minDecibels = -60; // Raised from -80 to ignore quiet background noise
      source.connect(analyser);

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      vadState.current.lastSpeakingTime = Date.now();
      vadState.current.chunkStartTime = Date.now();
      vadState.current.hasSpokenInThisChunk = false;

      const checkSilence = () => {
        analyser.getByteFrequencyData(dataArray);
        
        let maxVolume = 0;
        for (let i = 0; i < dataArray.length; i++) {
          if (dataArray[i] > maxVolume) {
            maxVolume = dataArray[i];
          }
        }

        const now = Date.now();

        // Increased threshold from 10 to 40 to ignore fan noise
        if (maxVolume > 40) {
          vadState.current.lastSpeakingTime = now;
          vadState.current.hasSpokenInThisChunk = true;
        } else {
          const isSilent = vadState.current.hasSpokenInThisChunk && (now - vadState.current.lastSpeakingTime > 1500);
          const isTooLong = (now - vadState.current.chunkStartTime > 8000); // 8 seconds max

          if (isSilent || isTooLong) {
            forceSendChunk();
          }
        }
      };

      intervalRef.current = setInterval(checkSilence, 100);
      setIsRecording(true);
    } catch (err) {
      console.error('Microphone access denied or unsupported:', err);
      setError('Microphone access denied. Please allow microphone permissions.');
    }
  }, [forceSendChunk]);

  const stopRecording = useCallback(() => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(console.error);
      audioContextRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current.stream.getTracks().forEach((track) => track.stop());
    }
    setIsRecording(false);
  }, []);

  return { isRecording, startRecording, stopRecording, forceSendChunk, error };
}
