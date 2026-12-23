import { createQuotePdf } from './pdf';
import type { PriceTierKey } from './pricingTiers';
import type { PrintJob, Settings } from './types';

export async function downloadQuotePdf(
  jobs: PrintJob[],
  settings: Settings,
  logo: Uint8Array,
  priceTier: PriceTierKey = 'estandar',
) {
  const { doc, filename } = createQuotePdf(jobs, settings, logo, new Date(), priceTier);
  doc.save(filename);
}