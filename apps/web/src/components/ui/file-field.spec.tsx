import { readFileSync } from 'fs';
import { join } from 'path';
import { fireEvent, render, screen } from '@testing-library/react';
import { ImportsScreen } from '@/components/settings/imports-screen';
import { FileField } from '@/components/ui/form-blocks';
import { importScreenConfig } from '@/config/imports';
import { staffCopy } from '@/config/staff-copy';

const words = staffCopy.pharmacy.form;
const sheet = join(__dirname, '../../app/form-blocks.css');
const css = readFileSync(sheet, 'utf8').replace(/\r\n/g, '\n');

describe('FileField as a form field', () => {
  it('keeps the label, accept, required mark and hint on the real input', () => {
    render(
      <FileField
        label="Report file"
        accept=".pdf"
        file={null}
        onChange={jest.fn()}
        required
        hint="PDF only"
      />,
    );
    const input = screen.getByLabelText('Report file', { exact: false }) as HTMLInputElement;
    expect(input.type).toBe('file');
    expect(input.getAttribute('accept')).toBe('.pdf');
    expect(input.getAttribute('aria-required')).toBe('true');
    expect(document.getElementById(input.getAttribute('aria-describedby')!)!.textContent).toBe(
      'PDF only',
    );
  });

  it('opens the chooser from the button, which is not a second stop for the keyboard', () => {
    render(<FileField label="Excel file" file={null} onChange={jest.fn()} />);
    const input = screen.getByLabelText('Excel file') as HTMLInputElement;
    const click = jest.spyOn(input, 'click').mockImplementation(() => undefined);
    const button = screen.getByText(words.chooseFile);
    expect(button.getAttribute('tabindex')).toBe('-1');
    expect(input.getAttribute('tabindex')).toBeNull();
    fireEvent.click(button);
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('disables both, and marks a refused file', () => {
    render(<FileField label="Excel file" file={null} onChange={jest.fn()} disabled error="No" />);
    const input = screen.getByLabelText('Excel file') as HTMLInputElement;
    expect(input.disabled).toBe(true);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect((screen.getByText(words.chooseFile) as HTMLButtonElement).disabled).toBe(true);
  });

  it('is as tall as the other fields, touch sized on phones, with a ring on keyboard focus', () => {
    expect(css).toMatch(/\.file-field-row \{[^}]*min-height: var\(--size-input-height/);
    expect(css).toMatch(
      /\(pointer: coarse\) \{\n\s*\.file-field-row \{\n\s*min-height: var\(--size-touch\)/,
    );
    expect(css).toContain('.file-field-row:has(.file-field-input:focus-visible)');
  });
});

describe('the upload lists file field', () => {
  it('uses the shared field, with the same accepted files', () => {
    render(
      <ImportsScreen
        initial={{ items: [], total: 0, page: 1, pageSize: 10 }}
        initialErrorCode={null}
        allowPrices
      />,
    );
    const input = screen.getByLabelText(staffCopy.imports.fileLabel) as HTMLInputElement;
    expect(input.className).toContain('file-field-input');
    expect(input.getAttribute('accept')).toBe(importScreenConfig.accept);
    expect(screen.getByText(words.noFile)).toBeTruthy();
  });
});
