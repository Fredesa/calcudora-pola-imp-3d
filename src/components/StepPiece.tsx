import { Viewer } from '../Viewer';
import { estimate, number } from '../calculator';
import { MAX_FILE_SIZE, type PrintJob } from '../types';

type Row = { job: PrintJob; data?: ReturnType<typeof import('../calculator').quote>; error?: string };

export function StepPiece({
  jobs,
  selected,
  setSelected,
  job,
  current,
  estimated,
  busy,
  dragging,
  uploadErrors,
  inputRef,
  onUploadClick,
  onDragOver,
  onDragLeave,
  onDrop,
  onUploadInput,
  onUpdateJob,
  onRemoveJob,
  onAddManual,
}: {
  jobs: PrintJob[];
  selected: string;
  setSelected: (id: string) => void;
  job?: PrintJob;
  current?: Row;
  estimated?: ReturnType<typeof estimate>;
  busy: boolean;
  dragging: boolean;
  uploadErrors: string[];
  inputRef: React.RefObject<HTMLInputElement | null>;
  onUploadClick: () => void;
  onDragOver: (event: React.DragEvent) => void;
  onDragLeave: () => void;
  onDrop: (event: React.DragEvent) => void;
  onUploadInput: (files: FileList | null) => void;
  onUpdateJob: (patch: Partial<PrintJob>) => void;
  onRemoveJob: () => void;
  onAddManual: () => void;
}) {
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".stl,.3mf,.gcode"
        multiple
        hidden
        disabled={busy}
        onChange={event => onUploadInput(event.target.files)}
      />
      <button
        type="button"
        className={`dropzone ${dragging ? 'dragging' : ''}`}
        disabled={busy}
        onClick={onUploadClick}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <strong>{busy ? 'Analizando…' : 'Arrastra G-code, STL o 3MF'}</strong>
        <span>o haz clic · hasta {MAX_FILE_SIZE / 1024 / 1024} MB</span>
      </button>
      {uploadErrors.map(error => <p className="alert alert-error" key={error}>{error}</p>)}
      <div className="file-tabs">
        {jobs.map(item => (
          <button
            key={item.id}
            type="button"
            className={selected === item.id ? 'tab active' : 'tab'}
            onClick={() => setSelected(item.id)}
          >
            {item.name}
          </button>
        ))}
        {!jobs.some(item => item.analysis.kind === 'manual') && (
          <button type="button" className="tab ghost" disabled={busy} onClick={onAddManual}>+ Manual</button>
        )}
      </div>
      {job && (
        <>
          <div className="job-toolbar">
            <span>{job.analysis.kind === 'manual' ? 'MANUAL' : job.analysis.kind.toUpperCase()}</span>
            <button type="button" className="link-btn" disabled={busy} onClick={onRemoveJob}>Eliminar</button>
          </div>
          <Viewer positions={job.analysis.positions} toolpath={job.analysis.toolpath} />
          {job.sourceFile && (
            <label className="field">
              <span>Etiqueta del archivo (referencia)</span>
              <input
                type="text"
                value={job.sourceFile.storageName}
                onChange={event => onUpdateJob({
                  name: event.target.value || job.sourceFile!.originalName,
                  sourceFile: { ...job.sourceFile!, storageName: event.target.value },
                })}
              />
            </label>
          )}
          <div className="fields">
            <label className="field">
              <span>Peso <small>g</small></span>
              <input type="number" value={job.gramsOverride} placeholder={estimated?.grams !== undefined ? number(estimated.grams) : 'Requerido'}
                onChange={event => onUpdateJob({ gramsOverride: event.target.value })} />
            </label>
            <label className="field">
              <span>Tiempo <small>h</small></span>
              <input type="number" value={job.hoursOverride} placeholder={estimated?.hours !== undefined ? number(estimated.hours) : 'Requerido'}
                onChange={event => onUpdateJob({ hoursOverride: event.target.value })} />
            </label>
            <label className="field">
              <span>Cantidad</span>
              <input type="number" min="1" value={Number.isNaN(job.quantity) ? '' : job.quantity}
                onChange={event => onUpdateJob({ quantity: event.target.value === '' ? NaN : Number(event.target.value) })} />
            </label>
          </div>
          {job.analysis.kind === 'gcode' && current?.data && (
            <p className="muted">Del G-code: {number(current.data.grams)} g · {number(current.data.hours)} h</p>
          )}
        </>
      )}
    </>
  );
}