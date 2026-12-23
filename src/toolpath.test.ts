import { describe, expect, it } from 'vitest';
import { arcPoints, createToolpath, MAX_PREVIEW_SEGMENTS } from './toolpath';
import { gcode } from './parsers';

describe('interpretación de trayectorias', () => {
  it('distingue extrusión de viaje, infiere capas y conserva metadatos', () => {
    const result = gcode(';TIME:3600\n;filament used [g] = 10\nG90\nM83\nG1 X10 Z.2 F600\nG1 X20 E1\nG1 X30 Z.4\nG1 X40 E1');
    expect(result.seconds).toBe(3600);
    expect(result.grams).toBe(10);
    expect(result.toolpath?.layers).toEqual([.2, .4]);
    expect(result.toolpath?.extrusionMoves).toBe(2);
    expect(result.toolpath?.travelMoves).toBe(2);
    expect(result.toolpath?.extrusion.length).toBe(12);
    expect(result.toolpath?.travel.length).toBe(12);
    expect(result.toolpath?.extrusionDistanceMm).toBeCloseTo(20);
    expect(result.toolpath?.dimensions).toEqual([30, 0, .2]);
  });
  it('preserva posiciones físicas con G92 XYZ y extrusión por herramienta', () => {
    const result = gcode('G90\nM83\nG1 X10 E1 F600\nG92 X0\nG1 X5 E1\nT1\nG1 X10 E2');
    expect(Array.from(result.toolpath!.extrusion)).toEqual([
      0, 0, 0, 10, 0, 0, 10, 0, 0, 15, 0, 0, 15, 0, 0, 20, 0, 0,
    ]);
    expect(result.filamentMm).toBe(4);
  });
  it('convierte unidades y coordenadas relativas en la vista', () => {
    const result = gcode('G20\nG91\nM83\nG1 X1 Z.01 E1 F60\nG1 X1 E1');
    expect(result.toolpath!.extrusion[9]).toBeCloseTo(50.8);
    expect(result.toolpath!.layers).toEqual([.254]);
  });
  it('dibuja un círculo completo, no un segmento entre extremos idénticos', () => {
    const result = gcode(';TIME:60\n;filament used [g] = 1\nG1 X10 F600\nM83\nG3 X10 Y0 I-10 J0 E1');
    expect(result.toolpath!.extrusion.length).toBeGreaterThan(100);
    expect(result.toolpath!.extrusionMoves).toBe(1);
    expect(result.toolpath!.extrusionDistanceMm).toBeCloseTo(Math.PI * 20, 1);
    expect(result.toolpath!.dimensions[0]).toBeCloseTo(20, 1);
    expect(result.seconds).toBe(60);
  });
  it('informa arcos inválidos sin dibujar una cuerda falsa', () => {
    const result = gcode('G1 X10 E1 F600\nG2 X100 Y100 R1 E2');
    expect(result.toolpath!.extrusion.length).toBe(6);
    expect(result.warnings.join(' ')).toContain('se omitieron 1 arcos');
    expect(result.seconds).toBeUndefined();
    expect(gcode('G1 X10 E1 F600\nG5 X20 E2').seconds).toBeUndefined();
    expect(gcode('G1 X10 E1 F600\nM90.1').seconds).toBeUndefined();
  });
  it('muestra desplazamientos aunque no exista extrusión', () => {
    const result = gcode('G1 X10 Y10 F600\nG1 X20');
    expect(result.toolpath!.extrusion.length).toBe(0);
    expect(result.toolpath!.travel.length).toBe(12);
    expect(result.toolpath!.layers).toEqual([]);
    expect(result.toolpath!.dimensions).toEqual([20, 10, 0]);
  });
  it('rechaza coordenadas que no se pueden representar', () => {
    expect(() => gcode(`G1 X${'9'.repeat(80)} E1 F600`)).toThrow(/visualización/);
  });
});

describe('arcos', () => {
  it.each([false, true])('resuelve radios R y selección de arco largo, clockwise=%s', clockwise => {
    const short = arcPoints([10, 0, 0], [0, 10, 0], new Map([['R', 10]]), clockwise, 'G17', false);
    const long = arcPoints([10, 0, 0], [0, 10, 0], new Map([['R', -10]]), clockwise, 'G17', false);
    expect(short.points).toBeDefined();
    expect(long.points!.length).toBeGreaterThan(short.points!.length);
    expect(short.points!.at(-1)).toEqual([0, 10, 0]);
  });
  it('acepta semicircunferencias con radio negativo', () => {
    expect(arcPoints([10, 0, 0], [-10, 0, 0], new Map([['R', -10]]), false, 'G17', false).points).toBeDefined();
  });
  it('interpreta otros planos y arcos helicoidales con centro absoluto', () => {
    const arc = arcPoints([0, 0, 10], [10, 5, 0], new Map([['K', 0], ['I', 0]]), false, 'G18', true);
    expect(arc.points!.at(-1)).toEqual([10, 5, 0]);
    expect(arc.points!.some(point => point[1] > 0 && point[1] < 5)).toBe(true);
    expect(arc.points!.every(point => Number.isFinite(Math.hypot(...point)))).toBe(true);
    const other = arcPoints([0, 10, 0], [0, 0, 10], new Map([['J', -10], ['K', 0]]), false, 'G19', false);
    expect(other.points!.at(-1)).toEqual([0, 0, 10]);
  });
});

describe('límites de memoria de previsualización', () => {
  it('muestrea segmentos sin alterar dimensiones ni distancias', () => {
    const path = createToolpath(), count = MAX_PREVIEW_SEGMENTS * 2 + 10;
    for (let i = 0; i < count; i++) path.add([i, 0, .2], [i + 1, 0, .2], true);
    const result = path.finish(count, 0);
    expect(result.sampled).toBe(true);
    expect(result.extrusion.length / 6).toBeLessThanOrEqual(MAX_PREVIEW_SEGMENTS);
    expect(result.extrusionMoves).toBe(count);
    expect(result.extrusionDistanceMm).toBe(count);
    expect(result.dimensions).toEqual([count, 0, 0]);
    expect([...result.extrusion].every(Number.isFinite)).toBe(true);
  });
});
