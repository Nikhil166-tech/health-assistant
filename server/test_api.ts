import { env } from './src/config/env';
import OpenAI from 'openai';
import { createClient } from '@deepgram/sdk';

async function testKeys() {
  console.log('Testing APIs...');
  
  // 1. Test OpenAI
  try {
    const openai = new OpenAI({ apiKey: env.OPENAI_API_KEY });
    await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: 'Say "hello"' }]
    });
    console.log('✅ OpenAI OK');
  } catch(e: any) {
    console.error('❌ OpenAI Error:', e.message);
  }

  // 2. Test Deepgram
  try {
    const deepgram = createClient(env.DEEPGRAM_API_KEY);
    const { result, error } = await deepgram.listen.prerecorded.transcribeUrl(
      { url: 'https://dpgr.am/spacewalk.wav' },
      { model: 'nova-2' }
    );
    if (error) throw error;
    console.log('✅ Deepgram OK');
  } catch(e: any) {
    console.error('❌ Deepgram Error:', e.message);
  }

  // 3. Test ElevenLabs
  try {
    const voiceId = "21m00Tcm4TlvDq8ikWAM"; 
    const url = `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Accept': 'audio/mpeg',
        'xi-api-key': env.ELEVENLABS_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: 'hello',
        model_id: "eleven_multilingual_v2"
      })
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    console.log('✅ ElevenLabs OK');
  } catch(e: any) {
    console.error('❌ ElevenLabs Error:', e.message);
  }
}

testKeys();
