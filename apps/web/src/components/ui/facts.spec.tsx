import { render } from '@testing-library/react';
import { factLine, whole } from '@/components/ui/facts';

const held = (node: React.ReactNode) => render(<p>{node}</p>).container.querySelector('p')!;

describe('a fact that never breaks in the middle', () => {
  it('holds the spaces of a phone number or an amount with non-breaking ones', () => {
    expect(held(whole('+91 70000 00030')).textContent).toBe('+91\u00a070000\u00a000030');
    expect(held(whole('₹ 1,000.00')).textContent).toBe('₹\u00a01,000.00');
  });

  it('boxes a value with a hyphen or a slash, adding no character a copy or a search would trip on', () => {
    for (const value of ['UH-0001', '2627/00380', 'IP number 2026/0001']) {
      const line = held(whole(value));
      expect(line.textContent).toBe(value);
      expect(line.querySelector('span')?.className).toBe('whitespace-nowrap');
    }
  });

  it('joins the facts of a line with a middle dot and leaves the empty ones out', () => {
    const line = held(factLine(['Male', '', null, false, undefined, whole('UH-1'), '31 y']));
    expect(line.textContent).toBe('Male · UH-1 · 31 y');
  });
});
