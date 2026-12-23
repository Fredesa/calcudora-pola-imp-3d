import { money, type quote } from '../calculator';
import { productionCostSegments, salePriceSegments } from '../costBar';
import { buildPriceTiers, orderTotalRounded, type TierQuote } from '../pricingTiers';
import { CostStackBar } from './CostStackBar';
import type { PrintJob } from '../types';

type Row = { job: PrintJob; data?: ReturnType<typeof quote>; error?: string };

export function StepPricing({
  results,
  allValid,
  totals,
}: {
  results: Row[];
  allValid: boolean;
  totals?: { cost: number; rounded: number };
}) {
  const sample = results.find(result => result.data)?.data;
  const tiers: TierQuote[] = sample ? buildPriceTiers(sample.rounded, 1) : [];
  const lotTiers = tiers.map(tier => ({
    ...tier,
    lotRounded: orderTotalRounded(
      results.filter(result => result.data).map(result => result.job),
      job => {
        const data = results.find(row => row.job.id === job.id)?.data;
        if (!data) return 0;
        const jobTiers = buildPriceTiers(data.rounded, 1);
        const match = jobTiers.find(item => item.key === tier.key);
        return match?.unitRounded ?? data.rounded;
      },
    ),
  }));

  return (
    <>
      <button type="button" className="cost-chip" disabled={!totals}>
        <small>TE CUESTA (PRODUCCIÓN)</small>
        <strong>{totals ? money(totals.cost) : '—'}</strong>
      </button>
      <div className="tier-grid">
        {lotTiers.map(tier => (
          <article key={tier.key} className={tier.key === 'estandar' ? 'tier-card tier-featured' : 'tier-card'}>
            <h3>{tier.label}</h3>
            <p>{tier.hint}</p>
            <strong>{allValid ? money(tier.lotRounded, 0) : '—'}</strong>
            <span>total del pedido</span>
          </article>
        ))}
        {!sample && <p className="muted">Completa gramos y tiempo para ver precios.</p>}
      </div>
      {sample && (
        <>
          <CostStackBar
            title="Composición del costo de producción"
            segments={productionCostSegments(sample.breakdown)}
            totalLabel="Costo unitario"
            totalValue={sample.cost}
          />
          <CostStackBar
            title="Composición del precio recomendado (unidad)"
            segments={salePriceSegments(sample)}
            totalLabel="Precio unitario"
            totalValue={sample.rounded}
          />
        </>
      )}
      {sample && (
        <div className="breakdown">
          <h3>Desglose recomendado · {sample ? results.find(row => row.data === sample)?.job.name ?? 'Pieza' : 'Pieza'}</h3>
          {sample.breakdown.map(row => (
            <div className="breakdown-row" key={row.label}>
              <span>{row.label}</span>
              <strong>{money(row.value)}</strong>
            </div>
          ))}
          <BatchFootnote results={results} />
        </div>
      )}
      <p className="fine-print">
        Recomendado: redondeo a $1.000 COP por unidad. Rápido y Premium son referencias sobre ese precio (÷1,25 y ×1,5).
      </p>
    </>
  );
}

function BatchFootnote({ results }: { results: Row[] }) {
  return (
    <table className="mini-table">
      <thead>
        <tr><th>Pieza</th><th>Cant.</th><th>Recomendado</th></tr>
      </thead>
      <tbody>
        {results.map(result => (
          <tr key={result.job.id}>
            <th>{result.job.name}</th>
            <td>{result.job.quantity}</td>
            <td>{result.data ? money(result.data.rounded, 0) : '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}