function MultilineCell({ value }: { value: string }) {
  return <span className="multiline">{value || "—"}</span>;
}

export function GenericPreviewTable({ headers, groups }: {
  headers: string[];
  groups: Array<{ key: string; rows: Array<Record<string, string>> }>;
}) {
  return (
    <div className="preview-scroll">
      <table className="preview-table">
        <thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead>
        <tbody>
          {groups.flatMap((group) => group.rows.map((row, index) => (
            <tr key={`${group.key}-${index}`}>
              {headers.map((header) => <td key={header}><MultilineCell value={row[header] ?? ""} /></td>)}
            </tr>
          )))}
        </tbody>
      </table>
    </div>
  );
}
