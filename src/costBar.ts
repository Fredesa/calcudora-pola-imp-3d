import type { quote } from './calculator';

export const BREAKDOWN_COLORS = [
  '#6b9e2e',
  '#e8b923',
  '#8b6914',
  '#a0784a',
  '#c4a574',
  '#3883b0',
  '#d4737a',
  '#9b6bb8',
  '#6b7c8a',
] as const;

export type CostSegment = { label: string; value: number; color: string };

export function productionCostSegments(breakdown: ReturnType<typeof quote>['breakdown']): CostSegment[] {
  return breakdown
    .map((row, index) => ({
      label: row.label,
      value: row.value,
      color: BREAKDOWN_COLORS[index % BREAKDOWN_COLORS.length],
    }))
    .filter(segment => segment.value > 0);
}

export function salePriceSegments(data: ReturnType<typeof quote>): CostSegment[] {
  const segments = productionCostSegments(data.breakdown);
  if (data.commission > 0) segments.push({ label: 'Comisión de venta', value: data.commission, color: '#5c7cfa' });
  if (data.profit > 0) segments.push({ label: 'Utilidad', value: data.profit, color: '#37b24d' });
  if (data.tax > 0) segments.push({ label: 'IVA', value: data.tax, color: '#868e96' });
  const accounted = segments.reduce((sum, segment) => sum + segment.value, 0);
  const gap = data.rounded - accounted;
  if (gap > 0.5) segments.push({ label: 'Otros', value: gap, color: '#dee2e6' });
  return segments;
}

export function segmentPercents(segments: CostSegment[]) {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);
  if (total <= 0) return segments.map(segment => ({ ...segment, percent: 0 }));
  return segments.map(segment => ({ ...segment, percent: (segment.value / total) * 100 }));
}