import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import {
  CheckField,
  FileField,
  FormCard,
  FormGrid,
  ItemCell,
  ItemGrid,
  ItemRow,
} from '@/components/ui/form-blocks';
import { staffCopy } from '@/config/staff-copy';

describe('FormCard and FormGrid', () => {
  it('a card has a heading, a description and an action at the right of its header', () => {
    render(
      <FormCard
        title="Business profile"
        description="Printed on every bill"
        actions={<button>Show help</button>}
      >
        <FormGrid>
          <p>fields</p>
        </FormGrid>
      </FormCard>,
    );
    const card = screen.getByRole('region', { name: 'Business profile' });
    expect(within(card).getByRole('button', { name: 'Show help' })).toBeTruthy();
    expect(card.querySelector('.form-grid')).toBeTruthy();
  });
});

describe('CheckField', () => {
  it('puts the control on the same line as its label, and the help text under it', () => {
    render(
      <CheckField label="An order must be approved" help="Someone else approves it first">
        <input type="checkbox" aria-label="An order must be approved" />
      </CheckField>,
    );
    const line = document.querySelector('.check-field-line')!;
    expect(within(line as HTMLElement).getByRole('checkbox')).toBeTruthy();
    expect(line.textContent).toContain('An order must be approved');
    expect(document.querySelector('.check-field-help')!.textContent).toBe(
      'Someone else approves it first',
    );
  });
});

describe('ItemGrid', () => {
  it('shows the column headings ONCE and one row per item, with the heading of each cell for a phone', () => {
    render(
      <ItemGrid
        label="Items"
        columns={[
          { id: 'm', label: 'Medicine' },
          { id: 'q', label: 'Quantity', align: 'end' },
          { id: 'r', label: 'Remove', hiddenLabel: true },
        ]}
      >
        {['A', 'B', 'C'].map((name) => (
          <ItemRow key={name}>
            <ItemCell label="Medicine">{name}</ItemCell>
            <ItemCell label="Quantity" align="end">
              1
            </ItemCell>
            <ItemCell label="Remove">x</ItemCell>
          </ItemRow>
        ))}
      </ItemGrid>,
    );
    expect(screen.getAllByRole('columnheader')).toHaveLength(3);
    expect(screen.getAllByRole('columnheader', { name: 'Medicine' })).toHaveLength(1);
    // header row + 3 item rows
    expect(screen.getAllByRole('row')).toHaveLength(4);
    expect(document.querySelectorAll('.item-cell[data-label="Medicine"]')).toHaveLength(3);
    // the remove column heading is for screen readers only
    expect(document.querySelector('.item-head-cell.visually-hidden')!.textContent).toBe('Remove');
  });
});

describe('FileField', () => {
  const copy = staffCopy.pharmacy.form;
  function Harness() {
    const [file, setFile] = useState<File | null>(null);
    return <FileField label="Excel file" file={file} onChange={setFile} />;
  }

  it('hides the raw chooser: a button, and "no file chosen" until a file is picked, then its name', () => {
    render(<Harness />);
    expect(screen.getByText(copy.chooseFile)).toBeTruthy();
    expect(screen.getByText(copy.noFile)).toBeTruthy();
    const input = screen.getByLabelText('Excel file') as HTMLInputElement;
    expect(input.className).toContain('file-field-input');
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'opening-stock.xlsx')] },
    });
    expect(screen.getByText('opening-stock.xlsx')).toBeTruthy();
    expect(screen.queryByText(copy.noFile)).toBeNull();
  });
});
