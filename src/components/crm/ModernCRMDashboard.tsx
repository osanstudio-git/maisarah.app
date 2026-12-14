import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Search } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { departmentOfJob, loadStaff, type StaffMember } from '../../utils/assignWork';
import { paymentInfo } from '../../utils/billing';
import { departmentName } from '../../utils/departmentRecords';
import { dsrCollectedAmount, dsrCollectedDate, fetchCloudDSREntries, type DSREntry } from '../../utils/dsrSync';
import { dayOf, lastDay, owedOn, readAll, receivedIn, thisMonth } from '../../utils/officeReport';
import { normalizeStage, parseLeadNotes, SPEC_SOURCES, STAGE_CONFIG, type SalesStage } from '../../utils/salesCrmSync';
import { SERVICE_DEPARTMENT_IDS } from '../../utils/serviceCatalog';
import { daysSince, isOpenOld } from '../../utils/workAge';

/**
 * The CRM dashboard: what needs doing, how the assigned works are going, what has been
 * paid, and the leads. Money comes from the Sales Register only, the same record the
 * manager and the department heads see.
 */

interface Data {
  works: any[];
  leads: any[];
  quotes: any[];
  sales: DSREntry[];
  staff: StaffMember[];
  missing: string[];
}

const EMPTY: Data = { works: [], leads: [], quotes: [], sales: [], staff: [], missing: [] };

const CARD = 'rounded-xl border border-gray-200 bg-white p-4';
const FIELD = 'rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium outline-none focus:border-[#A11212]';
const TH = 'px-3 py-2 text-start text-[10px] font-bold uppercase tracking-wide text-gray-400';
const TD = 'px-3 py-2.5 align-top';

const STAGES: SalesStage[] = ['new', 'contacted', 'consultation', 'proposal_sent', 'negotiation', 'won', 'lost'];

/** Sources saved by the lead forms, older ones included */
const SOURCE_NAMES: Record<string, [string, string]> = {
  ...Object.fromEntries(SPEC_SOURCES.map(s => [s.id.toLowerCase(), [s.en, s.ar] as [string, string]])),
  phone: ['Phone inquiry', 'استفسار هاتفي'],
  campaign: ['Marketing campaign', 'حملة تسويقية'],
  social: ['Social media', 'وسائل التواصل'],
  'field sales': ['Field sales', 'المبيعات الميدانية'],
  sales: ['Field sales', 'المبيعات الميدانية'],
  whatsapp: ['WhatsApp', 'واتساب'],
  b2b: ['B2B partner', 'شريك B2B'],
};

const money = (value: number) => `OMR ${value.toFixed(3)}`;
const total = <T,>(rows: T[], of: (row: T) => number) => rows.reduce((sum, row) => sum + of(row), 0);
const plain = (text?: string | null) => (text || '').trim().replace(/\s+/g, ' ').toLowerCase();
const today = () => new Date().toLocaleDateString('en-CA');
const isOpen = (w: any) => w.status !== 'completed';
const isLate = (w: any) => w.status === 'delayed' || isOpenOld(w);
const clientName = (w: any) => w.clients?.company_name || w.clients?.name || '';

async function loadData(): Promise<Data> {
  const [works, leads, quotes, sales, staff] = await Promise.all([
    readAll('services', '*, clients(*)'),
    readAll('crm_leads'),
    readAll('quotations'),
    fetchCloudDSREntries(),
    loadStaff().catch(() => [] as StaffMember[]),
  ]);
  return {
    works: works.rows.filter(w => w.status !== 'cancelled' && !w.clients?.is_archived),
    leads: leads.rows.map(row => {
      const { meta } = parseLeadNotes(row.notes);
      return {
        id: row.id,
        name: row.company_name || row.contact_name || row.name || '',
        contact: row.contact_name || row.name || '',
        stage: normalizeStage(row.status),
        value: Number(row.estimated_value || 0),
        source: plain(row.source),
        followUp: dayOf(meta.next_followup || row.follow_up_date),
        closed: dayOf(meta.closed_at || row.converted_at || row.updated_at || row.created_at),
      };
    }),
    quotes: quotes.rows,
    sales,
    staff,
    missing: [works.error && 'works', leads.error && 'leads', quotes.error && 'quotations'].filter(Boolean) as string[],
  };
}

