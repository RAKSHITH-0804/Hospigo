import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { bedName } from '@/lib/ipd/beds';
import type { AdmissionFile } from '@/lib/ipd/types';
import { ageDisplay, genderLabel } from '@/lib/patients/format';

/** The printed admission slip: who, IP number, where, under whom. No amounts. */
export function AdmissionSlip({
  file,
  hospitalName,
  branchName,
  address,
  contact,
}: {
  file: AdmissionFile;
  hospitalName: string;
  branchName: string;
  address: string;
  contact: string;
}) {
  const copy = staffCopy.ipd.slip;
  const age = file.patient.ageYears === null ? '' : ageDisplay({ ageYears: file.patient.ageYears });
  const rows: [string, string][] = [
    [copy.ipNumber, file.ipNumber],
    [
      copy.name,
      [file.patient.name, [age, genderLabel(file.patient.gender)].filter(Boolean).join(' / ')]
        .filter(Boolean)
        .join(', '),
    ],
    [copy.uhid, file.patient.uhid],
    [copy.admitted, formatDateAndTime(file.admittedAt)],
    [copy.source, staffCopy.ipd.sources[file.source] ?? ''],
    [copy.consultant, file.consultantName],
    [
      copy.bed,
      file.bed
        ? `${file.bed.categoryName}, ${bedName(file.bed.wardName, file.bed.bedNo, file.bed.bedsInWard)}`
        : '',
    ],
    [copy.billing, file.insured ? staffCopy.ipd.admit.insurance : staffCopy.ipd.admit.selfPay],
    [
      copy.attender,
      [[file.attender.name, file.attender.relation].filter(Boolean).join(', '), file.attender.phone]
        .filter(Boolean)
        .join(' · '),
    ],
  ];
  return (
    <article className="section-stack">
      <header className="ipd-slip-head">
        <h1 className="type-title">{hospitalName}</h1>
        <p className="type-small">{[branchName, address, contact].filter(Boolean).join(' · ')}</p>
      </header>
      <h2 className="type-label-strong ipd-slip-title">{copy.title}</h2>
      {file.cancelled ? <p className="type-label-strong">{copy.cancelled}</p> : null}
      <table className="ipd-slip">
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="type-small">{copy.note}</p>
      <div className="ipd-slip-sign type-small">
        <span>{copy.relative}</span>
        <span>{copy.receptionist}</span>
      </div>
    </article>
  );
}
