import { useMoney } from '../useMoney';

export type TrendLine = { name: string; color: string; values: (number | null)[]; dashed?: boolean };

const W = 360, H = 150, L = 4, R = 316, T = 10, B = 120;

/** One or two lines over the same days/months; null values (the future) are not drawn. */
export function TrendLines({ lines, labels, ariaLabel }: { lines: TrendLine[]; labels: string[]; ariaLabel: string }) {
  const { fmt } = useMoney();
  const all = lines.flatMap((l) => l.values.filter((v): v is number => v !== null));
  const max = Math.max(1, ...all), min = Math.min(0, ...all);
  const n = labels.length;
  const x = (i: number) => L + (n < 2 ? (R - L) / 2 : (i / (n - 1)) * (R - L));
  const y = (v: number) => B - ((v - min) / (max - min)) * (B - T);
  const path = (vals: (number | null)[]) =>
    vals.map((v, i) => (v === null ? '' : `${i && vals[i - 1] !== null ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`)).join('');
  const ticks = n ? [0, Math.floor((n - 1) / 2), n - 1] : [];
  const axis = { fontFamily: 'var(--mono)', fontSize: 10, fill: 'var(--muted)' } as const;
  const short = (v: number) => fmt(v).replace(/[.,]\d{2}(?=\D*$)/, '');
  return (
    <svg role="img" aria-label={ariaLabel} viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: 'block' }}>
      {[max, (max + min) / 2, min].map((v, i) => <line key={i} x1={L} x2={R} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth="1" />)}
      {min < 0 && <line x1={L} x2={R} y1={y(0)} y2={y(0)} stroke="var(--line-strong)" strokeWidth="1" />}
      <text x={W} y={y(max) + 3} textAnchor="end" style={axis}>{short(max)}</text>
      <text x={W} y={y(min) + 3} textAnchor="end" style={axis}>{short(min)}</text>
      {ticks.map((i, k) => (
        <text key={k} x={x(i)} y={H - 6} textAnchor={k === 0 ? 'start' : k === 2 ? 'end' : 'middle'} style={axis}>{labels[i]}</text>
      ))}
      {[...lines].reverse().map((l) => (
        <path key={l.name} data-series={l.name} d={path(l.values)} fill="none" stroke={l.color} strokeWidth={l.dashed ? 1.5 : 2}
          strokeLinejoin="round" strokeDasharray={l.dashed ? '4 3' : undefined} />
      ))}
    </svg>
  );
}
