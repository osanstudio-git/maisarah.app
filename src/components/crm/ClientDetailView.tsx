import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, Building2, User, Briefcase, KeyRound, CheckCircle2, History, Phone, Mail,
  FileText, Receipt, ListChecks, Info, Loader2, ExternalLink, Star, Pencil
} from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { formatDateDMY } from '../common/DateDMYInput';
import { quoteBelongsToClient } from '../../utils/clientMatch';
import { loadStaff, serviceDepartment, type StaffMember } from '../../utils/assignWork';
import { getAllDepartments } from '../../config/departments';

export interface ClientDetailClient {
  id: string;
  name: string;
  email: string;
  phone: string;
  companyPhone?: string;
  companyName?: string;
  registrationNumber?: string;
  b2b_partner_id?: string;
  b2b_partner_name?: string;
  servicesPackage: string[];
  overallManager: string;
  delegatedServices: Record<string, string>;
  created_at: string;
  monthlyBilling: number;
  yearlyBilling: number;
  activityHistory: string[];
  contractExpiryDate?: string;
  isClubMember?: boolean;
  portal_access_sent?: boolean;
  portal_sent_at?: string;
}

interface Props {
  client: ClientDetailClient;
  isAr: boolean;
  onBack: () => void;
  onAssignTasks: () => void;
  onPortalAccess: () => void;
  onOpenPartner: () => void;
  onViewLogs: () => void;
  onEdit: () => void;
}

type TabId = 'overview' | 'works' | 'billing' | 'quotations' | 'activity';

