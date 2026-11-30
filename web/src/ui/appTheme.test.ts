import { describe, expect, it } from 'vitest';
import { getTheme, setTheme } from './appTheme';

describe('app theme', () => {
  it('defaults to the dark design and remembers the classic one on this phone', () => {
    expect(getTheme()).toBe('dark');
    setTheme('classic');
    expect(document.documentElement.dataset.theme).toBe('classic');
    expect(localStorage.getItem('appTheme')).toBe('classic');
    setTheme('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
