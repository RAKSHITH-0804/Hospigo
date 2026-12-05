import ExcelJS from 'exceljs';
import {
  OPENING_REQUIRED,
  OPENING_STOCK_COLUMNS,
  OPENING_STOCK_CONFIG,
  type OpeningColumnKey,
} from './opening-stock.config';
import type { OpeningCells } from './opening-stock.rules';
import { cellValue, ImportFileError, normalizeHeader, type RawCell } from './xlsx-file';

export type OpeningSheetRow = { rowNumber: number; cells: OpeningCells };

/** Reads the first sheet of an opening-stock file: headings in row 1 (any order), empty rows skipped. */
export async function readOpeningSheet(buf: Buffer): Promise<OpeningSheetRow[]> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    throw new ImportFileError('NOT_XLSX');
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new ImportFileError('NO_SHEET');
  if (sheet.actualRowCount - 1 > OPENING_STOCK_CONFIG.maxRows) {
    throw new ImportFileError('TOO_MANY_ROWS');
  }
  const columns: Partial<Record<OpeningColumnKey, number>> = {};
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const raw = cell.value;
    const text =
      typeof raw === 'string'
        ? raw
        : raw && typeof raw === 'object' && 'richText' in raw
          ? raw.richText.map((p) => p.text).join('')
          : '';
    const heading = normalizeHeader(text);
    const def = OPENING_STOCK_COLUMNS.find((d) =>
      (d.aliases as readonly string[]).includes(heading),
    );
    if (def && columns[def.key] === undefined) columns[def.key] = colNumber;
  });
  const missing = OPENING_STOCK_COLUMNS.filter(
    (d) => OPENING_REQUIRED.includes(d.key) && columns[d.key] === undefined,
  );
  if (missing.length > 0) {
    throw new ImportFileError('MISSING_COLUMNS', missing.map((d) => d.header).join(', '));
  }
  const rows: OpeningSheetRow[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const cells = {} as Record<OpeningColumnKey, RawCell>;
    let any = false;
    for (const def of OPENING_STOCK_COLUMNS) {
      const col = columns[def.key];
      const value = col === undefined ? null : cellValue(row.getCell(col).value);
      cells[def.key] = value;
      if (value !== null) any = true;
    }
    if (any) rows.push({ rowNumber, cells });
  });
  if (rows.length === 0) throw new ImportFileError('NO_ROWS');
  return rows;
}
