import { unzipSync } from 'fflate';
import { SaxesParser, type SaxesTagNS } from 'saxes';
import { Matrix4, Vector3 } from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { validateFileSize, type Analysis, type MeshStats } from './types';
import { arcPoints, createToolpath, type ArcPlane } from './toolpath';

export { MAX_FILE_SIZE } from './types';
const MAX_TRIANGLES = 300000;
export const MAX_3MF_TRIANGLES = 5000000;
export const MAX_UNCOMPRESSED = 512 * 1024 * 1024;

function measure(positions: Float32Array | Float64Array, indices?: Uint32Array) {
  const triangles = indices ? indices.length / 3 : positions.length / 9;
  const limit = indices ? MAX_3MF_TRIANGLES : MAX_TRIANGLES;
  if (!triangles || triangles > limit) throw new Error(`La malla debe tener entre 1 y ${limit} triángulos.`);
  const vertices = positions.length / 3;
  const welded = new Uint32Array(vertices);
  const identifiers = new Map<string, number>();
  for (let i = 0; i < vertices; i++) {
    const coordinates = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
    if (!coordinates.every(Number.isFinite)) throw new Error('La malla contiene coordenadas inválidas.');
    const key = coordinates.map(value => Math.round(value * 10000)).join(',');
    let id = identifiers.get(key);
    if (id === undefined) { id = identifiers.size; identifiers.set(key, id); }
    welded[i] = id;
  }
  const parents = new Uint32Array(identifiers.size);
  for (let i = 0; i < parents.length; i++) parents[i] = i;
  identifiers.clear();
  const root = (index: number): number => {
    while (parents[index] !== index) {
      parents[index] = parents[parents[index]];
      index = parents[index];
    }
    return index;
  };
  const edgeKeys = new Float64Array(triangles * 3);
  const volumes = new Float64Array(triangles);
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), ab = new Vector3(), ac = new Vector3();
  let volume = 0, area = 0, degenerate = false;
  // Translate near the origin before volume integration to reduce cancellation for offset models.
  const origin = new Vector3().fromArray(positions, (indices?.[0] ?? 0) * 3);
  for (let i = 0; i < triangles; i++) {
    const ids = indices ? [indices[i * 3], indices[i * 3 + 1], indices[i * 3 + 2]] : [i * 3, i * 3 + 1, i * 3 + 2];
    if (ids.some(id => id >= vertices)) throw new Error('3MF: índice de vértice inválido.');
    a.fromArray(positions, ids[0] * 3); b.fromArray(positions, ids[1] * 3); c.fromArray(positions, ids[2] * 3);
    for (const vertex of [a, b, c]) { min.min(vertex); max.max(vertex); }
    ab.subVectors(b, a); ac.subVectors(c, a);
    const triangleArea = ab.cross(ac).length() / 2;
    area += triangleArea;
    if (triangleArea < 1e-10) degenerate = true;
    const keys = ids.map(id => welded[id]);
    parents[root(keys[1])] = root(keys[0]);
    parents[root(keys[2])] = root(keys[0]);
    for (let edge = 0; edge < 3; edge++) {
      const from = keys[edge], to = keys[(edge + 1) % 3];
      edgeKeys[i * 3 + edge] = (Math.min(from, to) * vertices + Math.max(from, to)) * 2 + (from < to ? 0 : 1);
    }
    a.sub(origin); b.sub(origin); c.sub(origin);
    const signed = a.dot(ab.crossVectors(b, c)) / 6;
    volumes[i] = signed;
    volume += signed;
  }
  edgeKeys.sort();
  let manifold = edgeKeys.length % 2 === 0;
  for (let i = 0; i < edgeKeys.length; i += 2) {
    if (edgeKeys[i] % 2 !== 0 || edgeKeys[i + 1] !== edgeKeys[i] + 1 ||
        (i + 2 < edgeKeys.length && Math.floor(edgeKeys[i + 2] / 2) === Math.floor(edgeKeys[i] / 2))) {
      manifold = false; break;
    }
  }
  const dimensions = max.clone().sub(min);
  const shells = new Map<number, number>();
  volumes.forEach((value, index) => {
    const component = root(welded[indices?.[index * 3] ?? index * 3]);
    shells.set(component, (shells.get(component) ?? 0) + value);
  });
  const signs = new Set([...shells.values()].filter(value => Math.abs(value) > 1e-9).map(Math.sign));
  // Mixed winding can mean cavities or reversed separate solids; require slicer data instead of guessing.
  const closed = signs.size === 1 && !degenerate && manifold;
  const mesh: MeshStats = {
    volumeCm3: Math.abs(volume) / 1000, areaCm2: area / 100,
    dimensions: [dimensions.x, dimensions.y, dimensions.z], triangles, closed,
  };
  return { mesh, min, max };
}

