/** Límite único de importación (STL, 3MF, G-code) */
export const MAX_IMPORT_FILE_SIZE = 500 * 1024 * 1024;
/** @deprecated Usa MAX_IMPORT_FILE_SIZE */
export const MAX_MESH_FILE_SIZE = MAX_IMPORT_FILE_SIZE;
/** @deprecated Usa MAX_IMPORT_FILE_SIZE */
export const MAX_GCODE_FILE_SIZE = MAX_IMPORT_FILE_SIZE;
export const MAX_FILE_SIZE = MAX_IMPORT_FILE_SIZE;

const sizeLimitMessage = `El archivo debe pesar entre 1 byte y ${MAX_IMPORT_FILE_SIZE / 1024 / 1024} MB.`;

export function validateMeshFileSize(size: number): void {
  if (!Number.isInteger(size) || size < 1 || size > MAX_IMPORT_FILE_SIZE) {
    throw new Error(sizeLimitMessage);
  }
}

export function validateGcodeFileSize(size: number): void {
  if (!Number.isInteger(size) || size < 1 || size > MAX_IMPORT_FILE_SIZE) {
    throw new Error(sizeLimitMessage);
  }
}

export function validateFileSize(size: number, _fileName?: string): void {
  if (!Number.isInteger(size) || size < 1 || size > MAX_IMPORT_FILE_SIZE) {
    throw new Error(sizeLimitMessage);
  }
}

export interface Settings {
  spoolPrice: number;
  spoolWeight: number;
  density: number;
  filamentDiameter: number;
  infill: number;
  wallThickness: number;
  support: number;
  flow: number;
  timeFactor: number;
  waste: number;
  watts: number;
  kwhPrice: number;
  machinePrice: number;
  machineLife: number;
  maintenance: number;
  overhead: number;
  laborRate: number;
  preparation: number;
  finishing: number;
  packaging: number;
  extras: number;
  failure: number;
  margin: number;
  fee: number;
  tax: number;
}

export const fixedSettings = Object.freeze({
  tax: 19,
  machinePrice: 5700000,
  filamentDiameter: 1.75,
});

export function isFixedSetting(key: keyof Settings): key is keyof typeof fixedSettings {
  return key in fixedSettings;
}

export function withFixedSettings(settings: Settings): Settings {
  return { ...settings, ...fixedSettings };
}

export const printer = Object.freeze({
  name: 'Creality K2 Pro Combo',
  buildVolumeMm: 300,
  standardNozzleMm: 0.4,
  cfsSlots: 4,
  maxColors: 16,
  specificationsUrl: 'https://www.creality.com/support/k2-series',
  comboUrl: 'https://www.creality3dofficial.com/products/k2-pro-combo',
});

export interface MeshStats {
  volumeCm3: number;
  areaCm2: number;
  dimensions: [number, number, number];
  triangles: number;
  closed: boolean;
}

export interface Analysis {
  kind: 'stl' | '3mf' | 'gcode' | 'manual';
  mesh?: MeshStats;
  positions?: Float32Array;
  grams?: number;
  filamentMm?: number;
  seconds?: number;
  toolpath?: Toolpath;
  warnings: string[];
}

export interface Toolpath {
  extrusion: Float32Array;
  travel: Float32Array;
  layers: number[];
  dimensions: [number, number, number];
  extrusionMoves: number;
  travelMoves: number;
  extrusionDistanceMm: number;
  travelDistanceMm: number;
  sampled: boolean;
  layerLimit: boolean;
}

export interface PrintJob {
  id: string;
  name: string;
  analysis: Analysis;
  quantity: number;
  gramsOverride: string;
  hoursOverride: string;
  /** Copia local del G-code importado (solo referencia en el navegador). */
  sourceFile?: {
    originalName: string;
    storageName: string;
    data: ArrayBuffer;
  };
}

export const defaults: Settings = {
  spoolPrice: 75000, spoolWeight: 1000, density: 1.24,
  infill: 20, wallThickness: 1.2, support: 10, flow: 6, timeFactor: 1.35, waste: 5,
  watts: 150, kwhPrice: 900, machineLife: 6000,
  maintenance: 200, overhead: 300, laborRate: 15000, preparation: 10,
  finishing: 15, packaging: 1500, extras: 0, failure: 5, margin: 30, fee: 0,
  ...fixedSettings,
};
