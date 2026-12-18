import { buildAuditDiff } from "./auditFormat.js";

/** An audit change as a table of fields: before and after for edits, one value for creates and deletes. */
export default function AuditDiff({ log }) {
  const { changed, unchanged } = buildAuditDiff(log);
  const action = log?.action;
  const single = action === "INSERT" ? "after" : action === "DELETE" ? "before" : null;
  const valueHeading = action === "INSERT" ? "Dəyər" : "Silinən dəyər";

  return (
    <div className="audit-diff">
      {changed.length ? (
        <table className="audit-diff-table">
          <thead>
            <tr>
              <th scope="col">Sahə</th>
              {single ? <th scope="col">{valueHeading}</th> : <><th scope="col">Əvvəl</th><th scope="col">Sonra</th></>}
            </tr>
          </thead>
          <tbody>
            {changed.map((row) => (
              <tr key={row.field}>
                <th scope="row">{row.label}</th>
                {single ? <td>{row[single]}</td> : <><td className="audit-diff-before">{row.before}</td><td className="audit-diff-after">{row.after}</td></>}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="audit-diff-empty">Yalnız texniki vaxt sahələri dəyişib.</p>
      )}

      {unchanged.length > 0 && (
        <details className="audit-diff-more">
          <summary>Dəyişməyən sahələr ({unchanged.length})</summary>
          <dl className="audit-diff-unchanged">
            {unchanged.map((row) => (
              <div key={row.field}><dt>{row.label}</dt><dd>{row.value}</dd></div>
            ))}
          </dl>
        </details>
      )}

      <details className="audit-diff-more">
        <summary>Texniki məlumat</summary>
        <div className="audit-diff-raw">
          {log?.old_data && <pre aria-label="Əvvəlki qeyd">{JSON.stringify(log.old_data, null, 2)}</pre>}
          {log?.new_data && <pre aria-label="Yeni qeyd">{JSON.stringify(log.new_data, null, 2)}</pre>}
        </div>
      </details>
    </div>
  );
}
