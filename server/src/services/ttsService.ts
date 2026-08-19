import * as googleTTS from 'google-tts-api';

export async function synthesizeSpeech(text: string, language: 'en' | 'hi'): Promise<Buffer> {
  try {
    // google-tts-api has a 200 character limit per request, 
    // but we can use getAllAudioBase64 for longer text.
    const results = await googleTTS.getAllAudioBase64(text, {
      lang: language === 'hi' ? 'hi' : 'en',
      slow: false,
      host: 'https://translate.google.com',
      splitPunct: ',.?',
    });

    // We combine the base64 chunks into a single Buffer
    const buffers = results.map(result => Buffer.from(result.base64, 'base64'));
    return Buffer.concat(buffers);
  } catch (err) {
    console.error('TTS Error:', err);
    return Buffer.from('');
  }
}
