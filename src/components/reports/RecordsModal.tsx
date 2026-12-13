import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Download, Loader2, Search, X } from 'lucide-react';
import { monthTitle } from '../../utils/officeReport';
import { saveExcel, type Sheet } from '../../utils/reportRecords';
import { input, primaryButton } from '../../pages/Manager/employees/ui';

/** Status words in the records are English; these are shown in Arabic */
const statusAr: Record<string, string> = {
  paid: 'مدفوع', unpaid: 'غير مدفوع', partial: 'مدفوع جزئياً', pending: 'قيد الانتظار', present: 'حاضر', late: 'متأخر', absent: 'غائب',
  'not started': 'لم يبدأ', 'in progress': 'قيد التنفيذ', completed: 'مكتمل',
  approved: 'معتمدة', refused: 'مرفوضة', 'waiting for manager': 'بانتظار المدير', 'waiting for hr': 'بانتظار الموارد البشرية',
};

/** Long lists are cut on screen; the totals and the Excel file always use every row */
const SHOWN = 300;

/** Long text may take two lines, so every column fits on the screen */
const WRAPS = ['Client', 'Service', 'Employee', 'Name', 'Job', 'Department', 'Staff', 'Email', 'Type', 'Job title'];

const omr = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

/** One month's records as a table with search, totals and Excel: full screen, or inside a page */
export default function RecordsModal({ title, fileName, month, sheets, loading, error, note, isAr, onClose, inline, backLabel, actions }: {
  /** English and Arabic */
  title: [string, string];
  /** Start of the Excel file name */
  fileName: string;
  month: string;
  sheets: Sheet[];
  loading: boolean;
  error: string;
  note?: string;
  isAr: boolean;
  onClose: () => void;
  /** Part of the page, with a back button, instead of covering the whole screen */
  inline?: boolean;
  backLabel?: string;
  /** Shown beside the heading of the inline view */
  actions?: ReactNode;
}) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [tab, setTab] = useState(0);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (inline) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose, inline]);

  const sheet = sheets[tab] || sheets[0];
  const find = query.trim().toLowerCase();
  const rows = find ? sheet.rows.filter(r => Object.values(r).some(v => String(v).toLowerCase().includes(find))) : sheet.rows;
  const totals = sheet.columns.map(c => (c.money ? rows.reduce((sum, r) => sum + Number(r[c.key] || 0), 0) : null));
  const hasTotals = totals.some(t => t !== null) && rows.length > 0;

  const show = (key: string, money: boolean | undefined, value: string | number) => {
    if (money) return omr(Number(value || 0));
    if (isAr && key === 'Status') return statusAr[String(value).toLowerCase()] || value || '—';
    return value === '' ? '—' : value;
  };

  const toolbar = (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
      <div className="flex flex-wrap items-center gap-3">
        {sheets.length > 1 && (
          <div className="flex rounded-lg bg-gray-100 p-1">
            {sheets.map((s, i) => (
              <button key={s.name} type="button" onClick={() => setTab(i)} className={`cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium ${tab === i ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>
                {s.label[isAr ? 1 : 0]} ({s.rows.length})
              </button>
            ))}
          </div>
        )}
        <div className="relative w-56">
          <Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input className={`${input} ps-9`} aria-label={L('Search', 'بحث')} placeholder={L('Search', 'بحث')} value={query} onChange={e => setQuery(e.target.value)} />
        </div>
      </div>
      <button type="button" className={primaryButton} disabled={loading || !sheets.some(s => s.rows.length)} onClick={() => saveExcel(fileName, month, sheets)}>
        <span className="flex items-center gap-1.5"><Download size={15} /> {L('Download Excel', 'تنزيل إكسل')}</span>
      </button>
    </div>
  );
  const table = (
    <>
      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="animate-spin text-[#A11212]" /></div>
      ) : error ? (
        <p role="alert" className="p-5 text-sm font-medium text-red-700">{error}</p>
      ) : !rows.length ? (
        <p className="p-10 text-center text-sm text-gray-500">
          {find ? L('Nothing matches your search.', 'لا توجد نتائج للبحث.') : L('No records for this month.', 'لا توجد سجلات لهذا الشهر.')}
        </p>
      ) : (
        <table className="w-full text-[13px]">
          <thead className="sticky top-0 bg-gray-50">
            <tr>
              {sheet.columns.map(c => <th key={c.key} className="px-2.5 py-2 text-start align-bottom text-xs font-semibold text-gray-500 first:ps-5 last:pe-5">{isAr ? c.ar : c.key}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.slice(0, SHOWN).map((r, i) => (
              <tr key={i} className="even:bg-gray-50/60 hover:bg-amber-50">
                {sheet.columns.map(c => <td key={c.key} className={`px-2.5 py-2 align-top text-gray-800 first:ps-5 last:pe-5 ${WRAPS.includes(c.key) ? 'min-w-[110px]' : 'whitespace-nowrap'} ${c.money ? 'tabular-nums' : ''}`}>{show(c.key, c.money, r[c.key])}</td>)}
              </tr>
            ))}
          </tbody>
          {hasTotals && (
            <tfoot className="sticky bottom-0 bg-gray-100 font-bold">
              <tr>
                {totals.map((t, i) => (
                  <td key={sheet.columns[i].key} className="whitespace-nowrap px-2.5 py-2 tabular-nums text-gray-900 first:ps-5 last:pe-5">
                    {t !== null ? omr(t) : i === 0 ? L('Total', 'المجموع') : ''}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      )}
    </>
  );
  const count = (
    <p className="border-t border-gray-100 px-5 py-2 text-xs text-gray-500">
      {rows.length > SHOWN
        ? L(`Showing ${SHOWN} of ${rows.length} rows. Search, or download Excel to see all.`, `يُعرض ${SHOWN} من ${rows.length} سطراً. ابحث أو نزّل ملف إكسل لرؤية الكل.`)
        : L(`${rows.length} rows`, `عدد السطور: ${rows.length}`)}
    </p>
  );

  if (inline) {
    return (
      <div dir={isAr ? 'rtl' : 'ltr'} className="mx-auto max-w-7xl space-y-5 pb-12">
        <button type="button" onClick={onClose} className="flex cursor-pointer items-center gap-1.5 text-sm font-medium text-gray-600 hover:text-[#A11212]">
          <ArrowLeft size={16} className="rtl:rotate-180" /> {backLabel}
        </button>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-gray-900">{title[isAr ? 1 : 0]}</h1>
            <p className="text-sm text-gray-500">{monthTitle(month, isAr)}</p>
          </div>
          {actions}
        </div>
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          {toolbar}
          <div className="overflow-x-auto border-t border-gray-100">{table}</div>
          {count}
        </div>
      </div>
    );
  }

  // On document.body, so the page's own spacing cannot push the overlay down
  return createPortal(
    <div dir={isAr ? 'rtl' : 'ltr'} role="dialog" aria-modal="true" aria-label={title[isAr ? 1 : 0]} className="fixed inset-0 z-50 flex flex-col bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-3">
        <div>
          <h2 className="text-base font-semibold text-gray-900">{title[isAr ? 1 : 0]} · {monthTitle(month, isAr)}</h2>
          {note && <p className="text-xs text-amber-700">{note}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label={L('Close', 'إغلاق')} className="cursor-pointer rounded-lg p-1.5 text-gray-400 hover:bg-gray-100"><X size={18} /></button>
      </div>
      {toolbar}
      <div className="min-h-0 flex-1 overflow-auto border-t border-gray-100">{table}</div>
      {count}
    </div>,
    document.body,
  );
}
