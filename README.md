# Health Voice Agent

An end-to-end voice-driven web application for conducting live health intake assessments using an AI agent. Built for the Sasahyog Technologies Technical Assignment.

## Architecture & Services Used
- **Speech-to-Text (STT):** Groq Whisper API (`whisper-large-v3`)
- **Language Model (LLM):** Groq Llama 3 (`llama-3.3-70b-versatile` or `openai/gpt-oss-120b`)
- **Text-to-Speech (TTS):** Google TTS API (Free fallback, no API key required)
- **Frontend:** React 18, TypeScript, Vite, Web Audio API
- **Backend:** Node.js, Express, WebSockets (`ws`)

## Features
- **Interactive Voice Intake**: Bidirectional audio streaming over WebSockets.
- **Silence Detection (VAD)**: Intelligently detects when the user finishes speaking using frequency peak analysis before sending audio.
- **Multilingual Support**: Supports English and Hindi dynamically.
- **Structured Report**: Synthesizes the dialogue into a structured JSON medical report upon completion.

---

## Setup Instructions & Requirements

### 1. Prerequisites
- **Node.js**: v18.x or v20.x LTS installed.
- **API Keys**: You will need a free Groq API key. You can generate one at [console.groq.com](https://console.groq.com/). *Note: No other API keys are required as TTS uses a free public endpoint.*

### 2. Environment Variables (Backend)
Navigate to the `server` directory and create a `.env` file:
```bash
cd server
```
Create a file named `.env` and add the following variables:
```env
PORT=3001
GROQ_API_KEY=your_actual_groq_api_key_here
```

### 3. Installation & Running
You will need two terminal windows to run both the frontend and backend servers concurrently.

**Terminal 1 (Backend):**
```bash
cd server
npm install
npm run dev
```
*(The backend will start on ws://localhost:3001)*

**Terminal 2 (Frontend):**
```bash
cd client
npm install
npm run dev
```
*(The frontend will start on http://localhost:5173)*

### 4. Usage
1. Open your browser to `http://localhost:5173` (Use Chrome, Edge, or Brave).
2. Grant microphone permissions when prompted.
3. Click **Start Call** and speak naturally. The AI will listen, wait for you to pause, process your response, and reply automatically.
4. Click **End Call** when finished to automatically generate and view the structured JSON Health Intake Report.
