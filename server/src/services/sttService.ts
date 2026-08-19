import { OpenAI, toFile } from 'openai';
import { env } from '../config/env';

const openai = new OpenAI({ 
  apiKey: env.GROQ_API_KEY || 'fake-key',
  baseURL: 'https://api.groq.com/openai/v1' 
});

export async function processAudioForSTT(audioBuffer: Buffer, language: 'en' | 'hi'): Promise<string> {
  if (!env.GROQ_API_KEY) {
    console.warn("GROQ_API_KEY missing. Returning mock STT.");
    return "I have been experiencing a headache since yesterday.";
  }

  try {
    const file = await toFile(audioBuffer, 'audio.webm', { type: 'audio/webm' });
    
    const response = await openai.audio.transcriptions.create({
      file: file,
      model: 'whisper-large-v3',
      language: language === 'hi' ? 'hi' : 'en',
      prompt: 'The patient is answering a health intake question with short answers like: yes, no, 8, pain, arm, head, fever.',
    });

    const txt = response.text || '';
    console.log('Groq Whisper transcript:', txt);
    return txt.trim();
  } catch (err) {
    console.error('STT Error:', err);
    return ''; // Return empty string so the app doesn't crash on unrecognized audio
  }
}
