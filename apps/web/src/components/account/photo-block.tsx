'use client';

import { useId, useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import { PhotoCropper } from '@/components/account/photo-cropper';
import { UserAvatar } from '@/components/account/user-avatar';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { photoConfig, type PhotoKind } from '@/config/photo';
import { staffCopy } from '@/config/staff-copy';
import { removePhoto, uploadPhoto } from '@/lib/photo/client';
import { staffErrorMessage } from '@/lib/staff/errors';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';

const copy = staffCopy.account.photo;

/** JPEG starts FF D8 FF; PNG starts 89 50 4E 47 0D 0A 1A 0A. */
async function looksLikeJpegOrPng(file: File): Promise<boolean> {
  const head = await new Promise<Uint8Array>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => resolve(new Uint8Array());
    reader.readAsArrayBuffer(file.slice(0, 8));
  });
  const jpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => head[i] === b);
  return jpeg || png;
}

/**
 * Add, change or remove my own photo (hospital staff and HQ staff). The chosen picture is cropped to
 * a square in the browser, then sent; the API checks the real bytes. Without a photo the initials stay.
 */
export function PhotoBlock({
  kind,
  userId,
  name,
  photoVersion,
  subtitle,
  children,
}: {
  /** A short line under the name (for example the role). */
  subtitle?: string;
  /** Read-only facts shown beside the person in the identity card. */
  children?: ReactNode;
  kind: PhotoKind;
  userId: string;
  name: string;
  photoVersion: string | null;
}) {
  const router = useRouter();
  const hintId = useId();
  const hint = kind === 'HQ' ? copy.descriptionHq : copy.description;
  const input = useRef<HTMLInputElement>(null);
  const [version, setVersion] = useState(photoVersion);
  const [chosen, setChosen] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  async function choose(file: File | undefined) {
    setMessage(null);
    if (!file) {
      return;
    }
    if (file.size > photoConfig.maxFileBytes) {
      setMessage({ kind: 'error', text: copy.errors.TOO_BIG! });
      return;
    }
    // the real first bytes decide, never the name or the type the browser claims (a GIF is refused here, not turned into a JPEG)
    if (!(await looksLikeJpegOrPng(file))) {
      setMessage({ kind: 'error', text: copy.errors.NOT_AN_IMAGE! });
      return;
    }
    setChosen(file);
  }

  async function send(cropped: File) {
    setChosen(null);
    setBusy(true);
    const result = await uploadPhoto(kind, cropped);
    setBusy(false);
    if (result.ok) {
      setVersion(result.data.sha256.slice(0, 12));
      setMessage({ kind: 'ok', text: copy.saved });
      router.refresh();
      return;
    }
    const reason = result.status === 400 ? result.reason : undefined;
    setMessage({
      kind: 'error',
      text: (reason ? copy.errors[reason] : undefined) ?? staffErrorMessage(result),
    });
  }

  async function remove() {
    setBusy(true);
    setMessage(null);
    const result = await removePhoto(kind);
    setBusy(false);
    if (result.ok) {
      setVersion(null);
      setMessage({ kind: 'ok', text: copy.removed });
      router.refresh();
    } else {
      setMessage({ kind: 'error', text: staffErrorMessage(result) });
    }
  }

  return (
    <section className="settings-block profile-identity" aria-label={copy.title}>
      <div className="profile-person">
        <UserAvatar
          name={name}
          userId={userId}
          photoVersion={version}
          kind={kind}
          className="profile-avatar"
        />
        <div className="profile-person-text">
          <h2 className="type-heading font-semibold">{name}</h2>
          {subtitle ? <p className="type-label text-muted-foreground">{subtitle}</p> : null}
          <div className="profile-photo-actions">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              title={hint}
              aria-describedby={hintId}
              onClick={() => input.current?.click()}
            >
              <Camera aria-hidden="true" />
              {version ? copy.change : copy.add}
            </Button>
            {version ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void remove()}
              >
                {copy.remove}
              </Button>
            ) : null}
          </div>
          <p id={hintId} className="sr-only">
            {hint}
          </p>
        </div>
      </div>
      {children ? <div className="profile-facts">{children}</div> : null}
      <input
        ref={input}
        type="file"
        hidden
        accept={photoConfig.accept}
        aria-label={copy.fileLabel}
        onChange={(event) => {
          void choose(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      {message ? (
        <Alert tone={message.kind === 'ok' ? 'success' : 'danger'}>{message.text}</Alert>
      ) : null}
      {chosen ? (
        <PhotoCropper
          file={chosen}
          onCancel={() => setChosen(null)}
          onDone={(cropped) => void send(cropped)}
          onUnreadable={(reason) => {
            setChosen(null);
            setMessage({ kind: 'error', text: copy.errors[reason]! });
          }}
        />
      ) : null}
    </section>
  );
}
