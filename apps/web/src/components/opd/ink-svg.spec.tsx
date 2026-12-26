import { render } from '@testing-library/react';
import { InkSvg } from '@/components/opd/ink-svg';
import { penConfig } from '@/config/pen';
import { emptyDoc, type InkDoc } from '@/lib/opd/ink';

const h = penConfig.lineHeightPx;
const doc: InkDoc = {
  ...emptyDoc(1000),
  strokes: [
    {
      pts: [
        [10, h * 39 + 4, 0.5, 0],
        [60, h * 39 + 8, 0.5, 5],
      ],
    },
  ],
};

describe('InkSvg', () => {
  it('draws a 40 line block in full', () => {
    const { container } = render(<InkSvg doc={doc} label="Handwritten advice" ruled />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('viewBox')).toBe(`0 0 1000 ${h * 40}`);
    expect(container.querySelectorAll('.ink-rule')).toHaveLength(40);
  });
});
