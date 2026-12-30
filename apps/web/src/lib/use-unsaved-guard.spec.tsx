import { act, render } from '@testing-library/react';
import { runWithLeaveGuard, useUnsavedGuard } from './use-unsaved-guard';

function Guard({ dirty }: { dirty: boolean }) {
  const { dialog } = useUnsavedGuard(dirty);
  return <>{dialog}</>;
}

describe('leave guards on top of each other', () => {
  it('keeps the first guard when a second one goes away', () => {
    const both = (inner: boolean) => (
      <>
        <Guard dirty />
        {inner ? <Guard dirty /> : null}
      </>
    );
    const view = render(both(true));
    view.rerender(both(false));
    const action = jest.fn();
    act(() => runWithLeaveGuard(action));
    expect(action).not.toHaveBeenCalled();
  });
});
