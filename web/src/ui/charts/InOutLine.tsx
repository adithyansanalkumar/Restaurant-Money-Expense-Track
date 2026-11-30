import { t } from '../../i18n';
import { useMoney } from '../useMoney';

type Pt = { label: string; in: number; out: number; profit: number };
// Plot area left of the value axis, labels below; uniform scaling keeps the mono labels undistorted.
const W = 320, H = 132, R = 292, TOP = 8, BOT = 108;

/** "2026-11-05" -> "5", "2026-09" -> "09". */
const short = (label: string) => (label.length > 7 ? String(Number(label.slice(8))) : label.slice(5));

export function InOutLine({ data }: { data: Pt[] }) {
  const { fmt } = useMoney();
  const max = Math.max(1, ...data.flatMap((d) => [d.in, d.out]));
  const x = (i: number) => (data.length < 2 ? R / 2 : (i / (data.length - 1)) * R);
  const y = (v: number) => BOT - (v / max) * (BOT - TOP);
  // Smooth line: horizontal-tangent cubic between neighbours, never overshoots the data.
  const path = (k: 'in' | 'out') => data.map((d, i) => {
    if (!i) return `M${x(0).toFixed(1)},${y(d[k]).toFixed(1)}`;
    const cx = ((x(i - 1) + x(i)) / 2).toFixed(1);
    return `C${cx},${y(data[i - 1][k]).toFixed(1)} ${cx},${y(d[k]).toFixed(1)} ${x(i).toFixed(1)},${y(d[k]).toFixed(1)}`;
  }).join(' ');
  const totalIn = data.reduce((s, d) => s + d.in, 0);
  const totalOut = data.reduce((s, d) => s + d.out, 0);
  const last = data[data.length - 1];
  const ticks = data.length < 2 ? [] : [0, Math.round((data.length - 1) / 2), data.length - 1];
  const axis = { fontFamily: 'var(--mono)', fontSize: 10, fill: 'var(--muted)' } as const;
  return (
    <svg role="img" aria-label={t('chart.inOut', { in: fmt(totalIn), out: fmt(totalOut) })}
      width="100%" viewBox={`0 0 ${W} ${H}`} style={{ display: 'block', marginTop: 4 }}>
      {[0, 0.5, 1].map((f) => (
        <line key={f} x1="0" x2={R} y1={y(max * f)} y2={y(max * f)} stroke="rgba(237,237,237,0.06)" strokeWidth="1" />
      ))}
      {max > 1 && <text x={W} y={y(max) + 3} textAnchor="end" style={axis}>{fmt(max).replace(/[.,]\d{2}(?=\D*$)/, '')}</text>}
      <text x={W} y={y(0) + 3} textAnchor="end" style={axis}>0</text>
      {ticks.map((i, n) => (
        <text key={i} x={x(i)} y={H - 4} textAnchor={n === 0 ? 'start' : n === ticks.length - 1 ? 'end' : 'middle'} style={axis}>{short(data[i].label)}</text>
      ))}
      {data.length >= 2 && <path data-series="out" d={path('out')} fill="none" stroke="#5a5a5f" strokeWidth="1.5" />}
      {data.length >= 2 && <path data-series="in" d={path('in')} fill="none" stroke="var(--in)" strokeWidth="2" strokeLinejoin="round" />}
      {last && <circle cx={x(data.length - 1)} cy={y(last.in)} r="3.5" fill="var(--in)" stroke="var(--card)" strokeWidth="2" />}
    </svg>
  );
}
