import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createQuotePdf } from './pdf';
import { defaults, type PrintJob } from './types';

const logo = new Uint8Array(readFileSync(new URL('./assets/amapola-pdf-logo.png', import.meta.url)));
const job: PrintJob = {
  id: 'test', name: 'Figura personalizada.stl', quantity: 3, gramsOverride: '25', hoursOverride: '2',
  analysis: { kind: 'manual', warnings: [] },
};
const date = new Date('2026-10-31T00:30:00Z');

describe('cotización PDF AMAPOLA', () => {
  it('genera A4, con logo, precios y orden de columnas sin cliente ni observaciones', () => {
    const report = createQuotePdf([job], defaults, logo, date);
    const text = report.doc.output();
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(report.filename).toBe('Cotizacion_AMAPOLA_2026-10-30.pdf');
    expect(text).toContain('/Subtype /Image');
    expect(text).not.toContain('Original:');
    expect(text).not.toContain('MONEDA');
    expect(text).not.toContain('redonde');
    expect(report.doc.internal.pageSize.getWidth()).toBeCloseTo(210);
    expect(report.roundedTotal).toBeGreaterThanOrEqual(report.originalTotal);
    expect(report.roundedTotal % 1000).toBe(0);
    expect(report.doc.getNumberOfPages()).toBe(1);
  });
  it('permite varias páginas y nombres largos sin limitarse a una captura de pantalla', () => {
    const jobs = Array.from({ length: 60 }, (_, index) => ({ ...job, id: String(index), name: `${index}: ${'Figura con acabados personalizados '.repeat(4)}` }));
    const report = createQuotePdf(jobs, defaults, logo, date);
    expect(report.doc.getNumberOfPages()).toBeGreaterThan(1);
    expect(report.roundedTotal).toBe(createQuotePdf([job], defaults, logo, date).roundedTotal * 60);
  });
  it('no exporta cotizaciones incompletas ni datos inválidos', () => {
    expect(() => createQuotePdf([], defaults, logo)).toThrow();
    expect(() => createQuotePdf([{ ...job, hoursOverride: '0' }], defaults, logo)).toThrow();
    expect(() => createQuotePdf([job], defaults, logo, new Date('invalid'))).toThrow();
  });
});
