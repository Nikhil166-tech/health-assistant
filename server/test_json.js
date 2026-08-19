require('dotenv').config();
const { OpenAI } = require('openai');
const openai = new OpenAI({ apiKey: process.env.GROQ_API_KEY, baseURL: 'https://api.groq.com/openai/v1' });

openai.chat.completions.create({
  model: 'openai/gpt-oss-120b',
  messages: [{role: 'user', content: 'Say hello in JSON format like {"greeting":"hi"}'}],
  response_format: { type: 'json_object' }
}).then(res => console.log('Groq OK:', res.choices[0].message.content))
  .catch(err => console.error('Groq Error:', err.message));
