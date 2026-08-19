import OpenAI from 'openai';
import { env } from '../config/env';
import { CallSession } from '../types/callTypes';

const openai = new OpenAI({ apiKey: env.GROQ_API_KEY, baseURL: 'https://api.groq.com/openai/v1' });

export async function getNextQuestion(session: CallSession, latestUserInput: string) {
  if (!env.GROQ_API_KEY) {
    console.warn("OPENAI_API_KEY missing. Returning mock LLM response.");
    return {
      nextQuestion: "How severe is it on a scale of 1 to 10?",
      nextStep: "SEVERITY",
      extractedData: { chiefComplaint: "headache" }
    };
  }

  const systemPrompt = `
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
Selected language: ${session.language}

Current Intake Step to focus on: ${session.currentStep}

Based on the conversation, output a JSON object with:
- "nextQuestion": The next short question to ask the user.
- "nextStep": The intake step you are transitioning to (or staying on). Options: PATIENT_NAME, CHIEF_COMPLAINT, DURATION, SEVERITY, ASSOCIATED_SYMPTOMS, FOLLOW_UP, COMPLETE.
- "extractedData": Any data extracted from the user's latest input (e.g., {"chiefComplaint": "headache"}). Only include fields you confidently extracted.
`;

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
      model: 'openai/gpt-oss-120b',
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
    const status = (err as { status?: number }).status;
    if (status === 429) {
      console.warn('LLM quota exceeded. Using local intake fallback.');
      return getFallbackQuestion(session, latestUserInput);
    }
    console.error('LLM Error:', err);
    throw new Error('Failed to get LLM response');
  }
}

function getFallbackQuestion(session: CallSession, latestUserInput: string) {
  switch (session.currentStep) {
    case 'PATIENT_NAME':
      return {
        nextQuestion: 'What is your primary health concern?',
        nextStep: 'CHIEF_COMPLAINT',
        extractedData: { patientName: latestUserInput }
      };
    case 'CHIEF_COMPLAINT':
      return {
        nextQuestion: 'How long have you had this concern?',
        nextStep: 'DURATION',
        extractedData: { chiefComplaint: latestUserInput }
      };
    case 'DURATION':
      return {
        nextQuestion: 'How severe is it on a scale of 1 to 10?',
        nextStep: 'SEVERITY',
        extractedData: { duration: latestUserInput }
      };
    case 'SEVERITY':
      return {
        nextQuestion: 'Are you experiencing any other symptoms?',
        nextStep: 'ASSOCIATED_SYMPTOMS',
        extractedData: { severity: latestUserInput }
      };
    default:
      return {
        nextQuestion: 'Thank you. Is there anything else you would like to add?',
        nextStep: 'FOLLOW_UP',
        extractedData: { associatedSymptoms: [latestUserInput] }
      };
  }
}
