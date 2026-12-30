import { act, render } from '@testing-library/react';
import { useDeepLink } from '@/lib/search/use-deep-link';

let mockSearch = new URLSearchParams();
jest.mock('next/navigation', () => ({ useSearchParams: () => mockSearch }));

function Screen({ onFind }: { onFind: (value: string) => void }) {
  useDeepLink('find', onFind);
  return null;
}

describe('useDeepLink', () => {
  it('applies the value once, removes it from the address and applies it again when asked again', () => {
    jest.useFakeTimers();
    window.history.replaceState(null, '', '/app/pharmacy?tab=medicines&find=ASP75');
    mockSearch = new URLSearchParams('tab=medicines&find=ASP75');
    const onFind = jest.fn();
    const view = render(<Screen onFind={onFind} />);
    act(() => {
      jest.runAllTimers();
    });
    expect(onFind.mock.calls).toEqual([['ASP75']]);
    expect(window.location.search).toBe('?tab=medicines');
    // the router reports the new address, then the same record is chosen again
    mockSearch = new URLSearchParams('tab=medicines');
    view.rerender(<Screen onFind={onFind} />);
    mockSearch = new URLSearchParams('tab=medicines&find=ASP75');
    view.rerender(<Screen onFind={onFind} />);
    expect(onFind).toHaveBeenCalledTimes(2);
    jest.useRealTimers();
  });
});
