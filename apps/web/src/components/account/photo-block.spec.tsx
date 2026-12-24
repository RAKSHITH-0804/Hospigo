import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PhotoBlock } from '@/components/account/photo-block';
import { staffCopy } from '@/config/staff-copy';

const refresh = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
const upload = jest.fn();
const remove = jest.fn();
jest.mock('@/lib/photo/client', () => ({
  uploadPhoto: (...a: unknown[]) => upload(...a),
  removePhoto: (...a: unknown[]) => remove(...a),
}));
// the real cropper needs a canvas: here it just hands a cropped file back
jest.mock('@/components/account/photo-cropper', () => ({
  PhotoCropper: ({
    file,
    onDone,
    onCancel,
  }: {
    file: File;
    onDone: (f: File) => void;
    onCancel: () => void;
  }) => (
    <div>
      <span>cropping {file.name}</span>
      <button onClick={() => onDone(new File(['x'], 'photo.jpg', { type: 'image/jpeg' }))}>
        crop-done
      </button>
      <button onClick={onCancel}>crop-cancel</button>
    </div>
  ),
}));

const copy = staffCopy.account.photo;
const PNG_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00];
const png = (name = 'me.png') => new File([new Uint8Array(PNG_BYTES)], name, { type: 'image/png' });
const pick = (file: File) =>
  fireEvent.change(screen.getByLabelText(copy.fileLabel), { target: { files: [file] } });

beforeEach(() => jest.resetAllMocks());

describe('PhotoBlock', () => {
  it('without a photo offers Add photo only; after upload offers Change and Remove', async () => {
    upload.mockResolvedValue({ ok: true, data: { sha256: 'f'.repeat(64) } });
    render(<PhotoBlock kind="HOSPITAL" userId="u1" name="Asha Rao" photoVersion={null} />);
    expect(screen.getByRole('button', { name: copy.add })).toBeTruthy();
    expect(screen.queryByRole('button', { name: copy.remove })).toBeNull();
    pick(png());
    fireEvent.click(await screen.findByText('crop-done'));
    await waitFor(() => expect(screen.getByText(copy.saved)).toBeTruthy());
    expect(upload).toHaveBeenCalledWith('HOSPITAL', expect.any(File));
    expect(screen.getByRole('button', { name: copy.change })).toBeTruthy();
    expect(screen.getByRole('button', { name: copy.remove })).toBeTruthy();
    expect(refresh).toHaveBeenCalled();
  });

  it('removes the photo and goes back to the initials', async () => {
    remove.mockResolvedValue({ ok: true, data: { ok: true } });
    render(<PhotoBlock kind="HQ" userId="h1" name="Ravi K" photoVersion="abc" />);
    fireEvent.click(screen.getByRole('button', { name: copy.remove }));
    await waitFor(() => expect(screen.getByText(copy.removed)).toBeTruthy());
    expect(remove).toHaveBeenCalledWith('HQ');
    expect(screen.getByRole('button', { name: copy.add })).toBeTruthy();
  });

  it('says why a picture was refused, in plain words', async () => {
    upload.mockResolvedValue({
      ok: false,
      status: 400,
      code: 'SETTINGS_INVALID',
      field: 'file',
      reason: 'NOT_AN_IMAGE',
    });
    render(<PhotoBlock kind="HOSPITAL" userId="u1" name="Asha Rao" photoVersion={null} />);
    pick(png());
    fireEvent.click(await screen.findByText('crop-done'));
    expect(await screen.findByText(copy.errors.NOT_AN_IMAGE!)).toBeTruthy();
  });

  it('refuses a file over 2 MB before any crop or upload, and Cancel sends nothing', async () => {
    render(<PhotoBlock kind="HOSPITAL" userId="u1" name="Asha Rao" photoVersion={null} />);
    const big = png('big.jpg');
    Object.defineProperty(big, 'size', { value: 3 * 1024 * 1024 });
    pick(big);
    expect(screen.getByText(copy.errors.TOO_BIG!)).toBeTruthy();
    expect(screen.queryByText('crop-done')).toBeNull();
    pick(png('ok.jpg'));
    fireEvent.click(await screen.findByText('crop-cancel'));
    expect(upload).not.toHaveBeenCalled();
  });

  it('decides by the first bytes: a GIF or a renamed text file is refused before any crop', async () => {
    render(<PhotoBlock kind="HOSPITAL" userId="u1" name="Asha Rao" photoVersion={null} />);
    pick(new File(['GIF89a......'], 'me.png', { type: 'image/png' }));
    expect(await screen.findByText(copy.errors.NOT_AN_IMAGE!)).toBeTruthy();
    pick(new File(['plain text'], 'me.jpg', { type: 'image/jpeg' }));
    expect(await screen.findByText(copy.errors.NOT_AN_IMAGE!)).toBeTruthy();
    expect(screen.queryByText('crop-done')).toBeNull();
    expect(upload).not.toHaveBeenCalled();
  });
});
