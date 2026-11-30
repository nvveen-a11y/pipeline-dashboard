import { ReactNode } from 'react';
import { goalStatus } from '../lib/metrics';
import { Progress, Skeleton } from './ui';

export interface KpiGoal {
  target: number;
  /** Share of the goal expected by today (pro rata over working days). */
  fraction: number;
  format: (n: number) => string;
}

export function KpiCard({
  label,
  value,
  display,
  sub,
  goal,
  average,
  extra,
  loading,
}: {
  label: string;
  value: number;
  display: string;
  sub?: ReactNode;
  goal?: KpiGoal | null;
  average?: ReactNode;
  extra?: ReactNode;
  loading?: boolean;
}) {
  const status = goal ? goalStatus(value, goal.target, goal.fraction) : null;
  return (
    <section className="card kpi" aria-label={label}>
      <h2 className="kpi-label">{label}</h2>
      {loading ? (
        <Skeleton lines={3} />
      ) : (
        <>
          <div className="kpi-value num">{display}</div>
          {sub && <div className="kpi-sub">{sub}</div>}
          {goal && status && (
            <div className="kpi-goal">
              <Progress value={value} target={goal.target} status={status} />
              <span className={`kpi-goal-text goal-${status}`}>
                {status === 'good' ? 'On target' : 'Behind'} · goal {goal.format(goal.target)}
              </span>
            </div>
          )}
          {extra}
          {average && <div className="kpi-avg">{average}</div>}
        </>
      )}
    </section>
  );
}
