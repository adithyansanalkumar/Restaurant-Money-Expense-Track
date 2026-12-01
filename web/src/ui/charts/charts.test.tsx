import 'fake-indexeddb/auto';
import { beforeEach, expect, test } from 'vitest';
import { render, screen } from '@testing-library/react';
import { setLanguage } from '../../i18n';
import { InOutLine } from './InOutLine';
import { TrendLines } from './TrendLines';

beforeEach(() => setLanguage('en'));

const months = [
  { label: '2026-08', in: 900000, out: 700000, profit: 200000 },
  { label: '2026-09', in: 500000, out: 650000, profit: -150000 },
  { label: '2026-10', in: 950000, out: 741000, profit: 209000 },
];

test('InOutLine is an img with a summarising label and both lines', () => {
  const { container } = render(<InOutLine data={months} />);
  expect(screen.getByRole('img').getAttribute('aria-label')).toMatch(/Money in .*money out/);
  expect(container.querySelector('path[data-series="in"]')).toBeTruthy();
  expect(container.querySelector('path[data-series="out"]')).toBeTruthy();
});

test('TrendLines draws one path per line and leaves future days out', () => {
  const { container } = render(<TrendLines ariaLabel="Evolution" labels={['1', '2', '3']} lines={[
    { name: 'Caisse', color: 'var(--accent)', values: [100, 300, null] },
    { name: 'Delivery apps', color: 'var(--label)', values: [50, 80, null], dashed: true },
  ]} />);
  expect(screen.getByRole('img', { name: 'Evolution' })).toBeTruthy();
  const d = container.querySelector('path[data-series="Caisse"]')!.getAttribute('d')!;
  expect(d.match(/[ML]/g)).toHaveLength(2);
  expect(container.querySelector('path[data-series="Delivery apps"]')!.getAttribute('stroke-dasharray')).toBe('4 3');
});
