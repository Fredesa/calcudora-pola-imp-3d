import { parseFile } from './parsers';

self.onmessage = (event: MessageEvent<{ name: string; buffer: ArrayBuffer }>) => {
  try {
    const analysis = parseFile(event.data.name, event.data.buffer);
    const transfers: Transferable[] = analysis.positions ? [analysis.positions.buffer as ArrayBuffer] : [];
    if (analysis.toolpath) transfers.push(analysis.toolpath.extrusion.buffer as ArrayBuffer, analysis.toolpath.travel.buffer as ArrayBuffer);
    self.postMessage({ ok: true, analysis }, { transfer: transfers });
  } catch (error) {
    self.postMessage({ ok: false, error: error instanceof Error ? error.message : 'No fue posible analizar el archivo.' });
  }
};
