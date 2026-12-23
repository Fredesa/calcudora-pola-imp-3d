export function StepPdf({
  disabled,
  busy,
  onPdf,
  onJson,
}: {
  disabled: boolean;
  busy: boolean;
  onPdf: () => void;
  onJson: () => void;
}) {
  return (
    <div className="pdf-block">
      <p>Descarga la cotización con logo AMAPOLA. El archivo se genera en tu dispositivo; no se envía a ningún servidor.</p>
      <div className="step-actions">
        <button type="button" className="btn primary" disabled={disabled || busy} onClick={onPdf}>
          {busy ? 'Generando PDF…' : 'Descargar cotización PDF'}
        </button>
        <button type="button" className="btn secondary" disabled={disabled} onClick={onJson}>
          Descargar JSON
        </button>
      </div>
    </div>
  );
}