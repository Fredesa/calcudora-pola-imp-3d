import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { BoxGeometry } from 'three';
import { duration, gcode, MAX_UNCOMPRESSED, parseFile } from './parsers';
import { MAX_GCODE_FILE_SIZE, MAX_MESH_FILE_SIZE, validateFileSize, validateGcodeFileSize, validateMeshFileSize } from './types';

function buffer(bytes: Uint8Array): ArrayBuffer {
  return new Uint8Array(bytes).buffer;
}
function cubePositions() {
  const geometry = new BoxGeometry(20, 20, 20).toNonIndexed();
  const positions = new Float32Array(geometry.getAttribute('position').array);
  geometry.dispose();
  return positions;
}
function cubeStl(binary = false): ArrayBuffer {
  const points = cubePositions();
  if (binary) {
    const result = new ArrayBuffer(84 + points.length / 9 * 50);
    const data = new DataView(result); data.setUint32(80, points.length / 9, true);
    for (let triangle = 0; triangle < points.length / 9; triangle++) {
      for (let coordinate = 0; coordinate < 9; coordinate++) data.setFloat32(84 + triangle * 50 + 12 + coordinate * 4, points[triangle * 9 + coordinate], true);
    }
    return result;
  }
  let text = 'solid cube\n';
  for (let i = 0; i < points.length; i += 9) {
    text += 'facet normal 0 0 0\nouter loop\n';
    for (let vertex = 0; vertex < 3; vertex++) text += `vertex ${Array.from(points.slice(i + vertex * 3, i + vertex * 3 + 3)).join(' ')}\n`;
    text += 'endloop\nendfacet\n';
  }
  return buffer(strToU8(text + 'endsolid cube'));
}
function modelXml(build = '<item objectid="1"/>', unit = 'millimeter', extra = '') {
  const positions = cubePositions();
  let vertices = '', triangles = '';
  for (let i = 0; i < positions.length; i += 3) vertices += `<vertex x="${positions[i]}" y="${positions[i + 1]}" z="${positions[i + 2]}"/>`;
  for (let i = 0; i < positions.length / 3; i += 3) triangles += `<triangle v1="${i}" v2="${i + 1}" v3="${i + 2}"/>`;
  return `<model xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" unit="${unit}"><resources><object id="1"><mesh><vertices>${vertices}</vertices><triangles>${triangles}</triangles></mesh></object>${extra}</resources><build>${build}</build></model>`;
}
function threeMf(xml: string): ArrayBuffer {
  return buffer(zipSync({
    '_rels/.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" Target="/3D/3dmodel.model"/></Relationships>'),
    '3D/3dmodel.model': strToU8(xml),
  }));
}

describe('STL', () => {
  it.each([true, false])('analiza cubo de 20 mm, binario=%s', binary => {
    const result = parseFile('cubo.STL', cubeStl(binary));
    expect(result.mesh?.volumeCm3).toBeCloseTo(8);
    expect(result.mesh?.areaCm2).toBeCloseTo(24);
    expect(result.mesh?.dimensions).toEqual([20, 20, 20]);
    expect(result.mesh?.closed).toBe(true);
    expect(result.mesh?.triangles).toBe(12);
  });
  it('detecta malla abierta', () => {
    const result = parseFile('abierto.stl', buffer(strToU8('solid x\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid x')));
    expect(result.mesh?.closed).toBe(false);
    expect(result.warnings.join(' ')).toContain('no se estima');
  });
  it('rechaza STL truncado y ASCII incompleto', () => {
    expect(() => parseFile('x.stl', cubeStl(true).slice(0, 100))).toThrow();
    expect(() => parseFile('x.stl', buffer(strToU8('solid x\nfacet normal 0 0 1\nvertex 0 0 0\nendsolid x')))).toThrow();
  });
});

