import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { bedName } from '@/lib/ipd/beds';
import type { AdmissionFile } from '@/lib/ipd/types';
import { ageLabel, genderLabel } from '@/lib/patients/format';

/** The printed admission slip: who, IP number, where, under whom. */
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
  const age = file.patient.ageYears === null ? '' : ageLabel(file.patient.ageYears);
  const rows: [string, string][] = [
    [copy.name, file.patient.name],
    [copy.ageSex, [age, genderLabel(file.patient.gender)].filter(Boolean).join(' / ')],
    [copy.uhid, file.patient.uhid],
    [copy.ipNumber, file.ipNumber],
    [copy.admitted, formatDateAndTime(file.admittedAt)],
    [copy.bed, file.bed ? bedName(file.bed.wardName, file.bed.bedNo, file.bed.bedsInWard) : ''],
    [copy.consultant, file.consultantName],
    [copy.reason, file.reason],
    [copy.attender, [file.attender.name, file.attender.phone].filter(Boolean).join(', ')],
  ];
  return (
    <article className="section-stack">
      <header>
        <h1 className="type-title">{hospitalName}</h1>
        <p className="type-small">{[branchName, address, contact].filter(Boolean).join(' · ')}</p>
        <h2 className="type-label-strong">{copy.title}</h2>
        {file.cancelled ? <p className="type-label-strong">{copy.cancelled}</p> : null}
      </header>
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
      <p className="ipd-slip-sign type-small">{copy.signature}</p>
    </article>
  );
}
