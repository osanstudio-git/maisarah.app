import { waLink } from '../../utils/whatsapp';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { Loader2, MapPin, MessageCircle, Phone, Plus, Search, UserCheck, UserPlus } from 'lucide-react';
import { DuplicateList, findDuplicates, useDuplicateCheck, type ExistingClient } from '../../components/crm/ClientDuplicates';
import { LeadDuplicateList, useLeadDuplicateCheck } from '../../components/crm/LeadDuplicates';
import { ServiceSelect } from '../../components/common/ServicePicker';
import PhoneInputWithCode from '../../components/common/PhoneInputWithCode';
import { ClientSourceFields } from '../../components/common/ClientSourceFields';
import { emptySource, isReferralColumnError, REFERRAL_SQL_MESSAGE, sourceColumns, sourceError, sourceFromLead } from '../../utils/clientSource';
import { Modal } from '../../components/manager/ClientForm';
import { useAuth } from '../../hooks/useAuth';
import { callTime, isCallNumber, lastCallNote, OUTCOMES as CALL_OUTCOMES, outcomeOf, RESULT_NAMES, waitingCall, type CallInfo, type CallResult, type Outcome } from '../../utils/callList';
import { supabase } from '../../lib/supabaseClient';
import { departmentOfJob, loadStaff, notifyHeadsOfServices, sendWorkNotices, type StaffMember } from '../../utils/assignWork';
import { workKey } from '../../utils/dsrWorks';
import { ensureCompanyDocumentFolder } from '../../utils/companyFolder';
import { dayOf, readAll, thisMonth } from '../../utils/officeReport';
import { wonValues } from '../../utils/wonValue';
import { totalsOf, useSalesFigures } from '../../utils/salesFigures';
import { DateRangeFilter, SearchBox } from '../../components/common/DateRangeFilter';
import { inRange, rangeDays, useDateRange, useKeptSearch } from '../../utils/dateRange';
import { encodeLeadNotes, LEAD_STAGES, normalizeStage, parseLeadNotes, SPEC_SOURCES, STAGE_CONFIG, type SalesStage } from '../../utils/salesCrmSync';
import { departmentOfService, getServiceGroups, plainService, SERVICE_DEPARTMENT_IDS, useServiceList } from '../../utils/serviceCatalog';

/**
 * The sales person's page, made for a phone: who to call today, add a lead, record a visit
 * and register a client. Leads are the same ones CRM sees in Lead Pipeline.
 */

type Tab = 'calls' | 'mine' | 'team' | 'works' | 'visits';

const STAGES: SalesStage[] = LEAD_STAGES;
/** How a stage is saved in the database */
const SAVED_AS: Partial<Record<SalesStage, string>> = { won: 'accepted', lost: 'rejected' };

const SOURCES = [{ id: 'Field Sales', en: 'Field visit', ar: 'زيارة ميدانية' }, ...SPEC_SOURCES];
const PURPOSES: [string, string][] = [
  ['New Service Pitch', 'عرض خدمات'], ['Quotation Follow-up', 'متابعة عرض سعر'], ['Document Collection', 'استلام مستندات'],
  ['Contract Signing', 'توقيع عقد'], ['Account Review', 'مراجعة حساب'],
];
const OUTCOMES: [string, string][] = [
  ['Interested - needs a quotation', 'مهتم - يحتاج عرض سعر'], ['Follow-up needed', 'يحتاج متابعة'],
  ['Agreed', 'وافق'], ['Not interested now', 'غير مهتم حالياً'],
];

const WORK_STATUS: Record<string, [string, string, string]> = {
  pending: ['Pending', 'قيد الانتظار', 'bg-amber-50 text-amber-700'],
  started: ['In progress', 'قيد التنفيذ', 'bg-blue-50 text-blue-700'],
  ongoing: ['In progress', 'قيد التنفيذ', 'bg-blue-50 text-blue-700'],
  in_progress: ['In progress', 'قيد التنفيذ', 'bg-blue-50 text-blue-700'],
  under_review: ['In review', 'قيد المراجعة', 'bg-purple-50 text-purple-700'],
  delayed: ['Delayed', 'متأخر', 'bg-red-50 text-red-700'],
  completed: ['Completed', 'مكتمل', 'bg-green-50 text-green-700'],
};
const workDone = (status: string) => status === 'completed' || status === 'cancelled';

