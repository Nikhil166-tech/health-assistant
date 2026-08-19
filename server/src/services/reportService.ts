import OpenAI from 'openai';
import { env } from '../config/env';
import { CallSession, HealthReport } from '../types/callTypes';

const openai = new OpenAI({ apiKey: env.GROQ_API_KEY, baseURL: 'https://api.groq.com/openai/v1' });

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

  if (!env.GROQ_API_KEY) {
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

  const prompt = `
Analyze the following healthcare intake transcript and extract structured information.
Transcript:
${JSON.stringify(session.transcript)}

Collected Data so far:
${JSON.stringify(session.collectedData)}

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
  `;

  try {
    const response = await openai.chat.completions.create({
      model: 'openai/gpt-oss-120b',
      messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_object' }
    });

    return JSON.parse(response.choices[0].message.content || '{}') as HealthReport;
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 429) {
      console.warn('Report quota exceeded. Returning collected intake data.');
      return createFallbackReport(session);
    }
    console.error('Report Error:', err);
    throw new Error('Failed to generate report');
  }
}

function createFallbackReport(session: CallSession): HealthReport {
  return {
    patientName: session.collectedData.patientName || null,
    chiefComplaint: session.collectedData.chiefComplaint || null,
    onsetDuration: session.collectedData.duration || null,
    severity: { score: null, description: session.collectedData.severity || null },
    associatedSymptoms: session.collectedData.associatedSymptoms || [],
    recommendedFollowUp: 'Please review this intake with a qualified healthcare professional.',
    redFlags: [],
    summary: 'The report was created from the information collected during the intake.',
    completeness: 'partial'
  };
}
