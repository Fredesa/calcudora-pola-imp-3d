import { defaults, fixedSettings, isFixedSetting, withFixedSettings, type Settings } from './types';
import { validateSettings } from './calculator';

export const STORAGE_KEY = 'amapola-printing-settings-v1';
export type Field = { key: keyof Settings; label: string; unit: string; hint?: string };
export type Draft = Record<keyof Settings, string>;

export const costSections: { title: string; description: string; fields: Field[] }[] = [
  { title: 'Material', description: 'El costo real de cada gramo.', fields: [
    { key: 'spoolPrice', label: 'Precio de la bobina', unit: 'COP' },
    { key: 'spoolWeight', label: 'Peso neto de la bobina', unit: 'g' },
    { key: 'density', label: 'Densidad del material', unit: 'g/cm³', hint: 'PLA ≈ 1,24' },
    { key: 'filamentDiameter', label: 'Diámetro del filamento', unit: 'mm' },
    { key: 'waste', label: 'Merma adicional', unit: '%' },
  ] },
  { title: 'Electricidad e impresora', description: 'Costo por hora de la máquina.', fields: [
    { key: 'watts', label: 'Potencia promedio', unit: 'W' },
    { key: 'kwhPrice', label: 'Tarifa de electricidad', unit: 'COP/kWh' },
    { key: 'machinePrice', label: 'Valor de impresora + CFS', unit: 'COP' },
    { key: 'machineLife', label: 'Vida útil de impresión', unit: 'h' },
    { key: 'maintenance', label: 'Mantenimiento por hora', unit: 'COP/h' },
    { key: 'overhead', label: 'Gastos generales por hora', unit: 'COP/h' },
  ] },
  { title: 'Trabajo y acabados', description: 'Por pieza o conjunto.', fields: [
    { key: 'laborRate', label: 'Valor de tu hora', unit: 'COP/h' },
    { key: 'preparation', label: 'Preparación', unit: 'min' },
    { key: 'finishing', label: 'Acabado', unit: 'min' },
    { key: 'packaging', label: 'Empaque', unit: 'COP' },
    { key: 'extras', label: 'Insumos y otros', unit: 'COP' },
  ] },
  { title: 'Rentabilidad', description: 'Margen y reservas.', fields: [
    { key: 'failure', label: 'Probabilidad de fallo', unit: '%' },
    { key: 'margin', label: 'Margen de utilidad', unit: '%' },
    { key: 'fee', label: 'Comisión de venta', unit: '%' },
    { key: 'tax', label: 'IVA', unit: '%' },
  ] },
  { title: 'Estimación STL / 3MF', description: 'Solo geometría.', fields: [
    { key: 'infill', label: 'Relleno', unit: '%' },
    { key: 'wallThickness', label: 'Envolvente', unit: 'mm' },
    { key: 'support', label: 'Soportes', unit: '%' },
    { key: 'flow', label: 'Flujo', unit: 'mm³/s' },
    { key: 'timeFactor', label: 'Factor de tiempo', unit: '×' },
  ] },
];

const fieldLabel = (key: keyof Settings) =>
  costSections.flatMap(section => section.fields).find(field => field.key === key)?.label ?? key;

export function toDraft(settings: Settings): Draft {
  return Object.fromEntries(
    Object.entries(withFixedSettings(settings)).map(([key, value]) => [key, String(value)]),
  ) as Draft;
}

export function fromDraft(draft: Draft): Settings {
  const settings = { ...defaults };
  for (const key of Object.keys(defaults) as (keyof Settings)[]) {
    if (isFixedSetting(key)) continue;
    if (!draft[key].trim()) throw new Error(`Completa el campo «${fieldLabel(key)}».`);
    settings[key] = Number(draft[key]);
  }
  validateSettings(settings);
  return settings;
}

export function loadSettings(): { draft: Draft; warning: string } {
  try {
    const stored = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem('printing-settings-v1');
    if (!stored) return { draft: toDraft(defaults), warning: '' };
    const settings = withFixedSettings(JSON.parse(stored));
    validateSettings(settings);
    return { draft: toDraft(settings), warning: 'Perfil guardado en este navegador.' };
  } catch {
    return { draft: toDraft(defaults), warning: '' };
  }
}

export { defaults, fixedSettings, isFixedSetting, printer } from './types';