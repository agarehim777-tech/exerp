type TrendValuesProps = {
  columns: string[];
  rows: { month: string; values: string[] }[];
};

export default function TrendValues({ columns, rows }: TrendValuesProps) {
  return (
    <details className="trend-values">
      <summary>Aylıq məbləğlər</summary>
      <div className="table-wrap">
        <table className="ui-table" aria-label={columns.join(", ")}>
          <thead><tr>
            <th scope="col">Ay</th>
            {columns.map(name => <th key={name} scope="col" className="is-numeric">{name}</th>)}
          </tr></thead>
          <tbody>
            {rows.map(({month, values}) => <tr key={month}>
              <th scope="row">{month}</th>
              {values.map((value, index) => <td key={columns[index]} className="is-numeric">{value}</td>)}
            </tr>)}
          </tbody>
        </table>
      </div>
    </details>
  );
}