describe('3MF', () => {
  it('respeta volumen y unidades', () => {
    expect(parseFile('cubo.3mf', threeMf(modelXml())).mesh?.volumeCm3).toBeCloseTo(8);
    expect(parseFile('cubo.3mf', threeMf(modelXml(undefined, 'centimeter'))).mesh?.volumeCm3).toBeCloseTo(8000);
  });
  it('instancia todos los elementos del build con transformaciones', () => {
    const result = parseFile('dos.3mf', threeMf(modelXml('<item objectid="1"/><item objectid="1" transform="1 0 0 0 1 0 0 0 1 30 0 0"/>')));
    expect(result.mesh?.volumeCm3).toBeCloseTo(16);
    expect(result.mesh?.dimensions).toEqual([50, 20, 20]);
    expect(result.mesh?.closed).toBe(true);
  });
  it('respeta transformaciones de componentes y espejos', () => {
    const result = parseFile('mirror.3mf', threeMf(modelXml('<item objectid="2"/>', 'millimeter',
      '<object id="2"><components><component objectid="1" transform="-1 0 0 0 1 0 0 0 1 50 0 0"/></components></object>')));
    expect(result.mesh?.closed).toBe(true);
    expect(result.mesh?.volumeCm3).toBeCloseTo(8);
  });
  it('soporta modelos internos Production como los de Bambu/Orca', () => {
    const base = zipSync({
      '_rels/.rels': strToU8('<Relationships><Relationship Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" Target="/3D/main.model"/></Relationships>'),
      '3D/main.model': strToU8('<model xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p" unit="millimeter"><resources><object id="2"><components><component objectid="1" p:path="/3D/Objects/cube.model" transform="1 0 0 0 1 0 0 0 1 40 0 0"/></components></object></resources><build><item objectid="2"/></build></model>'),
      '3D/Objects/cube.model': strToU8(modelXml(undefined, 'centimeter')),
    });
    const result = parseFile('bambu.3mf', buffer(base));
    expect(result.mesh?.volumeCm3).toBeCloseTo(8000);
    expect(result.mesh?.dimensions).toEqual([200, 200, 200]);
    expect(result.mesh?.closed).toBe(true);
  });
  it('rechaza referencias circulares, externas y XML peligroso', () => {
    expect(() => parseFile('x.3mf', threeMf(modelXml('<item objectid="2"/>', 'millimeter',
      '<object id="2"><components><component objectid="2"/></components></object>')))).toThrow(/circular/);
    expect(() => parseFile('x.3mf', threeMf(modelXml('<item objectid="1" p:path="/other.model"/>')))).toThrow();
    expect(() => parseFile('x.3mf', threeMf('<!DOCTYPE model [<!ENTITY x SYSTEM "file:///etc/passwd">]>' + modelXml()))).toThrow(/DTD/);
  });
  it('rechaza unidades, índices y extensiones no soportadas', () => {
    expect(() => parseFile('x.3mf', threeMf(modelXml(undefined, 'banana')))).toThrow(/Unidad/);
    expect(() => parseFile('x.3mf', threeMf(modelXml().replace('v1="0"', 'v1="9999"')))).toThrow(/índice/);
    expect(() => parseFile('x.3mf', threeMf(modelXml().replace('<model ', '<model requiredextensions="p" ')))).toThrow(/extensiones/);
  });
  it('rechaza XML mal formado y referencias a rutas fuera del ZIP', () => {
    expect(() => parseFile('x.3mf', threeMf(modelXml().replace('</model>', '</invalid>')))).toThrow(/XML/);
    const external = modelXml('<item objectid="1" p:path="https://example.com/model.model"/>')
      .replace('<model ', '<model xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" ');
    expect(() => parseFile('x.3mf', threeMf(external))).toThrow(/externa/);
    expect(() => parseFile('x.3mf', threeMf(external.replace('https://example.com/model.model', '../../outside.model')))).toThrow(/fuera/);
  });
  it('analiza más de 300.000 triángulos sin usar la vista simplificada para los cálculos', () => {
    const xml = modelXml();
    const faces = xml.match(/<triangles>(.*?)<\/triangles>/)![1];
    const repetitions = 25001;
    const large = xml.replace(faces, faces.repeat(repetitions));
    const result = parseFile('grande.3mf', threeMf(large));
    expect(result.mesh?.triangles).toBe(12 * repetitions);
    expect(result.positions!.length / 9).toBeLessThanOrEqual(300000);
    expect(result.mesh?.volumeCm3).toBeCloseTo(8 * repetitions);
    expect(result.mesh?.closed).toBe(false);
    expect(result.warnings.join(' ')).toContain('originales');
  });
  it('mantiene el límite de cinco millones de triángulos instanciados', () => {
    const xml = modelXml('<item objectid="1"/>'.repeat(5000));
    const faces = xml.match(/<triangles>(.*?)<\/triangles>/)![1];
    expect(() => parseFile('excesivo.3mf', threeMf(xml.replace(faces, faces.repeat(84))))).toThrow(/5.000.000/);
  });
});

