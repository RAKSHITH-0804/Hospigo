import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { PenWritingPage } from '@/components/opd/pen-writing-page';
import { staffCopy } from '@/config/staff-copy';
import type { InkDoc } from '@/lib/opd/ink';
import { runWithLeaveGuard } from '@/lib/use-unsaved-guard';

const page = staffCopy.opd.clinical.consult.penPage;

/** jsdom has no PointerEvent: a small stand-in that carries what the page reads. */
class FakePointerEvent extends MouseEvent {
  pointerId: number;
  pointerType: string;
  pressure: number;
  constructor(type: string, init: Record<string, unknown> = {}) {
    super(type, init as MouseEventInit);
    this.pointerId = (init.pointerId as number) ?? 1;
    this.pointerType = (init.pointerType as string) ?? 'mouse';
    this.pressure = (init.pressure as number) ?? 0.5;
  }
}

const ctx = {
  setTransform: jest.fn(),
  clearRect: jest.fn(),
  beginPath: jest.fn(),
  moveTo: jest.fn(),
  lineTo: jest.fn(),
  quadraticCurveTo: jest.fn(),
  stroke: jest.fn(),
  fill: jest.fn(),
  arc: jest.fn(),
  lineCap: '',
  lineJoin: '',
  strokeStyle: '',
  fillStyle: '',
  lineWidth: 1,
};

beforeAll(() => {
  (window as unknown as { PointerEvent: unknown }).PointerEvent = FakePointerEvent;
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  // the page is shown 1000 pixels wide: one page pixel is one screen pixel
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 1000,
  });
  Element.prototype.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      width: 1000,
      height: 600,
      right: 1000,
      bottom: 600,
      x: 0,
      y: 0,
    }) as DOMRect;
});

function setup(over: Partial<React.ComponentProps<typeof PenWritingPage>> = {}) {
  const onSave = jest.fn();
  const onCancel = jest.fn();
  render(
    <PenWritingPage
      title="Diagnosis"
      patientLine="Asha Rao · UHID-1"
      receptionLine="Anitha Gowda: Blurred vision"
      initial={null}
      allowMouse={false}
      convertOn
      saving={false}
      error={null}
      onSave={onSave}
      onCancel={onCancel}
      {...over}
    />,
  );
  const surface = screen.getByLabelText('Writing page for diagnosis');
  const draw = (pointerType: string, points: Array<[number, number]>, pressure = 0.7) => {
    const [first, ...rest] = points;
    fireEvent(
      surface,
      new FakePointerEvent('pointerdown', {
        bubbles: true,
        pointerType,
        pressure,
        clientX: first![0],
        clientY: first![1],
      }),
    );
    for (const [x, y] of rest) {
      fireEvent(
        surface,
        new FakePointerEvent('pointermove', {
          bubbles: true,
          pointerType,
          pressure,
          clientX: x,
          clientY: y,
        }),
      );
    }
    const last = points[points.length - 1]!;
    fireEvent(
      surface,
      new FakePointerEvent('pointerup', {
        bubbles: true,
        pointerType,
        clientX: last[0],
        clientY: last[1],
      }),
    );
  };
  const save = () => fireEvent.click(screen.getByRole('button', { name: page.save }));
  const saved = (): InkDoc => onSave.mock.calls[onSave.mock.calls.length - 1]![0] as InkDoc;
  return { surface, draw, save, saved, onSave, onCancel };
}