function geometryResult(kind: 'stl' | '3mf', positions: Float32Array, warnings: string[]): Analysis {
  const { mesh } = measure(positions);
  if (!mesh.closed || mesh.volumeCm3 <= 0) {
    mesh.closed = false;
    warnings.push('Malla abierta, degenerada, con caras inconsistentes o sólidos de orientación opuesta: no se estima peso ni tiempo. Repara el modelo o introduce los datos de tu laminador.');
  }
  warnings.push('Estimación geométrica, no laminado: orientación, paredes, capas, soportes y velocidades reales pueden cambiar el resultado.');
  return { kind, mesh, positions, warnings };
}

function stl(buffer: ArrayBuffer): Analysis {
  let binary = false;
  let expected = 0;
  if (buffer.byteLength >= 84) {
    const count = new DataView(buffer).getUint32(80, true);
    binary = 84 + count * 50 === buffer.byteLength;
    if (binary) expected = count;
    if (binary && count > MAX_TRIANGLES) throw new Error('STL demasiado complejo: máximo 300.000 triángulos.');
  }
  if (!binary) {
    const text = new TextDecoder().decode(buffer);
    if (!/^\s*solid\b/i.test(text) || !/\bendsolid\b/i.test(text)) throw new Error('STL inválido o binario truncado.');
    expected = text.match(/\bfacet\s+normal\b/gi)?.length ?? 0;
    if (expected > MAX_TRIANGLES) throw new Error('STL demasiado complejo.');
    if ((text.match(/\bvertex\b/gi)?.length ?? 0) !== expected * 3) throw new Error('STL ASCII con caras incompletas.');
  }
  const geometry = new STLLoader().parse(buffer);
  const positions = new Float32Array(geometry.getAttribute('position').array);
  geometry.dispose();
  if (positions.length !== expected * 9) throw new Error('STL con datos de triángulos inválidos.');
  return geometryResult('stl', positions, ['STL no define unidades: se interpreta en milímetros. Confirma las dimensiones.']);
}

function attributeNumber(element: SaxesTagNS, name: string): number {
  const raw = element.attributes[name]?.value;
  if (raw === undefined || raw.trim() === '') throw new Error(`3MF: falta el atributo ${name}.`);
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`3MF: atributo ${name} inválido.`);
  return value;
}

function transform(raw: string | null): Matrix4 {
  if (!raw) return new Matrix4();
  const n = raw.trim().split(/\s+/).map(Number);
  if (n.length !== 12 || n.some(value => !Number.isFinite(value))) throw new Error('Transformación 3MF inválida.');
  return new Matrix4().set(n[0], n[3], n[6], n[9], n[1], n[4], n[7], n[10], n[2], n[5], n[8], n[11], 0, 0, 0, 1);
}

