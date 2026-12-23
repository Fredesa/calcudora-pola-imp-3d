import { costSections, fixedSettings, isFixedSetting, printer, type Draft } from '../settings';
import { money, number } from '../calculator';

export function StepCosts({
  draft,
  setDraft,
  settingsError,
  onSave,
}: {
  draft: Draft;
  setDraft: (value: Draft | ((prev: Draft) => Draft)) => void;
  settingsError: string;
  onSave: () => void;
}) {
  return (
    <>
      <div className="quick-costs">
        <label className="field">
          <span>Precio bobina <small>COP</small></span>
          <input type="number" value={draft.spoolPrice} onChange={event => setDraft(prev => ({ ...prev, spoolPrice: event.target.value }))} />
        </label>
        <label className="field">
          <span>Tarifa luz <small>COP/kWh</small></span>
          <input type="number" value={draft.kwhPrice} onChange={event => setDraft(prev => ({ ...prev, kwhPrice: event.target.value }))} />
        </label>
        <label className="field">
          <span>Tu hora <small>COP/h</small></span>
          <input type="number" value={draft.laborRate} onChange={event => setDraft(prev => ({ ...prev, laborRate: event.target.value }))} />
        </label>
        <label className="field">
          <span>Margen <small>%</small></span>
          <input type="number" value={draft.margin} onChange={event => setDraft(prev => ({ ...prev, margin: event.target.value }))} />
        </label>
      </div>
      <details className="printer-card">
        <summary>Perfil impresora · {printer.name}</summary>
        <p>
          Combo {money(fixedSettings.machinePrice, 0)} · IVA {fixedSettings.tax}% · Filamento {number(fixedSettings.filamentDiameter)} mm
        </p>
      </details>
      {settingsError && <div className="alert alert-error" role="alert">{settingsError}</div>}
      <details className="fine-tune">
        <summary>Ajustes finos de costos</summary>
        <div className="fine-sections">
          {costSections.map(section => (
            <div className="fine-section" key={section.title}>
              <h3>{section.title}</h3>
              <p>{section.description}</p>
              <div className="fields">
                {section.fields.map(field => {
                  const fixedValue = isFixedSetting(field.key) ? fixedSettings[field.key] : undefined;
                  return (
                    <label className="field" key={field.key}>
                      <span>{field.label}<small>{field.unit}</small></span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        readOnly={fixedValue !== undefined}
                        value={fixedValue ?? draft[field.key]}
                        onChange={event => setDraft(prev => ({ ...prev, [field.key]: event.target.value }))}
                      />
                      {field.hint && <small>{field.hint}</small>}
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </details>
      <div className="step-actions">
        <button type="button" className="btn secondary" onClick={onSave}>Guardar mi perfil</button>
      </div>
    </>
  );
}