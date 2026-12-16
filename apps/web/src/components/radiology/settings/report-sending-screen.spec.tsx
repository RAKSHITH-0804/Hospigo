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

describe('Settings, Radiology, Report sending', () => {
  it('shows the switch as On by default and saves the change', async () => {
    api.saveRadiologySettings.mockResolvedValue({ ok: true, data: { autoSend: false } });
    render(<ReportSendingScreen initial={{ autoSend: true }} initialErrorCode={null} />);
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
    render(<ReportSendingScreen initial={{ autoSend: true }} initialErrorCode={null} />);
    fireEvent.click(screen.getByRole('switch', { name: copy.autoSendLabel }));
    expect(await screen.findByText(copy.saveError, { exact: false })).toBeTruthy();
    expect(
      screen.getByRole('switch', { name: copy.autoSendLabel }).getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('shows a retry when the setting could not be loaded', async () => {
    api.loadRadiologySettings.mockResolvedValue({ ok: true, data: { autoSend: false } });
    render(<ReportSendingScreen initial={null} initialErrorCode="UNAVAILABLE" />);
    fireEvent.click(await screen.findByRole('button'));
    await waitFor(() =>
      expect(
        screen.getByRole('switch', { name: copy.autoSendLabel }).getAttribute('aria-checked'),
      ).toBe('false'),
    );
  });
});
