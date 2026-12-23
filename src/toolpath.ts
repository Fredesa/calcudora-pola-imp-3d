import type { Toolpath } from './types';

export const MAX_PREVIEW_SEGMENTS = 200000;
type Point = [number, number, number];
export type ArcPlane = 'G17' | 'G18' | 'G19';

export function arcPoints(start: readonly number[], end: readonly number[], values: Map<string, number>,
  clockwise: boolean, plane: ArcPlane, absoluteCenter: boolean):
  { points: Point[]; error?: undefined } | { points?: undefined; error: string } {
  const [u, v, w, offsetU, offsetV] = ({
    G17: [0, 1, 2, 'I', 'J'], G18: [2, 0, 1, 'K', 'I'], G19: [1, 2, 0, 'J', 'K'],
  } as const)[plane];
  const sweep = (centerU: number, centerV: number) => {
    const first = Math.atan2(start[v] - centerV, start[u] - centerU);
    const last = Math.atan2(end[v] - centerV, end[u] - centerU);
    let angle = last - first;
    if (clockwise && angle >= -1e-12) angle -= Math.PI * 2;
    if (!clockwise && angle <= 1e-12) angle += Math.PI * 2;
    return { first, angle };
  };
  let centerU: number, centerV: number;
  if (values.has('R')) {
    const radius = Math.abs(values.get('R')!);
    const dx = end[u] - start[u], dy = end[v] - start[v], chord = Math.hypot(dx, dy);
    if (!radius || !chord || chord > radius * 2 + 1e-7) return { error: 'Arco R con radio o extremos inválidos.' };
    const height = Math.sqrt(Math.max(0, radius ** 2 - (chord / 2) ** 2));
    const candidates = [1, -1].map(sign => [
      (start[u] + end[u]) / 2 - sign * dy / chord * height,
      (start[v] + end[v]) / 2 + sign * dx / chord * height,
    ]);
    const long = values.get('R')! < 0;
    const chosen = candidates.find(center => {
      const angle = Math.abs(sweep(center[0], center[1]).angle);
      return Math.abs(angle - Math.PI) < 1e-9 || (angle > Math.PI) === long;
    });
    if (!chosen) return { error: 'No se pudo resolver el arco R.' };
    [centerU, centerV] = chosen;
  } else {
    if (!values.has(offsetU) && !values.has(offsetV)) return { error: 'Arco sin centro I/J/K ni radio R.' };
    centerU = values.has(offsetU) ? values.get(offsetU)! + (absoluteCenter ? 0 : start[u]) : start[u];
    centerV = values.has(offsetV) ? values.get(offsetV)! + (absoluteCenter ? 0 : start[v]) : start[v];
  }
  const radius = Math.hypot(start[u] - centerU, start[v] - centerV);
  const endRadius = Math.hypot(end[u] - centerU, end[v] - centerV);
  if (!Number.isFinite(radius) || !Number.isFinite(endRadius) || !radius ||
      Math.abs(radius - endRadius) > Math.max(.01, radius * .001)) {
    return { error: 'Arco con radios de inicio y fin inconsistentes.' };
  }
  const { first, angle } = sweep(centerU, centerV);
  const steps = Math.min(4096, Math.max(2, Math.ceil(Math.max(Math.abs(angle) / (Math.PI / 36), radius * Math.abs(angle)))));
  const points: Point[] = [];
  for (let i = 1; i <= steps; i++) {
    const point: Point = [0, 0, 0], fraction = i / steps;
    point[u] = centerU + radius * Math.cos(first + angle * fraction);
    point[v] = centerV + radius * Math.sin(first + angle * fraction);
    point[w] = start[w] + (end[w] - start[w]) * fraction;
    if (i === steps) points.push([end[0], end[1], end[2]]);
    else points.push(point);
  }
  return { points };
}

export function createToolpath() {
  const extrusion: number[] = [], travel: number[] = [];
  const minPrint = [Infinity, Infinity, Infinity], maxPrint = [-Infinity, -Infinity, -Infinity];
  const minTravel = [...minPrint], maxTravel = [...maxPrint];
  const layers = new Set<number>();
  let extrusionStride = 1, travelStride = 1, printCount = 0, travelCount = 0;
  let extrusionDistanceMm = 0, travelDistanceMm = 0, layerLimit = false;
  const add = (start: readonly number[], end: readonly number[], printing: boolean) => {
    if ([...start, ...end].some(value => !Number.isFinite(value) || Math.abs(value) > 3.4e38)) {
      throw new Error('G-code con coordenadas fuera del rango de visualización.');
    }
    const distance = Math.hypot(...end.map((value, index) => value - start[index]));
    if (!distance) return;
    const output = printing ? extrusion : travel;
    const minimum = printing ? minPrint : minTravel, maximum = printing ? maxPrint : maxTravel;
    for (const point of [start, end]) {
      for (let axis = 0; axis < 3; axis++) {
        minimum[axis] = Math.min(minimum[axis], point[axis]);
        maximum[axis] = Math.max(maximum[axis], point[axis]);
      }
    }
    if (printing) {
      extrusionDistanceMm += distance;
      const height = Math.round(end[2] * 1000) / 1000;
      if (layers.size < 10000 || layers.has(height)) layers.add(height);
      else layerLimit = true;
    } else travelDistanceMm += distance;
    const count = printing ? printCount++ : travelCount++;
    const stride = printing ? extrusionStride : travelStride;
    if (count % stride) return;
    output.push(...start, ...end);
    if (output.length / 6 > MAX_PREVIEW_SEGMENTS) {
      let target = 0;
      for (let offset = 0; offset < output.length; offset += 12) {
        for (let coordinate = 0; coordinate < 6; coordinate++) output[target++] = output[offset + coordinate];
      }
      output.length = target;
      if (printing) extrusionStride *= 2;
      else travelStride *= 2;
    }
  };
  const finish = (extrusionMoves: number, travelMoves: number): Toolpath => {
    const minimum = printCount ? minPrint : minTravel, maximum = printCount ? maxPrint : maxTravel;
    const dimensions: Point = [0, 0, 0];
    for (let axis = 0; axis < 3; axis++) {
      if (Number.isFinite(minimum[axis])) dimensions[axis] = maximum[axis] - minimum[axis];
    }
    return {
      extrusion: new Float32Array(extrusion), travel: new Float32Array(travel),
      layers: [...layers].sort((a, b) => a - b),
      dimensions,
      extrusionMoves, travelMoves, extrusionDistanceMm, travelDistanceMm,
      sampled: extrusionStride > 1 || travelStride > 1, layerLimit,
    };
  };
  return { add, finish };
}