const omr = (n: number | string | null | undefined) =>
  (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

const WORK_STATUS: Record<string, { en: string; ar: string; cls: string }> = {
  pending: { en: 'Pending', ar: 'معلق', cls: 'bg-gray-100 text-gray-700 border-gray-200' },
  started: { en: 'Started', ar: 'بدأ', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  ongoing: { en: 'In progress', ar: 'قيد التنفيذ', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  under_review: { en: 'Under review', ar: 'قيد المراجعة', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
  delayed: { en: 'Delayed', ar: 'متأخر', cls: 'bg-red-50 text-red-700 border-red-200' },
  completed: { en: 'Completed', ar: 'مكتمل', cls: 'bg-green-50 text-green-700 border-green-200' },
  cancelled: { en: 'Cancelled', ar: 'ملغي', cls: 'bg-gray-100 text-gray-500 border-gray-200' },
};

const DOC_STATUS_CLS = (s: string) =>
  ['paid', 'approved', 'invoiced', 'verified', 'accepted'].includes(s)
    ? 'bg-green-50 text-green-700 border-green-200'
    : ['cancelled', 'declined', 'rejected', 'overdue'].includes(s)
      ? 'bg-red-50 text-red-700 border-red-200'
      : 'bg-amber-50 text-amber-700 border-amber-200';

const Badge = ({ cls, children }: { cls: string; children: React.ReactNode }) => (
  <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${cls}`}>{children}</span>
);

const Field = ({ label, value }: { label: string; value?: React.ReactNode }) => (
  <div>
    <dt className="text-xs text-gray-500">{label}</dt>
    <dd className="mt-0.5 text-sm font-medium text-gray-900 break-words">{value || <span className="text-gray-300">—</span>}</dd>
  </div>
);

export default function ClientDetailView({
  client, isAr, onBack, onAssignTasks, onPortalAccess, onOpenPartner, onViewLogs, onEdit,
}: Props) {
  const [tab, setTab] = useState<TabId>('overview');
  const [loading, setLoading] = useState(true);
  const [raw, setRaw] = useState<any>(null);
  const [works, setWorks] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [receipts, setReceipts] = useState<any[]>([]);
  const [quotes, setQuotes] = useState<any[]>([]);
  const [loadNotes, setLoadNotes] = useState<string[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);

  useEffect(() => {
    loadStaff().then(setStaff).catch(() => setStaff([]));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      const notes: string[] = [];
      const [rawRes, worksRes, invRes, rcptRes, quoteRes, looseQuoteRes] = await Promise.all([
        supabase.from('clients').select('*').eq('id', client.id).maybeSingle(),
        supabase.from('services').select('*').eq('client_id', client.id).order('created_at', { ascending: false }),
        supabase.from('invoices').select('*').eq('client_id', client.id).order('created_at', { ascending: false }),
        supabase.from('receipts').select('*').eq('client_id', client.id).order('created_at', { ascending: false }),
        supabase.from('quotations').select('*').eq('client_id', client.id).order('created_at', { ascending: false }),
        // older quotes saved without a client link are matched by name below
        supabase.from('quotations').select('*').is('client_id', null).order('created_at', { ascending: false }).limit(1000),
      ]);
      if (cancelled) return;
      if (worksRes.error) notes.push(`Works: ${worksRes.error.message}`);
      if (invRes.error) notes.push(`Invoices: ${invRes.error.message}`);
      if (rcptRes.error) notes.push(`Receipts: ${rcptRes.error.message}`);
      if (quoteRes.error || looseQuoteRes.error) notes.push(`Quotations: ${(quoteRes.error || looseQuoteRes.error)!.message}`);
      setRaw(rawRes.data || null);
      setWorks(worksRes.data || []);
      setInvoices(invRes.data || []);
      setReceipts(rcptRes.data || []);
      setQuotes([...(quoteRes.data || []), ...(looseQuoteRes.data || [])].filter((q: any) => quoteBelongsToClient(q, { id: client.id, company_name: client.companyName || client.name || '' })));
      setLoadNotes(notes);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [client.id]);

  const stats = useMemo(() => {
    const activeWorks = works.filter(w => !['completed', 'cancelled'].includes(w.status)).length;
    const completedWorks = works.filter(w => w.status === 'completed').length;
    const invoiced = invoices.filter(i => i.status !== 'cancelled').reduce((s, i) => s + (Number(i.total_amount ?? i.amount) || 0), 0);
    const collected = receipts.filter(r => r.status === 'verified').reduce((s, r) => s + (Number(r.amount_paid) || 0), 0);
    return { activeWorks, completedWorks, invoiced, collected, outstanding: Math.max(0, invoiced - collected) };
  }, [works, invoices, receipts]);

  // Departments of the client's works; before any work exists, the account owner's department
  const departmentText = useMemo(() => {
    let ids = works.map(w => serviceDepartment(w.department_id)).filter(Boolean);
    if (ids.length === 0) {
      const owner = staff.find(p => p.id === raw?.assigned_employee_id)
        || staff.find(p => p.name === client.overallManager);
      ids = owner?.departments || [];
    }
    const all = getAllDepartments();
    return Array.from(new Set(ids))
      .map(id => {
        const d = all.find(x => x.id === id);
        return d ? (isAr ? d.name_ar || d.name : d.name) : '';
      })
      .filter(Boolean)
      .join(', ');
  }, [works, staff, raw, client.overallManager, isAr]);

  const title = client.companyName || client.name;
  const tabs: { id: TabId; en: string; ar: string; icon: React.ReactNode; count?: number }[] = [
    { id: 'overview', en: 'Overview', ar: 'نظرة عامة', icon: <Info size={14} /> },
    { id: 'works', en: 'Works', ar: 'الأعمال', icon: <ListChecks size={14} />, count: works.length },
    { id: 'billing', en: 'Billing', ar: 'الفواتير', icon: <Receipt size={14} />, count: invoices.length },
    { id: 'quotations', en: 'Quotations', ar: 'عروض الأسعار', icon: <FileText size={14} />, count: quotes.length },
    { id: 'activity', en: 'Activity', ar: 'السجل', icon: <History size={14} />, count: client.activityHistory.length },
  ];

  const L = (en: string, ar: string) => (isAr ? ar : en);

  return (
    <div className="space-y-5">
      {/* Back + header */}
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-gray-900 cursor-pointer"
      >
        <ArrowLeft size={16} className="rtl:rotate-180" />
        {L('Back to clients', 'العودة إلى العملاء')}
      </button>

      <div className="rounded-xl border border-gray-200 bg-white p-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-600">
              {client.companyName ? <Building2 size={22} /> : <User size={22} />}
            </div>
            <div className="min-w-0">
              <h2 className="text-xl font-semibold text-gray-900 truncate">{title}</h2>
              <p className="mt-0.5 text-sm text-gray-500">
                {client.registrationNumber ? <>CR {client.registrationNumber}</> : L('No CR number', 'لا يوجد سجل تجاري')}
                {client.created_at ? <> · {L('Client since', 'عميل منذ')} {formatDateDMY(client.created_at)}</> : null}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {client.b2b_partner_id || client.b2b_partner_name ? (
                  <button type="button" onClick={onOpenPartner} className="cursor-pointer">
                    <Badge cls="bg-amber-50 text-amber-800 border-amber-200">
                      <span className="inline-flex items-center gap-1"><Building2 size={11} />{client.b2b_partner_name || 'B2B partner'}<ExternalLink size={10} /></span>
                    </Badge>
                  </button>
                ) : (
                  <Badge cls="bg-gray-100 text-gray-600 border-gray-200">{L('Direct client', 'عميل مباشر')}</Badge>
                )}
                <Badge cls={client.portal_access_sent ? 'bg-green-50 text-green-700 border-green-200' : 'bg-gray-100 text-gray-500 border-gray-200'}>
                  {client.portal_access_sent ? L('Portal active', 'البوابة مفعلة') : L('No portal access', 'لا توجد بوابة')}
                </Badge>
                {client.isClubMember && (
                  <Badge cls="bg-purple-50 text-purple-700 border-purple-200">
                    <span className="inline-flex items-center gap-1"><Star size={11} />{L('Club member', 'عضو النادي')}</span>
                  </Badge>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
            >
              <Pencil size={15} />
              {L('Edit client', 'تعديل العميل')}
            </button>
            <button
              type="button"
              onClick={onPortalAccess}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
            >
              <KeyRound size={15} />
              {client.portal_access_sent ? L('Resend portal access', 'إعادة إرسال البوابة') : L('Send portal access', 'إرسال بيانات الدخول')}
            </button>
            <button
              type="button"
              onClick={onAssignTasks}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#A11212] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#860e0e] cursor-pointer"
            >
              <Briefcase size={15} />
              {L('Assign work', 'تكليف عمل')}
            </button>
          </div>
        </div>
      </div>

      {/* Key figures */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x rtl:divide-x-reverse divide-gray-100 rounded-xl border border-gray-200 bg-white">
        {[
          { l: L('Works', 'الأعمال'), v: `${stats.activeWorks} ${L('active', 'نشط')}`, sub: `${stats.completedWorks} ${L('completed', 'مكتمل')}` },
          { l: L('Invoiced', 'المفوتر'), v: `OMR ${omr(stats.invoiced)}`, sub: `${invoices.length} ${L('invoices', 'فواتير')}` },
          { l: L('Outstanding', 'المتبقي'), v: `OMR ${omr(stats.outstanding)}`, sub: `${L('Collected', 'محصل')} ${omr(stats.collected)}` },
        ].map(k => (
          <div key={k.l} className="px-4 py-3.5">
            <p className="text-xs text-gray-500">{k.l}</p>
            <p className="mt-1 text-lg font-semibold text-gray-900">{k.v}</p>
            {k.sub && <p className="text-xs text-gray-400">{k.sub}</p>}
          </div>
        ))}
      </div>

      {loadNotes.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          {L('Some sections could not be loaded:', 'تعذر تحميل بعض الأقسام:')} {loadNotes.join(' · ')}
        </div>
      )}

      {/* Tabs */}
      <div className="rounded-xl border border-gray-200 bg-white">
        <div className="flex flex-wrap gap-1 border-b border-gray-200 px-3 pt-2">
          {tabs.map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium cursor-pointer transition-colors ${tab === t.id ? 'border-[#A11212] text-[#A11212]' : 'border-transparent text-gray-500 hover:text-gray-800'}`}
            >
              {t.icon}
              {isAr ? t.ar : t.en}
              {t.count !== undefined && <span className="text-xs text-gray-400">{t.count}</span>}
            </button>
          ))}
        </div>

        <div className="p-5">
          {loading ? (
            <div className="flex items-center justify-center py-12 text-gray-400"><Loader2 className="animate-spin" size={22} /></div>
          ) : (
            <>
              {tab === 'overview' && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                  <section>
                    <h3 className="mb-3 text-sm font-semibold text-gray-900">{L('Company', 'الشركة')}</h3>
                    <dl className="space-y-3">
                      <Field label={L('Company name', 'اسم الشركة')} value={client.companyName || client.name} />
                      <Field label={L('CR number', 'السجل التجاري')} value={client.registrationNumber} />
                      <Field label={L('VAT number', 'الرقم الضريبي')} value={raw?.vat_number} />
                      <Field label={L('Industry / activity', 'النشاط')} value={raw?.industry || raw?.activity} />
                      <Field label={L('Compliance status', 'حالة الامتثال')} value={raw?.compliance_status} />
                      <Field label={L('Contract expiry', 'انتهاء العقد')} value={client.contractExpiryDate ? formatDateDMY(client.contractExpiryDate) : ''} />
                    </dl>
                  </section>

                  <section>
                    <h3 className="mb-3 text-sm font-semibold text-gray-900">{L('Contact', 'جهة الاتصال')}</h3>
                    <dl className="space-y-3">
                      <Field label={L('Representative', 'الممثل')} value={raw?.representative_name || client.name} />
                      <Field
                        label={L('Phone', 'الهاتف')}
                        value={(raw?.representative_phone || client.phone) && (
                          <span className="inline-flex items-center gap-1.5"><Phone size={13} className="text-gray-400" />{raw?.representative_phone || client.phone}</span>
                        )}
                      />
                      <Field
                        label={L('Email', 'البريد')}
                        value={(raw?.representative_email || client.email) && (
                          <span className="inline-flex items-center gap-1.5"><Mail size={13} className="text-gray-400" />{raw?.representative_email || client.email}</span>
                        )}
                      />
                      <Field label={L('Company phone', 'هاتف الشركة')} value={client.companyPhone} />
                      <Field label={L('Address', 'العنوان')} value={raw?.address} />
                    </dl>
                  </section>

                  <section>
                    <h3 className="mb-3 text-sm font-semibold text-gray-900">{L('Account', 'الحساب')}</h3>
                    <dl className="space-y-3">
                      <Field label={L('Account owner', 'مسؤول الحساب')} value={client.overallManager} />
                      <Field label={L('Departments', 'الأقسام')} value={departmentText} />
                      <Field label={L('Channel', 'القناة')} value={client.b2b_partner_name || L('Direct', 'مباشر')} />
                      <Field label={L('Portal access', 'بوابة العميل')} value={client.portal_access_sent ? `${L('Sent', 'أُرسلت')}${client.portal_sent_at ? ` · ${formatDateDMY(client.portal_sent_at)}` : ''}` : L('Not sent', 'لم تُرسل')} />
                    </dl>
                    <div className="mt-4">
                      <p className="text-xs text-gray-500">{L('Services package', 'باقة الخدمات')}</p>
                      {client.servicesPackage.length > 0 ? (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {client.servicesPackage.map(s => (
                            <span key={s} className="rounded-md bg-gray-100 px-2 py-1 text-xs font-medium text-gray-700">
                              {s}
                              {client.delegatedServices?.[s] ? <span className="text-gray-400"> · {client.delegatedServices[s]}</span> : null}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-1 text-sm text-gray-300">—</p>
                      )}
                    </div>
                  </section>
                </div>
              )}

              {tab === 'works' && (
                works.length === 0 ? (
                  <Empty text={L('No works created for this client yet.', 'لا توجد أعمال لهذا العميل بعد.')} />
                ) : (
                  <Table
                    head={[L('Work', 'العمل'), L('Department', 'القسم'), L('Status', 'الحالة'), L('Requested', 'تاريخ الطلب'), L('Fee (OMR)', 'الأتعاب')]}
                    rows={works.map(w => {
                      const st = WORK_STATUS[w.status] || WORK_STATUS.pending;
                      return [
                        <span className="font-medium text-gray-900">{w.title}</span>,
                        <span className="text-gray-600">{(w.department_id || '').replace(/_/g, ' ') || '—'}</span>,
                        <Badge cls={st.cls}>{isAr ? st.ar : st.en}</Badge>,
                        formatDateDMY(w.request_date || w.created_at),
                        <span className="tabular-nums">{omr(w.charge_amount ?? w.budget)}</span>,
                      ];
                    })}
                    endCols={[4]}
                  />
                )
              )}

              {tab === 'billing' && (
                invoices.length === 0 && receipts.length === 0 ? (
                  <Empty text={L('No invoices or receipts for this client yet.', 'لا توجد فواتير أو إيصالات لهذا العميل بعد.')} />
                ) : (
                  <div className="space-y-6">
                    {invoices.length > 0 && (
                      <div>
                        <h3 className="mb-2 text-sm font-semibold text-gray-900">{L('Invoices', 'الفواتير')}</h3>
                        <Table
                          head={[L('Invoice', 'الفاتورة'), L('Date', 'التاريخ'), L('Status', 'الحالة'), L('Total (OMR)', 'الإجمالي')]}
                          rows={invoices.map(i => [
                            <span className="font-medium text-gray-900">{i.invoice_number}</span>,
                            formatDateDMY(i.issued_at || i.created_at),
                            <Badge cls={DOC_STATUS_CLS(String(i.status))}>{i.status}</Badge>,
                            <span className="tabular-nums">{omr(i.total_amount ?? i.amount)}</span>,
                          ])}
                          endCols={[3]}
                        />
                      </div>
                    )}
                    {receipts.length > 0 && (
                      <div>
                        <h3 className="mb-2 text-sm font-semibold text-gray-900">{L('Receipts', 'الإيصالات')}</h3>
                        <Table
                          head={[L('Receipt', 'الإيصال'), L('Date', 'التاريخ'), L('Method', 'الطريقة'), L('Status', 'الحالة'), L('Paid (OMR)', 'المدفوع')]}
                          rows={receipts.map(r => [
                            <span className="font-medium text-gray-900">{r.receipt_number}</span>,
                            formatDateDMY(r.payment_date || r.created_at),
                            r.payment_method || '—',
                            <Badge cls={DOC_STATUS_CLS(String(r.status))}>{r.status}</Badge>,
                            <span className="tabular-nums">{omr(r.amount_paid)}</span>,
                          ])}
                          endCols={[4]}
                        />
                      </div>
                    )}
                  </div>
                )
              )}

              {tab === 'quotations' && (
                quotes.length === 0 ? (
                  <Empty text={L('No quotations for this client yet.', 'لا توجد عروض أسعار لهذا العميل بعد.')} />
                ) : (
                  <Table
                    head={[L('Quote', 'العرض'), L('Services', 'الخدمات'), L('Date', 'التاريخ'), L('Status', 'الحالة'), L('Total (OMR)', 'الإجمالي')]}
                    rows={quotes.map(q => [
                      <span className="font-medium text-gray-900">{q.quote_number || q.id?.slice(0, 8)}</span>,
                      <span className="text-gray-600">{Array.isArray(q.services) ? q.services.join(', ') : (q.service_details || '—')}</span>,
                      formatDateDMY(q.created_at),
                      <Badge cls={DOC_STATUS_CLS(String(q.status))}>{q.status}</Badge>,
                      <span className="tabular-nums">{omr(q.total_amount ?? q.subtotal)}</span>,
                    ])}
                    endCols={[4]}
                  />
                )
              )}

              {tab === 'activity' && (
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-gray-900">{L('Activity log', 'سجل النشاط')}</h3>
                    <button
                      type="button"
                      onClick={onViewLogs}
                      className="text-sm font-medium text-[#A11212] hover:underline cursor-pointer"
                    >
                      {L('Add a note', 'إضافة ملاحظة')}
                    </button>
                  </div>
                  {client.activityHistory.length === 0 ? (
                    <Empty text={L('No activity recorded yet.', 'لا يوجد نشاط مسجل بعد.')} />
                  ) : (
                    <ol className="space-y-2.5">
                      {client.activityHistory.slice().reverse().map((log, i) => (
                        <li key={i} className="flex gap-3 text-sm text-gray-700">
                          <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-gray-300" />
                          <span>{log}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="py-10 text-center text-sm text-gray-400">{text}</p>;
}

function Table({ head, rows, endCols = [] }: { head: string[]; rows: React.ReactNode[][]; endCols?: number[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-gray-50 text-xs text-gray-500">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`px-4 py-2 font-medium ${endCols.includes(i) ? 'text-end' : 'text-start'}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map((cells, r) => (
            <tr key={r} className="hover:bg-gray-50/60">
              {cells.map((c, i) => (
                <td key={i} className={`px-4 py-2.5 ${endCols.includes(i) ? 'text-end' : 'text-start'}`}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
