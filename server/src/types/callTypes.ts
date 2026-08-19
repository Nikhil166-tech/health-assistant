export interface CallSession {
  id: string;
  language: "en" | "hi";
  status: "idle" | "listening" | "thinking" | "speaking" | "ended";
  currentStep: "PATIENT_NAME" | "CHIEF_COMPLAINT" | "DURATION" | "SEVERITY" | "ASSOCIATED_SYMPTOMS" | "FOLLOW_UP" | "COMPLETE";
  transcript: TranscriptMessage[];
  collectedData: {
    patientName?: string;
    chiefComplaint?: string;
    duration?: string;
    severity?: string;
    associatedSymptoms?: string[];
  };
  startedAt: number;
  endedAt?: number;
}

export interface TranscriptMessage {
  speaker: "user" | "agent";
  text: string;
  timestamp: number;
}

export type ClientMessage =
  | { type: "START_CALL"; language: "en" | "hi" }
  | { type: "AUDIO_CHUNK"; data: ArrayBuffer | string }
  | { type: "END_CALL" };

export interface HealthReport {
  patientName: string | null;
  chiefComplaint: string | null;
  onsetDuration: string | null;
  severity: {
    score: number | null;
    description: string | null;
  };
  associatedSymptoms: string[];
  recommendedFollowUp: string | null;
  redFlags: string[];
  summary: string;
  completeness: "complete" | "partial";
}
