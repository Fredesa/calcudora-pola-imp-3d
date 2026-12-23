import { money, type quote } from '../calculator';
import { productionCostSegments, salePriceSegments } from '../costBar';
import {
  buildPriceTiers,
  orderTotalRounded,
  tierLabel,
  unitRoundedForTier,
  type PriceTierKey,
  type TierQuote,
} from '../pricingTiers';
import { CostStackBar } from './CostStackBar';
import type { PrintJob } from '../types';

type Row = { job: PrintJob; data?: ReturnType<typeof quote>; error?: string };

export function StepPricing({
  results,
  allValid,
  totals,
  priceTier,
  onPriceTier,
}: {
  results: Row[];
  allValid: boolean;
  totals?: { cost: number; rounded: number };
  priceTier: PriceTierKey;
  onPriceTier: (tier: PriceTierKey) => void;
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
        return unitRoundedForTier(data.rounded, tier.key);
      },
    ),
  }));
  const selectedLotTotal = lotTiers.find(tier => tier.key === priceTier)?.lotRounded;
  const selectedUnit = sample ? unitRoundedForTier(sample.rounded, priceTier) : undefined;

  return (
    <>
      <p className="tier-picker-label">Tipo de precio para la cotización</p>
      <button type="button" className="cost-chip" disabled={!totals}>
        <small>TE CUESTA (PRODUCCIÓN)</small>
        <strong>{totals ? money(totals.cost) : '—'}</strong>
      </button>
      <div className="tier-grid" role="radiogroup" aria-label="Tipo de precio">
        {lotTiers.map(tier => (
          <button
            key={tier.key}
            type="button"
            role="radio"
            aria-checked={priceTier === tier.key}
            className={priceTier === tier.key ? 'tier-card tier-card-btn tier-featured' : 'tier-card tier-card-btn'}
            onClick={() => onPriceTier(tier.key)}
          >
            <h3>{tier.label}</h3>
            <p>{tier.hint}</p>
            <strong>{allValid ? money(tier.lotRounded, 0) : '—'}</strong>
            <span>total del pedido</span>
          </button>
        ))}
        {!sample && <p className="muted">Completa gramos y tiempo para ver precios.</p>}
      </div>
      {sample && selectedUnit !== undefined && (
        <>
          <CostStackBar
            title="Composición del costo de producción"
            segments={productionCostSegments(sample.breakdown)}
            totalLabel="Costo unitario"
            totalValue={sample.cost}
          />
          {priceTier === 'estandar' && (
            <CostStackBar
              title="Composición del precio recomendado (unidad)"
              segments={salePriceSegments(sample)}
              totalLabel="Precio unitario"
              totalValue={sample.rounded}
            />
          )}
          {priceTier !== 'estandar' && (
            <p className="muted">
              Desglose detallado del precio de venta aplica al nivel <strong>{tierLabel(priceTier)}</strong>{' '}
              ({money(selectedUnit, 0)} / unidad · {allValid && selectedLotTotal !== undefined ? money(selectedLotTotal, 0) : '—'} pedido).
            </p>
          )}
        </>
      )}
      {sample && (
        <div className="breakdown">
          <h3>
            Desglose costos · {results.find(row => row.data === sample)?.job.name ?? 'Pieza'}
          </h3>
          {sample.breakdown.map(row => (
            <div className="breakdown-row" key={row.label}>
              <span>{row.label}</span>
              <strong>{money(row.value)}</strong>
            </div>
          ))}
          <BatchFootnote results={results} priceTier={priceTier} />
        </div>
      )}
      <p className="fine-print">
        Elige un nivel para el PDF y los totales. Recomendado usa tu margen AMAPOLA; Rápido y Premium son referencias (÷1,25 y ×1,5).
      </p>
    </>
  );
}

function BatchFootnote({ results, priceTier }: { results: Row[]; priceTier: PriceTierKey }) {
  const col = tierLabel(priceTier);
  return (
    <table className="mini-table">
      <thead>
        <tr><th>Pieza</th><th>Cant.</th><th>{col}</th></tr>
      </thead>
      <tbody>
        {results.map(result => (
          <tr key={result.job.id}>
            <th>{result.job.name}</th>
            <td>{result.job.quantity}</td>
            <td>
              {result.data ? money(unitRoundedForTier(result.data.rounded, priceTier), 0) : '—'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}