/** The tinted strip at the top of a scan window: the patient at the left, the scan at the right. */
export function ScanStrip({
  name,
  uhid,
  scan,
  kind,
}: {
  name: string;
  uhid: string;
  scan: string;
  kind?: string;
}) {
  return (
    <div className="rad-strip">
      <span className="ui-two-line">
        <strong>{name}</strong>
        <small>{uhid}</small>
      </span>
      <span className="ui-two-line">
        <strong>{scan}</strong>
        {kind ? <small>{kind}</small> : null}
      </span>
    </div>
  );
}
