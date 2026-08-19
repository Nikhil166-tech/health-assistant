import React from 'react';
import { HealthReport } from '../types';

export default function HealthReportView({ report }: { report: HealthReport }) {
  return (
    <div style={{ background: '#f8fafc', padding: '20px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
      <h2>Health Intake Report</h2>
      
      {report.completeness === 'partial' && (
        <div style={{ background: '#fef3c7', color: '#b45309', padding: '12px', borderRadius: '4px', marginBottom: '16px' }}>
          <strong>Partial Report:</strong> The intake ended before all required information could be collected.
        </div>
      )}

      <p><strong>Summary:</strong> {report.summary}</p>
      
      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '16px' }}>
        <tbody>
          <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
            <td style={{ padding: '8px', fontWeight: 'bold' }}>Patient Name</td>
            <td style={{ padding: '8px' }}>{report.patientName || 'N/A'}</td>
          </tr>
          <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
            <td style={{ padding: '8px', fontWeight: 'bold' }}>Chief Complaint</td>
            <td style={{ padding: '8px' }}>{report.chiefComplaint || 'N/A'}</td>
          </tr>
          <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
            <td style={{ padding: '8px', fontWeight: 'bold' }}>Onset & Duration</td>
            <td style={{ padding: '8px' }}>{report.onsetDuration || 'N/A'}</td>
          </tr>
          <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
            <td style={{ padding: '8px', fontWeight: 'bold' }}>Severity</td>
            <td style={{ padding: '8px' }}>
              {report.severity?.score ? `${report.severity.score}/10 ` : ''} 
              {report.severity?.description ? `(${report.severity.description})` : ''}
              {!report.severity?.score && !report.severity?.description && 'N/A'}
            </td>
          </tr>
          <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
            <td style={{ padding: '8px', fontWeight: 'bold' }}>Associated Symptoms</td>
            <td style={{ padding: '8px' }}>
              {report.associatedSymptoms?.length > 0 ? report.associatedSymptoms.join(', ') : 'None noted'}
            </td>
          </tr>
          <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
            <td style={{ padding: '8px', fontWeight: 'bold' }}>Red Flags</td>
            <td style={{ padding: '8px', color: 'red' }}>
              {report.redFlags?.length > 0 ? report.redFlags.join(', ') : 'None'}
            </td>
          </tr>
          <tr>
            <td style={{ padding: '8px', fontWeight: 'bold' }}>Follow Up</td>
            <td style={{ padding: '8px' }}>{report.recommendedFollowUp || 'N/A'}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}