describe('the pen writing page', () => {
  it('shows the field, the patient and the reception line, with Undo, Clear page, Cancel and Save', () => {
    setup();
    expect(screen.getByRole('heading', { name: 'Diagnosis' })).toBeTruthy();
    expect(screen.getByText('Asha Rao · UHID-1')).toBeTruthy();
    expect(screen.getByText(/Anitha Gowda: Blurred vision/)).toBeTruthy();
    for (const name of [page.undo, page.clearPage, page.cancel, page.save]) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
    expect(screen.getByText(page.onlyPen)).toBeTruthy();
    expect(screen.getByText(page.convertNote)).toBeTruthy();
  });

  it('only the pen draws: touch and a resting palm never do, a mouse does not unless the hospital allows it', () => {
    const t = setup();
    t.draw('touch', [
      [10, 10],
      [40, 40],
    ]);
    t.draw('mouse', [
      [10, 60],
      [40, 90],
    ]);
    t.save();
    expect(t.saved().strokes).toHaveLength(0);
    t.draw('pen', [
      [10, 10],
      [40, 40],
      [80, 60],
    ]);
    t.save();
    expect(t.saved().strokes).toHaveLength(1);
  });

  it('a mouse draws when the hospital allows mouse writing on computers', () => {
    const t = setup({ allowMouse: true });
    expect(screen.getByText(page.onlyPenMouse)).toBeTruthy();
    t.draw('mouse', [
      [10, 10],
      [40, 40],
    ]);
    t.save();
    expect(t.saved().strokes).toHaveLength(1);
  });

  it('keeps every point of a stroke: x, y, pressure and time, and the ruling and the page width', () => {
    const t = setup();
    t.draw(
      'pen',
      [
        [10, 20],
        [50, 40],
        [90, 30],
      ],
      0.8,
    );
    t.save();
    const doc = t.saved();
    expect(doc.v).toBe(1);
    expect(doc.width).toBe(1000);
    expect(doc.lineHeight).toBeGreaterThan(0);
    const pts = doc.strokes[0]!.pts;
    expect(pts.length).toBeGreaterThanOrEqual(3);
    for (const p of pts) {
      expect(p).toHaveLength(4);
      expect(p.every((n) => Number.isFinite(n))).toBe(true);
    }
    expect(pts[0]!.slice(0, 3)).toEqual([10, 20, 0.8]);
  });

  it('Undo removes the last stroke, Clear page removes all of them', () => {
    const t = setup();
    t.draw('pen', [
      [10, 10],
      [40, 40],
    ]);
    t.draw('pen', [
      [10, 70],
      [40, 100],
    ]);
    fireEvent.click(screen.getByRole('button', { name: page.undo }));
    t.save();
    expect(t.saved().strokes).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: page.clearPage }));
    t.save();
    expect(t.saved().strokes).toHaveLength(0);
  });

  it('Write again reopens with the existing strokes', () => {
    const initial: InkDoc = {
      v: 1,
      width: 1000,
      height: 600,
      lineHeight: 52,
      strokes: [
        {
          pts: [
            [10, 10, 0.5, 0],
            [40, 40, 0.5, 5],
          ],
        },
      ],
    };
    const t = setup({ initial });
    t.save();
    expect(t.saved().strokes).toHaveLength(1);
  });

  it('Cancel leaves at once when nothing was written, and asks first when something was', () => {
    const t = setup();
    fireEvent.click(screen.getByRole('button', { name: page.cancel }));
    expect(t.onCancel).toHaveBeenCalledTimes(1);
    t.draw('pen', [
      [10, 10],
      [40, 40],
    ]);
    fireEvent.click(screen.getByRole('button', { name: page.cancel }));
    expect(t.onCancel).toHaveBeenCalledTimes(1);
    expect(screen.getByText(page.discardTitle)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: page.discardAction }));
    expect(t.onCancel).toHaveBeenCalledTimes(2);
  });

  it('a finger scrolls the page instead of drawing, and the surface keeps touch-action none for the pen', () => {
    const t = setup();
    const scroller = document.querySelector('.pen-scroll') as HTMLElement;
    scroller.scrollTop = 100;
    act(() => {
      fireEvent(
        t.surface,
        new FakePointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientY: 200 }),
      );
      fireEvent(
        t.surface,
        new FakePointerEvent('pointermove', { bubbles: true, pointerType: 'touch', clientY: 150 }),
      );
    });
    expect(scroller.scrollTop).toBe(150);
    t.save();
    expect(t.saved().strokes).toHaveLength(0);
  });

  it('shows a failed save and keeps the writing', () => {
    setup({ error: 'The writing could not be saved. Try again.' });
    expect(screen.getByRole('alert').textContent).toContain('could not be saved');
  });
});

