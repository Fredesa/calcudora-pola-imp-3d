import type { ReactNode } from 'react';

export function StepShell({ step, title, lead, children }: {
  step: string;
  title: string;
  lead?: string;
  children: ReactNode;
}) {
  return (
    <section className="step-panel">
      <div className="step-head">
        <span className="step-num">{step}</span>
        <div>
          <h2>{title}</h2>
          {lead && <p>{lead}</p>}
        </div>
      </div>
      <div className="step-body">{children}</div>
    </section>
  );
}