export interface TranscriptMessage {
  speaker: 'user' | 'agent';
  text: string;
}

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
  completeness: 'complete' | 'partial';
}