import type { CSSProperties } from 'react';

export interface SegOption<V extends string> { value: V; label: string; ariaLabel?: string; activeBg?: string; activeColor?: string }

export function Segmented<V extends string>({ options, value, onChange, label, glass = false, small = false }: {
  options: SegOption<V>[]; value: V; onChange: (v: V) => void; label: string; glass?: boolean; small?: boolean;
}) {
  const wrap: CSSProperties = glass
    ? { display: 'flex', padding: 4, borderRadius: 16 }
    : { display: 'flex', background: 'var(--deep)', borderRadius: 10, padding: 4 };
  return (
    <div role="group" aria-label={label} className={glass ? 'glass' : undefined} style={wrap}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" aria-pressed={on} aria-label={o.ariaLabel} onClick={() => onChange(o.value)} style={{
            minHeight: 44, padding: '0 16px', border: 0, borderRadius: 8,
            background: on ? (o.activeBg ?? 'var(--chip)') : 'transparent',
            font: `${on ? 500 : 400} ${small ? 12 : 13}px var(--sans)`,
            color: on ? (o.activeColor ?? 'var(--text)') : 'var(--label)',
          }}>{o.label}</button>
        );
      })}
    </div>
  );
}
