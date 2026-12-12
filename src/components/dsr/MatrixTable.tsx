interface Props {
  isAr: boolean;
  columns: { key: string; label: string }[];
  rows: { month: string; cells: Record<string, number>; total: number }[];
  totals: Record<string, number>;
  grandTotal: number;
  /** Optional colouring of a cell by its amount */
  cellClass?: (value: number) => string;
}

const money = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

/** Months down the side, one column for each employee or department */
export function MatrixTable({ isAr, columns, rows, totals, grandTotal, cellClass }: Props) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-b border-gray-200 bg-gray-50 text-gray-600">
            <th className="px-3 py-2.5 text-start font-semibold">{isAr ? 'الشهر' : 'Month'}</th>
            {columns.map(c => <th key={c.key} className="min-w-[96px] px-3 py-2.5 text-end font-semibold">{c.label}</th>)}
            <th className="min-w-[110px] bg-gray-100 px-3 py-2.5 text-end font-bold text-gray-900">{isAr ? 'الإجمالي' : 'Total'}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map(row => (
            <tr key={row.month}>
              <td className="px-3 py-2 font-bold text-gray-700">{row.month}</td>
              {columns.map(c => {
                const value = row.cells[c.key] || 0;
                return <td key={c.key} className={`px-3 py-2 text-end tabular-nums ${cellClass ? cellClass(value) : 'text-gray-700'}`}>{value ? money(value) : '-'}</td>;
              })}
              <td className="bg-gray-50 px-3 py-2 text-end font-bold tabular-nums text-gray-900">{row.total ? money(row.total) : '-'}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-gray-300 bg-gray-100 font-bold text-gray-900">
            <td className="px-3 py-2.5">{isAr ? 'الإجمالي' : 'TOTAL'}</td>
            {columns.map(c => <td key={c.key} className="px-3 py-2.5 text-end tabular-nums">{money(totals[c.key] || 0)}</td>)}
            <td className="bg-gray-200 px-3 py-2.5 text-end tabular-nums">{money(grandTotal)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
