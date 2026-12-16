import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ReportSendingScreen } from '@/components/radiology/settings/report-sending-screen';
import { staffCopy } from '@/config/staff-copy';
import * as client from '@/lib/radiology/client';

jest.mock('@/lib/radiology/client');
jest.mock('@/components/settings/settings-help', () => ({
  SettingsHelp: () => null,
}));

const api = jest.mocked(client);
const copy = staffCopy.radiology.options;

beforeEach(() => {
  jest.resetAllMocks();
});

const WHATSAPP_ON = { channel: 'WHATSAPP', state: 'ON', endsWith: '4567' } as const;
const WHATSAPP_NONE = { channel: 'WHATSAPP', state: 'NOT_SET_UP', endsWith: null } as const;

describe('Settings, Radiology, Report sending', () => {
  it('shows the switch as On by default and saves the change', async () => {
    api.saveRadiologySettings.mockResolvedValue({
      ok: true,
      data: { autoSend: false, whatsapp: WHATSAPP_ON },
    });
    render(
      <ReportSendingScreen
        initial={{ autoSend: true, whatsapp: WHATSAPP_ON }}
        initialErrorCode={null}
      />,
    );
    const toggle = screen.getByRole('switch', { name: copy.autoSendLabel });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText(copy.autoSendHint)).toBeTruthy();
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(api.saveRadiologySettings).toHaveBeenCalledWith({ autoSend: false }),
    );
    expect(await screen.findByText(copy.saved)).toBeTruthy();
    expect(
      screen.getByRole('switch', { name: copy.autoSendLabel }).getAttribute('aria-checked'),
    ).toBe('false');
  });

  it('keeps the old state and says so when the change could not be saved', async () => {
    api.saveRadiologySettings.mockResolvedValue({ ok: false, status: 403, code: 'FORBIDDEN' });
    render(
      <ReportSendingScreen
        initial={{ autoSend: true, whatsapp: WHATSAPP_ON }}
        initialErrorCode={null}
      />,
    );
    fireEvent.click(screen.getByRole('switch', { name: copy.autoSendLabel }));
    expect(await screen.findByText(copy.saveError, { exact: false })).toBeTruthy();
    expect(
      screen.getByRole('switch', { name: copy.autoSendLabel }).getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('shows a retry when the setting could not be loaded', async () => {
    api.loadRadiologySettings.mockResolvedValue({
      ok: true,
      data: { autoSend: false, whatsapp: WHATSAPP_ON },
    });
    render(<ReportSendingScreen initial={null} initialErrorCode="UNAVAILABLE" />);
    fireEvent.click(await screen.findByRole('button'));
    await waitFor(() =>
      expect(
        screen.getByRole('switch', { name: copy.autoSendLabel }).getAttribute('aria-checked'),
      ).toBe('false'),
    );
  });

  it('shows whether the hospital WhatsApp number works, never more than its last digits', () => {
    const first = render(
      <ReportSendingScreen
        initial={{ autoSend: true, whatsapp: WHATSAPP_ON }}
        initialErrorCode={null}
      />,
    );
    expect(screen.getByText(copy.whatsapp.on.replace('{digits}', '4567'))).toBeTruthy();
    first.unmount();
    render(
      <ReportSendingScreen
        initial={{ autoSend: true, whatsapp: WHATSAPP_NONE }}
        initialErrorCode={null}
      />,
    );
    expect(screen.getByText(copy.whatsapp.notSetUp)).toBeTruthy();
  });
});
