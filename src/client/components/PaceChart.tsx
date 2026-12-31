import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { addDays, daysBetween, formatDate } from '../../shared/dates';
import { formatNumber } from '../../shared/progress';
import type { Entry, Resolution } from '../../shared/types';

const W = 340;
const H = 190;
const PLOT = { left: 0, right: W - 8, top: 14, bottom: H - 24 };

/** Running total as steps, because nothing grows between two entries. */
export function PaceChart({ resolution, entries, today }: { resolution: Resolution; entries: Entry[]; today: string }) {
  const [picked, setPicked] = useState<number | null>(null);
  const { startDate, endDate, target } = resolution;
  const length = daysBetween(startDate, endDate) + 1;
  const lastDay = Math.min(Math.max(daysBetween(startDate, today), 0), length - 1);

  // Total at the end of each day so far. Earlier entries count from day one.
  const totals = Array<number>(lastDay + 1).fill(0);
  for (const entry of entries) {
    if (entry.resolutionId !== resolution.id) continue;
    const day = Math.min(Math.max(daysBetween(startDate, entry.date), 0), lastDay);
    totals[day]! += entry.amount;
  }
  for (let i = 1; i < totals.length; i++) totals[i]! += totals[i - 1]!;

  const sum = totals[lastDay]!;
  const top = Math.max(target, sum);
  const x = (day: number) => PLOT.left + (day / length) * (PLOT.right - PLOT.left);
  const y = (amount: number) => PLOT.bottom - (amount / top) * (PLOT.bottom - PLOT.top);
  const pace = (day: number) => (target * day) / length;

  let line = `M${x(0)} ${y(0)}`;
  totals.forEach((total, day) => {
    if (total !== (totals[day - 1] ?? 0)) line += `H${x(day + 1)}V${y(total)}`;
  });
  line += `H${x(lastDay + 1)}`;
  const area = `${line}V${y(0)}H${x(0)}Z`;

  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * W;
    const day = Math.floor(((at - PLOT.left) / (PLOT.right - PLOT.left)) * length);
    setPicked(Math.min(Math.max(day, 0), lastDay));
  };
  const step = (event: KeyboardEvent) => {
    const move = { ArrowLeft: -1, ArrowRight: 1, PageUp: -7, PageDown: 7 }[event.key];
    if (!move) return;
    event.preventDefault();
    setPicked((day) => Math.min(Math.max((day ?? lastDay) + move, 0), lastDay));
  };

  const day = picked ?? lastDay;
  const number = (amount: number) => formatNumber(resolution, amount >= 100 ? Math.round(amount) : Math.round(amount * 10) / 10);
  const readout = `${formatDate(addDays(startDate, day), { month: 'short', day: 'numeric' })}: ${formatNumber(resolution, Math.round(totals[day]! * 100) / 100)}`;

  return (
    <figure className={`chart ${resolution.category}`}>
      <figcaption>
        <strong>{readout}</strong> <span>Even pace: {number(pace(day + 1))}</span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`} role="slider" tabIndex={0} aria-label="Total by day. Use the arrow keys to move."
        aria-valuemin={0} aria-valuemax={lastDay} aria-valuenow={day}
        aria-valuetext={`${readout}. Even pace: ${number(pace(day + 1))}`}
        onPointerDown={pick} onPointerMove={pick} onPointerLeave={() => setPicked(null)} onBlur={() => setPicked(null)} onKeyDown={step}
      >
        {[0, target / 2, target].map((amount) => (
          <line key={amount} className="grid" x1={PLOT.left} x2={PLOT.right} y1={y(amount)} y2={y(amount)} />
        ))}
        <path className="area" d={area} />
        <line className="pace" x1={x(0)} y1={y(0)} x2={x(length)} y2={y(target)} />
        <path className="line" d={line} />
        {picked !== null && <line className="cross" x1={x(day + 1)} x2={x(day + 1)} y1={PLOT.top} y2={PLOT.bottom} />}
        <circle className="dot" cx={x(day + 1)} cy={y(totals[day]!)} r="5" />
        <text x={PLOT.left} y={y(target) - 4}>{formatNumber(resolution, target)}</text>
        <text x={PLOT.left} y={y(target / 2) - 4}>{formatNumber(resolution, target / 2)}</text>
        <text x={PLOT.left} y={H - 6}>{formatDate(startDate, { month: 'short', day: 'numeric' })}</text>
        <text x={PLOT.right} y={H - 6} textAnchor="end">{formatDate(endDate, { month: 'short', day: 'numeric' })}</text>
      </svg>
      <p className="key"><span className="key-line" /> Your total <span className="key-pace" /> Even pace</p>
    </figure>
  );
}
