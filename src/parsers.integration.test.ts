import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { expect, it } from 'vitest';
import { parseFile } from './parsers';

const file = process.env.THREEMF_TEST_FILE;
const gcodeFile = process.env.GCODE_TEST_FILE;

it.skipIf(!gcodeFile)('interpreta un G-code real con trayectorias y datos del laminador', () => {
  if (!gcodeFile) throw new Error('Define GCODE_TEST_FILE para ejecutar esta prueba.');
  const result = parseFile(basename(gcodeFile), new Uint8Array(readFileSync(gcodeFile)).buffer);
  expect(result.kind).toBe('gcode');
  expect(result.toolpath!.extrusionMoves).toBeGreaterThan(0);
  expect(result.toolpath!.extrusion.length).toBeGreaterThan(0);
  expect(result.toolpath!.layers.length).toBeGreaterThan(0);
  expect(result.toolpath!.dimensions.every(value => Number.isFinite(value) && value > 0)).toBe(true);
  expect(result.toolpath!.extrusion.length / 6).toBeLessThanOrEqual(200000);
  expect(result.grams).toBeGreaterThan(0);
  expect(result.seconds).toBeGreaterThan(0);
}, 120000);

it.skipIf(!file)('analiza un 3MF real sin reducir la geometría usada para costear', () => {
  if (!file) throw new Error('Define THREEMF_TEST_FILE para ejecutar esta prueba.');
  const bytes = readFileSync(file);
  const start = performance.now();
  const result = parseFile(basename(file), new Uint8Array(bytes).buffer);
  expect(result.kind).toBe('3mf');
  expect(result.mesh).toBeDefined();
  expect(result.mesh!.triangles).toBeGreaterThan(0);
  expect(result.mesh!.volumeCm3).toBeGreaterThan(0);
  expect(result.mesh!.dimensions.every(value => Number.isFinite(value) && value > 0)).toBe(true);
  expect(result.positions!.length / 9).toBeLessThanOrEqual(300000);
  const elapsedSeconds = (performance.now() - start) / 1000;
  expect(elapsedSeconds).toBeLessThan(120);
  console.info(JSON.stringify({
    file: basename(file), elapsedSeconds, mesh: result.mesh,
    previewTriangles: result.positions!.length / 9, warnings: result.warnings,
  }));
}, 120000);
