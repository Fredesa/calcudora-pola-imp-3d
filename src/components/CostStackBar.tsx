import { money } from '../calculator';
import { segmentPercents, type CostSegment } from '../costBar';

export function CostStackBar({
  title,
  segments,
  totalLabel,
  totalValue,
}: {
  title: string;
  segments: CostSegment[];
  totalLabel?: string;
  totalValue?: number;
}) {
  const weighted = segmentPercents(segments);
  if (!weighted.length) return null;

  return (
    <div className="cost-stack">
      <div className="cost-stack-head">
        <strong>{title}</strong>
        {totalLabel && totalValue !== undefined && (
          <span>{totalLabel}: {money(totalValue, 0)}</span>
        )}
      </div>
      <div className="cost-stack-track" role="img" aria-label={title}>
        {weighted.map(segment => (
          <div
            key={segment.label}
            className="cost-stack-segment"
            style={{ flexGrow: segment.value, backgroundColor: segment.color }}
            title={`${segment.label}: ${money(segment.value)} (${segment.percent.toFixed(1)}%)`}
          />
        ))}
      </div>
      <ul className="cost-stack-legend">
        {weighted.map(segment => (
          <li key={segment.label}>
            <i style={{ backgroundColor: segment.color }} />
            <span>{segment.label}</span>
            <em>{segment.percent.toFixed(0)}%</em>
          </li>
        ))}
      </ul>
    </div>
  );
}