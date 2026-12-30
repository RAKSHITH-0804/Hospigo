'use client';

import { ArrowLeft, Check, Pencil, Shield, ChevronDown, Undo2, X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { CardHeading } from '@/components/settings/page-title';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { PageHeader } from '@/components/ui/page-header';
import { penConfig } from '@/config/pen';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import { useUnsavedGuard } from '@/lib/use-unsaved-guard';
import { setCrumbOverride } from '@/lib/nav/crumb-override';
import {
  emptyDoc,
  hasWriting,
  linesFor,
  mayWrite,
  widthAt,
  withoutLastStroke,
  type InkDoc,
  type InkPoint,
} from '@/lib/opd/ink';

const copy = staffCopy.opd.clinical.consult;
const page = copy.penPage;

/**
 * The full writing page for one block (Symptoms, Diagnosis or Advice). Ruled lines, scrollable; the page grows by
 * adding lines as the doctor writes. Only the pen draws: touch and a resting palm never do, and a mouse draws only when
 * the hospital allows it. A finger scrolls the page (done here by hand, because the surface keeps touch-action none so
 * the pen is never taken for a pan). Every stroke keeps its points (x, y, pressure, time); the line is smoothed on screen.
 */
export function PenWritingPage({
  header,
  title,
  patientLine,
  receptionLine,
  initial,
  allowMouse,
  convertOn,
  saving,
  error,
  onSave,
  onCancel,
}: {
  /** The patient card under the page title; it takes the place of the patient line. */
  header?: ReactNode;
  title: string;
  patientLine: ReactNode;
  receptionLine: string | null;
  initial: InkDoc | null;
  allowMouse: boolean;
  convertOn: boolean;
  saving: boolean;
  error: string | null;
  onSave: (doc: InkDoc) => void;
  onCancel: () => void;
}) {
  const docRef = useRef<InkDoc>(
    initial ? (JSON.parse(JSON.stringify(initial)) as InkDoc) : emptyDoc(penConfig.pageWidthPx),
  );
  // the strokes the page opened with: anything else on it is unsaved writing
  const start = useRef(docRef.current.strokes);
  const [lines, setLines] = useState(() =>
    Math.max(penConfig.startLines, Math.ceil((initial?.height ?? 0) / penConfig.lineHeightPx)),
  );
  const [strokeCount, setStrokeCount] = useState(docRef.current.strokes.length);
  const [scale, setScale] = useState(1);
  // the height of the framed pad: the ruled sheet always fills it, so no part of the frame refuses the pen
  const [padHeight, setPadHeight] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<{ id: number; stroke: InkPoint[] } | null>(null);
  const scrolling = useRef<{ id: number; y: number } | null>(null);
  const t0 = useRef<number | null>(null);
  const dirtyRef = useRef(false);
  const savingRef = useRef(saving);
  savingRef.current = saving;
  const closed = useRef(false);

  const cssHeight = Math.max(lines * penConfig.lineHeightPx * scale, padHeight);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      return;
    }
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = getComputedStyle(canvas).color;
    for (const stroke of docRef.current.strokes) {
      drawSegments(ctx, stroke.pts, 0);
    }
  }, [scale]);

  // the writing page takes the place of a long screen: it opens at its own top
  const pageRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    pageRef.current?.scrollIntoView?.({ block: 'start' });
  }, []);

  // the page scale follows the width the page is shown at
  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) {
      return;
    }
    const measure = () => {
      setScale(Math.max(sheet.clientWidth, 1) / penConfig.pageWidthPx);
      const pad = scrollRef.current;
      if (pad) {
        const least = parseFloat(getComputedStyle(pad).minHeight) || 0;
        setPadHeight(Math.max(least - (pad.offsetHeight - pad.clientHeight), 0));
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(sheet);
    return () => observer.disconnect();
  }, []);

  // the picture is sized (and redrawn) whenever the scale or the number of lines changes
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(Math.round(penConfig.pageWidthPx * scale * dpr), 1);
    canvas.height = Math.max(Math.round(cssHeight * dpr), 1);
    redraw();
  }, [scale, cssHeight, redraw]);

  useEffect(() => {
    setCrumbOverride(page.crumb);
    return () => setCrumbOverride(null);
  }, []);

  // the browser's Back button closes this page without losing the consultation behind it; unsaved writing is
  // asked about first (the page's history entry is put back while the question is open)
  useEffect(() => {
    if (!window.history.state?.penPage) {
      window.history.pushState({ penPage: true }, '');
    }
    const onPop = () => {
      if (closed.current) {
        return;
      }
      if (dirtyRef.current || savingRef.current) {
        window.history.pushState({ penPage: true }, '');
        if (!savingRef.current) {
          setLeaving(true);
        }
        return;
      }
      onCancel();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  function pointOf(event: {
    clientX: number;
    clientY: number;
    pressure: number;
    timeStamp: number;
  }): InkPoint {
    const rect = canvasRef.current!.getBoundingClientRect();
    t0.current ??= event.timeStamp;
    const safeScale = scale > 0 ? scale : 1;
    return [
      Math.round(((event.clientX - rect.left) / safeScale) * 10) / 10,
      Math.round(((event.clientY - rect.top) / safeScale) * 10) / 10,
      Math.round((event.pressure || 0.5) * 100) / 100,
      Math.round(event.timeStamp - t0.current),
    ];
  }

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (saving) {
      return;
    }
    if (!mayWrite(event.pointerType, allowMouse)) {
      // a finger (or a palm) never draws: a finger scrolls the page, but not while the pen is writing
      if (event.pointerType === 'touch' && !drawing.current) {
        scrolling.current = { id: event.pointerId, y: event.clientY };
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    // a palm that landed before the pen must not drag the page under it
    scrolling.current = null;
    drawing.current = { id: event.pointerId, stroke: [pointOf(event.nativeEvent)] };
    const ctx = canvasRef.current!.getContext('2d')!;
    ctx.lineCap = 'round';
    ctx.strokeStyle = getComputedStyle(canvasRef.current!).color;
    ctx.setTransform(
      (window.devicePixelRatio || 1) * scale,
      0,
      0,
      (window.devicePixelRatio || 1) * scale,
      0,
      0,
    );
  }

  function onPointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const s = scrolling.current;
    if (s && s.id === event.pointerId) {
      if (scrollRef.current) {
        scrollRef.current.scrollTop -= (event.clientY - s.y) * penConfig.fingerScrollFactor;
      }
      s.y = event.clientY;
      return;
    }
    const d = drawing.current;
    if (!d || d.id !== event.pointerId) {
      return;
    }
    event.preventDefault();
    const events = event.nativeEvent.getCoalescedEvents?.() ?? [];
    const sources = events.length > 0 ? events : [event.nativeEvent];
    const ctx = canvasRef.current!.getContext('2d');
    for (const e of sources) {
      const p = pointOf(e);
      const last = d.stroke[d.stroke.length - 1] as InkPoint;
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < penConfig.minPointDistancePx) {
        continue;
      }
      d.stroke.push(p);
      if (ctx) {
        drawSegments(ctx, d.stroke, Math.max(d.stroke.length - 3, 0));
      }
      const grown = linesFor(lines, p[1]);
      if (grown !== lines) {
        setLines(grown);
      }
    }
  }

  function finish(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (scrolling.current?.id === event.pointerId) {
      scrolling.current = null;
      return;
    }
    const d = drawing.current;
    if (!d || d.id !== event.pointerId) {
      return;
    }
    drawing.current = null;
    docRef.current = {
      ...docRef.current,
      strokes: [...docRef.current.strokes, { pts: d.stroke }],
    };
    setStrokeCount(docRef.current.strokes.length);
    redraw();
  }

  function undo() {
    docRef.current = withoutLastStroke(docRef.current);
    setStrokeCount(docRef.current.strokes.length);
    redraw();
  }

  function clearPage() {
    docRef.current = { ...docRef.current, strokes: [] };
    setStrokeCount(0);
    redraw();
  }

  function save() {
    onSave({
      ...docRef.current,
      width: penConfig.pageWidthPx,
      // writing on the lines that only fill the frame counts too
      height:
        Math.max(
          lines,
          ...docRef.current.strokes.flatMap((s) =>
            s.pts.map((p) => Math.ceil(p[1] / penConfig.lineHeightPx)),
          ),
        ) * penConfig.lineHeightPx,
      lineHeight: penConfig.lineHeightPx,
    });
  }

  // compared stroke by stroke: undo and draw again keeps the count but is still a change
  const strokes = docRef.current.strokes;
  const dirty =
    strokes.length !== start.current.length || strokes.some((s, i) => s !== start.current[i]);
  dirtyRef.current = dirty;
  // reload, closing the tab, links and the shell's Back button ask too
  const { dialog: leaveDialog } = useUnsavedGuard(dirty);

  /** Closes the page and takes its history entry with it, so the next Back is not a dead press. */
  function close() {
    closed.current = true;
    onCancel();
    window.history.back();
  }
  function cancel() {
    if (dirty) {
      setLeaving(true);
      return;
    }
    close();
  }

  const style = { '--pen-line': `${penConfig.lineHeightPx * scale}px` } as CSSProperties;
  return (
    <div ref={pageRef} className="pen-page" data-testid="pen-page">
      <PageHeader
        title={page.kicker}
        actions={
          <Button
            type="button"
            variant="outline"
            className="touch-target"
            disabled={saving}
            onClick={cancel}
          >
            <ArrowLeft aria-hidden="true" />
            {page.back}
          </Button>
        }
      />
      {header ?? <p className="type-label text-muted-foreground">{patientLine}</p>}
      <section className="ui-panel pen-panel" aria-label={title}>
        <div className="ui-panel-head">
          <CardHeading className="ui-panel-title">{title}</CardHeading>
        </div>
        <div className="pen-toolbar">
          <div className="pen-actions">
            <Button
              type="button"
              variant="outline"
              className="touch-target"
              disabled={strokeCount === 0 || saving}
              onClick={undo}
            >
              <Undo2 aria-hidden="true" />
              {page.undo}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="touch-target"
              disabled={strokeCount === 0 || saving}
              onClick={clearPage}
            >
              <X aria-hidden="true" />
              {page.clearPage}
            </Button>
          </div>
          <p className="pen-hint">
            <Pencil aria-hidden="true" className="size-4" />
            {allowMouse ? page.onlyPenMouse : page.onlyPen}
          </p>
        </div>
        {receptionLine ? (
          <p className="reception-strip">
            <span>
              <strong>{copy.receptionNoted}</strong> · {receptionLine}
            </span>
          </p>
        ) : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div ref={scrollRef} className="pen-scroll">
          <div ref={sheetRef} className="pen-sheet" style={style}>
            <canvas
              ref={canvasRef}
              className="pen-canvas"
              style={{ height: `${cssHeight}px` }}
              aria-label={fill(page.surfaceLabel, { field: title.toLowerCase() })}
              data-has-writing={hasWriting(docRef.current) ? 'true' : 'false'}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={finish}
              onPointerCancel={finish}
            />
          </div>
        </div>
        <div className="pen-hints">
          <p className="pen-hint">
            <ChevronDown aria-hidden="true" className="size-4" />
            {page.scrollMore}
          </p>
          <p className="pen-hint">
            <Shield aria-hidden="true" className="size-4" />
            {convertOn ? page.convertNote : page.convertNoteOff}
          </p>
        </div>
        <div className="pen-foot">
          <Button
            type="button"
            variant="outline"
            className="touch-target"
            disabled={saving}
            onClick={cancel}
          >
            {page.cancel}
          </Button>
          <Button type="button" className="touch-target" disabled={saving} onClick={save}>
            <Check aria-hidden="true" className="size-4" />
            {saving ? page.saving : page.save}
          </Button>
        </div>
      </section>
      {leaving ? (
        <ConfirmDialog
          title={page.discardTitle}
          confirmLabel={page.discardAction}
          onCancel={() => setLeaving(false)}
          onConfirm={() => {
            setLeaving(false);
            close();
          }}
        >
          {page.discardBody}
        </ConfirmDialog>
      ) : null}
      {leaveDialog}
    </div>
  );
}

/** Draws the smoothed segments of a stroke from point `from`: a curve through the middle of each pair of points. */
function drawSegments(ctx: CanvasRenderingContext2D, pts: readonly InkPoint[], from: number) {
  if (pts.length === 1) {
    const p = pts[0] as InkPoint;
    ctx.beginPath();
    ctx.arc(p[0], p[1], widthAt(p[2]) / 2, 0, Math.PI * 2);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fill();
    return;
  }
  for (let i = Math.max(from, 1); i < pts.length; i += 1) {
    const prev = pts[i - 1] as InkPoint;
    const cur = pts[i] as InkPoint;
    const before = pts[i - 2];
    const startX = before ? (before[0] + prev[0]) / 2 : prev[0];
    const startY = before ? (before[1] + prev[1]) / 2 : prev[1];
    const endX = (prev[0] + cur[0]) / 2;
    const endY = (prev[1] + cur[1]) / 2;
    ctx.beginPath();
    ctx.lineWidth = widthAt((prev[2] + cur[2]) / 2);
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(prev[0], prev[1], endX, endY);
    ctx.stroke();
    if (i === pts.length - 1) {
      ctx.beginPath();
      ctx.moveTo(endX, endY);
      ctx.lineTo(cur[0], cur[1]);
      ctx.stroke();
    }
  }
}