describe('unsaved writing on the pen page is not lost', () => {
  const stroke: Array<[number, number]> = [
    [10, 10],
    [40, 40],
  ];
  const existing: InkDoc = {
    v: 1,
    width: 1000,
    height: 600,
    lineHeight: 52,
    strokes: [
      {
        pts: [
          [10, 10, 0.5, 0],
          [40, 40, 0.5, 5],
        ],
      },
    ],
  };
  let back: jest.SpyInstance;
  beforeEach(() => {
    back = jest.spyOn(window.history, 'back').mockImplementation(() => undefined);
  });
  afterEach(() => back.mockRestore());

  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const browserBack = () => act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
  const reloadAsked = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('reload and tab close ask only when there is unsaved writing, and keep nothing in storage', () => {
    const t = setup({ initial: existing });
    expect(reloadAsked()).toBe(false);
    t.draw('pen', stroke);
    expect(reloadAsked()).toBe(true);
    click(page.undo);
    expect(reloadAsked()).toBe(false);
    expect(window.sessionStorage.length + window.localStorage.length).toBe(0);
  });

  it('browser Back with writing asks first; Cancel in the question stays, Discard leaves once', () => {
    const t = setup();
    t.draw('pen', stroke);
    const push = jest.spyOn(window.history, 'pushState');
    browserBack();
    expect(t.onCancel).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledTimes(1); // the page's history entry is put back
    expect(screen.getByText(page.discardTitle)).toBeTruthy();
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: staffCopy.kit.cancel }),
    );
    expect(screen.queryByText(page.discardTitle)).toBeNull();
    browserBack();
    click(page.discardAction);
    expect(t.onCancel).toHaveBeenCalledTimes(1);
    expect(back).toHaveBeenCalledTimes(1);
    push.mockRestore();
  });

  it('browser Back with nothing new closes at once', () => {
    const t = setup({ initial: existing });
    browserBack();
    expect(t.onCancel).toHaveBeenCalledTimes(1);
  });

  it('browser Back while saving neither closes the page nor asks', () => {
    const t = setup({ saving: true });
    browserBack();
    expect(t.onCancel).not.toHaveBeenCalled();
    expect(screen.queryByText(page.discardTitle)).toBeNull();
  });

  it('undo then draw again is still a change: Cancel asks', () => {
    const t = setup({ initial: existing });
    click(page.undo);
    t.draw('pen', stroke);
    click(page.cancel);
    expect(t.onCancel).not.toHaveBeenCalled();
    expect(screen.getByText(page.discardTitle)).toBeTruthy();
  });

  it('a clean Cancel takes the history entry of the page with it', () => {
    const t = setup();
    click(page.cancel);
    expect(t.onCancel).toHaveBeenCalledTimes(1);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('the shell Back button and links ask first', () => {
    const t = setup();
    t.draw('pen', stroke);
    const action = jest.fn();
    act(() => runWithLeaveGuard(action));
    expect(action).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: staffCopy.hqUi.unsaved.title })).toBeTruthy();
    click(staffCopy.hqUi.unsaved.leave);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('a palm on the screen does not scroll the page while the pen is writing', () => {
    const t = setup();
    const scroller = document.querySelector('.pen-scroll') as HTMLElement;
    scroller.scrollTop = 100;
    const fire = (type: string, pointerType: string, pointerId: number, clientY: number) =>
      fireEvent(
        t.surface,
        new FakePointerEvent(type, { bubbles: true, pointerType, pointerId, clientY }),
      );
    // the palm lands first, then the pen, then another finger
    fire('pointerdown', 'touch', 2, 300);
    fire('pointerdown', 'pen', 1, 100);
    fire('pointermove', 'touch', 2, 250);
    fire('pointerdown', 'touch', 3, 400);
    fire('pointermove', 'touch', 3, 350);
    expect(scroller.scrollTop).toBe(100);
    fire('pointerup', 'pen', 1, 100);
    t.save();
    expect(t.saved().strokes).toHaveLength(1);
  });
});