describe('G-code', () => {
  it('lee metadatos de Cura', () => {
    const result = gcode(';TIME:7200\n;Filament used: 2.5m\nG1 X10 E1 F600');
    expect(result.seconds).toBe(7200);
    expect(result.filamentMm).toBe(2500);
  });
  it('lee Prusa/Orca/Bambu y suma filamentos', () => {
    const result = gcode('; estimated printing time (normal mode) = 1h 30m 10s\n; filament used [g] = 12.5, 2.5\nG1 X10 E1 F600');
    expect(result.seconds).toBe(5410);
    expect(result.grams).toBe(15);
    expect(gcode('; model printing time: 2h 3m\n; total filament used [g] = 20\nG1 X10 F600').seconds).toBe(7380);
  });
  it('deduce movimiento, G92 y retracción sin contar recuperación doble', () => {
    const result = gcode('G90\nM82\nG1 X60 E10 F60\nG1 E8 F120\nG1 E10\nG92 E0\nG1 X120 E5 F60');
    expect(result.filamentMm).toBe(15);
    expect(result.seconds).toBeCloseTo(122);
    expect(result.warnings.join(' ')).toContain('calentamiento');
    expect(gcode('M82\nG1 X10 E10 F600\nG1 E8').filamentMm).toBe(10);
  });
  it('soporta extrusión relativa, herramientas y unidades', () => {
    const result = gcode('G21\nG91\nM83\nG1 X10 E5 F600\nT1\nG1 X10 E3\nT0\nG1 X10 E2');
    expect(result.filamentMm).toBe(10);
    expect(result.seconds).toBeCloseTo(3);
    expect(gcode('G20\nM83\nG1 X1 E1 F60').filamentMm).toBeCloseTo(25.4);
  });
  it('no inventa datos cuando hay comandos no modelados', () => {
    const result = gcode('M200 D1.75\nG1 X10 E5 F600\nG2 X20 Y10 I5 J0 E10');
    expect(result.seconds).toBeUndefined();
    expect(result.filamentMm).toBeUndefined();
    const withMetadata = gcode(';TIME:60\n;filament used [g] = 5\nG1 X10 F600\nG2 X20 Y10 I5 J0');
    expect(withMetadata.seconds).toBe(60);
    expect(withMetadata.grams).toBe(5);
  });
  it('acepta G-code sin espacios y rechaza texto ajeno/binario', () => {
    expect(gcode('G1X60E10F60').filamentMm).toBe(10);
    expect(gcode('G01X60E10F60').filamentMm).toBe(10);
    expect(() => gcode('esto no es una impresión')).toThrow();
    expect(() => gcode('\0G1 X10')).toThrow(/binario/);
  });
  it('convierte duraciones con días', () => {
    expect(duration('1d 2h 3m 4s')).toBe(93784);
    expect(duration('desconocido')).toBeUndefined();
  });
});

describe('límites de importación', () => {
  it('rechaza formatos incorrectos, archivos vacíos o excesivos', () => {
    expect(() => parseFile('x.obj', buffer(strToU8('x')))).toThrow(/Formato/);
    expect(() => parseFile('x.stl', new ArrayBuffer(0))).toThrow();
    expect(() => parseFile('x.stl', new ArrayBuffer(MAX_MESH_FILE_SIZE + 1))).toThrow(/500 MB/);
    expect(() => parseFile('x.gcode', new ArrayBuffer(MAX_GCODE_FILE_SIZE + 1))).toThrow(/500 MB/);
  });
  it('permite límites de malla y G-code', () => {
    expect(() => validateMeshFileSize(1)).not.toThrow();
    expect(() => validateMeshFileSize(MAX_MESH_FILE_SIZE)).not.toThrow();
    expect(() => validateMeshFileSize(MAX_MESH_FILE_SIZE + 1)).toThrow(/500 MB/);
    expect(() => validateGcodeFileSize(MAX_GCODE_FILE_SIZE)).not.toThrow();
    expect(() => validateGcodeFileSize(MAX_GCODE_FILE_SIZE + 1)).toThrow(/500 MB/);
    expect(() => validateFileSize(MAX_MESH_FILE_SIZE, 'x.stl')).not.toThrow();
    expect(() => validateFileSize(MAX_MESH_FILE_SIZE + 1, 'x.stl')).toThrow(/500 MB/);
    expect(() => validateFileSize(MAX_GCODE_FILE_SIZE, 'x.gcode')).not.toThrow();
    expect(() => validateFileSize(0)).toThrow();
    expect(() => validateFileSize(NaN)).toThrow();
  });
  it('rechaza 3MF que excede el límite descomprimido', () => {
    const zipped = new Uint8Array(threeMf(modelXml()));
    const view = new DataView(zipped.buffer);
    for (let i = 0; i < zipped.length - 46; i++) {
      if (view.getUint32(i, true) === 0x02014b50) { view.setUint32(i + 24, MAX_UNCOMPRESSED + 1, true); break; }
    }
    expect(() => parseFile('bomba.3mf', zipped.buffer)).toThrow(/512 MB/);
  });
  it('permite modelos de más de 100 MB anunciados y no infla modelos no referenciados', () => {
    const zipped = new Uint8Array(zipSync({
      '_rels/.rels': strToU8('<Relationships><Relationship Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" Target="/3D/main.model"/></Relationships>'),
      '3D/main.model': strToU8(modelXml()),
      '3D/unused.model': strToU8(modelXml()),
      'Metadata/preview.png': new Uint8Array([1]),
    }));
    const view = new DataView(zipped.buffer);
    for (let i = 0; i < zipped.length - 46; i++) {
      if (view.getUint32(i, true) !== 0x02014b50) continue;
      const length = view.getUint16(i + 28, true);
      const name = new TextDecoder().decode(zipped.subarray(i + 46, i + 46 + length));
      if (name === '3D/unused.model') view.setUint32(i + 24, 300 * 1024 * 1024, true);
      if (name === 'Metadata/preview.png') view.setUint32(i + 24, 1024 * 1024 * 1024, true);
    }
    expect(MAX_UNCOMPRESSED).toBe(536870912);
    expect(parseFile('grande.3mf', zipped.buffer).mesh?.volumeCm3).toBeCloseTo(8);
  });
});
