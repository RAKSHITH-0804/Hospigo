import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WhatsappSenderBlock } from '@/components/admin/whatsapp-sender-block';
import { staffCopy } from '@/config/staff-copy';

const load = jest.fn();
const save = jest.fn();
const clear = jest.fn();
jest.mock('@/lib/indigo/library', () => ({
  loadWhatsappSender: (...a: unknown[]) => load(...a),
  saveWhatsappSender: (...a: unknown[]) => save(...a),
  clearWhatsappSender: (...a: unknown[]) => clear(...a),
}));

const copy = staffCopy.setup.whatsapp;
const none = { channel: 'WHATSAPP', state: 'NOT_SET_UP', endsWith: null } as const;
const on = { channel: 'WHATSAPP', state: 'ON', endsWith: '4417' } as const;

beforeEach(() => {
  jest.resetAllMocks();
  load.mockResolvedValue({ ok: true, data: none });
});

describe('Indigo console: the hospital WhatsApp number', () => {
  it('shows the status and sends the number and the credentials once; the credentials field is emptied and never filled', async () => {
    save.mockResolvedValue({ ok: true, data: on });
    render(<WhatsappSenderBlock hospitalId="h1" />);
    expect(await screen.findByText(copy.stateNotSetUp)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(copy.numberLabel), {
      target: { value: '+91 83622 24417' },
    });
    const field = screen.getByLabelText(copy.credentialsLabel) as HTMLInputElement;
    expect(field.type).toBe('password');
    fireEvent.change(field, { target: { value: 'provider-credential-1' } });
    fireEvent.click(screen.getByRole('button', { name: copy.save }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith('h1', {
        senderNumber: '+91 83622 24417',
        credentials: 'provider-credential-1',
        enabled: true,
      }),
    );
    expect(await screen.findByText(copy.stateOn.replace('{digits}', '4417'))).toBeTruthy();
    expect((screen.getByLabelText(copy.credentialsLabel) as HTMLInputElement).value).toBe('');
    expect(document.body.textContent).not.toContain('provider-credential-1');
  });

  it('keeps the stored credentials when none are typed, and can remove the number', async () => {
    load.mockResolvedValue({ ok: true, data: on });
    save.mockResolvedValue({ ok: true, data: { ...on, state: 'OFF' } });
    clear.mockResolvedValue({ ok: true, data: none });
    render(<WhatsappSenderBlock hospitalId="h1" />);
    await screen.findByText(copy.stateOn.replace('{digits}', '4417'));
    fireEvent.change(screen.getByLabelText(copy.numberLabel), {
      target: { value: '+918362224417' },
    });
    fireEvent.click(screen.getByRole('button', { name: copy.save }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith('h1', { senderNumber: '+918362224417', enabled: true }),
    );
    fireEvent.click(screen.getByRole('button', { name: copy.clear }));
    expect(await screen.findByText(copy.cleared)).toBeTruthy();
  });

  it('says plainly when the server has no key to keep credentials with', async () => {
    save.mockResolvedValue({ ok: false, status: 503, code: 'UNKNOWN' });
    render(<WhatsappSenderBlock hospitalId="h1" />);
    await screen.findByText(copy.stateNotSetUp);
    fireEvent.change(screen.getByLabelText(copy.numberLabel), {
      target: { value: '+918362224417' },
    });
    fireEvent.change(screen.getByLabelText(copy.credentialsLabel), {
      target: { value: 'provider-credential-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: copy.save }));
    expect(await screen.findByText(copy.keyMissing)).toBeTruthy();
  });
});