export default function ModernCRMDashboard({ isAr = false }: { isAr?: boolean }) {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const [data, setData] = useState<Data>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [month, setMonth] = useState(thisMonth());
  const [group, setGroup] = useState<'department' | 'employee'>('department');
  const [payments, setPayments] = useState<'owing' | 'received' | 'all'>('owing');
  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState<Record<string, boolean>>({});

  const refresh = useCallback(async () => {
    try {
      setData(await loadData());
    } catch (err: any) {
      setData({ ...EMPTY, missing: [err.message] });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
    let timer: ReturnType<typeof setTimeout>;
    // several rows often change together: load once after they settle
    const soon = () => { clearTimeout(timer); timer = setTimeout(refresh, 800); };
    const channel = supabase.channel('crm-dashboard');
    ['services', 'crm_leads', 'quotations', 'dsr_entries'].forEach(table =>
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, soon));
    channel.subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(channel); };
  }, [refresh]);

  const { works, leads, quotes, sales, staff } = data;
  const end = lastDay(month);
  const staffName = (id?: string | null) => staff.find(s => s.id === id)?.name || t('Not assigned', 'غير مسند');

  const open = works.filter(isOpen);
  const late = open.filter(isLate);
  const waiting = works.filter(w => w.status === 'under_review');
  const done = works.filter(w => w.status === 'completed' && dayOf(w.completed_at).startsWith(month));

  // The same calculation as the manager's and the department head's pages
  const paid = receivedIn(sales, month);
  const owing = sales.filter(d => String(d.date || '').slice(0, 10) <= end && owedOn(d) > 0);
  const received = total(paid, dsrCollectedAmount);
  const toCollect = total(owing, owedOn);

  const followUps = leads
    .filter(l => l.stage !== 'won' && l.stage !== 'lost' && l.followUp && l.followUp <= today())
    .sort((a, b) => a.followUp.localeCompare(b.followUp));
  const sentQuotes = quotes.filter(q => q.status === 'sent');
  const draftQuotes = quotes.filter(q => q.status === 'draft' || q.status === 'pending');
  const troubled = open.filter(w => isLate(w) || !w.employee_id).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));

  // Finished works the accountant cannot see yet, so their money is not counted anywhere
  const unrecorded = useMemo(() => {
    const services = new Set(sales.map(d => d.service_id).filter(Boolean));
    const sold = new Set(sales.flatMap(d => [`${d.client_id}|${plain(d.service)}`, `${plain(d.company_name)}|${plain(d.service)}`]));
    return works.filter(w => w.status === 'completed' && dayOf(w.completed_at).startsWith(month)
      && !services.has(w.id)
      && !sold.has(`${w.client_id}|${plain(w.title)}`)
      && !sold.has(`${plain(clientName(w))}|${plain(w.title)}`));
  }, [works, sales, month]);

  const groups = useMemo(() => {
    const map = new Map<string, any[]>();
    if (group === 'department') SERVICE_DEPARTMENT_IDS.forEach(id => map.set(id, []));
    for (const w of works) {
      const found = departmentOfJob(w);
      const key = group === 'employee' ? w.employee_id || '' : SERVICE_DEPARTMENT_IDS.includes(found) ? found : 'other';
      map.set(key, [...(map.get(key) || []), w]);
    }
    return Array.from(map, ([key, list]) => ({
      key,
      open: list.filter(isOpen).length,
      late: list.filter(w => isOpen(w) && isLate(w)).length,
      waiting: list.filter(w => w.status === 'under_review').length,
      done: list.filter(w => w.status === 'completed' && dayOf(w.completed_at).startsWith(month)).length,
    }))
      .filter(row => group === 'department' || row.open || row.done)
      .sort((a, b) => b.open - a.open);
  }, [works, group, month]);

  const q = plain(search);
  const paymentRows = (payments === 'owing' ? owing : payments === 'received' ? paid : sales.filter(d => String(d.date || '').startsWith(month)))
    .filter(d => !q || [d.company_name, d.service, d.employee_name].some(v => plain(v).includes(q)))
    .sort((a, b) => String(payments === 'received' ? dsrCollectedDate(b) : b.date).localeCompare(String(payments === 'received' ? dsrCollectedDate(a) : a.date)));

  const openLeads = leads.filter(l => l.stage !== 'won' && l.stage !== 'lost');
  const wonInMonth = leads.filter(l => l.stage === 'won' && l.closed.startsWith(month));
  const sources = useMemo(() => {
    const map = new Map<string, number>();
    leads.forEach(l => {
      const name = l.source ? SOURCE_NAMES[l.source]?.[isAr ? 1 : 0] || l.source : t('Not set', 'غير محدد');
      map.set(name, (map.get(name) || 0) + 1);
    });
    return Array.from(map).sort((a, b) => b[1] - a[1]);
  }, [leads, isAr]);

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="animate-spin text-[#A11212]" /></div>;
  }

  const empty = (text: string) => <p className="py-5 text-center text-xs font-medium text-gray-400">{text}</p>;

  const stat = (label: string, value: string | number, hint: string, alert?: boolean) => (
    <div className={CARD}>
      <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{label}</p>
      <p className={`mt-1 text-xl font-black ${alert ? 'text-[#A11212]' : 'text-gray-900'}`}>{value}</p>
      <p className="text-[10px] font-medium text-gray-400">{hint}</p>
    </div>
  );

  /** One list under "Needs your action": the first few, the rest on request */
  const actionList = (id: string, title: string, rows: { key: string; to: string; title: string; detail: string; alert?: boolean }[], none: string) => (
    <div className={CARD}>
      <h4 className="mb-1 flex items-center justify-between text-xs font-bold text-gray-900">
        {title}
        <span className={`rounded-full px-2 py-0.5 text-[10px] ${rows.length ? 'bg-red-50 text-[#A11212]' : 'bg-gray-100 text-gray-500'}`}>{rows.length}</span>
      </h4>
      {rows.length === 0 && empty(none)}
      {(showAll[id] ? rows : rows.slice(0, 4)).map(row => (
        <Link key={row.key} to={row.to} className="block border-t border-gray-100 py-2 text-xs hover:text-[#A11212]">
          <span className="block font-bold">{row.title}</span>
          <span className={`block ${row.alert ? 'text-red-700' : 'text-gray-500'}`}>{row.detail}</span>
        </Link>
      ))}
      {rows.length > 4 && (
        <button type="button" onClick={() => setShowAll(s => ({ ...s, [id]: !s[id] }))} className="pt-1 text-[11px] font-bold text-[#A11212] cursor-pointer">
          {showAll[id] ? t('Show less', 'عرض أقل') : `${t('Show all', 'عرض الكل')} (${rows.length})`}
        </button>
      )}
    </div>
  );

  const tabs = <T extends string>(value: T, set: (v: T) => void, options: [T, string][]) => (
    <div className="flex flex-wrap gap-1">
      {options.map(([id, label]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => set(id)}
          className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${value === id ? 'bg-[#A11212] text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-4 pb-10" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-black text-gray-900">{t('CRM dashboard', 'لوحة قيادة CRM')}</h2>
        <input type="month" value={month} max={thisMonth()} onChange={e => setMonth(e.target.value || thisMonth())} aria-label={t('Month', 'الشهر')} className={FIELD} />
      </div>

      {data.missing.length > 0 && (
        <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-bold text-amber-900">
          {t('Could not load:', 'تعذر تحميل:')} {data.missing.join(', ')}
        </p>
      )}
      {sales.length === 0 && (
        <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-bold text-amber-900">
          {t('No Sales Register entries can be seen. If the accountant has entries, the database may not allow CRM to read them.', 'لا تظهر أي سجلات مبيعات. إذا كان لدى المحاسب سجلات، فقد لا تسمح قاعدة البيانات لموظفي CRM بقراءتها.')}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        {stat(t('Open works', 'أعمال مفتوحة'), open.length, t('now', 'الآن'))}
        {stat(t('Late works', 'أعمال متأخرة'), late.length, t('now', 'الآن'), late.length > 0)}
        {stat(t('Waiting review', 'بانتظار المراجعة'), waiting.length, t('now', 'الآن'))}
        {stat(t('Completed', 'مكتملة'), done.length, t('in the month', 'خلال الشهر'))}
        {stat(t('Money received', 'المبالغ المستلمة'), money(received), t('in the month', 'خلال الشهر'))}
        {stat(t('Still to collect', 'المتبقي للتحصيل'), money(toCollect), t('up to the end of the month', 'حتى نهاية الشهر'), toCollect > 0)}
      </div>

      <h3 className="text-sm font-black text-gray-900">{t('Needs your action', 'يحتاج إلى إجراء منك')}</h3>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {actionList('follow', t('Lead follow-ups due', 'متابعات مستحقة'), followUps.map(l => ({
          key: l.id, to: '/crm/leads', title: l.name, detail: `${l.contact} · ${l.followUp}`, alert: l.followUp < today(),
        })), t('No follow-ups due.', 'لا توجد متابعات مستحقة.'))}
        {actionList('works', t('Late or not assigned works', 'أعمال متأخرة أو غير مسندة'), troubled.map(w => ({
          key: w.id, to: w.client_id ? `/crm/combo/${w.client_id}` : '/crm/combo', title: `${w.title} — ${clientName(w)}`,
          detail: `${staffName(w.employee_id)} · ${daysSince(w.created_at)} ${t('days', 'يوم')}${w.delay_note ? ` · ${w.delay_note}` : ''}`, alert: true,
        })), t('All works are on time.', 'كل الأعمال في موعدها.'))}
        {actionList('unrecorded', t('Finished, not in Sales Register', 'منجزة وغير مسجلة بالمبيعات'), unrecorded.map(w => ({
          key: w.id, to: w.client_id ? `/crm/combo/${w.client_id}` : '/crm/combo', title: `${w.title} — ${clientName(w)}`,
          detail: `${staffName(w.employee_id)} · ${t('Assign Work says:', 'في تكليف الأعمال:')} ${t(paymentInfo(w.payment_status).en, paymentInfo(w.payment_status).ar)}`,
        })), t('Every finished work is recorded.', 'كل الأعمال المنجزة مسجلة.'))}
        {actionList('quotes', t('Quotes waiting for reply', 'عروض بانتظار الرد'), sentQuotes.map(qt => ({
          key: qt.id, to: '/crm/quotations', title: qt.client_name || qt.title || '',
          detail: `${qt.quotation_number || qt.quote_number || ''} · ${money(Number(qt.total_amount || qt.subtotal || 0))} · ${dayOf(qt.created_at)}`,
        })), draftQuotes.length ? t(`${draftQuotes.length} draft(s) not sent yet.`, `${draftQuotes.length} مسودة لم ترسل بعد.`) : t('None waiting.', 'لا يوجد.'))}
      </div>

      <div className={CARD}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-black text-gray-900">{t('Works status', 'حالة الأعمال')}</h3>
          <div className="flex flex-wrap items-center gap-3">
            {tabs(group, setGroup, [['department', t('By department', 'حسب القسم')], ['employee', t('By employee', 'حسب الموظف')]])}
            <Link to="/crm/combo" className="text-xs font-bold text-[#A11212]">{t('Open Assign Work', 'فتح تكليف الأعمال')}</Link>
          </div>
        </div>
        {groups.length === 0 ? empty(t('No works yet.', 'لا توجد أعمال بعد.')) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className={TH}>{group === 'department' ? t('Department', 'القسم') : t('Employee', 'الموظف')}</th>
                  <th className={TH}>{t('Open', 'مفتوحة')}</th>
                  <th className={TH}>{t('Late', 'متأخرة')}</th>
                  <th className={TH}>{t('Review', 'مراجعة')}</th>
                  <th className={TH}>{t('Completed', 'مكتملة')}</th>
                </tr>
              </thead>
              <tbody>
                {groups.map(row => (
                  <tr key={row.key || 'none'} className="border-b border-gray-50">
                    <td className={`${TD} font-bold text-gray-900`}>{group === 'department' ? departmentName(row.key, isAr) : staffName(row.key)}</td>
                    <td className={TD}>{row.open}</td>
                    <td className={`${TD} ${row.late ? 'font-bold text-red-700' : ''}`}>{row.late}</td>
                    <td className={TD}>{row.waiting}</td>
                    <td className={TD}>{row.done}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className={CARD}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-gray-900">{t('Payments', 'المدفوعات')}</h3>
            <p className="text-[11px] font-medium text-gray-400">{t('From the Sales Register', 'من سجل المبيعات')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {tabs(payments, setPayments, [['owing', t('To collect', 'للتحصيل')], ['received', t('Received', 'المستلمة')], ['all', t('Sales of month', 'مبيعات الشهر')]])}
            <div className="relative">
              <Search size={13} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('Search client or service', 'ابحث بالعميل أو الخدمة')} className={`${FIELD} ps-8`} />
            </div>
          </div>
        </div>
        {paymentRows.length === 0 ? empty(t('Nothing here.', 'لا يوجد شيء.')) : (
          <>
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className={TH}>{t('Client', 'العميل')}</th>
                    <th className={TH}>{t('Service', 'الخدمة')}</th>
                    <th className={`${TH} hidden sm:table-cell`}>{t('Total', 'الإجمالي')}</th>
                    <th className={TH}>{t('Received', 'المستلم')}</th>
                    <th className={TH}>{t('Balance', 'المتبقي')}</th>
                  </tr>
                </thead>
                <tbody>
                  {paymentRows.map(d => (
                    <tr key={d.id} className="border-b border-gray-50">
                      <td className={TD}>
                        <span className="block font-bold text-gray-900">{d.company_name}</span>
                        <span className="text-gray-400">{d.date}{d.employee_name ? ` · ${d.employee_name}` : ''}</span>
                      </td>
                      <td className={TD}>{d.service}</td>
                      <td className={`${TD} hidden whitespace-nowrap sm:table-cell`}>{money(d.status === 'Unpaid' ? Number(d.amount || 0) : dsrCollectedAmount(d) + owedOn(d))}</td>
                      <td className={`${TD} whitespace-nowrap text-green-700`}>{money(dsrCollectedAmount(d))}</td>
                      <td className={`${TD} whitespace-nowrap ${owedOn(d) > 0 ? 'font-bold text-red-700' : 'text-gray-400'}`}>{money(owedOn(d))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="pt-2 text-[11px] font-bold text-gray-500">
              {paymentRows.length} {t('entries', 'سجل')} · {t('received', 'المستلم')} {money(total(paymentRows, dsrCollectedAmount))} · {t('balance', 'المتبقي')} {money(total(paymentRows, owedOn))}
            </p>
          </>
        )}
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <div className={`${CARD} lg:col-span-2`}>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-black text-gray-900">{t('Leads by stage', 'الفرص حسب المرحلة')}</h3>
            <Link to="/crm/leads" className="text-xs font-bold text-[#A11212]">{t('Open Lead Pipeline', 'فتح خط الفرص')}</Link>
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-gray-100">
                <th className={TH}>{t('Stage', 'المرحلة')}</th>
                <th className={TH}>{t('Leads', 'العدد')}</th>
                <th className={TH}>{t('Expected value', 'القيمة المتوقعة')}</th>
              </tr>
            </thead>
            <tbody>
              {STAGES.map(stage => {
                const list = leads.filter(l => l.stage === stage);
                return (
                  <tr key={stage} className="border-b border-gray-50">
                    <td className={`${TD} font-bold text-gray-900`}>{t(STAGE_CONFIG[stage].labelEn, STAGE_CONFIG[stage].labelAr)}</td>
                    <td className={TD}>{list.length}</td>
                    <td className={TD}>{money(total(list, l => l.value))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
            <p className="rounded-lg bg-gray-50 p-3"><span className="block text-gray-500">{t('Open leads value', 'قيمة الفرص المفتوحة')}</span><b>{money(total(openLeads, l => l.value))}</b></p>
            <p className="rounded-lg bg-gray-50 p-3"><span className="block text-gray-500">{t('Won in the month (agreed)', 'المكسوبة خلال الشهر (المتفق عليها)')}</span><b>{money(total(wonInMonth, l => l.value))} · {wonInMonth.length}</b></p>
            <p className="rounded-lg bg-gray-50 p-3"><span className="block text-gray-500">{t('Money received in the month', 'المستلم خلال الشهر')}</span><b>{money(received)}</b></p>
          </div>
        </div>

        <div className={CARD}>
          <h3 className="mb-2 text-sm font-black text-gray-900">{t('Where leads come from', 'مصادر الفرص')}</h3>
          {sources.length === 0 && empty(t('No leads yet.', 'لا توجد فرص بعد.'))}
          {sources.map(([name, count]) => (
            <div key={name} className="py-1.5 text-xs">
              <p className="flex justify-between gap-2"><span className="font-bold text-gray-800">{name}</span><span className="text-gray-500">{count}</span></p>
              <div className="mt-1 h-1.5 rounded-full bg-gray-100">
                <div className="h-1.5 rounded-full bg-[#A11212]" style={{ width: `${(count / leads.length) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
