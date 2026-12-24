'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { photoConfig } from '@/config/photo';
import { staffCopy } from '@/config/staff-copy';
import { clampCrop, coverScale, cropToJpeg, type CropState } from '@/lib/photo/crop';

const copy = staffCopy.account.photo;
/** Arrow keys move the picture by this many pixels (the zoom slider and the mouse do the rest). */
const KEY_MOVE_PX = 12;

/**
 * Crops the chosen picture to a square in the browser (no library): drag to move, slider to zoom,
 * arrow keys to move. "Use this photo" hands back a new JPEG file; nothing is sent from here.
 */
export function PhotoCropper({
  file,
  onCancel,
  onDone,
  onUnreadable,
}: {
  file: File;
  onCancel: () => void;
  onDone: (cropped: File) => void;
  onUnreadable: (reason: 'UNREADABLE' | 'TOO_SMALL') => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [view, setView] = useState<number>(photoConfig.fallbackViewPx);
  const [crop, setCrop] = useState<CropState>({ zoom: 1, x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);

  useEffect(() => {
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);

  function onLoad() {
    const image = imageRef.current;
    if (!image) {
      return;
    }
    if (Math.min(image.naturalWidth, image.naturalHeight) < photoConfig.minSidePx) {
      onUnreadable('TOO_SMALL');
      return;
    }
    const measured = viewRef.current?.clientWidth ?? 0;
    setView(measured > 0 ? measured : photoConfig.fallbackViewPx);
    setNatural({ w: image.naturalWidth, h: image.naturalHeight });
  }

  function update(next: CropState) {
    if (natural) {
      setCrop(clampCrop(next, natural.w, natural.h, view, photoConfig.zoomMax));
    }
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { px: event.clientX, py: event.clientY, x: crop.x, y: crop.y };
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (d) {
      update({ ...crop, x: d.x + event.clientX - d.px, y: d.y + event.clientY - d.py });
    }
  }
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (typeof event.key !== 'string') return;
    const step: Record<string, [number, number]> = {
      ArrowLeft: [KEY_MOVE_PX, 0],
      ArrowRight: [-KEY_MOVE_PX, 0],
      ArrowUp: [0, KEY_MOVE_PX],
      ArrowDown: [0, -KEY_MOVE_PX],
    };
    const move = step[event.key];
    if (move) {
      event.preventDefault();
      update({ ...crop, x: crop.x + move[0], y: crop.y + move[1] });
    }
  }

  async function save() {
    const image = imageRef.current;
    if (!image || !natural) {
      return;
    }
    setSaving(true);
    const blob = await cropToJpeg(
      image,
      crop,
      view,
      photoConfig.outputSizePx,
      photoConfig.outputQuality,
    );
    setSaving(false);
    if (!blob) {
      onUnreadable('UNREADABLE');
      return;
    }
    onDone(new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
  }

  const scale = natural ? coverScale(natural.w, natural.h, view) * crop.zoom : 1;
  return (
    <Modal
      title={copy.cropTitle}
      onClose={onCancel}
      narrow
      footer={
        <>
          <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
            {copy.cropCancel}
          </Button>
          <Button type="button" onClick={() => void save()} disabled={!natural || saving}>
            {saving ? copy.saving : copy.cropSave}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-[var(--space-3)]">
        <p className="type-small text-muted-foreground">{copy.cropHint}</p>
        <div
          ref={viewRef}
          className="photo-crop-view"
          role="group"
          aria-label={copy.cropViewLabel}
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={() => {
            drag.current = null;
          }}
          onKeyDown={onKeyDown}
          data-testid="photo-crop-view"
        >
          {url ? (
            <img
              ref={imageRef}
              src={url}
              alt=""
              draggable={false}
              onLoad={onLoad}
              onError={() => onUnreadable('UNREADABLE')}
              style={
                natural
                  ? {
                      width: natural.w * scale,
                      height: natural.h * scale,
                      left: view / 2 + crop.x - (natural.w * scale) / 2,
                      top: view / 2 + crop.y - (natural.h * scale) / 2,
                    }
                  : { visibility: 'hidden' }
              }
            />
          ) : null}
          <span className="photo-crop-ring" aria-hidden="true" />
        </div>
        <label className="flex items-center gap-[var(--space-3)] type-label">
          <span>{copy.zoom}</span>
          <input
            type="range"
            className="flex-1"
            min={1}
            max={photoConfig.zoomMax}
            step={photoConfig.zoomStep}
            value={crop.zoom}
            disabled={!natural}
            onChange={(event) => update({ ...crop, zoom: Number(event.target.value) })}
          />
        </label>
      </div>
    </Modal>
  );
}
