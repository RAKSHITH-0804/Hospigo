import { InkSvg } from '@/components/opd/ink-svg';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import { inkChunks } from '@/lib/opd/ink';
import { cn } from '@/lib/utils';
import { imageUrl } from '@/lib/images/types';
import {
  flowPageRule,
  type ClinicalSheetData,
  type SheetContent,
  type SheetSection,
} from '@/lib/print/clinical-sheet';

const copy = staffCopy.print.clinicalSheet;
const rxCopy = staffCopy.print.prescription;

type Chunk = { top: number; bottom: number };

function Content({ section, chunks }: { section: SheetSection; chunks?: Chunk[] }) {
  const content: SheetContent = section.content;
  switch (content.kind) {
    case 'text':
      return <p className="csheet-text">{content.text}</p>;
    case 'ink':
      return (
        <>
          {(chunks ?? inkChunks(content.doc)).map((chunk) => (
            <div key={chunk.top} className="csheet-ink-piece">
              <InkSvg
                doc={content.doc}
                slice={chunk}
                className="csheet-ink"
                label={fill(copy.handwriting, { section: section.heading.toLowerCase() })}
              />
            </div>
          ))}
        </>
      );
    case 'lines':
      return (
        <ul className="csheet-lines">
          {content.lines.map((line, i) => (
            <li key={`${i}-${line}`} className="csheet-text">
              {line}
            </li>
          ))}
        </ul>
      );
    case 'medicines':
      return (
        <table className="csheet-table">
          <thead>
            <tr>
              <th scope="col" className="csheet-col-no">
                {copy.colNo}
              </th>
              <th scope="col">{copy.colMedicine}</th>
              <th scope="col">{copy.colDose}</th>
              <th scope="col">{copy.colFrequency}</th>
              <th scope="col">{copy.colDays}</th>
            </tr>
          </thead>
          <tbody>
            {content.rows.map((row) => (
              <tr key={row.no}>
                <td className="csheet-col-no">{row.no}</td>
                <td className="csheet-medicine">{row.name}</td>
                <td>{row.dose}</td>
                <td>{row.frequency}</td>
                <td>{row.days}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
  }
}

const isLongInk = (section: SheetSection): boolean =>
  section.content.kind === 'ink' && inkChunks(section.content.doc).length > 1;

/**
 * One section. Long handwriting may break across pages, between its pieces. `chunks` draws only those pieces;
 * `continued` leaves the heading out (it is printed with the first pieces).
 */
function Section({
  section,
  chunks,
  continued = false,
  continues = false,
}: {
  section: SheetSection;
  chunks?: Chunk[];
  continued?: boolean;
  /** The rest of this section follows in the signature block. */
  continues?: boolean;
}) {
  return (
    <section
      className={cn(
        'csheet-section',
        isLongInk(section) && 'csheet-section-long',
        continues && 'csheet-section-continues',
      )}
      data-section={section.key}
    >
      {section.heading && !continued ? <h2 className="csheet-heading">{section.heading}</h2> : null}
      <Content section={section} chunks={chunks} />
    </section>
  );
}

/**
 * The prescription and the patient report as a FLOWING page: the header, the doctor and the patient once, then the
 * sections one under the other (no fixed heights, nothing overlaps), long text wrapping inside the page. A long page
 * continues on page 2: each section stays whole, and the signature stays with the last section. Printed directly on
 * the paper of the hospital's template (A5 by default).
 */
export function ClinicalSheet({
  data,
  variant,
}: {
  data: ClinicalSheetData;
  variant: 'report' | 'prescription';
}) {
  const { doctor, patient } = data;
  const last = data.sections[data.sections.length - 1];
  const rest = last ? data.sections.slice(0, -1) : [];
  // long handwriting as the last section: only its last piece is held together with the signature
  const lastChunks =
    last && last.content.kind === 'ink' && isLongInk(last) ? inkChunks(last.content.doc) : null;
  const signature = (
    <div className="csheet-signature">
      {data.signatureImageId ? (
        <img
          src={imageUrl(data.signatureImageId)}
          alt={copy.signatureAlt}
          className="csheet-sign-img"
        />
      ) : null}
      <p className="csheet-sign-name">{data.signatureName}</p>
    </div>
  );
  return (
    <div
      className="print-bare csheet"
      data-print-ready="true"
      data-variant={variant}
      data-testid="clinical-sheet"
    >
      <style>{flowPageRule(data.paper)}</style>
      <header className="csheet-head">
        {data.logoId ? <img src={imageUrl(data.logoId)} alt="" className="csheet-logo" /> : null}
        <div className="csheet-head-text">
          <h1 className="csheet-hospital">{data.hospitalName}</h1>
          {data.addressLine ? <p className="csheet-small">{data.addressLine}</p> : null}
          {data.contactLine ? <p className="csheet-small">{data.contactLine}</p> : null}
        </div>
      </header>
      <div className="csheet-doctor">
        <div>
          <p className="csheet-strong">{doctor.name}</p>
          {doctor.qualifications ? <p className="csheet-small">{doctor.qualifications}</p> : null}
        </div>
        <div className="csheet-right">
          {doctor.registrationNo ? (
            <p className="csheet-small">{fill(copy.regNo, { no: doctor.registrationNo })}</p>
          ) : null}
          {doctor.department ? <p className="csheet-small">{doctor.department}</p> : null}
        </div>
      </div>
      <div className="csheet-patient">
        <p>
          <span className="csheet-strong">{copy.patient}</span> {patient.name}
          {patient.age ? (
            <>
              {' '}
              <span className="csheet-strong">{copy.age}</span> {patient.age}
            </>
          ) : null}
          {patient.gender ? (
            <>
              {' '}
              <span className="csheet-strong">{copy.gender}</span> {patient.gender}
            </>
          ) : null}{' '}
          <span className="csheet-strong">{copy.uhid}</span> {patient.uhid}
        </p>
        <p>
          <span className="csheet-strong">{copy.date}</span> {patient.date}
          {patient.token ? (
            <>
              {' '}
              <span className="csheet-strong">{copy.token}</span> {patient.token}
            </>
          ) : null}
          {data.amended ? <span className="csheet-amended"> · {copy.amended}</span> : null}
        </p>
      </div>
      {variant === 'prescription' ? <p className="csheet-rx">{rxCopy.rx}</p> : null}
      <main className="csheet-body">
        {rest.map((section) => (
          <Section key={section.key} section={section} />
        ))}
        {last && lastChunks ? (
          <Section section={last} chunks={lastChunks.slice(0, -1)} continues />
        ) : null}
        {/* the last section (or its last piece) and the signature stay together on one page */}
        <div className="csheet-tail">
          {last ? (
            <Section
              section={last}
              chunks={lastChunks?.slice(-1)}
              continued={lastChunks !== null}
            />
          ) : null}
          {variant === 'prescription' && data.instructions ? (
            <p className="csheet-instructions csheet-text">
              <span className="csheet-strong">{rxCopy.instructions}</span> {data.instructions}
            </p>
          ) : null}
          {signature}
        </div>
      </main>
      {data.footerLine ? <footer className="csheet-foot">{data.footerLine}</footer> : null}
    </div>
  );
}