function threeMf(buffer: ArrayBuffer): Analysis {
  const bytes = new Uint8Array(buffer);
  let expanded = 0;
  const rootArchive = unzipSync(bytes, {
    filter: file => {
      if (/\.(model|rels)$/i.test(file.name)) {
        expanded += file.originalSize;
        if (expanded > MAX_UNCOMPRESSED) throw new Error('3MF: modelos descomprimidos exceden 512 MB.');
      }
      return file.name === '_rels/.rels';
    },
  });
  const parseXml = (data: Uint8Array, parser: SaxesParser<{ xmlns: true }>) => {
    parser.on('doctype', () => { throw new Error('3MF: declaraciones DTD/entidades no permitidas.'); });
    parser.on('error', error => { throw new Error(`XML del 3MF inválido: ${error.message}`); });
    const decoder = new TextDecoder('utf-8', { fatal: true });
    for (let offset = 0; offset < data.length; offset += 65536) {
      parser.write(decoder.decode(data.subarray(offset, offset + 65536), { stream: true }));
    }
    parser.write(decoder.decode()).close();
  };
  const relationship = rootArchive['_rels/.rels'];
  if (!relationship) throw new Error('3MF inválido: falta la relación principal.');
  let path: string | undefined;
  const rootParser = new SaxesParser({ xmlns: true });
  rootParser.on('opentag', tag => {
    if (tag.local === 'Relationship' && tag.attributes.Type?.value.endsWith('/3dmodel')) {
      if (tag.attributes.TargetMode?.value === 'External') throw new Error('3MF: modelo principal debe ser local.');
      path = tag.attributes.Target?.value.replace(/^\//, '');
    }
  });
  parseXml(relationship, rootParser);
  if (!path) throw new Error('3MF: no se encuentra el modelo principal.');
  const units: Record<string, number> = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };
  const production = 'http://schemas.microsoft.com/3dmanufacturing/production/2015/06';
  interface Reference { id: string; path?: string; transform: string | null; printable: boolean }
  interface Mesh { positions: Float64Array; indices: Uint32Array }
  interface ModelObject { mesh?: Mesh; components: Reference[] }
  interface Model { scale: number; objects: Map<string, ModelObject>; build: Reference[] }
  const models = new Map<string, Model>();
  let resourceTriangles = 0;
  const readReference = (tag: SaxesTagNS): Reference => {
    const attribute = Object.values(tag.attributes).find(attr => attr.local === 'path');
    if (attribute && attribute.uri !== production) throw new Error('3MF: referencia con extensión no soportada.');
    const id = tag.attributes.objectid?.value;
    if (!id) throw new Error('3MF: falta la referencia de objeto.');
    return { id, path: attribute?.value, transform: tag.attributes.transform?.value ?? null,
      printable: !['0', 'false'].includes(tag.attributes.printable?.value ?? '') };
  };
  const loadModel = (file: string) => {
    const cached = models.get(file);
    if (cached) return cached;
    const data = unzipSync(bytes, { filter: entry => entry.name === file })[file];
    if (!data) throw new Error(`3MF: falta el modelo interno ${file}.`);
    const loaded: Model = { scale: 1, objects: new Map(), build: [] };
    let current: ModelObject | undefined, positions = new Float64Array(3072), indices = new Uint32Array(3072);
    let positionCount = 0, indexCount = 0, hasVertices = false, hasTriangles = false, hasResources = false;
    const stack: string[] = [];
    const parser = new SaxesParser({ xmlns: true });
    parser.on('opentag', tag => {
      const parent = stack[stack.length - 1];
      stack.push(tag.local);
      if (stack.length > 64) throw new Error('3MF: XML demasiado profundo.');
      if (stack.length === 1) {
        if (tag.local !== 'model') throw new Error('3MF: raíz de modelo inválida.');
        loaded.scale = units[tag.attributes.unit?.value || 'millimeter'];
        if (!loaded.scale) throw new Error('Unidad 3MF no soportada.');
        const required = tag.attributes.requiredextensions?.value.trim().split(/\s+/).filter(Boolean) ?? [];
        if (required.some(prefix => tag.ns[prefix] !== production)) {
          throw new Error(`3MF requiere extensiones no soportadas (${required.join(', ')}). Exporta STL o un 3MF estándar.`);
        }
      } else if (tag.local === 'resources' && parent === 'model') {
        hasResources = true;
      } else if (tag.local === 'object' && parent === 'resources') {
        const id = tag.attributes.id?.value;
        if (!id || loaded.objects.has(id)) throw new Error('3MF: identificador de objeto ausente o duplicado.');
        current = { components: [] };
        loaded.objects.set(id, current);
      } else if (tag.local === 'mesh' && parent === 'object') {
        if (!current || current.mesh) throw new Error('3MF: malla sin objeto o duplicada.');
        positionCount = 0; indexCount = 0; hasVertices = false; hasTriangles = false;
        positions = new Float64Array(3072); indices = new Uint32Array(3072);
      } else if (tag.local === 'vertices' && parent === 'mesh') {
        hasVertices = true;
      } else if (tag.local === 'triangles' && parent === 'mesh') {
        hasTriangles = true;
      } else if (tag.local === 'vertex' && parent === 'vertices') {
        if (positionCount / 3 >= MAX_3MF_TRIANGLES * 3) throw new Error('3MF: demasiados vértices.');
        if (positionCount + 3 > positions.length) {
          const grown = new Float64Array(Math.min(positions.length * 2, MAX_3MF_TRIANGLES * 9));
          grown.set(positions); positions = grown;
        }
        positions[positionCount++] = attributeNumber(tag, 'x');
        positions[positionCount++] = attributeNumber(tag, 'y');
        positions[positionCount++] = attributeNumber(tag, 'z');
      } else if (tag.local === 'triangle' && parent === 'triangles') {
        if (++resourceTriangles > MAX_3MF_TRIANGLES) throw new Error('3MF demasiado complejo: máximo 5.000.000 de triángulos.');
        if (indexCount + 3 > indices.length) {
          const grown = new Uint32Array(Math.min(indices.length * 2, MAX_3MF_TRIANGLES * 3));
          grown.set(indices); indices = grown;
        }
        for (const key of ['v1', 'v2', 'v3']) {
          const value = attributeNumber(tag, key);
          if (!Number.isInteger(value) || value < 0 || value >= positionCount / 3) throw new Error('3MF: índice de vértice inválido.');
          indices[indexCount++] = value;
        }
      } else if (tag.local === 'component' && parent === 'components') {
        if (!current) throw new Error('3MF: componente sin objeto.');
        current.components.push(readReference(tag));
      } else if (tag.local === 'item' && parent === 'build') {
        loaded.build.push(readReference(tag));
      }
    });
    parser.on('closetag', tag => {
      if (tag.local === 'mesh') {
        if (!current || !hasVertices || !hasTriangles || !positionCount || !indexCount) throw new Error('3MF: malla incompleta.');
        current.mesh = { positions: positions.slice(0, positionCount), indices: indices.slice(0, indexCount) };
      }
      if (tag.local === 'object') current = undefined;
      stack.pop();
    });
    parseXml(data, parser);
    if (!hasResources) throw new Error('3MF sin recursos.');
    models.set(file, loaded);
    return loaded;
  };
  const reference = (element: Reference, current: string): string => {
    if (!element.path) return current;
    const target = element.path;
    if (/^[a-z][a-z\d+.-]*:/i.test(target) || target.includes('\\')) throw new Error('3MF: referencia externa no permitida.');
    const segments = (target.startsWith('/') ? target.slice(1) : current.slice(0, current.lastIndexOf('/') + 1) + target).split('/');
    const resolved: string[] = [];
    for (const segment of segments) {
      if (segment === '..') {
        if (!resolved.length) throw new Error('3MF: ruta fuera del archivo.');
        resolved.pop();
      } else if (segment && segment !== '.') resolved.push(segment);
    }
    return resolved.join('/');
  };
  const millimeterTransform = (element: Reference, scale: number) => {
    const matrix = transform(element.transform);
    for (const index of [12, 13, 14]) matrix.elements[index] *= scale;
    return matrix;
  };
  const main = loadModel(path);
  if (!main.build.length) throw new Error('3MF sin elementos de impresión.');
  const meshes: { mesh: Mesh; matrix: Matrix4; scale: number }[] = [];
  let instances = 0, triangleCount = 0;
  const emit = (file: string, id: string | null, matrix: Matrix4, ancestors: Set<string>) => {
    const identity = `${file}#${id}`;
    if (!id || ancestors.has(identity) || ancestors.size > 32) throw new Error('3MF: referencia circular o profundidad excesiva.');
    if (++instances > 10000) throw new Error('3MF: demasiadas instancias.');
    const context = loadModel(file);
    const object = context.objects.get(id);
    if (!object) throw new Error('3MF: referencia a objeto inexistente.');
    if (object.mesh) {
      triangleCount += object.mesh.indices.length / 3;
      if (triangleCount > MAX_3MF_TRIANGLES) throw new Error('3MF demasiado complejo: máximo 5.000.000 de triángulos instanciados.');
      meshes.push({ mesh: object.mesh, matrix, scale: context.scale });
    } else {
      if (!object.components.length) throw new Error('3MF: objeto sin malla ni componentes.');
      for (const component of object.components) {
        emit(reference(component, file), component.id,
          matrix.clone().multiply(millimeterTransform(component, context.scale)), new Set([...ancestors, identity]));
      }
    }
  };
  for (const item of main.build) {
    if (item.printable) emit(reference(item, path), item.id, millimeterTransform(item, main.scale), new Set());
  }
  if (!triangleCount) throw new Error('3MF sin triángulos imprimibles.');
  const stride = Math.ceil(triangleCount / MAX_TRIANGLES);
  const preview = new Float32Array(Math.ceil(triangleCount / stride) * 9);
  const minimum = new Vector3(Infinity, Infinity, Infinity), maximum = new Vector3(-Infinity, -Infinity, -Infinity);
  const point = new Vector3();
  let previewOffset = 0, triangleOffset = 0, volumeCm3 = 0, areaCm2 = 0, closed = true;
  for (const instance of meshes) {
    const transformed = new Float64Array(instance.mesh.positions.length);
    for (let i = 0; i < transformed.length; i += 3) {
      point.fromArray(instance.mesh.positions, i).multiplyScalar(instance.scale).applyMatrix4(instance.matrix);
      transformed[i] = point.x; transformed[i + 1] = point.y; transformed[i + 2] = point.z;
    }
    const result = measure(transformed, instance.mesh.indices);
    minimum.min(result.min); maximum.max(result.max);
    volumeCm3 += result.mesh.volumeCm3; areaCm2 += result.mesh.areaCm2; closed &&= result.mesh.closed;
    const mirrored = instance.matrix.determinant() < 0;
    for (let triangle = 0; triangle < instance.mesh.indices.length / 3; triangle++) {
      if ((triangleOffset + triangle) % stride !== 0) continue;
      for (const vertex of mirrored ? [2, 1, 0] : [0, 1, 2]) {
        const index = instance.mesh.indices[triangle * 3 + vertex] * 3;
        preview[previewOffset++] = transformed[index];
        preview[previewOffset++] = transformed[index + 1];
        preview[previewOffset++] = transformed[index + 2];
      }
    }
    triangleOffset += instance.mesh.indices.length / 3;
  }
  const dimensions = maximum.sub(minimum);
  const warnings = [
    'Se analiza el conjunto de objetos imprimibles del build como una pieza/cama. Cantidad repite el conjunto completo.',
    'La configuración del laminador incluida en 3MF no se ejecuta. Usa G-code para una cotización basada en laminado.',
    'Estimación geométrica, no laminado: no se descuentan solapes entre objetos ni se calculan soportes reales.',
  ];
  if (!closed || volumeCm3 <= 0) {
    closed = false;
    warnings.push('Una o más mallas son abiertas, degeneradas o inconsistentes: introduce peso y tiempo del laminador para cotizar.');
  }
  if (stride > 1) warnings.push(`Vista 3D simplificada a ${preview.length / 9} triángulos; el análisis usa los ${triangleCount} triángulos originales.`);
  return { kind: '3mf', positions: preview, mesh: {
    volumeCm3, areaCm2, dimensions: [dimensions.x, dimensions.y, dimensions.z], triangles: triangleCount, closed,
  }, warnings };
}

