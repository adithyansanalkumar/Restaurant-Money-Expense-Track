import type { CSSProperties } from 'react';

/** Secondary (outline glass) button, ≥ 44px tall. */
export const secondaryBtn: CSSProperties = {
  alignSelf: 'stretch', minHeight: 52, borderRadius: 10, padding: '0 16px',
  border: '1px solid var(--line-strong)', background: 'rgba(255,255,255,0.08)',
  color: 'var(--text)', fontSize: 16, fontWeight: 500,
};

/** Inline text link button with a 44px touch target. */
export const linkBtn: CSSProperties = {
  minHeight: 44, padding: '0 8px', border: 0, background: 'transparent',
  color: 'var(--accent)', fontSize: 14, fontWeight: 500, textDecoration: 'underline',
};

export const errorText: CSSProperties = { fontSize: 13, color: 'var(--out)', textAlign: 'center' };
export const noticeText: CSSProperties = { fontSize: 13, color: 'var(--label)', textAlign: 'center' };
export const mutedText: CSSProperties = { fontSize: 13, color: 'var(--label)', textAlign: 'center' };

/** Big glass icon tile used on the first-run screens. */
export const iconTile: CSSProperties = { width: 76, height: 76, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center' };
export const screenTitle: CSSProperties = { fontSize: 28, fontWeight: 500, textAlign: 'center', lineHeight: 1.15 };
export const screenCol: CSSProperties = { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, color: 'var(--text)', minHeight: 'calc(100vh - 140px)' };
