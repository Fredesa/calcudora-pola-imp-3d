import { defaults, type Analysis, type PrintJob, type Settings } from './types';

export const money = (value: number, decimals = 2) => new Intl.NumberFormat('es-CO', {
  style: 'currency', currency: 'COP', minimumFractionDigits: decimals, maximumFractionDigits: decimals,
}).format(value);

export const number = (value: number, decimals = 2) =>
  new Intl.NumberFormat('es-CO', { maximumFractionDigits: decimals }).format(value);

export function validateSettings(settings: Settings): void {
  for (const key of Object.keys(defaults) as (keyof Settings)[]) {
    if (!Number.isFinite(settings[key]) || settings[key] < 0) throw new Error(`Valor inválido: ${key}.`);
  }
  for (const key of ['spoolWeight', 'density', 'filamentDiameter', 'flow', 'timeFactor', 'machineLife'] as const) {
    if (settings[key] <= 0) throw new Error(`${key} debe ser mayor que cero.`);
  }
  if (settings.infill > 100 || settings.failure >= 100 || settings.tax > 100 ||
      settings.margin + settings.fee >= 100) {
    throw new Error('Revisa los porcentajes: relleno e IVA hasta 100%; fallos y margen + comisión menores a 100%.');
  }
}

export function estimate(analysis: Analysis, settings: Settings) {
  let grams = analysis.grams;
  let hours = analysis.seconds === undefined ? undefined : analysis.seconds / 3600;
  if (grams === undefined && analysis.filamentMm !== undefined) {
    grams = analysis.filamentMm * Math.PI * (settings.filamentDiameter / 2) ** 2 / 1000 * settings.density;
  }
  if (analysis.mesh?.closed) {
    const mesh = analysis.mesh;
    // shortcut: shell volume uses surface × thickness; use a slicer for exact walls, overlap and supports.
    const shell = Math.min(mesh.volumeCm3, mesh.areaCm2 * settings.wallThickness / 10);
    const material = (shell + (mesh.volumeCm3 - shell) * settings.infill / 100) * (1 + settings.support / 100);
    grams = material * settings.density;
    hours = material * 1000 / settings.flow * settings.timeFactor / 3600;
  }
  return { grams, hours };
}

function override(value: string, estimated: number | undefined, label: string) {
  if (!value.trim()) return estimated;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${label} debe ser mayor que cero.`);
  return parsed;
}

export function roundThousand(value: number): number {
  if (!Number.isFinite(value) || value < 0) throw new Error('El precio no es válido.');
  return Math.ceil(value / 1000) * 1000;
}

/** @deprecated Usa roundThousand */
export const roundHundred = roundThousand;

export function quote(job: PrintJob, settings: Settings) {
  validateSettings(settings);
  if (!Number.isInteger(job.quantity) || job.quantity < 1 || job.quantity > 10000) {
    throw new Error('La cantidad debe ser un entero entre 1 y 10.000.');
  }
  const estimated = estimate(job.analysis, settings);
  const grams = override(job.gramsOverride, estimated.grams, 'El peso');
  const hours = override(job.hoursOverride, estimated.hours, 'El tiempo');
  if (grams === undefined || hours === undefined || grams <= 0 || hours <= 0) {
    throw new Error('Introduce peso y tiempo del laminador para poder cotizar este archivo.');
  }
  const material = grams * (1 + settings.waste / 100) * settings.spoolPrice / settings.spoolWeight;
  const energy = settings.watts / 1000 * hours * settings.kwhPrice;
  const depreciation = settings.machinePrice / settings.machineLife * hours;
  const maintenance = settings.maintenance * hours;
  const overhead = settings.overhead * hours;
  const labor = (settings.preparation + settings.finishing) / 60 * settings.laborRate;
  const failure = (material + energy + depreciation + maintenance) * settings.failure / (100 - settings.failure);
  const breakdown = [
    { label: 'Material + merma', value: material },
    { label: 'Electricidad', value: energy },
    { label: 'Depreciación de la impresora', value: depreciation },
    { label: 'Mantenimiento', value: maintenance },
    { label: 'Gastos generales', value: overhead },
    { label: 'Mano de obra', value: labor },
    { label: 'Reserva para fallos', value: failure },
    { label: 'Empaque', value: settings.packaging },
    { label: 'Insumos y otros extras', value: settings.extras },
  ];
  const cost = breakdown.reduce((sum, row) => sum + row.value, 0);
  const basePrice = cost / (1 - (settings.margin + settings.fee) / 100);
  const commission = basePrice * settings.fee / 100;
  const profit = basePrice - cost - commission;
  const tax = basePrice * settings.tax / 100;
  const price = basePrice + tax;
  const rounded = roundThousand(price);
  const values = [grams, hours, cost, basePrice, price, rounded, price * job.quantity, rounded * job.quantity];
  if (values.some(value => !Number.isFinite(value))) throw new Error('Los valores exceden el rango de cálculo.');
  return {
    grams, hours, breakdown, cost, basePrice, commission, profit, tax, price, rounded,
    total: price * job.quantity, roundedTotal: rounded * job.quantity,
  };
}
