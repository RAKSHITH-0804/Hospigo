import { readFileSync } from 'fs';
import { join } from 'path';
import { fireEvent, render, screen } from '@testing-library/react';
import { ReportUploadForm } from '@/components/radiology/report-forms';
import { staffCopy } from '@/config/staff-copy';

const css = readFileSync(join(__dirname, '../../app/kit.css'), 'utf8').replace(/\r\n/g, '\n');

describe('native file chooser style', () => {
  it('styles the box and the choose-file button, leaving hidden choosers alone', () => {
    expect(css).toContain(
      "input[type='file']:not([hidden], .sr-only, .file-field-input, .upload-file-input) {",
    );
    expect(css).toContain("input[type='file']::file-selector-button {");
  });

  it('gives the button a touch-sized height on phones and touch screens', () => {
    expect(css).toMatch(
      /\(pointer: coarse\) \{\n\s*input\[type='file'\]::file-selector-button \{\n\s*min-height: var\(--size-touch\);/,
    );
  });

  it('shows a long chosen report name in full, where it can wrap', () => {
    render(
      <ReportUploadForm studyId="s1" replacing={false} onSaved={jest.fn()} onCancel={jest.fn()} />,
    );
    const name = `${'a-very-long-report-file-name-'.repeat(6)}.pdf`;
    fireEvent.change(
      screen.getByLabelText(staffCopy.radiology.reports.fileLabel, { exact: false }),
      {
        target: { files: [new File(['x'], name, { type: 'application/pdf' })] },
      },
    );
    expect(screen.getByText(name).className).toContain('break-all');
  });
});
