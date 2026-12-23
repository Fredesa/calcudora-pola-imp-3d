import { roundThousand } from './calculator';
import type { PrintJob } from './types';

export type PriceTierKey = 'rapido' | 'estandar' | 'premium';

export type TierQuote = {
  key: PriceTierKey;
  label: string;
  hint: string;
  unitRounded: number;
  lotRounded: number;
};

export function buildPriceTiers(unitRounded: number, quantity: number): TierQuote[] {
  const rapido = roundThousand(unitRounded / 1.25);
  const premium = roundThousand(unitRounded * 1.5);
  return [
    { key: 'rapido', label: 'Rápido', hint: '≈ ÷ 1,25 sobre el recomendado', unitRounded: rapido, lotRounded: rapido * quantity },
    { key: 'estandar', label: 'Recomendado', hint: 'Margen y costos AMAPOLA', unitRounded, lotRounded: unitRounded * quantity },
    { key: 'premium', label: 'Premium', hint: '× 1,5 sobre el recomendado', unitRounded: premium, lotRounded: premium * quantity },
  ];
}

export function orderTotalRounded(jobs: PrintJob[], unitRounded: (job: PrintJob) => number) {
  return jobs.reduce((sum, job) => sum + unitRounded(job) * job.quantity, 0);
}

export function unitRoundedForTier(standardUnitRounded: number, tier: PriceTierKey) {
  const match = buildPriceTiers(standardUnitRounded, 1).find(item => item.key === tier);
  return match?.unitRounded ?? standardUnitRounded;
}

const TIER_LABELS: Record<PriceTierKey, string> = {
  rapido: 'Rápido',
  estandar: 'Recomendado',
  premium: 'Premium',
};

export function tierLabel(tier: PriceTierKey) {
  return TIER_LABELS[tier];
}

/** Nombre legible en cotización (sin extensión de archivo). */
export function quoteProductName(name: string) {
  const trimmed = name.trim();
  if (!trimmed) return 'Pieza';
  return trimmed.replace(/\.(stl|3mf|gcode)$/i, '') || trimmed;
}