export function duration(text: string): number | undefined {
  let total = 0;
  for (const match of text.matchAll(/([\d.]+)\s*(d|h|m|s)\b/gi)) {
    total += Number(match[1]) * ({ d: 86400, h: 3600, m: 60, s: 1 }[match[2].toLowerCase()] ?? 0);
  }
  return total > 0 ? total : undefined;
}

function metadataNumbers(text: string): number | undefined {
  const values = text.trim().split(',').map(value => Number(value.trim()));
  return values.length && values.every(value => Number.isFinite(value) && value >= 0)
    ? values.reduce((sum, value) => sum + value, 0) : undefined;
}

export function gcode(text: string): Analysis {
  if (text.includes('\0')) throw new Error('G-code binario no soportado. Exporta G-code de texto (.gcode).');
  let seconds: number | undefined, grams: number | undefined, filamentMm: number | undefined;
  let estimatedSeconds = 0, feed = 0, absolute = true, extruderAbsolute = true, unit = 1, tool = 0;
  let unsupported = false, recognized = false, moveCount = 0;
  let plane: ArcPlane = 'G17', absoluteCenter = false, extrusionMoves = 0, travelMoves = 0, omittedArcs = 0;
  let hasArcs = false, unknownPosition = false;
  const preview = createToolpath();
  const xyz = [0, 0, 0];
  const offsets = [0, 0, 0];
  const extruders = new Map<number, { position: number; net: number; used: number }>();
  for (const raw of text.split(/\r?\n/)) {
    const time = raw.match(/;\s*TIME\s*:\s*([\d.]+)/i);
    const readable = raw.match(/;\s*(?:estimated printing time(?:\s*\(normal mode\))?|model printing time|total estimated time)\s*[:=]\s*(.+)/i);
    if (time) seconds = Number(time[1]) > 0 ? Number(time[1]) : seconds;
    if (readable) seconds = duration(readable[1]) ?? seconds;
    const weight = raw.match(/;\s*(?:filament used\s*\[g\]|total filament used\s*\[g\]|filament weight(?:\s*\[g\])?)\s*[:=]\s*([\d.,\s]+)/i);
    const length = raw.match(/;\s*(?:filament used\s*\[mm\]|filament length\s*\[mm\])\s*[:=]\s*([\d.,\s]+)/i);
    const curaLength = raw.match(/;\s*Filament used\s*:\s*([\d.]+)\s*m\b/i);
    if (weight) grams = metadataNumbers(weight[1]) ?? grams;
    if (length) filamentMm = metadataNumbers(length[1]) ?? filamentMm;
    if (curaLength) filamentMm = Number(curaLength[1]) * 1000;
    const line = raw.split(';')[0].replace(/\([^)]*\)/g, '').replace(/^\s*N\d+\s*/i, '').trim().toUpperCase();
    const commandMatch = line.match(/^([GMT])(\d+(?:\.\d+)?)/);
    if (!commandMatch) continue;
    if (commandMatch[1] === 'G' && commandMatch[2] === '90.1') { absoluteCenter = true; continue; }
    if (commandMatch[1] === 'G' && commandMatch[2] === '91.1') { absoluteCenter = false; continue; }
    if (commandMatch[2].includes('.')) { unsupported = true; unknownPosition = true; continue; }
    const command = commandMatch[1] + Number(commandMatch[2]);
    recognized = true;
    const values = new Map([...line.matchAll(/([XYZEFSPIJKR])\s*([-+]?(?:\d+\.?\d*|\.\d+))/g)]
      .map(match => [match[1], Number(match[2])]));
    if ([...values.values()].some(value => !Number.isFinite(value))) throw new Error('G-code con parámetros numéricos inválidos.');
    if (command === 'G90') absolute = true;
    if (command === 'G91') absolute = false;
    if (command === 'M82') extruderAbsolute = true;
    if (command === 'M83') extruderAbsolute = false;
    if (command === 'G20') unit = 25.4;
    if (command === 'G21') unit = 1;
    if (command === 'G17' || command === 'G18' || command === 'G19') plane = command;
    if (command === 'G28' || command === 'G53' || command === 'G5') unknownPosition = true;
    if (command === 'G53' || command === 'G5') unsupported = true;
    if (command.startsWith('T')) tool = Number(command.slice(1));
    const extruder = extruders.get(tool) ?? { position: 0, net: 0, used: 0 };
    extruders.set(tool, extruder);
    if (command === 'G92') {
      for (const [index, key] of ['X', 'Y', 'Z'].entries()) if (values.has(key)) {
        offsets[index] += xyz[index] - values.get(key)! * unit;
        xyz[index] = values.get(key)! * unit;
      }
      if (values.has('E')) extruder.position = values.get('E')! * unit;
    }
    if (['G2', 'G3', 'G10', 'G11', 'M200', 'M220', 'M221'].includes(command)) unsupported = true;
    if (command === 'G0' || command === 'G1' || command === 'G2' || command === 'G3') {
      moveCount++;
      if (values.has('F')) feed = values.get('F')! * unit;
      const next = xyz.map((value, index) => {
        const target = values.get(['X', 'Y', 'Z'][index]);
        return target === undefined ? value : target * unit + (absolute ? 0 : value);
      });
      let extrusion = 0;
      if (values.has('E')) {
        const target = values.get('E')! * unit + (extruderAbsolute ? 0 : extruder.position);
        extrusion = target - extruder.position;
        extruder.net += extrusion;
        extruder.used = Math.max(extruder.used, extruder.net);
        extruder.position = target;
      }
      const spatialDistance = Math.hypot(...next.map((value, index) => value - xyz[index]));
      const distance = spatialDistance || Math.abs(extrusion);
      if (spatialDistance > 0 || command === 'G2' || command === 'G3') {
        if (extrusion > 0) extrusionMoves++;
        else travelMoves++;
      }
      if (command === 'G2' || command === 'G3') {
        hasArcs = true;
        const arcValues = new Map([...values].map(([key, value]) =>
          [key, ['I', 'J', 'K', 'R'].includes(key) ? value * unit : value]));
        const arc = arcPoints(xyz, next, arcValues, command === 'G2', plane, absoluteCenter);
        if (arc.points) {
          let previous = xyz.map((value, index) => value + offsets[index]);
          for (const point of arc.points) {
            const target = point.map((value, index) => value + offsets[index]);
            preview.add(previous, target, extrusion > 0);
            previous = target;
          }
        } else omittedArcs++;
      } else {
        preview.add(xyz.map((value, index) => value + offsets[index]),
          next.map((value, index) => value + offsets[index]), extrusion > 0);
      }
      if (feed > 0) estimatedSeconds += distance / feed * 60;
      else if (distance > 0) unsupported = true;
      xyz.splice(0, 3, ...next);
    }
    if (command === 'G4') estimatedSeconds += (values.get('P') ?? 0) / 1000 + (values.get('S') ?? 0);
  }
  if (!recognized || !moveCount) throw new Error('No se encontraron movimientos de impresión en el G-code.');
  const warnings: string[] = [];
  const toolpath = preview.finish(extrusionMoves, travelMoves);
  warnings.push('Vista de trayectorias, no de un sólido: verde = movimiento con extrusión positiva; azul = desplazamiento sin extrusión. Las capas se deducen de alturas Z de extrusión, no de comentarios del laminador.');
  if (hasArcs) warnings.push('Arcos G2/G3 aproximados mediante segmentos (hasta 4.096 por arco), con centros I/J/K o radio R y planos G17/G18/G19.');
  if (omittedArcs) warnings.push(`Vista parcial: se omitieron ${omittedArcs} arcos con parámetros inválidos o no soportados.`);
  if (unknownPosition) warnings.push('La vista no simula homing, offsets del firmware ni comandos especiales de posicionamiento. Usa las coordenadas del archivo y origen inicial 0,0,0.');
  if (toolpath.sampled) warnings.push('Vista muestreada a un máximo de 200.000 segmentos por tipo; las dimensiones, distancias y conteos usan todos los movimientos interpretados.');
  if (toolpath.layerLimit) warnings.push('Más de 10.000 alturas de extrusión: selector de capas limitado. Puede tratarse de impresión no planar o en espiral.');
  const used = [...extruders.values()].reduce((sum, extruder) => sum + Math.max(0, extruder.used), 0);
  if (unsupported) warnings.push('Hay comandos que el estimador no modela (arcos, flujo, retracción firmware o avance ausente). Sin metadatos, introduce peso y tiempo del laminador.');
  if (grams === undefined && filamentMm === undefined && !unsupported && used > 0) {
    filamentMm = used;
    warnings.push('Consumo deducido de extrusión neta E: incluye purgas. Diámetro y densidad deben coincidir con tu filamento.');
  }
  if (grams === undefined && filamentMm !== undefined) warnings.push('Peso calculado a partir de longitud: confirma diámetro y densidad. En multicolor se usa una densidad común.');
  if (seconds === undefined && !unsupported && estimatedSeconds > 0) {
    seconds = estimatedSeconds;
    warnings.push('Tiempo cinemático aproximado: no incluye aceleraciones, calentamiento ni límites del firmware. Reemplázalo por el tiempo del laminador.');
  }
  if (grams === undefined && filamentMm === undefined) warnings.push('Sin consumo confiable: introduce manualmente el peso total del laminador.');
  if (seconds === undefined) warnings.push('Sin duración confiable: introduce manualmente las horas del laminador.');
  warnings.push('Los metadatos del laminador son estimaciones, no mediciones. Verifica purgas y soportes; revisa resultados contra impresiones reales.');
  return { kind: 'gcode', grams, filamentMm, seconds, toolpath, warnings };
}

export function parseFile(name: string, buffer: ArrayBuffer): Analysis {
  validateFileSize(buffer.byteLength, name);
  const extension = name.split('.').pop()?.toLowerCase();
  if (extension === 'stl') return stl(buffer);
  if (extension === '3mf') return threeMf(buffer);
  if (extension === 'gcode') return gcode(new TextDecoder('utf-8', { fatal: true }).decode(buffer));
  throw new Error('Formato no soportado. Selecciona STL, 3MF o G-code de texto.');
}
