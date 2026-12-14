import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Loader2 } from 'lucide-react';
import RecordsView from '../../components/reports/RecordsView';
import { supabase } from '../../lib/supabaseClient';
import { departmentName, departmentRows, departmentSheets, type DepartmentRow } from '../../utils/departmentRecords';
import { fetchCloudDSREntries, type DSREntry } from '../../utils/dsrSync';
import { monthTitle, readAll, thisMonth } from '../../utils/officeReport';
import { useSubView } from '../../utils/useSubView';
import { useServiceList } from '../../utils/serviceCatalog';
import { OLD_DAYS } from '../../utils/workAge';
import { loadEmployees, setDepartmentHead, type Person } from './employees/data';
import { ErrorBox, input, Modal, plainButton, primaryButton } from './employees/ui';
import { SERVICE_DEPARTMENT_IDS } from '../../utils/serviceCatalog';

const omr = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

interface Data {
  sales: DSREntry[];
  people: Person[];
  works: any[];
}

export default function DepartmentPerformance() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);

  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  // The open department is in the address, so the browser's Back button returns to the table
  const department = useSubView('department');
  const [choosing, setChoosing] = useState('');
  const [chosen, setChosen] = useState('');
  const [saving, setSaving] = useState(false);
  const [headError, setHeadError] = useState('');
  // Services added by staff decide which department a job belongs to
  const services = useServiceList();

  const load = useCallback(async () => {
    let incomplete = false;
    const [sales, staff, works] = await Promise.all([
      fetchCloudDSREntries(),
      loadEmployees().catch(() => { incomplete = true; return { people: [] as Person[] }; }),
      readAll('services', '*, clients(company_name, is_archived)'),
    ]);
    setData({ sales, people: staff.people, works: works.rows });
    setFailed(incomplete || !!works.error);
  }, []);

  useEffect(() => {
    void load();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 600);
    };
    const channel = supabase.channel('manager-departments-live');
    ['dsr_entries', 'services', 'clients', 'profiles', 'hr_employees']
      .forEach(table => channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh));
    channel.subscribe();
    window.addEventListener('maisarah_dsr_updated', refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('maisarah_dsr_updated', refresh);
      supabase.removeChannel(channel);
    };
  }, [load]);

  const rows = useMemo(() => (data ? departmentRows(data.sales, data.people, data.works, month) : []), [data, month, services]);

  const columns: { label: string; value: (r: DepartmentRow) => number; money?: boolean; warn?: boolean }[] = [
    { label: L('Staff', 'الموظفون'), value: r => r.staff.length },
    { label: L('Open jobs', 'أعمال مفتوحة'), value: r => r.open.length },
    { label: L(`Over ${OLD_DAYS} days`, `أكثر من ${OLD_DAYS} يوماً`), value: r => r.old.length, warn: true },
    { label: L('Completed', 'منجزة'), value: r => r.done.length },
    { label: L('Money received', 'المبالغ المستلمة'), value: r => r.received, money: true },
    { label: L('Gov fees', 'الرسوم الحكومية'), value: r => r.govFees, money: true },
    { label: L('To collect', 'المتبقي للتحصيل'), value: r => r.toCollect, money: true },
  ];
  const show = (value: number, money?: boolean) => (money ? omr(value) : String(value));
  // "Other or not set" is listed only when something falls under it
  const shown = rows.filter(r => r.id !== 'other' || columns.some(c => c.value(r)));
  const open = rows.find(r => r.id === department.value);

  const headsOf = (id: string) => (data?.people || []).filter(p => p.active && p.headOf.includes(id));

  const openChooser = (id: string) => {
    setChoosing(id);
    setChosen(headsOf(id)[0]?.id || '');
    setHeadError('');
  };

  const saveHead = async () => {
    if (!data) return;
    setSaving(true);
    setHeadError('');
    const problem = await setDepartmentHead(data.people, choosing, chosen);
    if (!problem) setChoosing('');
    else setHeadError(problem);
    await load();
    setSaving(false);
  };

  const monthPicker = (
    <div className="w-52">
      <input type="month" className={input} aria-label={L('Month', 'الشهر')} value={month} max={thisMonth()} onChange={e => e.target.value && setMonth(e.target.value)} />
    </div>
  );
  const warning = failed && (
    <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-700">
      {L('Some records could not be loaded, so these numbers may be incomplete. Please reload the page.', 'تعذر تحميل بعض السجلات، وقد تكون الأرقام غير مكتملة. يرجى إعادة تحميل الصفحة.')}
    </p>
  );

  if (open && data) {
    return (
      <>
        {warning}
        <RecordsView
          key={open.id}
          title={[departmentName(open.id, false), departmentName(open.id, true)]}
          fileName={`Department_${open.id}`}
          month={month}
          sheets={departmentSheets(open, data.people, month)}
          loading={false}
          error=""
          isAr={isAr}
          backLabel={L('Back to all departments', 'العودة إلى جميع الأقسام')}
          actions={monthPicker}
          onClose={department.close}
        />
      </>
    );
  }

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="mx-auto max-w-7xl space-y-5 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">{L('Departments', 'الأقسام')}</h1>
          <p className="text-sm text-gray-500">{L('All departments side by side', 'مقارنة جميع الأقسام')} · {monthTitle(month, isAr)}</p>
        </div>
        {monthPicker}
      </div>

      {warning}

      {!data ? (
        <div className="flex justify-center py-16"><Loader2 className="animate-spin text-[#A11212]" /></div>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-start align-bottom text-xs font-semibold text-gray-500">{L('Department', 'القسم')}</th>
                  <th className="px-3 py-3 text-start align-bottom text-xs font-semibold text-gray-500">{L('Head', 'الرئيس')}</th>
                  {columns.map(c => <th key={c.label} className="px-3 py-3 text-end align-bottom text-xs font-semibold text-gray-500">{c.label}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {shown.map(r => (
                  <tr key={r.id} onClick={() => department.open(r.id)} className="cursor-pointer hover:bg-amber-50">
                    <td className="min-w-[180px] px-4 py-3">
                      <button type="button" className="flex cursor-pointer items-center gap-1 text-start font-semibold text-gray-900">
                        {departmentName(r.id, isAr)}
                        <ChevronRight size={14} className="shrink-0 text-gray-400 rtl:rotate-180" />
                      </button>
                    </td>
                    <td className="min-w-[170px] px-3 py-3" onClick={e => e.stopPropagation()}>
                      {SERVICE_DEPARTMENT_IDS.includes(r.id) && (
                        <div className="flex items-center justify-between gap-2">
                          {headsOf(r.id).length
                            ? <span className="text-gray-900">{headsOf(r.id).map(p => p.name).join(isAr ? '، ' : ', ')}</span>
                            : <span className="text-xs font-medium text-amber-700">{L('No head', 'بلا رئيس')}</span>}
                          <button type="button" onClick={() => openChooser(r.id)} className="shrink-0 cursor-pointer rounded-md border border-gray-200 px-2 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100">
                            {headsOf(r.id).length ? L('Change', 'تغيير') : L('Choose', 'اختيار')}
                          </button>
                        </div>
                      )}
                      {headsOf(r.id).length > 1 && <span className="block text-xs text-amber-700">{L('More than one head', 'أكثر من رئيس')}</span>}
                    </td>
                    {columns.map(c => (
                      <td key={c.label} className={`whitespace-nowrap px-3 py-3 text-end tabular-nums ${c.warn && c.value(r) ? 'font-semibold text-red-600' : c.value(r) ? 'text-gray-900' : 'text-gray-400'}`}>
                        {show(c.value(r), c.money)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-gray-200 bg-gray-50 font-bold text-gray-900">
                <tr>
                  <td className="px-4 py-3">{L('Total', 'المجموع')}</td>
                  <td />
                  {columns.map(c => <td key={c.label} className="whitespace-nowrap px-3 py-3 text-end tabular-nums">{show(rows.reduce((total, r) => total + c.value(r), 0), c.money)}</td>)}
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-xs text-gray-500">
            {L('Money is in OMR. Open jobs and amounts to collect are as of the end of the month (today for the current month). Click a department to see its records.',
              'المبالغ بالريال العماني. الأعمال المفتوحة والمبالغ المتبقية حتى نهاية الشهر (حتى اليوم للشهر الحالي). اضغط على القسم لعرض سجلاته.')}
          </p>
        </>
      )}

      {choosing && data && (
        <Modal
          title={`${L('Department head', 'رئيس القسم')}: ${departmentName(choosing, isAr)}`}
          isAr={isAr}
          onClose={() => setChoosing('')}
          footer={
            <>
              <button type="button" className={plainButton} disabled={saving} onClick={() => setChoosing('')}>{L('Cancel', 'إلغاء')}</button>
              <button type="button" className={primaryButton} disabled={saving} onClick={() => void saveHead()}>{saving ? L('Saving…', 'جارٍ الحفظ…') : L('Save', 'حفظ')}</button>
            </>
          }
        >
          <ErrorBox text={headError} />
          <select aria-label={L('Department head', 'رئيس القسم')} className={input} value={chosen} onChange={e => setChosen(e.target.value)}>
            <option value="">{L('No head', 'بلا رئيس')}</option>
            {data.people.filter(p => p.active && p.profile && p.role !== 'manager').map(p => (
              <option key={p.id} value={p.id}>{p.name}{p.department ? ` — ${p.department}` : ''}</option>
            ))}
          </select>
          <p className="mt-3 text-xs text-gray-500">
            {L('The person gets the department head pages for this department, in addition to their own work. One person can head two departments. Without a head, employees complete their own work.',
              'يحصل الشخص على صفحات رئيس القسم إضافة إلى عمله. يمكن لشخص واحد رئاسة قسمين. بدون رئيس ينجز الموظفون أعمالهم بأنفسهم.')}
          </p>
        </Modal>
      )}
    </div>
  );
}
