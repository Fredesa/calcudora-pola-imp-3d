import { createQuotePdf } from './pdf';
import type { PrintJob, Settings } from './types';

export async function downloadQuotePdf(jobs: PrintJob[], settings: Settings, logo: Uint8Array) {
  const { doc, filename } = createQuotePdf(jobs, settings, logo);
  doc.save(filename);
}