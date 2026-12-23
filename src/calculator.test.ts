import { describe, expect, it } from 'vitest';
import { estimate, quote, roundThousand, validateSettings } from './calculator';
import { defaults, fixedSettings, isFixedSetting, printer, withFixedSettings, type PrintJob, type Settings } from './types';

const job: PrintJob = {
  id: 'test', name: 'Pieza', quantity: 1, gramsOverride: '100', hoursOverride: '2',
  analysis: { kind: 'manual', warnings: [] },
};
const simple: Settings = {
  ...defaults, spoolPrice: 10000, spoolWeight: 1000, watts: 100, kwhPrice: 1000,
  machinePrice: 10000, machineLife: 100, maintenance: 20, overhead: 30,
  laborRate: 6000, preparation: 10, finishing: 20, packaging: 100, extras: 50,
  waste: 0, failure: 0, margin: 0, fee: 0, tax: 0,
};

describe('costeo COP', () => {
  it('aplica el perfil personal incluso sobre perfiles anteriores sin cambiar variables', () => {
    const previous = { ...defaults, tax: 0, machinePrice: 1800000, filamentDiameter: 2.85, kwhPrice: 1123, margin: 35 };
    const personal = withFixedSettings(previous);
    expect(personal.tax).toBe(19);
    expect(personal.machinePrice).toBe(5700000);
    expect(personal.filamentDiameter).toBe(1.75);
    expect(personal.kwhPrice).toBe(1123);
    expect(personal.margin).toBe(35);
    expect(previous.tax).toBe(0);
    expect(defaults).toMatchObject(fixedSettings);
    expect(printer.name).toBe('Creality K2 Pro Combo');
    expect(isFixedSetting('tax')).toBe(true);
    expect(isFixedSetting('watts')).toBe(false);
  });
  it('cotiza con la depreciación del combo e IVA de 19%', () => {
    const result = quote(job, defaults);
    expect(result.breakdown[2].value).toBe(5700000 / defaults.machineLife * 2);
    expect(result.tax).toBeCloseTo(result.basePrice * .19);
    expect(result.price).toBeCloseTo(result.basePrice * 1.19);
  });
  it('incluye cada costo exactamente una vez y redondea a miles', () => {
    const result = quote(job, simple);
    expect(result.breakdown.map(row => row.value)).toEqual([1000, 200, 200, 40, 60, 3000, 0, 100, 50]);
    expect(result.cost).toBe(4650);
    expect(result.price).toBe(4650);
    expect(result.rounded).toBe(5000);
  });
  it('usa margen sobre venta, comisión antes de IVA e IVA adicional', () => {
    const result = quote(job, { ...simple, margin: 30, fee: 5, tax: 19 });
    expect(result.basePrice).toBeCloseTo(4650 / .65);
    expect(result.profit / result.basePrice).toBeCloseTo(.30);
    expect(result.commission / result.basePrice).toBeCloseTo(.05);
    expect(result.price).toBeCloseTo(result.basePrice * 1.19);
  });
  it('reserva fallos sobre costos repetibles y añade merma', () => {
    const result = quote(job, { ...simple, failure: 20, waste: 10 });
    expect(result.breakdown[0].value).toBeCloseTo(1100);
    expect(result.breakdown[6].value).toBeCloseTo((1100 + 200 + 200 + 40) * .2 / .8);
  });
  it('totaliza unidades redondeadas, no el total original redondeado', () => {
    const result = quote({ ...job, quantity: 3 }, simple);
    expect(result.total).toBe(13950);
    expect(result.roundedTotal).toBe(15000);
    expect(result.roundedTotal).not.toBe(roundThousand(result.total));
  });
  it.each([[0, 0], [1000, 1000], [1000.001, 2000], [12345.67, 13000], [13500, 14000], [13000, 13000]])(
    'redondea %s a %s sin bajar el precio', (input, expected) => {
      expect(roundThousand(input)).toBe(expected);
      expect(roundThousand(input)).toBeGreaterThanOrEqual(input);
    });
  it.each([
    { spoolWeight: 0 }, { machineLife: 0 }, { density: NaN }, { kwhPrice: -1 },
    { failure: 100 }, { infill: 101 }, { margin: 99, fee: 1 }, { tax: 101 }, { flow: 0 },
  ])('rechaza parámetros inválidos %j', patch => {
    expect(() => validateSettings({ ...simple, ...patch })).toThrow();
  });
  it.each([0, -1, 1.5, 10001, NaN])('rechaza cantidad %s', quantity => {
    expect(() => quote({ ...job, quantity }, simple)).toThrow();
  });
  it('permite override manual y rechaza ceros, texto e información ausente', () => {
    const automatic: PrintJob = { ...job, gramsOverride: '', hoursOverride: '', analysis: { kind: 'gcode', grams: 25, seconds: 3600, warnings: [] } };
    expect(quote(automatic, simple).grams).toBe(25);
    expect(quote({ ...automatic, gramsOverride: '50' }, simple).grams).toBe(50);
    expect(() => quote({ ...automatic, gramsOverride: '0' }, simple)).toThrow();
    expect(() => quote({ ...automatic, hoursOverride: 'abc' }, simple)).toThrow();
    expect(() => quote({ ...automatic, analysis: { kind: 'gcode', warnings: [] } }, simple)).toThrow();
  });
  it('estima envolvente/relleno/soportes y respeta G-code', () => {
    const result = estimate({ kind: 'stl', warnings: [], mesh: {
      volumeCm3: 8, areaCm2: 24, dimensions: [20, 20, 20], triangles: 12, closed: true,
    } }, { ...defaults, wallThickness: 1, infill: 20, support: 10, flow: 5, timeFactor: 1 });
    const volume = (2.4 + (8 - 2.4) * .2) * 1.1;
    expect(result.grams).toBeCloseTo(volume * 1.24);
    expect(result.hours).toBeCloseTo(volume * 1000 / 5 / 3600);
    expect(estimate({ kind: 'gcode', warnings: [], grams: 30, seconds: 7200 }, defaults)).toEqual({ grams: 30, hours: 2 });
  });
  it('no estima automáticamente mallas inválidas y convierte longitud a peso', () => {
    expect(estimate({ kind: 'stl', warnings: [], mesh: {
      volumeCm3: 8, areaCm2: 24, dimensions: [20, 20, 20], triangles: 12, closed: false,
    } }, defaults).grams).toBeUndefined();
    expect(estimate({ kind: 'gcode', filamentMm: 1000, warnings: [] }, defaults).grams)
      .toBeCloseTo(Math.PI * .875 ** 2 * 1.24);
  });
});
