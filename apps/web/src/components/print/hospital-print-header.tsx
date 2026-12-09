import { pharmacyPrintConfig } from '@/config/pharmacy-print';
import { staffCopy } from '@/config/staff-copy';
import { imageUrl } from '@/lib/images/types';

const copy = staffCopy.pharmacy.billing.bills.print;

export type PrintHeaderData = {
  legalName: string;
  addressLines?: string[];
  addressLine1?: string;
  phone?: string | null;
  gstin?: string | null;
  licences?: string[];
};

/**
 * The header of the pharmacy prints (bill, credit note, dues receipt): the hospital logo when there is one, the
 * business name, the hospital and branch, the address (a second line that is empty or the same as the first is
 * skipped), then phone, GSTIN and drug licences in one tidy block. Nothing is written in code: every word comes from
 * the profile, the hospital record or the copy file.
 */
export function HospitalPrintHeader({
  header,
  logoId,
  hospitalName,
  branchName,
}: {
  header: PrintHeaderData;
  logoId?: string | null;
  hospitalName?: string | null;
  branchName?: string | null;
}) {
  const lines = (header.addressLines ?? (header.addressLine1 ? [header.addressLine1] : [])).filter(
    (line, i, all) => line.trim() !== '' && all.indexOf(line) === i,
  );
  const where = [
    hospitalName && !header.legalName.includes(hospitalName) ? hospitalName : null,
    branchName,
  ]
    .filter(Boolean)
    .join(' · ');
  const licences = header.licences ?? [];
  const hasLicences = licences.length !== 0;
  const contact = [
    header.phone ? `${copy.phone}: ${header.phone}` : null,
    header.gstin ? `${copy.gstin}: ${header.gstin}` : null,
  ].filter(Boolean);
  const hasContact = contact.length !== 0;
  return (
    <header className="pb-bill-head hp-head" data-testid="hp-head">
      {logoId ? (
        <img src={imageUrl(logoId)} alt="" className="hp-logo" />
      ) : null}
      <div className="hp-text">
        <h1 className="pb-bill-name">{header.legalName}</h1>
        {where ? <p>{where}</p> : null}
        {lines.map((a) => (
          <p key={a}>{a}</p>
        ))}
        {hasContact ? <p>{contact.join(' · ')}</p> : null}
        {hasLicences ? <p>{licences.join(' · ')}</p> : null}
      </div>
    </header>
  );
}

/** Takes the page margin away on this print page, so the browser has no room to print its own date and address lines. */
export function PrintPageNoMargin() {
  return <style>{pharmacyPrintConfig.noPageMarginCss}</style>;
}