const CARD = 'rounded-xl border border-gray-200 bg-white p-4';
const FIELD = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-xs font-medium text-gray-900 outline-none focus:border-[#A11212]';
const BUTTON = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 hover:border-[#A11212] hover:text-[#A11212] cursor-pointer disabled:opacity-50';
const PRIMARY = 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#A11212] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#8a0f0f] cursor-pointer disabled:opacity-50';

/** The lead list's columns on a computer */
const COLUMNS = 'md:grid-cols-[minmax(0,2.2fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,0.9fr)_10.5rem] md:gap-3';
const today = () => new Date().toLocaleDateString('en-CA');
const digits = (v?: string | null) => (v || '').replace(/\D/g, '');
/** A country code on its own is not a phone number */
const phoneOf = (v: string) => (digits(v).length >= 8 ? v.trim() : '');

const emptyLead = () => ({ contact: '', company: '', phone: '', email: '', cr: '', source: 'Field Sales', service: '', value: '', followUp: '', location: '', note: '' });
const emptyVisit = () => ({ leadId: '', client: '', location: '', purpose: PURPOSES[0][0], outcome: OUTCOMES[0][0], followUp: '', notes: '' });
const emptyClient = () => ({ company: '', contact: '', phone: '', email: '', cr: '', service: '', value: '', employeeId: '', source: emptySource() });

interface Lead {
  id: string;
  contact: string;
  company: string;
  phone: string;
  email: string;
  service: string;
  value: number;
  stage: SalesStage;
  mine: boolean;
  owner: string;
  call?: CallInfo;
  handedBy?: string;
  handoverNote?: string;
  clientId: string;
  followUp: string;
  closed: string;
  notes: string;
  raw: any;
}

export default function FieldSalesPortal() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const { user, role } = useAuth();
  // a sales person does not see other sales people's leads
  const salesOnly = role === 'sales';
  const navigate = useNavigate();
  // /sales is the dashboard; /sales/leads is the working page (calls, leads, visits)
  const view = useParams().view;
  const dashboard = !view || view === 'dashboard';
  useServiceList();
  const myName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Sales';

  const [leads, setLeads] = useState<Lead[]>([]);
  const [visits, setVisits] = useState<any[]>([]);
  const [quotes, setQuotes] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [names, setNames] = useState<Record<string, string>>({});
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [assignTo, setAssignTo] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [works, setWorks] = useState<any[]>([]);
  const [quoteById, setQuoteById] = useState<Record<string, any>>({});
  const [workId, setWorkId] = useState('');
  const [cancelAsk, setCancelAsk] = useState(false);
  const [workFilter, setWorkFilter] = useState<'open' | 'done' | 'all'>('open');
  // Filters, kept while moving between pages
  const [dashRange, setDashRange] = useDateRange('sales_dashboard', 'month');
  const [dashSearch, setDashSearch] = useKeptSearch('sales_dashboard');
  const [dealsShown, setDealsShown] = useState(15);
  const [leadRange, setLeadRange] = useDateRange('sales_leads');
  const [serviceFilter, setServiceFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [workRange, setWorkRange] = useDateRange('sales_works');
  const [workSearch, setWorkSearch] = useKeptSearch('sales_works');
  const [visitRange, setVisitRange] = useDateRange('sales_visits');
  const [visitSearch, setVisitSearch] = useKeptSearch('sales_visits');
  const [detailId, setDetailId] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [picked, setTab] = useState<Tab | ''>('');
  const [callNotes, setCallNotes] = useState<Record<string, string>>({});
  const [callFilter, setCallFilter] = useState<'todo' | 'all' | Outcome>('todo');
  const [callSearch, setCallSearch] = useState('');
  const [callShown, setCallShown] = useState(60);
  /** A "Not interested" number whose result is being corrected */
  const [fixId, setFixId] = useState('');
  const [callBack, setCallBack] = useState({ id: '', date: '' });
  const [person, setPerson] = useState('');
  const [moreFields, setMoreFields] = useState(false);
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<'open' | 'all' | SalesStage>('open');
  const [openId, setOpenId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [lead, setLead] = useState(emptyLead);
  const [visit, setVisit] = useState<ReturnType<typeof emptyVisit> | null>(null);
  const [client, setClient] = useState<(ReturnType<typeof emptyClient> & { leadId: string }) | null>(null);

  const say = (ok: boolean, text: string) => { setMessage({ ok, text }); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  const refresh = useCallback(async () => {
    const [rows, visitRows, quoteRows, staff] = await Promise.all([
      readAll('crm_leads'),
      readAll('sales_visits'),
      readAll('quotations'),
      loadStaff().catch(() => []),
    ]);
    setNames(Object.fromEntries(staff.map(s => [s.id, s.name])));
    setStaff(staff);
    // Works I assigned, and works of my own clients, so I can follow them
    if (user?.id) {
      const mineIds = new Set<string>(rows.rows.filter(r => r.assigned_to === user.id && r.converted_client_id).map(r => r.converted_client_id));
      const [supervised, byMe] = await Promise.all([
        supabase.from('clients').select('id').eq('assigned_employee_id', user.id),
        supabase.from('services').select('*').eq('assigned_by', user.id),
      ]);
      (supervised.data || []).forEach((c: any) => mineIds.add(c.id));
      const forClients = mineIds.size ? await supabase.from('services').select('*').in('client_id', Array.from(mineIds)) : { data: [] as any[] };
      const merged = new Map<string, any>();
      [...(byMe.data || []), ...(forClients.data || [])].forEach((w: any) => merged.set(w.id, w));
      const list = Array.from(merged.values()).filter(w => w.status !== 'cancelled');
      const clientIds = Array.from(new Set(list.map(w => w.client_id).filter(Boolean)));
      const found = clientIds.length ? await supabase.from('clients').select('id, company_name').in('id', clientIds) : { data: [] as any[] };
      const clientName = new Map((found.data || []).map((c: any) => [c.id, c.company_name]));
      setWorks(list.map(w => ({ ...w, client_label: clientName.get(w.client_id) || '' })).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))));
    }
    if (rows.error) setMessage({ ok: false, text: `Could not load leads: ${rows.error}` });
    else if (visitRows.error) setMessage({ ok: false, text: `Could not load visits: ${visitRows.error}` });
    // a won lead whose work was cancelled is worth 0 now
    const wonMap = await wonValues(rows.rows.map(r => ({ id: r.id, status: normalizeStage(r.status), converted_client_id: r.converted_client_id, estimated_value: Number(r.estimated_value || 0), work_ids: parseLeadNotes(r.notes).meta.work_ids })));
    setLeads(rows.rows.map(r => {
      const { userNotes, meta } = parseLeadNotes(r.notes);
      return {
        id: r.id,
        contact: r.contact_name || r.name || '',
        company: r.company_name || '',
        phone: r.phone || '',
        email: r.email || '',
        service: r.interested_service || '',
        value: wonMap[r.id] ?? Number(r.estimated_value || 0),
        stage: normalizeStage(r.status),
        mine: !!user?.id && r.assigned_to === user.id,
        // the same field "My leads" goes by, so the name always agrees with the tab
        owner: staff.find(s => s.id === r.assigned_to)?.name || meta.owner || '',
        call: meta.call,
        handedBy: meta.handed_by?.name,
        handoverNote: meta.handover_note,
        clientId: r.converted_client_id || '',
        followUp: dayOf(meta.next_followup || r.follow_up_date),
        closed: dayOf(meta.closed_at || r.converted_at || r.updated_at || r.created_at),
        notes: userNotes,
        raw: r,
      };
    }).sort((a, b) => String(b.raw.created_at).localeCompare(String(a.raw.created_at))));
    // open on the numbers to call, when there are some
    const hasCalls = rows.rows.some(r => r.assigned_to === user?.id && waitingCall(parseLeadNotes(r.notes).meta.call, normalizeStage(r.status)));
    setTab(current => current || (hasCalls ? 'calls' : 'mine'));
    setVisits(visitRows.rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))));
    setQuoteById(Object.fromEntries(quoteRows.rows.map(q => [q.id, q])));
    setQuotes(Object.fromEntries(quoteRows.rows.filter(q => q.lead_id).map(q => [q.lead_id, q])));
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    refresh();
    let timer: ReturnType<typeof setTimeout>;
    const soon = () => { clearTimeout(timer); timer = setTimeout(refresh, 800); };
    const channel = supabase.channel('field-sales');
    ['crm_leads', 'sales_visits', 'quotations', 'services'].forEach(table =>
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, soon));
    channel.subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(channel); };
  }, [refresh]);

  const isOpen = (l: Lead) => l.stage !== 'won' && l.stage !== 'lost';
  const isDue = (l: Lead) => isOpen(l) && !!l.followUp && l.followUp <= today();
  const tab: Tab = (salesOnly && picked === 'team' ? 'mine' : picked) || 'mine';
  const goTo = (next: Tab) => {
    setMessage(null);
    setTab(next);
  };
  /** Opens the working page on a tab, from a dashboard card */
  const openLeads = (next: Tab, stage: 'open' | 'all' | SalesStage = 'open') => {
    setMessage(null);
    setTab(next);
    setStageFilter(stage);
    navigate('/sales/leads');
  };
  // A number CRM sent becomes a lead once the person is interested
  const mine = leads.filter(l => l.mine && !isCallNumber(l.call, l.stage));
  const due = leads.filter(l => l.mine && isDue(l));
  // call-backs that are due first, then numbers not tried yet, later call-backs last
  const callRank = (l: Lead) => (isDue(l) ? 0 : !l.call?.tries ? 1 : l.followUp ? 3 : 2);
  const toCall = leads.filter(l => l.mine && waitingCall(l.call, l.stage))
    .sort((a, b) => callRank(a) - callRank(b) || a.followUp.localeCompare(b.followUp) || String(a.raw.created_at).localeCompare(String(b.raw.created_at)));
  const real = leads.filter(l => !isCallNumber(l.call, l.stage));

  // Every number sent to me, whatever happened to it
  const numbers = leads.filter(l => l.mine && l.call);
  const outcome = (l: Lead) => outcomeOf(l.call!, l.stage);
  const allNumbers = [
    ...toCall,
    ...numbers.filter(l => !waitingCall(l.call, l.stage)).sort((a, b) => String(b.call!.at).localeCompare(String(a.call!.at))),
  ];
  const inFilter = (id: 'todo' | 'all' | Outcome) => (id === 'todo' ? toCall : id === 'all' ? allNumbers : allNumbers.filter(l => outcome(l) === id));
  const callQuery = callSearch.trim().toLowerCase();
  const listedCalls = inFilter(callFilter).filter(l => !callQuery || `${l.contact} ${l.company} ${l.phone} ${l.email}`.toLowerCase().includes(callQuery));
  const calledToday = numbers.filter(l => dayOf(l.call!.at) === today());
  const wonThisMonth = mine.filter(l => l.stage === 'won' && (dashRange.key === 'month' ? l.closed.startsWith(thisMonth()) : inRange(l.closed, dashRange)));
  // Won deals and the money Accounts verified (sales_figures.sql). Until it is run, the lead values are shown.
  const dashDays = rangeDays(dashRange);
  const figures = useSalesFigures({ team: !salesOnly, reloadKey: leads, period: dashDays || { from: '2000-01-01', to: '9999-12-31' } });
  // the period the money cards really show: an older database only knows this month
  const figuresPeriod = figures.periodUsed ? dashRange : { key: 'month' as const, from: '', to: '' };
  const dq = dashSearch.trim().toLowerCase();
  const dashMatch = (...v: (string | undefined | null)[]) => !dq || v.some(x => String(x || '').toLowerCase().includes(dq));
  const totals = totalsOf(figures.deals);
  const omr = (v: number) => `OMR ${v.toFixed(3)}`;

  const q = search.trim().toLowerCase();
  const owners = Array.from(new Set(real.map(l => l.owner).filter(Boolean))).sort();
  const team = tab === 'team';
  const listed = (team ? real.filter(l => !person || l.owner === person) : mine)
    .filter(l => stageFilter === 'all' || (stageFilter === 'open' ? isOpen(l) : l.stage === stageFilter))
    .filter(l => !q || [l.contact, l.company, l.phone].some(v => v.toLowerCase().includes(q)))
    .filter(l => inRange(l.raw?.created_at, leadRange))
    .filter(l => !serviceFilter || plainService(l.service) === serviceFilter)
    .filter(l => !sourceFilter || (l.raw?.source || '') === sourceFilter)
    // follow-ups that are due come first
    .sort((a, b) => Number(isDue(b)) - Number(isDue(a)) || (isDue(a) && isDue(b) ? a.followUp.localeCompare(b.followUp) : 0));

  const service = (name: string) => getServiceGroups(isAr).flatMap(g => g.services).find(s => plainService(s.name) === plainService(name))?.label || name;

  /** Saves a change to a lead, keeping everything else stored in its notes */
  const saveLead = async (l: Lead, change: { stage?: SalesStage; followUp?: string; log?: [string, string]; clientId?: string; value?: number; call?: CallInfo; workIds?: string[] }) => {
    const { userNotes, meta } = parseLeadNotes(l.raw.notes);
    const now = new Date().toISOString();
    // the deal's works: payments on them count as this lead's collected money
    if (change.workIds?.length) meta.work_ids = Array.from(new Set([...(meta.work_ids || []), ...change.workIds]));
    if (change.followUp !== undefined) meta.next_followup = change.followUp;
    if (change.log) {
      meta.activity_log = [{ id: `act-${Date.now()}`, timestamp: now, action: change.log[0], details: change.log[1], author: myName }, ...(meta.activity_log || [])];
    }
    const values: Record<string, unknown> = { updated_at: now };
    if (change.call) meta.call = change.call;
    if (change.stage) {
      meta.probability = STAGE_CONFIG[change.stage].probability;
      meta.closed_at = change.stage === 'won' || change.stage === 'lost' ? meta.closed_at || now : null;
      values.status = SAVED_AS[change.stage] || change.stage;
    }
    if (change.clientId) Object.assign(values, { converted_client_id: change.clientId, converted_at: now });
    if (change.value) values.estimated_value = change.value;
    values.notes = encodeLeadNotes(userNotes, meta);
    const { data, error } = await supabase.from('crm_leads').update(values).eq('id', l.id).select('id');
    return error?.message || (data?.length ? '' : t('Not saved. You may not have permission.', 'لم يتم الحفظ. قد لا تملك الصلاحية.'));
  };

  /** Cancels a work (it is hidden from lists and counts, never deleted). Refused when money is recorded on it. */
  const cancelWork = async (w: any): Promise<string> => {
    const lines = await supabase.from('dsr_entries').select('id', { count: 'exact', head: true }).eq('service_id', w.id);
    if (!lines.error && (lines.count || 0) > 0) return t('This work has payment lines in the Sales Register. Ask a manager to cancel it.', 'لهذا العمل دفعات في سجل المبيعات. اطلب من المدير إلغاءه.');
    const { data, error } = await supabase.from('services').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', w.id).select('id');
    if (error) return /cancelled|enum/i.test(error.message) ? t('The database cannot cancel works yet. Run add_work_statuses.sql in Supabase.', 'قاعدة البيانات لا تدعم الإلغاء بعد. شغّل add_work_statuses.sql.') : error.message;
    return data?.length ? '' : t('Not saved. You may not have permission.', 'لم يتم الحفظ. قد لا تملك الصلاحية.');
  };

  const run = async (task: () => Promise<string>, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      const error = await task();
      say(!error, error || done);
      await refresh();
      return !error;
    } catch (err: any) {
      say(false, err.message || 'Not saved.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const openRegister = (l?: Lead) => {
    setMessage(null);
    setClient(l
      ? { leadId: l.id, company: l.company || l.contact, contact: l.contact, phone: l.phone, email: l.email, cr: l.raw.notes?.match(/CR Number:\s*(\d{7})/i)?.[1] || '', service: l.service, value: l.value ? String(l.value) : '', employeeId: '', source: emptySource() }
      : { leadId: '', ...emptyClient() });
    // Fill in the partner or referrer already recorded on the lead
    if (l) sourceFromLead(l.raw.notes).then(source => setClient(c => (c && c.leadId === l.id && c.source.kind === 'direct' ? { ...c, source } : c)));
  };

  const changeStage = (l: Lead, stage: SalesStage) => {
    // A lead becomes Won by registering the client, so there is never a win without one
    if (stage === 'won' && !l.clientId) return openRegister(l);
    run(() => saveLead(l, { stage }), t('Stage saved.', 'تم حفظ المرحلة.'));
  };

  /** What happened on a call to a number CRM sent */
  const recordCall = async (l: Lead, result: Exclude<CallResult, ''>, date = '') => {
    if (!l.call) return;
    const stages: Record<typeof result, SalesStage | undefined> = { no_answer: l.stage === 'lost' ? 'contacted' : undefined, callback: 'contacted', interested: 'contacted', not_interested: 'lost' };
    const written = (callNotes[l.id] || '').trim();
    setTab('calls');
    const ok = await run(
      () => saveLead(l, {
        call: { ...l.call!, result, tries: l.call!.tries + 1, at: new Date().toISOString() },
        stage: stages[result],
        followUp: date,
        log: [`Call: ${RESULT_NAMES[result][0]}`, [written, date && `call back ${date}`].filter(Boolean).join(' · ')],
      }),
      result === 'interested'
        ? t(`${l.contact} is now in My leads.`, `أصبح ${l.contact} ضمن فرصك.`)
        : t(`Saved. ${l.contact} is now under "${RESULT_NAMES[result][0]}".`, `تم الحفظ. ${l.contact} الآن ضمن "${RESULT_NAMES[result][1]}".`),
    );
    if (!ok) return;
    setCallNotes(n => ({ ...n, [l.id]: '' }));
    setCallBack({ id: '', date: '' });
    setFixId('');
    if (result === 'interested' && l.call.by && l.call.by !== user?.id) {
      await sendWorkNotices([{ recipientId: l.call.by, title: t('Interested after a call', 'مهتم بعد المكالمة'), message: `${l.contact} · ${l.phone} · ${myName}` }]);
    }
  };

  const addLead = async (e: React.FormEvent) => {
    e.preventDefault();
    const phone = phoneOf(lead.phone);
    if (!lead.contact.trim() || !phone || !lead.service) {
      say(false, t('Enter the name, a full phone number and the service.', 'أدخل الاسم ورقم هاتف كامل والخدمة.'));
      return;
    }
    const ok = await run(async () => {
      const notes = [lead.cr && `CR Number: ${lead.cr}`, lead.location && `Location: ${lead.location}`, lead.note.trim()].filter(Boolean).join(' | ');
      const { error } = await supabase.from('crm_leads').insert([{
        contact_name: lead.contact.trim(),
        company_name: lead.company.trim() || null,
        phone,
        email: lead.email.trim().toLowerCase() || null,
        source: lead.source,
        interested_service: lead.service,
        department_id: departmentOfService(lead.service) || null,
        estimated_value: Number(lead.value) || 0,
        status: 'new',
        assigned_to: user?.id || null,
        notes: encodeLeadNotes(notes, { owner: myName, services: [lead.service], next_followup: lead.followUp }),
      }]);
      return error?.message || '';
    }, t('Lead saved.', 'تم حفظ الفرصة.'));
    if (ok) {
      setLead(emptyLead());
      setMoreFields(false);
      setAddOpen(false);
      openLeads('mine');
    }
  };

  const saveVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!visit?.client.trim()) return;
    const linked = leads.find(l => l.id === visit.leadId);
    const ok = await run(async () => {
      const { error } = await supabase.from('sales_visits').insert([{
        rep_id: user?.id || null,
        rep_name: myName,
        lead_id: linked?.id || null,
        client_name: visit.client.trim(),
        location: visit.location.trim(),
        purpose: visit.purpose,
        outcome: visit.outcome,
        follow_up_date: visit.followUp || null,
        notes: visit.notes.trim() || null,
      }]);
      if (error) return error.message;
      if (!linked) return '';
      // The follow-up date goes on the lead, so it shows as due here and on the CRM dashboard
      return saveLead(linked, {
        followUp: visit.followUp || undefined,
        log: [`Visit: ${visit.purpose}`, [visit.outcome, visit.location, visit.notes.trim()].filter(Boolean).join(' · ')],
      });
    }, t('Visit saved.', 'تم حفظ الزيارة.'));
    if (ok) {
      setVisit(null);
      if (visit.outcome === 'Agreed' && linked && !linked.clientId) openRegister(linked);
    }
  };

  // The quotation (or audit engagement letter) is made from this lead and saved linked to it
  const makeQuotation = (l: Lead, letter = false) => navigate(`/crm/quotations?lead=${l.id}${letter ? '&doc=letter' : ''}`);

  const typed = { name: client?.company || '', cr: client?.cr || '', phone: phoneOf(client?.phone || ''), email: client?.email || '' };
  const duplicates = useDuplicateCheck(!!client, typed);
  const sameCr = duplicates.matches.some(d => d.sameCr);

  const openExisting = async (found: ExistingClient) => {
    if (found.is_archived) await supabase.from('clients').update({ is_archived: false }).eq('id', found.id);
    setClient(null);
    navigate(`/crm/clients/${found.id}`);
  };

  /** Staff who work in the service's department first; everyone when the department has no one */
  const assignees = (serviceName: string) => {
    const dept = departmentOfJob({ title: serviceName });
    const team = staff.filter(s => s.departments.includes(dept));
    return team.length ? team : staff;
  };

  /** Tells the person the work is now theirs, and the department head */
  const noticeAssigned = async (employeeId: string, workIdSaved: string, serviceName: string, company: string, fee: number) => {
    await sendWorkNotices([{
      recipientId: employeeId,
      serviceId: workIdSaved,
      title: t('New work assigned to you', 'تم تكليفك بعمل جديد'),
      message: `${serviceName} — ${company}${fee ? `. ${t('Fee', 'الأتعاب')}: OMR ${fee.toFixed(3)}` : ''}. ${t('Assigned by', 'أسندها')} ${myName}`,
    }]);
  };

  /**
   * The deal's work for this client: the client's open work for the same service when there is one
   * (made earlier from the DSR or by CRM), otherwise a new one. Never two works for one service.
   */
  const workForDeal = async (clientId: string, company: string, serviceName: string, fee: number, employeeId: string, linked?: Lead) => {
    const { data: existing } = await supabase.from('services').select('id, title, status, employee_id').eq('client_id', clientId).limit(500);
    const key = workKey(serviceName);
    // only an open work: a finished one is an earlier job (e.g. last quarter), so this deal gets its own
    const same = (existing || []).find((w: any) => !workDone(w.status) && workKey(w.title) === key);
    if (same) {
      if (employeeId && !same.employee_id) {
        const { error } = await supabase.from('services').update({ employee_id: employeeId, updated_at: new Date().toISOString() }).eq('id', same.id);
        if (!error) await noticeAssigned(employeeId, same.id, serviceName, company, fee);
      }
      return { id: same.id as string, created: false, error: '' };
    }
    // an older lead may name a service that is not on the list: keep the lead's department
    const found = departmentOfJob({ title: serviceName, department_id: linked?.raw.department_id });
    const department = SERVICE_DEPARTMENT_IDS.includes(found) ? found : null;
    const basic: Record<string, unknown> = {
      client_id: clientId,
      title: serviceName,
      description: `${serviceName} for ${company}`,
      department_id: department,
      budget: fee,
      status: 'pending',
      ...(employeeId ? { employee_id: employeeId } : {}),
      ...(user?.id ? { assigned_by: user.id } : {}),
    };
    let work = await supabase.from('services').insert([{ ...basic, charge_amount: fee, duration_type: 'one_time' }]).select('id').maybeSingle();
    // an older database may not have the fee or assigned-by columns
    if (work.error && /charge_amount|duration_type|assigned_by/.test(work.error.message)) {
      const { assigned_by, ...plain } = basic;
      work = await supabase.from('services').insert([plain]).select('id').maybeSingle();
    }
    if (work.error || !work.data) return { id: '', created: false, error: work.error?.message || 'unknown error' };
    if (employeeId) await noticeAssigned(employeeId, work.data.id, serviceName, company, fee);
    return { id: work.data.id as string, created: true, error: '' };
  };

  /** What happens after the client is known (new or existing): work, billing record, lead won, notices */
  const finishDeal = async (clientId: string, company: string, form: NonNullable<typeof client>, linked?: Lead): Promise<string> => {
    const fee = Number(form.value) || 0;
    const problems: string[] = [];
    const work = await workForDeal(clientId, company, form.service, fee, form.employeeId, linked);
    if (work.error) problems.push(`${t('work not created', 'لم ينشأ العمل')}: ${work.error}`);
    if (linked) {
      const failed = await saveLead(linked, { stage: 'won', clientId, value: fee, workIds: work.id ? [work.id] : undefined });
      if (failed) problems.push(`${t('lead not updated', 'لم تحدث الفرصة')}: ${failed}`);
    }
    // the billing record goes with a new work only, so a reused work is not billed twice
    if (work.created) {
      const job = await supabase.from('client_jobs').insert([{
        client_id: clientId,
        service_type: form.service,
        billing_type: 'one_time',
        status: 'pending',
        amount: fee,
        vat_amount: 0,
        description: `Registered by ${myName}`,
      }]);
      if (job.error) problems.push(`${t('billing record not saved', 'لم يحفظ سجل الفوترة')}: ${job.error.message}`);
    }
    await sendWorkNotices(staff
      .filter(s => (s.roles.includes('crm') || s.roles.includes('manager')) && s.id !== user?.id && s.id !== form.employeeId)
      .map(s => ({ recipientId: s.id, title: t('New client from sales', 'عميل جديد من المبيعات'), message: `${company} · ${form.service} · ${myName}` })));
    if (!form.employeeId) await notifyHeadsOfServices([form.service], t('New work to assign', 'عمل جديد بحاجة لإسناد'), `${form.service} — ${company}`);
    return problems.length ? `${t('Saved, but', 'تم الحفظ، لكن')} ${problems.join('; ')}` : '';
  };

  const formProblem = (form: NonNullable<typeof client>, needContact: boolean) => {
    if (!form.company.trim() || (needContact && !form.contact.trim()) || !form.service || !(Number(form.value) > 0)) {
      return t('Enter the company, contact person, service and contract value.', 'أدخل الشركة والشخص المسؤول والخدمة وقيمة العقد.');
    }
    return sourceError(form.source, isAr);
  };

  const doneText = (company: string, employeeId: string) => employeeId
    ? t(`${company} is registered and the work is assigned to ${names[employeeId] || ''}.`, `تم تسجيل ${company} وإسناد العمل إلى ${names[employeeId] || ''}.`)
    : t(`${company} is registered. CRM will assign the work.`, `تم تسجيل ${company}. سيقوم CRM بإسناد العمل.`);

  const register = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client) return;
    const company = client.company.trim();
    const problem = formProblem(client, true);
    if (problem) {
      say(false, problem);
      return;
    }
    const form = client;
    const linked = leads.find(l => l.id === form.leadId);
    const ok = await run(async () => {
      // Checked again with a fresh list: someone may have added this client meanwhile
      const fresh = await duplicates.reload();
      if (fresh && findDuplicates(typed, fresh).some(d => d.sameCr)) return t('This company is already a client. Press "Same client, use it".', 'هذه الشركة عميل مسجل بالفعل. اضغط "نفس العميل، استخدمه".');

      const row: Record<string, unknown> = {
        company_name: company,
        contact_person: form.contact.trim(),
        cr_number: form.cr.trim() || null,
        phone: phoneOf(form.phone) || null,
        email: form.email.trim().toLowerCase() || null,
        activity: form.service,
        lead_id: linked?.id || null,
        assigned_employee_id: user?.id || null,
        ...sourceColumns(form.source),
        source: 'sales',
      };
      let saved = await supabase.from('clients').insert([row]).select('id').single();
      // clients.lead_id may point at the older lead table: save without it.
      // The lead still knows its client (converted_client_id is set when it is won).
      if (saved.error && /lead_id/.test(saved.error.message)) {
        const { lead_id, ...withoutLead } = row;
        saved = await supabase.from('clients').insert([withoutLead]).select('id').single();
      }
      const { data: created, error } = saved;
      if (error || !created) return error && isReferralColumnError(error.message) ? REFERRAL_SQL_MESSAGE : error?.message || t('Client not saved.', 'لم يتم حفظ العميل.');
      await ensureCompanyDocumentFolder(created.id, company);
      return finishDeal(created.id, company, form, linked);
    }, doneText(company, form.employeeId));
    if (ok) setClient(null);
  };

  /** The company is already a client (e.g. added from the DSR): win the lead on that client, no second client or work */
  const pickExistingClient = async (found: ExistingClient) => {
    if (!client) return;
    const form = client;
    const problem = formProblem(form, false);
    if (problem) {
      say(false, problem);
      return;
    }
    const company = found.company_name || found.contact_person || form.company.trim();
    if (!window.confirm(t(
      `Use the existing client "${company}"?\n\nNo new client is added. Its open ${form.service} work is used if it has one.`,
      `استخدام العميل الحالي "${company}"؟\n\nلن يُضاف عميل جديد. يُستخدم عمل ${form.service} المفتوح إن وجد.`,
    ))) return;
    const linked = leads.find(l => l.id === form.leadId);
    const ok = await run(async () => {
      if (found.is_archived) await supabase.from('clients').update({ is_archived: false }).eq('id', found.id);
      return finishDeal(found.id, company, form, linked);
    }, doneText(company, form.employeeId));
    if (ok) setClient(null);
  };

  /** Give an open work to a person, or change who does it */
  const assignWork = async (w: any, employeeId: string): Promise<string> => {
    if (!employeeId || employeeId === w.employee_id) return '';
    const { data, error } = await supabase.from('services')
      .update({ employee_id: employeeId, updated_at: new Date().toISOString() }).eq('id', w.id).select('id');
    if (error) return error.message;
    if (!data?.length) return t('Not saved. You may not have permission.', 'لم يتم الحفظ. قد لا تملك الصلاحية.');
    await noticeAssigned(employeeId, w.id, w.title, w.client_label || '', Number(w.charge_amount || w.budget) || 0);
    return '';
  };

  const gps = (use: (value: string) => void) => {
    if (!navigator.geolocation) return say(false, t('This device cannot give a location.', 'لا يمكن تحديد الموقع على هذا الجهاز.'));
    navigator.geolocation.getCurrentPosition(
      p => use(`GPS: ${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)}`),
      () => say(false, t('Location not found. Type it instead.', 'تعذر تحديد الموقع. اكتبه يدوياً.')),
    );
  };

  // New lead: is it already a lead (anyone's) or a client? Names without capital/small letter differences
  const leadDuplicates = useLeadDuplicateCheck(addOpen, {
    company: lead.company,
    contact: lead.contact,
    phone: lead.phone,
    email: lead.email,
    cr: lead.cr,
  });

  /** Note box and the four call results, shown on the card and in the details window */
  const callPanel = (l: Lead) => (
    <div className="space-y-2.5">
      <input value={callNotes[l.id] || ''} onChange={e => setCallNotes(n => ({ ...n, [l.id]: e.target.value }))} placeholder={t('Note (optional)', 'ملاحظة (اختياري)')} className={FIELD} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <button type="button" className={BUTTON} disabled={busy} onClick={() => recordCall(l, 'no_answer')}>{t('No answer', 'لا رد')}</button>
        <button type="button" className={BUTTON} disabled={busy} aria-expanded={callBack.id === l.id} onClick={() => setCallBack({ id: callBack.id === l.id ? '' : l.id, date: '' })}>{t('Call back', 'معاودة')}</button>
        <button type="button" className={`${BUTTON} !border-green-300 !text-green-800`} disabled={busy} onClick={() => recordCall(l, 'interested')}>{t('Interested', 'مهتم')}</button>
        <button type="button" className={BUTTON} disabled={busy} onClick={() => recordCall(l, 'not_interested')}>{t('Not interested', 'غير مهتم')}</button>
      </div>
      {callBack.id === l.id && (
        <div className="flex gap-2">
          <input type="date" min={today()} value={callBack.date} onChange={e => setCallBack({ id: l.id, date: e.target.value })} aria-label={t('Call back on', 'معاودة الاتصال في')} className={FIELD} />
          <button type="button" className={PRIMARY} disabled={busy || !callBack.date} onClick={() => recordCall(l, 'callback', callBack.date)}>{t('Save', 'حفظ')}</button>
        </div>
      )}
    </div>
  );

  /** Everything known about a lead, including what CRM entered */
  const facts = (l: Lead, withHistory = false) => {
    const { meta } = parseLeadNotes(l.raw.notes);
    const cr = meta.cr_number || l.raw.notes?.match(/CR Number:\s*(\d{7})/i)?.[1] || '';
    const sentBy = l.call?.by ? names[l.call.by] || '' : '';
    const types: Record<string, [string, string]> = { company: ['Company', 'شركة'], sanad: ['Sanad office', 'مكتب سند'], b2b: ['B2B partner', 'شريك B2B'] };
    const rows: [string, React.ReactNode][] = [
      [t('Contact', 'الشخص'), l.contact],
      [t('Company', 'الشركة'), l.company],
      [t('CR number', 'السجل التجاري'), cr],
      [t('Phone', 'الهاتف'), l.phone && <span dir="ltr">{l.phone}</span>],
      [t('Email', 'البريد'), l.email],
      [t('Type', 'النوع'), meta.contact_type && t(...types[meta.contact_type])],
      [t('Partner', 'الشريك'), meta.b2b_partner],
      [t('Country', 'الدولة'), meta.country],
      [t('Service', 'الخدمة'), (meta.services?.length ? meta.services : [l.service]).filter(Boolean).map(service).join(', ')],
      [t('Source', 'المصدر'), l.raw.source],
      [t('Referred by', 'أحاله'), meta.referred_by && [meta.referred_by.name, meta.referred_by.phone].filter(Boolean).join(' · ')],
      [t('Expected value', 'القيمة المتوقعة'), l.value ? `OMR ${l.value.toFixed(3)}` : ''],
      [t('Sent to you by', 'أرسلها إليك'), l.call?.sentAt && [sentBy, dayOf(l.call.sentAt)].filter(Boolean).join(' · ')],
      [t('Handed over by', 'سلّمها'), l.handedBy && [l.handedBy, dayOf(meta.handed_at)].filter(Boolean).join(' · ')],
      [t('Handover note', 'ملاحظة التسليم'), l.handoverNote],
      [t('Calls', 'المكالمات'), l.call?.tries ? `${l.call.tries} · ${l.call.result ? t(...RESULT_NAMES[l.call.result]) : ''} · ${dayOf(l.call.at)}` : ''],
      [t('Next follow-up', 'المتابعة القادمة'), l.followUp],
      [t('Notes', 'ملاحظات'), l.notes && <span className="whitespace-pre-line">{l.notes}</span>],
    ];
    const history = withHistory ? meta.activity_log || [] : [];
    return (
      <div className="space-y-1.5 text-xs">
        <dl className="grid gap-x-3 gap-y-1.5 sm:grid-cols-[8.5rem_minmax(0,1fr)]">
          {rows.filter(([, v]) => v).map(([k, v]) => (
            <React.Fragment key={k}><dt className="font-bold text-gray-400">{k}</dt><dd className="min-w-0 break-words font-medium text-gray-900">{v}</dd></React.Fragment>
          ))}
        </dl>
        {history.length > 0 && (
          <div className="space-y-1 border-t border-gray-100 pt-2">
            <p className="font-bold text-gray-400">{t('History', 'السجل')}</p>
            {history.map((h: any) => (
              <p key={h.id}><b>{h.action}</b> <span className="text-gray-400">{dayOf(h.timestamp)} · {h.author}</span>{h.details ? <span className="block text-gray-600">{h.details}</span> : null}</p>
            ))}
          </div>
        )}
      </div>
    );
  };

  const label = (text: string, input: React.ReactNode, wide?: boolean) => (
    <label className={`block text-[11px] font-bold text-gray-500 ${wide ? 'sm:col-span-2' : ''}`}>{text}<span className="mt-1 block">{input}</span></label>
  );

  const locationField = (value: string, set: (v: string) => void) => (
    <span className="flex gap-2">
      <input value={value} onChange={e => set(e.target.value)} className={FIELD} />
      <button type="button" className={BUTTON} onClick={() => gps(set)}><MapPin size={13} />GPS</button>
    </span>
  );

  const serviceField = (value: string, set: (v: string) => void) => (
    <ServiceSelect noPeriod isAr={isAr} value={value} onChange={name => set(name)} />
  );

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="animate-spin text-[#A11212]" /></div>;

  const card = (name: string, value: string | number, open?: () => void, alert?: boolean) => (
    <button type="button" disabled={!open} onClick={open} className={`${CARD} text-start ${open ? 'cursor-pointer hover:border-[#A11212]' : 'cursor-default'}`}>
      <span className="block text-[10px] font-bold uppercase tracking-wide text-gray-400">{name}</span>
      <span className={`mt-1 block text-lg font-black ${alert ? 'text-[#A11212]' : 'text-gray-900'}`}>{value}</span>
    </button>
  );
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const weekVisits = visits.filter(v => (!v.rep_id || v.rep_id === user?.id) && String(v.created_at) >= weekAgo).length;
  // call-backs and follow-ups that are due, and numbers never called
  const attention = [...due, ...toCall.filter(l => !l.call?.tries && !isDue(l))];
  // Dashboard: leads added in the period; won deals won in the period, or (all time) still owing
  const dashLeads = mine.filter(l => inRange(l.raw?.created_at, dashRange) && dashMatch(l.contact, l.company, l.phone));
  const shownDeals = figures.deals
    .filter(d => (dashDays ? inRange(d.won_at, dashRange) : true) && dashMatch(d.company, d.ref));
  const periodName = (r: typeof dashRange) => {
    const names: Record<string, [string, string]> = {
      all: ['all time', 'كل الفترات'], week: ['last 7 days', 'آخر 7 أيام'], month: ['this month', 'هذا الشهر'], last_month: ['last month', 'الشهر الماضي'],
      quarter: ['this quarter', 'هذا الربع'], year: ['this year', 'هذه السنة'], today: ['today', 'اليوم'],
    };
    if (r.key === 'custom') return `${r.from || '…'} – ${r.to || '…'}`;
    const [en, ar] = names[r.key] || names.month;
    return t(en, ar);
  };
  const detail = leads.find(l => l.id === detailId);
  const workShown = works.find(w => w.id === workId);
  const wq = workSearch.trim().toLowerCase();
  const shownWorks = works
    .filter(w => workFilter === 'all' || (workFilter === 'open' ? !workDone(w.status) : workDone(w.status)))
    .filter(w => inRange(w.created_at, workRange))
    .filter(w => !wq || [w.title, w.client_label, names[w.employee_id]].some(v => String(v || '').toLowerCase().includes(wq)));
  const vq = visitSearch.trim().toLowerCase();
  const shownVisits = visits
    .filter(v => inRange(v.created_at, visitRange))
    .filter(v => !vq || [v.client_name, v.purpose, v.outcome, v.location, v.notes, v.rep_name].some(x => String(x || '').toLowerCase().includes(vq)));
  // service and source choices of the leads on the list
  const leadPool = team ? real : mine;
  const leadServices = Array.from(new Map(leadPool.filter(l => l.service).map(l => [plainService(l.service), service(l.service)] as [string, string])).entries())
    .sort((a, b) => a[1].localeCompare(b[1]));
  const leadSources = Array.from(new Set(leadPool.map(l => String(l.raw?.source || '')).filter(Boolean))).sort();

  return (
    <div className="mx-auto max-w-6xl space-y-3 pb-10" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-black text-gray-900">{dashboard ? t('Sales Dashboard', 'لوحة قيادة المبيعات') : t('Sales Leads & Calls', 'فرص ومكالمات المبيعات')}</h1>
          <p className="text-xs font-medium text-gray-500">{myName}</p>
        </div>
        {!dashboard && <button type="button" className={PRIMARY} onClick={() => { setMessage(null); setAddOpen(true); }}><Plus size={14} />{t('Add lead', 'إضافة فرصة')}</button>}
      </div>

      {dashboard && (
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox value={dashSearch} onChange={v => { setDashSearch(v); setDealsShown(15); }} placeholder={t('Search client, company or quotation', 'ابحث بالعميل أو الشركة أو عرض السعر')} />
          <DateRangeFilter isAr={isAr} value={dashRange} onChange={r => { setDashRange(r); setDealsShown(15); }} hide={['today']} />
          {figures.ready && !figures.periodUsed && dashRange.key !== 'month' && (
            <span className="text-[11px] font-bold text-amber-700">{t('Won and Collected show this month until sales_deals_period.sql is run.', 'المكسوب والمحصّل لهذا الشهر حتى يتم تشغيل sales_deals_period.sql.')}</span>
          )}
        </div>
      )}


      {!dashboard && <div className={`grid ${salesOnly ? 'grid-cols-4' : 'grid-cols-5'} gap-1 rounded-xl border border-gray-200 bg-white p-1`}>
        {([['calls', `${t('To call', 'للاتصال')}${toCall.length ? ` (${toCall.length})` : ''}`], ['mine', t('My leads', 'فرصي')], ['team', t('Team leads', 'فرص الفريق')], ['works', `${t('My works', 'أعمالي')}${works.filter(w => !workDone(w.status)).length ? ` (${works.filter(w => !workDone(w.status)).length})` : ''}`], ['visits', t('Visits', 'الزيارات')]] as [Tab, string][]).filter(([id]) => !(salesOnly && id === 'team')).map(([id, name]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => goTo(id)}
            className={`rounded-lg py-2 text-xs font-bold cursor-pointer ${tab === id ? 'bg-[#A11212] text-white' : 'text-gray-600 hover:bg-gray-100'}`}>
            {name}
          </button>
        ))}
      </div>}

      {message && (
        <p role="status" className={`rounded-xl border px-3 py-2.5 text-xs font-bold ${message.ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>{message.text}</p>
      )}

      {dashboard && (
        <>
          <div className={`grid grid-cols-2 gap-2 ${figures.ready ? 'md:grid-cols-5' : 'md:grid-cols-4'}`}>
            {card(t('To call', 'للاتصال'), toCall.length, () => openLeads('calls'), toCall.length > 0)}
            {card(t('Follow-ups due', 'متابعات مستحقة'), due.length, () => openLeads('mine'), due.length > 0)}
            {card(t('My open leads', 'فرصي المفتوحة'), mine.filter(isOpen).length, () => openLeads('mine'))}
            {card(t('Quotations asked', 'عروض أسعار مطلوبة'), mine.filter(l => isOpen(l) && quotes[l.id]).length, () => openLeads('mine'))}
            {card(`${t('Won', 'المكسوبة')} · ${periodName(figures.ready ? figuresPeriod : dashRange)}`, figures.ready ? totals.wonCount : wonThisMonth.length, () => openLeads('mine', 'won'))}
            {card(`${t('Won value', 'قيمة المكسوب')} · ${periodName(figures.ready ? figuresPeriod : dashRange)}`, figures.ready ? omr(totals.wonValue) : omr(wonThisMonth.reduce((sum, l) => sum + l.value, 0)))}
            {figures.ready && card(`${t('Collected', 'المحصّل')} · ${periodName(figuresPeriod)}`, omr(totals.collectedInMonth))}
            {figures.ready && card(t('Waiting for payment', 'بانتظار الدفع'), omr(totals.waiting))}
            {card(t('Visits this week', 'زيارات الأسبوع'), weekVisits, () => openLeads('visits'))}
            {card(t('Works in progress', 'أعمال قيد التنفيذ'), works.filter(w => !workDone(w.status)).length, () => openLeads('works'))}
          </div>

          <div className={CARD}>
            <p className="mb-2 text-xs font-black text-gray-900">{t('My leads by stage', 'فرصي حسب المرحلة')}</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {STAGES.map(s => (
                <button key={s} type="button" onClick={() => openLeads('mine', s)} className="rounded-lg border border-gray-200 px-3 py-2 text-start hover:border-[#A11212] cursor-pointer">
                  <span className="block text-[10px] font-bold uppercase tracking-wide text-gray-400">{t(STAGE_CONFIG[s].labelEn, STAGE_CONFIG[s].labelAr)}</span>
                  <span className="block text-lg font-black text-gray-900">{dashLeads.filter(l => l.stage === s).length}</span>
                  <span className="block text-[11px] font-medium text-gray-500">OMR {dashLeads.filter(l => l.stage === s).reduce((sum, l) => sum + l.value, 0).toFixed(3)}</span>
                </button>
              ))}
            </div>
          </div>

          {figures.ready && (
            <div className={CARD}>
              <p className="text-xs font-black text-gray-900">{t('My won deals', 'صفقاتي المكسوبة')}</p>
              <p className="mb-2 text-[11px] font-medium text-gray-500">
                {t('Collected counts only payments Accounts verified.', 'المحصّل يشمل فقط الدفعات التي تحقق منها المحاسب.')}
                {totals.checking > 0 && ` ${t('Being checked', 'قيد التحقق')}: ${omr(totals.checking)}.`}
              </p>
              {shownDeals.length === 0 ? (
                <p className="text-xs font-medium text-gray-400">{figures.deals.length ? t('No won deals in this period or search.', 'لا توجد صفقات مكسوبة في هذه الفترة أو البحث.') : t('No won deals yet.', 'لا توجد صفقات مكسوبة بعد.')}</p>
              ) : (
                <div className="divide-y divide-gray-100">
                  {shownDeals.slice(0, dealsShown).map(d => {
                    const left = Math.max(d.amount - d.collected, 0);
                    return (
                      <div key={d.deal_id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-xs">
                        <span className="min-w-0">
                          <span className="block truncate font-bold text-gray-900">{d.company || d.ref}</span>
                          <span className="block text-gray-500">{[d.kind === 'quotation' ? d.ref : d.kind === 'work' ? `${t('Direct work', 'عمل مباشر')}: ${d.ref}` : t('Lead', 'فرصة'), d.won_at ? dayOf(d.won_at) : ''].filter(Boolean).join(' · ')}</span>
                        </span>
                        <span className="flex flex-wrap gap-x-3 tabular-nums">
                          <span className="text-gray-900">{omr(d.amount)}</span>
                          <span className="text-green-700">{t('Collected', 'محصّل')} {omr(d.collected)}</span>
                          {d.checking > 0 && <span className="text-amber-700">{t('Checking', 'قيد التحقق')} {omr(d.checking)}</span>}
                          {left > 0 && <span className="font-bold text-[#A11212]">{t('Left', 'متبقٍ')} {omr(left)}</span>}
                        </span>
                      </div>
                    );
                  })}
                  {shownDeals.length > dealsShown && (
                    <button type="button" onClick={() => setDealsShown(n => n + 15)} className="w-full py-2 text-xs font-bold text-[#A11212] hover:underline cursor-pointer">
                      {t(`Show more (${shownDeals.length - dealsShown} more)`, `عرض المزيد (${shownDeals.length - dealsShown})`)}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <div className={CARD}>
            <p className="mb-2 text-xs font-black text-gray-900">{t('Needs attention today', 'يحتاج متابعة اليوم')}</p>
            {attention.length === 0 && <p className="text-xs font-medium text-gray-400">{t('Nothing is waiting. Well done.', 'لا شيء بالانتظار.')}</p>}
            <div className="divide-y divide-gray-100">
              {attention.filter(l => dashMatch(l.contact, l.company, l.phone)).slice(0, 8).map(l => (
                <div key={l.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <button type="button" className="min-w-0 text-start cursor-pointer" onClick={() => setDetailId(l.id)}>
                    <span className="block truncate font-bold text-gray-900">{l.company || l.contact}</span>
                    <span className="block text-gray-500">{[l.company && l.contact, l.followUp, service(l.service)].filter(Boolean).join(' · ')}</span>
                  </button>
                  {l.phone && <a href={`tel:${l.phone.replace(/\s/g, '')}`} className={BUTTON}><Phone size={13} />{t('Call', 'اتصال')}</a>}
                </div>
              ))}
            </div>
          </div>

          {!salesOnly && figures.team.length > 0 && (
            <div className={CARD}>
              <p className="mb-2 text-xs font-black text-gray-900">{t('Sales by person, this month', 'المبيعات حسب الشخص، هذا الشهر')}</p>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-wide text-gray-400">
                      {[t('Person', 'الشخص'), t('Won', 'مكسوبة'), t('Won value', 'قيمة المكسوب'), t('Collected', 'المحصّل'), t('Waiting', 'بانتظار الدفع')].map(h => (
                        <th key={h} className="py-1.5 pe-3 text-start font-bold">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {figures.team.map(p => (
                      <tr key={p.person}>
                        <td className="py-1.5 pe-3 font-bold text-gray-900">{p.person_name}</td>
                        <td className="py-1.5 pe-3 tabular-nums">{p.won_count}</td>
                        <td className="py-1.5 pe-3 tabular-nums">{omr(p.won_value)}</td>
                        <td className="py-1.5 pe-3 tabular-nums text-green-700">{omr(p.collected_in_month)}</td>
                        <td className="py-1.5 pe-3 tabular-nums text-[#A11212]">{omr(p.waiting)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {!salesOnly && owners.length > 0 && (
            <div className={CARD}>
              <p className="mb-2 text-xs font-black text-gray-900">{t('Team', 'الفريق')}</p>
              <div className="divide-y divide-gray-100 text-xs">
                {owners.map(o => (
                  <p key={o} className="flex justify-between py-1.5"><b className="text-gray-900">{o}</b>
                    <span className="text-gray-600">{t('Open', 'مفتوحة')} {real.filter(l => l.owner === o && isOpen(l)).length} · {t('Won', 'مكسوبة')} {real.filter(l => l.owner === o && l.stage === 'won').length}</span></p>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {!dashboard && tab === 'calls' && (
        <>
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {([['todo', t('To call', 'للاتصال')], ['all', t('All', 'الكل')], ...CALL_OUTCOMES.filter(o => o[0] !== 'won' || inFilter('won').length).map(o => [o[0], t(o[1], o[2])])] as ['todo' | 'all' | Outcome, string][]).map(([id, name]) => (
                <button key={id} type="button" aria-pressed={callFilter === id} onClick={() => { setCallFilter(id); setCallShown(60); setFixId(''); }}
                  className={`rounded-full border px-3 py-1.5 text-[11px] font-bold cursor-pointer ${callFilter === id ? 'border-[#A11212] bg-[#A11212] text-white' : 'border-gray-200 bg-white text-gray-700 hover:border-[#A11212]'}`}>
                  {name} ({inFilter(id).length})
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input value={callSearch} onChange={e => { setCallSearch(e.target.value); setCallShown(60); }} placeholder={t('Search name or number', 'ابحث بالاسم أو الرقم')} aria-label={t('Search name or number', 'ابحث بالاسم أو الرقم')} className={`${FIELD} !w-full sm:!w-72`} />
              <p className="text-[11px] font-bold text-gray-500">
                {t('Called today', 'اتصلت اليوم')}: {calledToday.length} · {t('Interested', 'مهتم')}: {calledToday.filter(l => outcome(l) === 'interested').length}
              </p>
            </div>
          </div>
          {listedCalls.length === 0 && <p className={`${CARD} text-center text-xs font-medium text-gray-400`}>{numbers.length === 0 ? t('No numbers to call.', 'لا توجد أرقام للاتصال.') : t('No numbers here.', 'لا توجد أرقام هنا.')}</p>}
          <div className="grid gap-3 md:grid-cols-2">
            {listedCalls.slice(0, callShown).map(l => {
              const state = outcome(l);
              const [, en, ar, colour] = CALL_OUTCOMES.find(o => o[0] === state)!;
              const lastNote = lastCallNote(parseLeadNotes(l.raw.notes).meta.activity_log);
              const open = waitingCall(l.call, l.stage);
              return (
                <div key={l.id} data-call={l.id} className={`${CARD} !p-3 space-y-2 text-xs ${isDue(l) ? '!border-red-300' : ''}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-bold text-gray-900">{l.contact}</p>
                      <p className="text-gray-600" dir="ltr">{l.phone || l.email}</p>
                      {l.service && <p className="text-gray-500">{service(l.service)}</p>}
                    </div>
                    <div className="text-end text-[11px] text-gray-500">
                      <span className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold ${colour}`}>{t(en, ar)}</span>
                      {l.call!.tries > 0 && <span className="block">{t('Tries', 'المحاولات')} {l.call!.tries} · {callTime(l.call!.at)}</span>}
                      {open && l.followUp && <span className={`block font-bold ${isDue(l) ? 'text-red-700' : ''}`}>{t('Call back', 'معاودة')} {l.followUp}</span>}
                    </div>
                  </div>
                  {lastNote && <p className="rounded-lg bg-gray-50 px-2.5 py-1.5 text-gray-600">{lastNote}</p>}
                  <div className="flex flex-wrap items-center gap-2">
                    {l.phone ? (<>
                      <a href={`tel:${l.phone.replace(/\s/g, '')}`} className={`${PRIMARY} !py-2`}><Phone size={13} />{t('Call', 'اتصال')}</a>
                      <a href={waLink(l.phone)} target="_blank" rel="noreferrer" className={BUTTON}><MessageCircle size={13} />WhatsApp</a>
                    </>) : (
                      <a href={`mailto:${l.email}`} className={`${PRIMARY} !py-2`}>{t('Send email', 'إرسال بريد')}</a>
                    )}
                    <button type="button" className="ms-auto text-xs font-bold text-[#A11212] cursor-pointer" onClick={() => setDetailId(l.id)}>{t('See all details', 'عرض كل التفاصيل')}</button>
                  </div>
                  {open || fixId === l.id ? callPanel(l) : state === 'not_interested' ? (
                    <button type="button" className={`${BUTTON} w-full`} onClick={() => setFixId(l.id)}>{t('Change result', 'تغيير النتيجة')}</button>
                  ) : (
                    <button type="button" className={`${BUTTON} w-full`} onClick={() => { setSearch(l.contact); setStageFilter('all'); goTo('mine'); }}>{t('Open in My leads', 'فتح في فرصي')}</button>
                  )}
                </div>
              );
            })}
          </div>
          {listedCalls.length > callShown && (
            <button type="button" className={`${BUTTON} w-full`} onClick={() => setCallShown(n => n + 60)}>{t(`Show more (${listedCalls.length - callShown} left)`, `عرض المزيد (${listedCalls.length - callShown})`)}</button>
          )}
        </>
      )}

      {!dashboard && (tab === 'mine' || tab === 'team') && (
        <>
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-[180px] flex-1">
              <Search size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('Search name, company or phone', 'ابحث بالاسم أو الشركة أو الهاتف')} className={`${FIELD} ps-9`} />
            </div>
            {team && (
              <div className="flex w-full flex-wrap gap-1.5">
                {[['', `${t('All sales people', 'كل المندوبين')} (${real.length})`], ...owners.map(o => [o, `${o} (${real.filter(l => l.owner === o).length})`])].map(([o, text]) => (
                  <button key={o || 'all'} type="button" aria-pressed={person === o} onClick={() => setPerson(o)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-bold cursor-pointer ${person === o ? 'border-[#A11212] bg-[#A11212] text-white' : 'border-gray-200 bg-white text-gray-600 hover:border-[#A11212]'}`}>{text}</button>
                ))}
              </div>
            )}
            <select value={stageFilter} onChange={e => setStageFilter(e.target.value as any)} aria-label={t('Stage', 'المرحلة')} className={`${FIELD} !w-auto`}>
              <option value="open">{t('Open', 'المفتوحة')}</option>
              <option value="all">{t('All stages', 'كل المراحل')}</option>
              {STAGES.map(s => <option key={s} value={s}>{t(STAGE_CONFIG[s].labelEn, STAGE_CONFIG[s].labelAr)}</option>)}
            </select>
            <DateRangeFilter isAr={isAr} value={leadRange} onChange={setLeadRange} label={t('Added', 'أضيفت')} />
            <select value={serviceFilter} onChange={e => setServiceFilter(e.target.value)} aria-label={t('Service', 'الخدمة')} className={`${FIELD} !w-auto`}>
              <option value="">{t('All services', 'كل الخدمات')}</option>
              {leadServices.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
            <select value={sourceFilter} onChange={e => setSourceFilter(e.target.value)} aria-label={t('Source', 'المصدر')} className={`${FIELD} !w-auto`}>
              <option value="">{t('All sources', 'كل المصادر')}</option>
              {leadSources.map(s => <option key={s} value={s}>{SPEC_SOURCES.find(x => x.id === s) ? t(SPEC_SOURCES.find(x => x.id === s)!.en, SPEC_SOURCES.find(x => x.id === s)!.ar) : s}</option>)}
            </select>
            <button type="button" className={BUTTON} onClick={() => openRegister()}><UserPlus size={14} />{t('Register client', 'تسجيل عميل')}</button>
          </div>

          {listed.length === 0 && <p className={`${CARD} text-center text-xs font-medium text-gray-400`}>{t('No leads here.', 'لا توجد فرص.')}</p>}
          {listed.length > 0 && (
            <div className="space-y-2 md:space-y-0 md:overflow-hidden md:rounded-xl md:border md:border-gray-200 md:bg-white">
              <div className={`hidden border-b border-gray-200 bg-gray-50 px-4 py-2 text-[10px] font-bold uppercase tracking-wide text-gray-500 md:grid ${COLUMNS}`}>
                <span>{t('Lead', 'الفرصة')}</span>
                <span>{t('Stage', 'المرحلة')}</span>
                <span>{t('Follow-up', 'المتابعة')}</span>
                <span>{t('Value', 'القيمة')}</span>
                <span>{t('Contact', 'التواصل')}</span>
              </div>
              {listed.map(l => {
                const shown = openId === l.id;
                const quote = quotes[l.id];
                const history = shown ? parseLeadNotes(l.raw.notes).meta.activity_log || [] : [];
                return (
                  <div key={l.id} data-lead={l.id} className={`rounded-xl border bg-white p-4 text-xs md:rounded-none md:border-0 md:border-b md:border-gray-100 md:py-2.5 ${isDue(l) ? 'border-red-300 md:bg-red-50/40' : 'border-gray-200'}`}>
                    <div className={`grid grid-cols-2 items-center gap-2 ${COLUMNS}`}>
                      <div className="col-span-2 min-w-0 md:col-span-1">
                        <p className="font-bold text-gray-900">{l.contact}</p>
                        <p className="text-gray-500">{[l.company, service(l.service)].filter(Boolean).join(' · ')}</p>
                        {team && <p className="text-[11px] font-bold text-[#A11212]">{l.owner || t('Not assigned', 'غير مسند')}</p>}
                        {l.handedBy && <p className="text-[11px] font-semibold text-blue-700">{t('Handed over by', 'سلّمها')} {l.handedBy}{l.handoverNote ? ` — ${l.handoverNote}` : ''}</p>}
                      </div>
                      <select value={l.stage} disabled={busy || (!!l.clientId && l.stage === 'won')} aria-label={t('Stage', 'المرحلة')} onChange={e => changeStage(l, e.target.value as SalesStage)} className={FIELD}>
                        {STAGES.map(s => <option key={s} value={s}>{t(STAGE_CONFIG[s].labelEn, STAGE_CONFIG[s].labelAr)}</option>)}
                      </select>
                      <input type="date" value={l.followUp} disabled={busy || !isOpen(l)} aria-label={t('Next follow-up', 'المتابعة القادمة')} className={`${FIELD} ${isDue(l) ? '!text-red-700' : ''}`}
                        onChange={e => run(() => saveLead(l, { followUp: e.target.value }), t('Follow-up saved.', 'تم حفظ المتابعة.'))} />
                      <p className="whitespace-nowrap font-black text-gray-900">OMR {l.value.toFixed(3)}</p>
                      <div className="flex justify-end gap-1.5 md:justify-start">
                        {l.phone && <a href={`tel:${l.phone}`} title={l.phone} aria-label={t('Call', 'اتصال')} className={BUTTON}><Phone size={13} /></a>}
                        {l.phone && <a href={waLink(l.phone)} target="_blank" rel="noreferrer" aria-label="WhatsApp" className={BUTTON}><MessageCircle size={13} /></a>}
                        <button type="button" className={BUTTON} aria-expanded={shown} onClick={() => { setOpenId(shown ? '' : l.id); setNote(''); }}>{shown ? t('Close', 'إغلاق') : t('Details', 'التفاصيل')}</button>
                      </div>
                    </div>

                    {shown && (
                      <div className="mt-2.5 space-y-2 border-t border-gray-100 pt-2.5 text-gray-600">
                        {facts(l)}
                        <div className="flex flex-wrap gap-1.5">
                          <button type="button" className={BUTTON} onClick={() => { setTab('visits'); setVisit({ ...emptyVisit(), leadId: l.id, client: l.company || l.contact }); }}><MapPin size={13} />{t('Log visit', 'تسجيل زيارة')}</button>
                          {!l.clientId && l.stage !== 'lost' && <button type="button" className={BUTTON} onClick={() => openRegister(l)}><UserCheck size={13} />{t('Register client', 'تسجيل عميل')}</button>}
                          {!quote && isOpen(l) && <button type="button" className={BUTTON} disabled={busy} onClick={() => makeQuotation(l)}>{t('Make quotation', 'إنشاء عرض سعر')}</button>}
                          {!quote && isOpen(l) && departmentOfService(l.service) === 'audit' && <button type="button" className={BUTTON} disabled={busy} onClick={() => makeQuotation(l, true)}>{t('Engagement letter', 'خطاب التكليف')}</button>}
                        </div>
                        {quote && <p><b>{t('Quotation', 'عرض السعر')}:</b> {quote.quotation_number} · OMR {Number(quote.total_amount || 0).toFixed(3)} · {quote.status}</p>}
                        <form className="flex gap-2" onSubmit={async e => {
                          e.preventDefault();
                          if (note.trim() && await run(() => saveLead(l, { log: ['Note', note.trim()] }), t('Note saved.', 'تم حفظ الملاحظة.'))) setNote('');
                        }}>
                          <input value={note} onChange={e => setNote(e.target.value)} placeholder={t('Add a note', 'أضف ملاحظة')} className={FIELD} />
                          <button type="submit" className={BUTTON} disabled={busy || !note.trim()}>{t('Add', 'إضافة')}</button>
                        </form>
                        {history.map((h: any) => (
                          <p key={h.id}><b>{h.action}</b> <span className="text-gray-400">{dayOf(h.timestamp)} · {h.author}</span>{h.details ? <span className="block">{h.details}</span> : null}</p>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {addOpen && (
        <Modal title={t('Add lead', 'إضافة فرصة')} isAr={isAr} onClose={() => setAddOpen(false)}>
        {message && !message.ok && <p role="alert" className="mb-3 rounded-lg bg-amber-50 p-2.5 text-xs font-bold text-amber-900">{message.text}</p>}
        <form onSubmit={addLead} className="grid gap-3 sm:grid-cols-2" noValidate>
          {label(t('Contact name *', 'اسم الشخص *'), <input value={lead.contact} onChange={e => setLead({ ...lead, contact: e.target.value })} className={FIELD} />)}
          <div className="text-[11px] font-bold text-gray-500">{t('Phone / WhatsApp *', 'الهاتف / واتساب *')}
            <div className="mt-1"><PhoneInputWithCode value={lead.phone} onChange={phone => setLead(l => ({ ...l, phone }))} /></div>
          </div>
          <div className="text-[11px] font-bold text-gray-500">{t('Service *', 'الخدمة *')}<div className="mt-1">{serviceField(lead.service, name => setLead(l => ({ ...l, service: name })))}</div></div>
          {label(t('Next follow-up', 'المتابعة القادمة'), <input type="date" min={today()} value={lead.followUp} onChange={e => setLead({ ...lead, followUp: e.target.value })} className={FIELD} />)}
          <button type="button" aria-expanded={moreFields} onClick={() => setMoreFields(v => !v)} className="text-start text-xs font-bold text-[#A11212] cursor-pointer sm:col-span-2">
            {moreFields ? t('Hide details', 'إخفاء التفاصيل') : t('+ More details (company, email, value…)', '+ تفاصيل أكثر (الشركة، البريد، القيمة…)')}
          </button>
          {moreFields && (
            <>
              {label(t('Company', 'الشركة'), <input value={lead.company} onChange={e => setLead({ ...lead, company: e.target.value })} className={FIELD} />)}
              {label(t('Email', 'البريد الإلكتروني'), <input type="email" value={lead.email} onChange={e => setLead({ ...lead, email: e.target.value })} className={FIELD} />)}
              {label(t('CR number', 'السجل التجاري'), <input inputMode="numeric" maxLength={7} value={lead.cr} onChange={e => setLead({ ...lead, cr: digits(e.target.value) })} className={FIELD} />)}
              {label(t('Expected value (OMR)', 'القيمة المتوقعة (ر.ع)'), <input type="number" min="0" step="0.001" value={lead.value} onChange={e => setLead({ ...lead, value: e.target.value })} className={FIELD} />)}
              {label(t('Source', 'المصدر'), (
                <select value={lead.source} onChange={e => setLead({ ...lead, source: e.target.value })} className={FIELD}>
                  {SOURCES.map(s => <option key={s.id} value={s.id}>{isAr ? s.ar : s.en}</option>)}
                </select>
              ))}
              {label(t('Location', 'الموقع'), locationField(lead.location, v => setLead(l => ({ ...l, location: v }))))}
              {label(t('Note', 'ملاحظة'), <textarea rows={2} value={lead.note} onChange={e => setLead({ ...lead, note: e.target.value })} className={FIELD} />, true)}
            </>
          )}
          <div className="sm:col-span-2">
            <LeadDuplicateList isAr={isAr} {...leadDuplicates} />
          </div>
          <button type="submit" className={`${PRIMARY} sm:col-span-2`} disabled={busy}><Plus size={14} />{t('Save lead', 'حفظ الفرصة')}</button>
        </form>
        </Modal>
      )}

      {!dashboard && tab === 'works' && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {([['open', t('In progress', 'جارية')], ['done', t('Completed', 'مكتملة')], ['all', t('All', 'الكل')]] as ['open' | 'done' | 'all', string][]).map(([id, text]) => (
              <button key={id} type="button" aria-pressed={workFilter === id} onClick={() => setWorkFilter(id)}
                className={`rounded-full border px-3 py-1.5 text-xs font-bold cursor-pointer ${workFilter === id ? 'border-[#A11212] bg-[#A11212] text-white' : 'border-gray-200 bg-white text-gray-600 hover:border-[#A11212]'}`}>{text}</button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SearchBox value={workSearch} onChange={setWorkSearch} placeholder={t('Search work, client or employee', 'ابحث بالعمل أو العميل أو الموظف')} />
            <DateRangeFilter isAr={isAr} value={workRange} onChange={setWorkRange} label={t('Created', 'أنشئ')} />
          </div>
          {shownWorks.length === 0 && <p className={`${CARD} text-center text-xs font-medium text-gray-400`}>{t('No works here. Works you assign, and works of your clients, show here.', 'لا توجد أعمال. تظهر هنا الأعمال التي تسندها وأعمال عملائك.')}</p>}
          <div className="grid gap-2 md:grid-cols-2">
            {shownWorks.map(w => {
              const status = WORK_STATUS[w.status] || [w.status || '—', w.status || '—', 'bg-gray-100 text-gray-600'];
              return (
                <button key={w.id} type="button" onClick={() => setWorkId(w.id)} className={`${CARD} text-start text-xs hover:border-[#A11212] cursor-pointer`}>
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0"><b className="block truncate text-gray-900">{w.title}</b><span className="block truncate text-gray-500">{w.client_label}</span></span>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${status[2]}`}>{isAr ? status[1] : status[0]}</span>
                  </span>
                  <span className="mt-1.5 block text-gray-500">{t('Employee', 'الموظف')}: <b className="text-gray-800">{names[w.employee_id] || t('Not assigned', 'غير مسند')}</b>{Number(w.charge_amount || w.budget) ? ` · OMR ${Number(w.charge_amount || w.budget).toFixed(3)}` : ''}</span>
                </button>
              );
            })}
          </div>
        </>
      )}

      {!dashboard && tab === 'visits' && (
        <>
          {visit ? (
            <form onSubmit={saveVisit} className={`${CARD} grid gap-3 sm:grid-cols-2`}>
              {label(t('Lead', 'الفرصة'), (
                <select value={visit.leadId} className={FIELD} onChange={e => {
                  const found = leads.find(l => l.id === e.target.value);
                  setVisit({ ...visit, leadId: e.target.value, client: found ? found.company || found.contact : visit.client });
                }}>
                  <option value="">{t('Not linked to a lead', 'غير مرتبطة بفرصة')}</option>
                  {leads.filter(isOpen).map(l => <option key={l.id} value={l.id}>{l.company ? `${l.company} (${l.contact})` : l.contact}</option>)}
                </select>
              ))}
              {label(t('Client or company *', 'العميل أو الشركة *'), <input required value={visit.client} onChange={e => setVisit({ ...visit, client: e.target.value })} className={FIELD} />)}
              {label(t('Purpose', 'الغرض'), (
                <select value={visit.purpose} onChange={e => setVisit({ ...visit, purpose: e.target.value })} className={FIELD}>
                  {PURPOSES.map(([en, ar]) => <option key={en} value={en}>{t(en, ar)}</option>)}
                </select>
              ))}
              {label(t('Result', 'النتيجة'), (
                <select value={visit.outcome} onChange={e => setVisit({ ...visit, outcome: e.target.value })} className={FIELD}>
                  {OUTCOMES.map(([en, ar]) => <option key={en} value={en}>{t(en, ar)}</option>)}
                </select>
              ))}
              {label(t('Next follow-up', 'المتابعة القادمة'), <input type="date" min={today()} value={visit.followUp} onChange={e => setVisit({ ...visit, followUp: e.target.value })} className={FIELD} />)}
              {label(t('Location', 'الموقع'), locationField(visit.location, v => setVisit(c => c && { ...c, location: v })))}
              {label(t('Notes', 'ملاحظات'), <textarea rows={2} value={visit.notes} onChange={e => setVisit({ ...visit, notes: e.target.value })} className={FIELD} />, true)}
              <div className="flex justify-end gap-2 sm:col-span-2">
                <button type="button" className={BUTTON} onClick={() => setVisit(null)}>{t('Cancel', 'إلغاء')}</button>
                <button type="submit" className={PRIMARY} disabled={busy}>{t('Save visit', 'حفظ الزيارة')}</button>
              </div>
            </form>
          ) : (
            <button type="button" className={`${PRIMARY} w-full`} onClick={() => setVisit(emptyVisit())}><Plus size={14} />{t('Log a visit', 'تسجيل زيارة')}</button>
          )}
          {visits.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <SearchBox value={visitSearch} onChange={setVisitSearch} placeholder={t('Search client, place or note', 'ابحث بالعميل أو المكان أو الملاحظة')} />
              <DateRangeFilter isAr={isAr} value={visitRange} onChange={setVisitRange} />
            </div>
          )}
          {visits.length === 0 && <p className={`${CARD} text-center text-xs font-medium text-gray-400`}>{t('No visits yet.', 'لا توجد زيارات بعد.')}</p>}
          {visits.length > 0 && shownVisits.length === 0 && <p className={`${CARD} text-center text-xs font-medium text-gray-400`}>{t('No visits in this period or search.', 'لا توجد زيارات في هذه الفترة أو البحث.')}</p>}
          {shownVisits.slice(0, 50).map(v => (
            <div key={v.id} className={`${CARD} text-xs`}>
              <p className="flex justify-between gap-2"><b className="text-gray-900">{v.client_name}</b><span className="text-gray-400">{dayOf(v.created_at)} · {v.rep_name}</span></p>
              <p className="text-gray-600">{[v.purpose, v.outcome].filter(Boolean).join(' · ')}</p>
              <p className="text-gray-400">{[v.location, v.follow_up_date && `${t('Follow-up', 'متابعة')} ${v.follow_up_date}`].filter(Boolean).join(' · ')}</p>
              {v.notes && <p className="mt-1 text-gray-600">{v.notes}</p>}
            </div>
          ))}
        </>
      )}

      {workShown && (
        <Modal title={workShown.title} isAr={isAr} onClose={() => { setWorkId(''); setCancelAsk(false); setAssignTo(''); }}>
          <dl className="grid gap-x-3 gap-y-1.5 text-xs sm:grid-cols-[8.5rem_minmax(0,1fr)]">
            {([
              [t('Client', 'العميل'), workShown.client_label],
              [t('Employee', 'الموظف'), names[workShown.employee_id] || t('Not assigned', 'غير مسند')],
              [t('Assigned by', 'أسندها'), names[workShown.assigned_by]],
              [t('Status', 'الحالة'), (() => { const s = WORK_STATUS[workShown.status]; return s ? t(s[0], s[1]) : workShown.status; })()],
              [t('Agreed fee', 'الأتعاب'), Number(workShown.charge_amount || workShown.budget) ? `OMR ${Number(workShown.charge_amount || workShown.budget).toFixed(3)}` : ''],
              [t('Quotation', 'عرض السعر'), workShown.quotation_id && quoteById[workShown.quotation_id] ? `${quoteById[workShown.quotation_id].quote_number} · OMR ${Number(quoteById[workShown.quotation_id].total_amount || 0).toFixed(3)}` : (String(workShown.description || '').match(/Quotation\s+(\S+)/)?.[1] || '')],
              [t('Payment', 'الدفع'), workShown.payment_status],
              [t('Requested on', 'تاريخ الطلب'), dayOf(workShown.request_date)],
              [t('Created', 'أنشئ'), dayOf(workShown.created_at)],
              [t('Started', 'بدأ'), dayOf(workShown.started_at)],
              [t('Completed', 'اكتمل'), dayOf(workShown.completed_at)],
              [t('Details', 'التفاصيل'), workShown.description],
            ] as [string, string][]).filter(([, v]) => v).map(([k, v]) => (
              <React.Fragment key={k}><dt className="font-bold text-gray-400">{k}</dt><dd className="min-w-0 break-words font-medium text-gray-900">{v}</dd></React.Fragment>
            ))}
          </dl>
          {!workDone(workShown.status) && (
            <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-gray-100 pt-3">
              <label className="block min-w-[12rem] flex-1 text-[11px] font-bold text-gray-500">
                {workShown.employee_id ? t('Change who does it', 'تغيير المنفذ') : t('Assign to', 'إسناد إلى')}
                <select value={assignTo || workShown.employee_id || ''} onChange={e => setAssignTo(e.target.value)} className={`${FIELD} mt-1`}>
                  <option value="" disabled>{t('Choose a person', 'اختر موظفاً')}</option>
                  {assignees(workShown.title).map(s => <option key={s.id} value={s.id}>{s.name}{s.isHead ? t(' (head)', ' (رئيس القسم)') : ''}</option>)}
                </select>
              </label>
              <button type="button" className={PRIMARY} disabled={busy || !assignTo || assignTo === workShown.employee_id}
                onClick={async () => { if (await run(() => assignWork(workShown, assignTo), t('Work assigned. The person was notified.', 'تم إسناد العمل وإشعار الموظف.'))) setAssignTo(''); }}>
                <UserCheck size={13} />{t('Save', 'حفظ')}
              </button>
            </div>
          )}
          {!workDone(workShown.status) && (
            <div className="mt-3 border-t border-gray-100 pt-3">
              {cancelAsk ? (
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-gray-700">
                  <span>{t('Cancel this work? It is hidden, not deleted.', 'إلغاء هذا العمل؟ سيتم إخفاؤه وليس حذفه.')}</span>
                  <button type="button" className={BUTTON} onClick={() => setCancelAsk(false)}>{t('No', 'لا')}</button>
                  <button type="button" className={PRIMARY} disabled={busy} onClick={async () => { if (await run(() => cancelWork(workShown), t('Work cancelled.', 'تم إلغاء العمل.'))) { setCancelAsk(false); setWorkId(''); } }}>{t('Yes, cancel work', 'نعم، إلغاء العمل')}</button>
                </div>
              ) : (
                <button type="button" className={BUTTON} onClick={() => setCancelAsk(true)}>{t('Cancel work', 'إلغاء العمل')}</button>
              )}
            </div>
          )}
        </Modal>
      )}

      {detail && (
        <Modal title={detail.company || detail.contact} isAr={isAr} wide onClose={() => setDetailId('')}>
          <div className="space-y-4">
            {facts(detail, true)}
            {detail.phone && (
              <div className="grid grid-cols-2 gap-2">
                <a href={`tel:${detail.phone.replace(/\s/g, '')}`} className={PRIMARY}><Phone size={13} />{t('Call', 'اتصال')}</a>
                <a href={waLink(detail.phone)} target="_blank" rel="noreferrer" className={BUTTON}><MessageCircle size={13} />WhatsApp</a>
              </div>
            )}
            {detail.call && !['interested', 'won'].includes(outcomeOf(detail.call, detail.stage)) && callPanel(detail)}
          </div>
        </Modal>
      )}

      {client && (
        <Modal title={t('Register client', 'تسجيل عميل')} isAr={isAr} onClose={() => setClient(null)}>
          <form onSubmit={register} noValidate className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><DuplicateList isAr={isAr} matches={duplicates.matches} unavailable={duplicates.unavailable} onOpen={openExisting} onUse={pickExistingClient} /></div>
            {message && !message.ok && <p role="alert" className="rounded-lg bg-amber-50 p-2.5 text-xs font-bold text-amber-900 sm:col-span-2">{message.text}</p>}
            {label(t('Company name *', 'اسم الشركة *'), <input value={client.company} onChange={e => setClient({ ...client, company: e.target.value })} className={FIELD} />)}
            {label(t('Contact person *', 'الشخص المسؤول *'), <input value={client.contact} onChange={e => setClient({ ...client, contact: e.target.value })} className={FIELD} />)}
            {label(t('CR number', 'السجل التجاري'), <input inputMode="numeric" maxLength={7} value={client.cr} onChange={e => setClient({ ...client, cr: digits(e.target.value) })} className={FIELD} />)}
            <div className="text-[11px] font-bold text-gray-500">{t('Phone / WhatsApp', 'الهاتف / واتساب')}
              <div className="mt-1"><PhoneInputWithCode value={client.phone} onChange={phone => setClient(c => c && { ...c, phone })} /></div>
            </div>
            {label(t('Email', 'البريد الإلكتروني'), <input type="email" value={client.email} onChange={e => setClient({ ...client, email: e.target.value })} className={FIELD} />)}
            <div className="text-[11px] font-bold text-gray-500">{t('Service *', 'الخدمة *')}<div className="mt-1">{serviceField(client.service, name => setClient(c => c && { ...c, service: name }))}</div></div>
            {label(t('Contract value (OMR) *', 'قيمة العقد (ر.ع) *'), <input type="number" min="0" step="0.001" value={client.value} onChange={e => setClient({ ...client, value: e.target.value })} className={FIELD} />)}
            {label(t('Assign the work to', 'إسناد العمل إلى'), (
              <select value={client.employeeId} onChange={e => setClient({ ...client, employeeId: e.target.value })} className={FIELD}>
                <option value="">{t('Not now (CRM assigns it)', 'ليس الآن (يسنده CRM)')}</option>
                {assignees(client.service).map(s => <option key={s.id} value={s.id}>{s.name}{s.isHead ? t(' (head)', ' (رئيس القسم)') : ''}</option>)}
              </select>
            ), true)}
            <div className="sm:col-span-2"><ClientSourceFields isAr={isAr} value={client.source} onChange={source => setClient(c => c && { ...c, source })} /></div>
            <button type="submit" className={`${PRIMARY} sm:col-span-2`} disabled={busy || sameCr}>{t('Register client', 'تسجيل العميل')}</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
