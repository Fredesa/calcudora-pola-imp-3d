import { useEffect, useRef, useState } from 'react';
import { estimate, money, quote } from './calculator';
import { Hero } from './components/Hero';
import { StepCosts } from './components/StepCosts';
import { StepPdf } from './components/StepPdf';
import { StepPiece } from './components/StepPiece';
import { StepPricing } from './components/StepPricing';
import { StepShell } from './components/StepShell';
import { downloadQuotePdf } from './pdfDownload';
import {
  emptyManualJob,
  restoreWorkspaceFromLocal,
  saveWorkspaceSnapshot,
} from './session';
import {
  STORAGE_KEY,
  fromDraft,
  loadSettings,
  printer,
  type Draft,
} from './settings';
import {
  MAX_GCODE_FILE_SIZE,
  MAX_MESH_FILE_SIZE,
  validateFileSize,
  type Analysis,
  type PrintJob,
  type Settings,
} from './types';
import logoAsset from './assets/amapola.jpeg';

const message = (error: unknown) => (error instanceof Error ? error.message : 'Ocurrió un error inesperado.');
type Result = { job: PrintJob; data?: ReturnType<typeof quote>; error?: string };

export function App() {
  const [initial] = useState(loadSettings);
  const [draft, setDraft] = useState(initial.draft);
  const [notice, setNotice] = useState(initial.warning);
  const [sessionReady, setSessionReady] = useState(false);
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const logoRef = useRef<Uint8Array | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const activeWorker = useRef<Worker | null>(null);
  const uploadLock = useRef(false);
  const initialManual = useRef('');
  const manualEdited = useRef(false);

  useEffect(() => () => activeWorker.current?.terminate(), []);

  useEffect(() => {
    const restored = restoreWorkspaceFromLocal();
    if (restored?.jobs.length) {
      setJobs(restored.jobs);
      setSelected(restored.selectedId);
      if (restored.draft) setDraft(restored.draft);
      setNotice(previous => previous || 'Sesión restaurada desde este navegador.');
      initialManual.current = restored.jobs.find(job => job.analysis.kind === 'manual')?.id ?? '';
    } else {
      const manual = emptyManualJob();
      initialManual.current = manual.id;
      setJobs([manual]);
      setSelected(manual.id);
    }
    setSessionReady(true);
  }, []);

  useEffect(() => {
    if (!sessionReady || !selected || !jobs.length) return;
    let snapshotSettings: Settings | undefined;
    try {
      snapshotSettings = fromDraft(draft);
    } catch {
      /* perfil incompleto */
    }
    saveWorkspaceSnapshot({ jobs, selectedId: selected, settings: snapshotSettings });
  }, [jobs, selected, draft, sessionReady]);

  let settings: Settings | undefined;
  let settingsError = '';
  try {
    settings = fromDraft(draft);
  } catch (error) {
    settingsError = message(error);
  }

  const results: Result[] = jobs.map(job => {
    try {
      return { job, data: settings ? quote(job, settings) : undefined, error: settingsError || undefined };
    } catch (error) {
      return { job, error: message(error) };
    }
  });
  const current = results.find(result => result.job.id === selected) ?? results[0];
  const job = current?.job;
  const estimated = job && settings ? estimate(job.analysis, settings) : undefined;
  const allValid = results.length > 0 && results.every(result => result.data);
  const totals = allValid
    ? results.reduce(
        (total, result) => ({
          original: total.original + result.data!.total,
          rounded: total.rounded + result.data!.roundedTotal,
          cost: total.cost + result.data!.cost * result.job.quantity,
        }),
        { original: 0, rounded: 0, cost: 0 },
      )
    : undefined;

  function updateJob(patch: Partial<PrintJob>) {
    if (selected === initialManual.current) manualEdited.current = true;
    setJobs(previous => previous.map(item => (item.id === selected ? { ...item, ...patch } : item)));
  }

  function analyze(name: string, buffer: ArrayBuffer): Promise<Analysis> {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./analyzer.worker.ts', import.meta.url), { type: 'module' });
      activeWorker.current = worker;
      const cleanup = () => {
        clearTimeout(timeout);
        worker.terminate();
        activeWorker.current = null;
      };
      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error('El análisis excedió 120 segundos. Simplifica la malla o usa G-code.'));
      }, 120_000);
      worker.onmessage = (event: MessageEvent<{ ok: boolean; analysis: Analysis; error: string }>) => {
        cleanup();
        if (event.data.ok) resolve(event.data.analysis);
        else reject(new Error(event.data.error));
      };
      worker.onerror = event => {
        cleanup();
        reject(new Error(event.message || 'Error del analizador local.'));
      };
      worker.postMessage({ name, buffer }, [buffer]);
    });
  }

  async function upload(files: FileList | File[]) {
    if (uploadLock.current) return;
    const batch = Array.from(files);
    if (batch.length + jobs.filter(item => item.analysis.kind !== 'manual').length > 10) {
      setUploadErrors(['Máximo 10 archivos por cotización. Elimina alguno antes de añadir más.']);
      return;
    }
    uploadLock.current = true;
    setBusy(true);
    setUploadErrors([]);
    const errors: string[] = [];
    try {
      for (const file of batch) {
        try {
          validateFileSize(file.size, file.name);
          if (!/\.(stl|3mf|gcode)$/i.test(file.name)) {
            throw new Error('Solo se admiten STL, 3MF y G-code de texto.');
          }
          const buffer = await file.arrayBuffer();
          const isGcode = /\.gcode$/i.test(file.name);
          const analysis = await analyze(file.name, buffer.slice(0));
          const item: PrintJob = {
            id: crypto.randomUUID(),
            name: file.name,
            analysis,
            quantity: 1,
            gramsOverride: '',
            hoursOverride: '',
            sourceFile: isGcode
              ? { originalName: file.name, storageName: file.name, data: buffer.slice(0) }
              : undefined,
          };
          setJobs(previous => [
            ...previous.filter(existing => existing.id !== initialManual.current || manualEdited.current),
            item,
          ]);
          setSelected(item.id);
        } catch (error) {
          errors.push(`${file.name}: ${message(error)}`);
        }
      }
    } finally {
      setUploadErrors(errors);
      uploadLock.current = false;
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  function saveSettings() {
    try {
      const parsed = fromDraft(draft);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
      setNotice('Perfil guardado en este navegador.');
    } catch (error) {
      setNotice(`No se pudo guardar el perfil: ${message(error)}`);
    }
  }

  function buildQuoteReport() {
    if (!allValid || !settings) return undefined;
    return {
      application: 'Calculadora AMAPOLA · Web',
      version: 1,
      date: new Date().toISOString(),
      currency: 'COP',
      rounding: 'Precio unitario redondeado hacia arriba al múltiplo de 1.000 COP; el lote suma unidades redondeadas.',
      printer,
      settings,
      totals,
      items: results.map(result => {
        const { positions: _positions, toolpath, ...analysis } = result.job.analysis;
        const pathSummary = toolpath
          ? { ...toolpath, extrusion: undefined, travel: undefined }
          : undefined;
        const { sourceFile: _sourceFile, ...jobRest } = result.job;
        return { ...jobRest, analysis: { ...analysis, toolpath: pathSummary }, quote: result.data };
      }),
    };
  }

  function exportQuote() {
    const report = buildQuoteReport();
    if (!report) {
      setNotice('Completa los datos de todas las piezas antes de exportar.');
      return;
    }
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `cotizacion-amapola-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function logoBytes() {
    if (logoRef.current) return logoRef.current;
    const response = await fetch(logoAsset);
    logoRef.current = new Uint8Array(await response.arrayBuffer());
    return logoRef.current;
  }

  async function exportPdf() {
    if (!allValid || !settings) {
      setNotice('Completa los datos de todas las piezas antes de generar el PDF.');
      return;
    }
    setPdfBusy(true);
    try {
      await downloadQuotePdf(jobs, settings, await logoBytes());
    } catch (error) {
      setNotice(`No se pudo crear el PDF: ${message(error)}`);
    } finally {
      setPdfBusy(false);
    }
  }

  function addManual() {
    const manual = emptyManualJob();
    manualEdited.current = true;
    setJobs(previous => [...previous.filter(item => item.id !== initialManual.current || manualEdited.current), manual]);
    setSelected(manual.id);
  }

  function removeJob() {
    setJobs(previous => {
      const next = previous.filter(item => item.id !== selected);
      if (!next.length) {
        const manual = emptyManualJob();
        initialManual.current = manual.id;
        setSelected(manual.id);
        return [manual];
      }
      if (!next.some(item => item.id === selected)) setSelected(next[0].id);
      return next;
    });
  }

  if (!sessionReady) {
    return (
      <div className="app">
        <main className="main-shell session-loading">
          <p>Cargando…</p>
        </main>
      </div>
    );
  }

  return (
    <div className="app">
      <main className="main-shell">
        <Hero />
        {notice && (
          <div className="notice" role="status">
            {notice}
            <button type="button" onClick={() => setNotice('')} aria-label="Cerrar aviso">
              ×
            </button>
          </div>
        )}
        <StepShell step="01" title="Tu pieza" lead="Importa archivos o cotiza manualmente.">
          <StepPiece
            jobs={jobs}
            selected={selected}
            setSelected={setSelected}
            job={job}
            current={current}
            estimated={estimated}
            busy={busy}
            dragging={dragging}
            uploadErrors={uploadErrors}
            inputRef={input}
            onUploadClick={() => input.current?.click()}
            onDragOver={event => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={event => {
              event.preventDefault();
              setDragging(false);
              void upload(event.dataTransfer.files);
            }}
            onUploadInput={files => files && void upload(files)}
            onUpdateJob={updateJob}
            onRemoveJob={removeJob}
            onAddManual={addManual}
          />
          <p className="fine-print">
            STL / 3MF hasta {MAX_MESH_FILE_SIZE / 1024 / 1024} MB · G-code hasta {MAX_GCODE_FILE_SIZE / 1024 / 1024} MB · máx. 10 piezas
          </p>
        </StepShell>
        <StepShell step="02" title="Tus costos" lead="Ajusta material, energía y rentabilidad en COP.">
          <StepCosts draft={draft} setDraft={setDraft} settingsError={settingsError} onSave={saveSettings} />
        </StepShell>
        <StepShell step="03" title="Precios" lead="Costo real y tres niveles de venta sugeridos.">
          <StepPricing results={results} allValid={allValid} totals={totals} />
          {allValid && totals && (
            <p className="total-line">
              Total pedido recomendado: <strong>{money(totals.rounded, 0)}</strong>
            </p>
          )}
        </StepShell>
        <StepShell step="04" title="Cotización PDF" lead="Descarga para enviar a tu cliente.">
          <StepPdf disabled={!allValid} busy={pdfBusy} onPdf={() => void exportPdf()} onJson={exportQuote} />
        </StepShell>
        <footer className="site-footer">
          <p>AMAPOLA · Calculadora en pesos colombianos. Tus archivos no se suben a un servidor.</p>
        </footer>
      </main>
    </div>
  );
}