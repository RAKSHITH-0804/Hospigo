/**
 * The plain-text bill for continuous (dot-matrix) paper: fixed columns, monospace, a set number of characters per line
 * (a pharmacy setting). Pure, so the alignment is tested without a database. Money is rupees with two decimals.
 */
export type BillTextData = {
  legalName: string;
  addressLines: string[];
  gstin: string | null;
  licences: string[];
  phone: string | null;
  saleNumber: string;
  dateText: string;
  timeText: string;
  customerName: string | null;
  doctorName: string | null;
  departmentName: string | null;
  duplicate: boolean;
  lines: Array<{
    quantity: number;
    unit: string;
    medicineName: string;
    manufacturer: string | null;
    batchNumber: string;
    expiryText: string;
    /** the price of ONE unit without GST */
    ratePaise: number;
    gstRateBp: number;
    lineTotalPaise: number;
  }>;
  gstPaise: number;
  discountPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  billedByName: string | null;
  footerText: string | null;
};

/** 12345 -> "123.45" (negative with a minus) */
export function rupees(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

const clip = (text: string, width: number) => (text.length > width ? text.slice(0, width) : text);
const left = (text: string, width: number) => clip(text, width).padEnd(width);
const right = (text: string, width: number) => clip(text, width).padStart(width);
const centre = (text: string, width: number) => {
  const t = clip(text, width);
  return ' '.repeat(Math.floor((width - t.length) / 2)) + t;
};

/** Wrap a text into lines no longer than `width` (a word longer than the width is cut). */
export function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const w = word.length > width ? word.slice(0, width) : word;
    if (line === '') line = w;
    else if (line.length + 1 + w.length <= width) line += ` ${w}`;
    else {
      out.push(line);
      line = w;
    }
  }
  if (line !== '') out.push(line);
  return out;
}

const UNIT_MARK: Record<string, string> = { LOOSE: 'u', STRIP: 's', BOX: 'b' };

export function renderBillText(d: BillTextData, width: number): string {
  const rule = '-'.repeat(width);
  const out: string[] = [];
  out.push(centre(d.legalName, width));
  for (const a of d.addressLines) out.push(centre(a, width));
  if (d.phone) out.push(centre(`Ph: ${d.phone}`, width));
  for (const l of wrap(d.licences.join(', '), width)) out.push(centre(l, width));
  if (d.gstin) out.push(centre(`GSTIN: ${d.gstin}`, width));
  out.push(rule);
  const half = Math.floor(width / 2);
  out.push(
    `${left(`Bill: ${d.saleNumber}`, half)}${right(`${d.dateText} ${d.timeText}`, width - half)}`,
  );
  if (d.departmentName) {
    for (const l of wrap(
      `Paid by patient, given to hospital department ${d.departmentName}`,
      width,
    ))
      out.push(l);
  }
  if (d.customerName) out.push(clip(`Patient: ${d.customerName}`, width));
  if (d.doctorName) out.push(clip(`Doctor: ${d.doctorName}`, width));
  if (d.duplicate) out.push(centre('*** DUPLICATE ***', width));
  out.push(rule);

  // columns: Qty Particulars [Mfr] Batch Exp Rate GST% Amount (Mfr is dropped on a narrow page)
  const withMfr = width >= 80;
  const cols = { qty: 5, mfr: withMfr ? 6 : 0, batch: 8, exp: 5, rate: 8, gst: 5, amt: 9 };
  const gaps = withMfr ? 7 : 6;
  const fixed =
    cols.qty + cols.mfr + cols.batch + cols.exp + cols.rate + cols.gst + cols.amt + gaps;
  const part = Math.max(8, width - fixed);
  const row = (c: string[]) =>
    (withMfr ? c : [c[0]!, c[1]!, c[3]!, c[4]!, c[5]!, c[6]!, c[7]!]).join(' ');
  out.push(
    row([
      right('Qty', cols.qty),
      left('Particulars', part),
      left('Mfr', cols.mfr),
      left('Batch', cols.batch),
      left('Exp', cols.exp),
      right('Rate', cols.rate),
      right('GST%', cols.gst),
      right('Amount', cols.amt),
    ]),
  );
  out.push(rule);
  for (const l of d.lines) {
    const names = wrap(l.medicineName, part);
    out.push(
      row([
        right(`${l.quantity}${UNIT_MARK[l.unit] ?? ''}`, cols.qty),
        left(names[0] ?? '', part),
        left(l.manufacturer ?? '', cols.mfr),
        left(l.batchNumber, cols.batch),
        left(l.expiryText, cols.exp),
        right(rupees(l.ratePaise), cols.rate),
        right(String(l.gstRateBp / 100), cols.gst),
        right(rupees(l.lineTotalPaise), cols.amt),
      ]),
    );
    for (const more of names.slice(1)) out.push(`${' '.repeat(cols.qty + 1)}${more}`);
  }
  out.push(rule);
  const money = (label: string, paise: number) =>
    `${right(label, width - 12)}${right(rupees(paise), 12)}`;
  out.push(money('GST included', d.gstPaise));
  if (d.discountPaise > 0) out.push(money('Discount', -d.discountPaise));
  if (d.roundOffPaise !== 0) out.push(money('Round off', d.roundOffPaise));
  out.push(money('TOTAL', d.totalPaise));
  out.push(rule);
  if (d.billedByName) out.push(clip(`Billed by: ${d.billedByName}`, width));
  if (d.footerText) for (const l of wrap(d.footerText, width)) out.push(centre(l, width));
  return out.join('\n');
}
