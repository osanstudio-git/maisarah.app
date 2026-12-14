import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as XLSX from 'xlsx';
import {
  Archive, Building2, CheckCircle2, ChevronRight, Download, FolderOpen, KeyRound, Loader2,
  MessageCircle, Pencil, Phone, Plus, Search, Trash2, User, Users, Wallet, AlertCircle, X,
} from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import {
  deleteDSRsByClientId, dsrCollectedAmount, fetchCloudDSREntries, type DSREntry,
} from '../../utils/dsrSync';
import { dsrBelongsToClient } from '../../utils/clientMatch';
import { loadStaff, serviceDepartment, type StaffMember } from '../../utils/assignWork';
import { getDepartmentById } from '../../config/departments';
import { daysSince, isOpenOld } from '../../utils/workAge';
import PartnersTab from '../../components/manager/PartnersTab';
import { B2BPartnerForm } from '../../components/crm/B2BPartnerForm';
import type { B2BPartner } from '../../components/crm/CRMB2BPartners';
import type { ExistingClient } from '../../components/crm/ClientDuplicates';
import { getPartnerData, samePartner, type PartnerClient } from '../../utils/partnerData';
import ComboWork from '../../components/crm/ComboWork';
import CompanyDocumentManager from '../../components/crm/CompanyDocumentManager';
import JobDeliverableManager, { type JobDocument } from '../../components/crm/JobDeliverableManager';
import PortalAccessCredentialModal, { type PortalAccessTarget } from '../../components/crm/PortalAccessCredentialModal';
import ClientForm, {
  contactEmail, contactName, contactPhone, isCompany, Modal, type Client,
} from '../../components/manager/ClientForm';

interface Work {
  id: string;
  client_id: string | null;
  title: string | null;
  status: string;
  employee_id: string | null;
  department_id?: string | null;
  created_at?: string | null;
  completed_at?: string | null;
  job_documents?: JobDocument[] | null;
}

interface Invoice {
  id: string;
  client_id: string | null;
  amount?: number | null;
  total_amount?: number | null;
  status?: string | null;
  due_date?: string | null;
}

type TypeFilter = 'any' | 'company' | 'individual';
type Show = 'all' | 'open' | 'unpaid' | 'incomplete';
type Sort = 'name' | 'newest' | 'activity' | 'open' | 'balance' | 'received';
type Tab = 'works' | 'money' | 'details';

const PAGE = 50;
const card = 'rounded-xl border border-gray-200 bg-white';
const control = 'rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm font-medium text-gray-700 outline-none focus:border-[#A11212] cursor-pointer';
const plain = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer';
const primary = 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#A11212] px-4 py-2 text-sm font-medium text-white hover:bg-[#800e0e] cursor-pointer';
const lower = (v?: string | null) => (v || '').trim().toLowerCase();
const omr = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const nameOf = (c: Client) => c.company_name || c.full_name || '—';
const balanceOf = (d: DSREntry) =>
  d.status === 'Partial' ? Number(d.remaining_balance || 0) : d.status === 'Unpaid' ? Number(d.amount || 0) : 0;
/** Added from a sales entry with no way to reach them yet */
const isIncomplete = (c: Client) => !contactName(c) && !contactPhone(c);

export default function ClientManagement() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);

  const [clients, setClients] = useState<Client[]>([]);
  const [works, setWorks] = useState<Work[]>([]);
  const [entries, setEntries] = useState<DSREntry[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [partners, setPartners] = useState<B2BPartner[]>([]);
  const [view, setView] = useState<'clients' | 'partners'>('clients');
  const [openPartner, setOpenPartner] = useState('');
  const [addingPartner, setAddingPartner] = useState(false);
  const [fromPartner, setFromPartner] = useState('any');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);

  const [search, setSearch] = useState('');
  const [type, setType] = useState<TypeFilter>('any');
  const [show, setShow] = useState<Show>('all');
  const [person, setPerson] = useState('any');
  const [department, setDepartment] = useState('any');
  const [sort, setSort] = useState<Sort>('activity');
  const [archived, setArchived] = useState(false);
  const [limit, setLimit] = useState(PAGE);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('works');
  const [form, setForm] = useState<{ client?: Client; partner?: B2BPartner } | null>(null);
  const [assigning, setAssigning] = useState('');
  const [portal, setPortal] = useState<PortalAccessTarget | null>(null);

  const load = useCallback(async () => {
    try {
      const [cl, svc, inv, team, dsr, b2b] = await Promise.all([
        supabase.from('clients').select('*').order('created_at', { ascending: false }),
        supabase.from('services').select('*').order('created_at', { ascending: false }),
        supabase.from('invoices').select('*'),
        loadStaff(),
        fetchCloudDSREntries(),
        supabase.from('b2b_partners').select('*').order('name'),
      ]);
      // Keep what is already on screen when a reload fails
      if (!cl.error) setClients((cl.data as Client[]) || []);
      if (!svc.error) setWorks(((svc.data as Work[]) || []).filter(w => w.status !== 'cancelled'));
      setInvoices((inv.data as Invoice[]) || []);
      setStaff(team);
      setEntries(dsr || []);
      if (!b2b.error) setPartners(((b2b.data as B2BPartner[]) || []).filter(p => !p.id?.startsWith('b2b-0')));
      setLoadError((cl.error || svc.error || b2b.error)?.message || '');
    } catch (err: any) {
      setLoadError(err?.message || String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 600);
    };
    const channel = supabase.channel('manager-clients-live');
    ['clients', 'services', 'invoices', 'dsr_entries', 'profiles', 'b2b_partners']
      .forEach(table => channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh));
    channel.subscribe();
    window.addEventListener('maisarah_dsr_updated', refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('maisarah_dsr_updated', refresh);
      supabase.removeChannel(channel);
    };
  }, [load]);

  const staffName = (id?: string | null) => staff.find(s => s.id === id)?.name || '';
  const departmentName = (id: string) => {
    const found = getDepartmentById(id);
    return found ? (isAr ? found.name_ar || found.name : found.name) : id;
  };
  const shortDate = (value?: string | null) => {
    const date = new Date(value || '');
    return isNaN(date.getTime()) ? '—' : date.toLocaleDateString(isAr ? 'ar-OM' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  /* ── One line per client ── */
  const rows = useMemo(() => clients.map(c => {
    const mine = works.filter(w => w.client_id === c.id);
    const sales = entries.filter(d => dsrBelongsToClient(d, c as any));
    const dates = [
      ...sales.map(d => String(d.date || '')),
      ...mine.map(w => String(w.completed_at || w.created_at || '')),
    ].map(d => d.slice(0, 10)).filter(Boolean).sort();
    return {
      client: c,
      works: mine,
      sales,
      open: mine.filter(w => w.status !== 'completed').length,
      received: sales.reduce((sum, d) => sum + dsrCollectedAmount(d), 0),
      balance: sales.reduce((sum, d) => sum + balanceOf(d), 0),
      last: dates[dates.length - 1] || '',
    };
  }), [clients, works, entries]);

  /* ── B2B partners: same client shape and rules as the CRM ── */
  const partnerClients = useMemo<PartnerClient[]>(() => clients.filter(c => !c.is_archived).map(c => ({
    id: c.id,
    name: c.contact_person ?? c.full_name ?? c.company_name ?? '',
    companyName: c.company_name ?? undefined,
    registrationNumber: c.cr_number ?? undefined,
    phone: c.phone ?? '',
    email: c.email ?? '',
    created_at: c.created_at?.slice(0, 10) ?? '',
    b2b_partner_id: c.b2b_partner_id ?? undefined,
    b2b_partner_name: c.b2b_partner_name ?? undefined,
    partner_role: c.partner_role ?? undefined,
  })), [clients]);

  const partnerData = useMemo(
    () => new Map(partners.map(p => [p.id, getPartnerData(p, partnerClients, entries)])),
    [partners, partnerClients, entries],
  );

  /** The partners each client belongs to */
  const clientPartners = useMemo(() => {
    const map = new Map<string, Set<string>>();
    partnerData.forEach((data, partnerId) => {
      [...data.linked.map(c => c.id), ...data.clientRows.map(r => r.id)].forEach(id => {
        if (id) map.set(id, (map.get(id) || new Set<string>()).add(partnerId));
      });
    });
    return map;
  }, [partnerData]);

  /** "via OSBIC" under a client's name */
  const viaPartner = (c: Client) => {
    const saved = partners.find(p => samePartner({ b2b_partner_id: c.b2b_partner_id, b2b_partner_name: c.b2b_partner_name }, p));
    const partner = saved || partners.find(p => clientPartners.get(c.id)?.has(p.id));
    const name = partner?.name || c.b2b_partner_name;
    if (!name) return '';
    return c.partner_role === 'referral' ? L(`Referred by ${name}`, `إحالة من ${name}`) : L(`via ${name}`, `عن طريق ${name}`);
  };

  const live = rows.filter(r => !!r.client.is_archived === false);
  const pool = archived ? rows.filter(r => r.client.is_archived) : live;

  const usedDepartments = Array.from(new Set(works.map(w => serviceDepartment(w.department_id)).filter(Boolean)));
  const q = lower(search);
  const shown = pool
    .filter(r => {
      const c = r.client;
      if (fromPartner !== 'any' && !clientPartners.get(c.id)?.has(fromPartner)) return false;
      if (q && ![c.company_name, c.full_name, c.cr_number, c.civil_id, c.b2b_partner_name, contactName(c), contactPhone(c), contactEmail(c)].some(v => lower(v).includes(q))) return false;
      if (type !== 'any' && isCompany(c) !== (type === 'company')) return false;
      if (show === 'open' && !r.open) return false;
      if (show === 'unpaid' && !(r.balance > 0)) return false;
      if (show === 'incomplete' && !isIncomplete(c)) return false;
      if (person !== 'any' && c.assigned_employee_id !== person
        && !r.works.some(w => w.employee_id === person) && !r.sales.some(d => d.employee_id === person)) return false;
      if (department !== 'any' && !r.works.some(w => serviceDepartment(w.department_id) === department)
        && !r.sales.some(d => serviceDepartment(d.department_id) === department)) return false;
      return true;
    })
    .sort((a, b) => {
      if (sort === 'name') return nameOf(a.client).localeCompare(nameOf(b.client));
      if (sort === 'newest') return String(b.client.created_at).localeCompare(String(a.client.created_at));
      if (sort === 'activity') return b.last.localeCompare(a.last);
      return b[sort] - a[sort] || nameOf(a.client).localeCompare(nameOf(b.client));
    });

  const filtered = !!q || type !== 'any' || show !== 'all' || person !== 'any' || department !== 'any' || fromPartner !== 'any';
  const clearFilters = () => {
    setSearch('');
    setType('any');
    setShow('all');
    setPerson('any');
    setDepartment('any');
    setFromPartner('any');
    setLimit(PAGE);
  };

  const stats: { id: Show; label: string; icon: typeof Users; value: string; warn?: boolean }[] = [
    { id: 'all', label: L('Clients', 'العملاء'), icon: Users, value: String(live.length) },
    { id: 'open', label: L('With open work', 'لديهم أعمال مفتوحة'), icon: FolderOpen, value: String(live.filter(r => r.open).length) },
    { id: 'unpaid', label: L('Unpaid balance (OMR)', 'المبالغ غير المدفوعة'), icon: Wallet, value: omr(live.reduce((s, r) => s + r.balance, 0)), warn: true },
    { id: 'incomplete', label: L('Profile incomplete', 'ملف غير مكتمل'), icon: AlertCircle, value: String(live.filter(r => isIncomplete(r.client)).length) },
  ];

  const selected = rows.find(r => r.client.id === selectedId) || null;
  const open = (id: string) => {
    setSelectedId(id);
    setTab('works');
  };

  /** A new-client form found that this client already exists */
  const openExisting = async (found: ExistingClient) => {
    if (found.is_archived && !(await setArchivedFlag(found as unknown as Client, false))) {
      setForm(null);
      return;
    }
    setForm(null);
    setView('clients');
    open(found.id);
    void load();
  };

  const whatsApp = (c: Client) => {
    const digits = contactPhone(c).replace(/\D/g, '');
    if (!digits) return;
    const number = digits.length === 8 ? `968${digits}` : digits;
    const text = L(`Hello, greetings from Maisarah to ${nameOf(c)}.`, `السلام عليكم، تحية طيبة من ميسرة إلى ${nameOf(c)}.`);
    window.open(`https://wa.me/${number}?text=${encodeURIComponent(text)}`, '_blank');
  };

  const openPortal = (c: Client) => setPortal({
    id: c.id,
    type: 'client',
    name: contactName(c) || nameOf(c),
    companyName: c.company_name,
    email: contactEmail(c),
    phone: contactPhone(c),
    portalAccessSent: !!c.portal_access_sent,
  });

  const setArchivedFlag = async (c: Client, value: boolean) => {
    const { data, error } = await supabase.from('clients').update({ is_archived: value }).eq('id', c.id).select('id');
    if (error || !data?.length) {
      setNotice({ text: error?.message || L('Not saved. You may not have permission.', 'لم يُحفظ. قد لا تملك الصلاحية.'), bad: true });
      return false;
    }
    setClients(prev => prev.map(x => (x.id === c.id ? { ...x, is_archived: value } : x)));
    return true;
  };

  /** Sales entries are never removed. Open works are cancelled only if the manager agrees. */
  const archive = async (c: Client, openCount: number) => {
    if (!window.confirm(L(`Archive "${nameOf(c)}"? Sales entries are kept.`, `أرشفة "${nameOf(c)}"؟ تبقى سجلات المبيعات.`))) return;
    const cancel = openCount > 0 && window.confirm(L(
      `${nameOf(c)} has ${openCount} open work(s). Cancel them too?\n\nOK = cancel the works\nCancel = keep them`,
      `لدى ${nameOf(c)} ${openCount} عمل مفتوح. هل تريد إلغاءها أيضاً؟\n\nموافق = إلغاء الأعمال\nإلغاء = الإبقاء عليها`,
    ));
    if (!(await setArchivedFlag(c, true))) return;
    if (cancel) {
      const { error } = await supabase.from('services').update({ status: 'cancelled' }).eq('client_id', c.id).neq('status', 'completed');
      if (error) setNotice({ text: error.message, bad: true });
      else void load();
    }
    setSelectedId(null);
  };

  const restore = async (c: Client) => {
    if (await setArchivedFlag(c, false)) setNotice({ text: L('Client restored.', 'تمت استعادة العميل.') });
  };

  const remove = async (c: Client, sales: DSREntry[], mine: Work[]) => {
    const hasHistory = invoices.some(i => i.client_id === c.id)
      || mine.some(w => w.status === 'completed')
      || sales.some(d => d.status === 'Paid' || d.status === 'Partial' || d.verified_by_accountant);
    if (hasHistory) {
      window.alert(L(
        'This client has invoices, completed works or payments, so it cannot be deleted. It stays archived.',
        'لهذا العميل فواتير أو أعمال منجزة أو مدفوعات، لذلك لا يمكن حذفه ويبقى مؤرشفاً.',
      ));
      return;
    }
    if (!window.confirm(L(
      `Permanently delete "${nameOf(c)}", its works and its unpaid sales entries? This cannot be undone.`,
      `حذف "${nameOf(c)}" نهائياً مع أعماله وسجلاته غير المدفوعة؟ لا يمكن التراجع.`,
    ))) return;
    await deleteDSRsByClientId(c.id, nameOf(c), { unpaidOnly: true, crNumber: c.cr_number });
    const svc = await supabase.from('services').delete().eq('client_id', c.id);
    const gone = svc.error ? svc : await supabase.from('clients').delete().eq('id', c.id);
    if (gone.error) setNotice({ text: gone.error.message, bad: true });
    else {
      setSelectedId(null);
      setNotice({ text: L('Client deleted.', 'تم حذف العميل.') });
    }
    void load();
  };

  const exportList = () => {
    const sheet = XLSX.utils.json_to_sheet(shown.map(r => ({
      Client: nameOf(r.client),
      Type: isCompany(r.client) ? 'Company' : 'Individual',
      CR: r.client.cr_number || '',
      Contact: contactName(r.client),
      Phone: contactPhone(r.client),
      Email: contactEmail(r.client),
      Activity: r.client.industry || '',
      'Account owner': staffName(r.client.assigned_employee_id),
      Partner: viaPartner(r.client),
      'Open works': r.open,
      'Received (OMR)': r.received.toFixed(3),
      'Balance (OMR)': r.balance.toFixed(3),
      'Last activity': r.last,
    })));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Clients');
    XLSX.writeFile(book, 'Clients.xlsx');
  };

  if (loading) {
    return <div className="flex justify-center py-24 text-gray-400"><Loader2 className="animate-spin" size={28} /></div>;
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500">{view === 'clients'
          ? L('Every client, their works and their payments.', 'كل العملاء وأعمالهم ومدفوعاتهم.')
          : L('Partners who send clients, with their clients and unpaid balance.', 'الشركاء الذين يرسلون العملاء، مع عملائهم والمبالغ غير المدفوعة.')}</p>
        <div className="flex gap-2">
          {view === 'clients' ? (
            <>
              <button type="button" onClick={exportList} disabled={!shown.length} className={`${plain} disabled:opacity-50`}><Download size={15} /> {L('Export Excel', 'تصدير إكسل')}</button>
              <button type="button" onClick={() => setForm({})} className={primary}><Plus size={16} /> {L('New client', 'عميل جديد')}</button>
            </>
          ) : !openPartner && (
            <button type="button" onClick={() => setAddingPartner(true)} className={primary}><Plus size={16} /> {L('Add partner', 'إضافة شريك')}</button>
          )}
        </div>
      </div>

      <div role="tablist" className="flex gap-1 border-b border-gray-200">
        {([['clients', L('Clients', 'العملاء'), live.length], ['partners', L('B2B partners', 'شركاء B2B'), partners.length]] as ['clients' | 'partners', string, number][]).map(([id, text, count]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => { setView(id); setOpenPartner(''); }} className={`-mb-px inline-flex cursor-pointer items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium ${view === id ? 'border-[#A11212] text-[#A11212]' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
            {text}
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">{count}</span>
          </button>
        ))}
      </div>

      {loadError && <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{L('Some data could not be loaded: ', 'تعذر تحميل بعض البيانات: ')}{loadError}</p>}
      {notice && <p role="status" className={`rounded-lg border px-4 py-2.5 text-sm font-medium ${notice.bad ? 'border-red-200 bg-red-50 text-red-700' : 'border-green-200 bg-green-50 text-green-800'}`}>{notice.text}</p>}

      {view === 'partners' && (
        <PartnersTab
          isAr={isAr}
          partners={partners}
          data={partnerData}
          clients={partnerClients}
          entries={entries}
          openWorks={new Map(rows.map(r => [r.client.id, r.open]))}
          balanceOf={balanceOf}
          openId={openPartner}
          onOpen={setOpenPartner}
          onOpenClient={open}
          onAddClient={partner => setForm({ partner })}
          onRefresh={() => void load()}
          onPartnerSaved={saved => { setPartners(prev => prev.map(p => (p.id === saved.id ? saved : p))); void load(); }}
          onPartnerDeleted={id => { setPartners(prev => prev.filter(p => p.id !== id)); setOpenPartner(''); }}
        />
      )}

      {view === 'clients' && (<>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {stats.map(s => (
          <button key={s.id} type="button" onClick={() => { clearFilters(); setArchived(false); setShow(s.id); }} className={`${card} cursor-pointer p-1.5 text-start ${show === s.id ? 'border-[#A11212]' : 'hover:border-gray-300'}`}>
            <span className="block rounded-lg bg-gray-50 p-3">
              <span className="flex items-center gap-2 text-sm text-gray-500">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-gray-200 bg-white text-[#A11212]"><s.icon size={14} /></span>
                {s.label}
              </span>
              <span className={`mt-2 block text-2xl font-semibold ${s.warn ? 'text-[#A11212]' : 'text-gray-900'}`}>{s.value}</span>
            </span>
          </button>
        ))}
      </div>

      <section className={`${card} p-3`}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={search} onChange={e => { setSearch(e.target.value); setLimit(PAGE); }} placeholder={L('Search name, CR, contact or phone', 'ابحث بالاسم أو السجل أو الممثل أو الهاتف')} className="w-full rounded-lg border border-gray-200 py-2 pe-3 ps-9 text-sm outline-none focus:border-[#A11212]" />
          </div>
          <select aria-label={L('Order', 'الترتيب')} value={sort} onChange={e => setSort(e.target.value as Sort)} className={control}>
            <option value="activity">{L('Latest activity', 'آخر نشاط')}</option>
            <option value="newest">{L('Newest client', 'أحدث عميل')}</option>
            <option value="name">{L('Name A to Z', 'الاسم أ - ي')}</option>
            <option value="open">{L('Most open works', 'الأكثر أعمالاً مفتوحة')}</option>
            <option value="balance">{L('Highest balance', 'الأعلى رصيداً')}</option>
            <option value="received">{L('Most received', 'الأكثر دفعاً')}</option>
          </select>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select aria-label={L('Type', 'النوع')} value={type} onChange={e => setType(e.target.value as TypeFilter)} className={control}>
            <option value="any">{L('Companies and individuals', 'الشركات والأفراد')}</option>
            <option value="company">{L('Companies', 'الشركات')}</option>
            <option value="individual">{L('Individuals', 'الأفراد')}</option>
          </select>
          <select aria-label={L('Show', 'عرض')} value={show} onChange={e => setShow(e.target.value as Show)} className={control}>
            <option value="all">{L('All clients', 'كل العملاء')}</option>
            <option value="open">{L('With open work', 'لديهم أعمال مفتوحة')}</option>
            <option value="unpaid">{L('With unpaid balance', 'عليهم رصيد')}</option>
            <option value="incomplete">{L('Profile incomplete', 'ملف غير مكتمل')}</option>
          </select>
          <select aria-label={L('Employee', 'الموظف')} value={person} onChange={e => setPerson(e.target.value)} className={control}>
            <option value="any">{L('All employees', 'كل الموظفين')}</option>
            {staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select aria-label={L('Department', 'القسم')} value={department} onChange={e => setDepartment(e.target.value)} className={control}>
            <option value="any">{L('All departments', 'كل الأقسام')}</option>
            {usedDepartments.map(id => <option key={id} value={id}>{departmentName(id)}</option>)}
          </select>
          {partners.length > 0 && (
            <select aria-label={L('From partner', 'من شريك')} value={fromPartner} onChange={e => { setFromPartner(e.target.value); setLimit(PAGE); }} className={`${control} max-w-[14rem]`}>
              <option value="any">{L('From any source', 'من أي مصدر')}</option>
              {partners.map(p => <option key={p.id} value={p.id}>{L(`From ${p.name}`, `من ${p.name}`)}</option>)}
            </select>
          )}
          <label className="inline-flex cursor-pointer items-center gap-2 px-1 text-sm text-gray-700">
            <input type="checkbox" checked={archived} onChange={e => setArchived(e.target.checked)} className="h-4 w-4 accent-red-800" />
            {L('Archived', 'المؤرشفة')}
          </label>
          {filtered && <button type="button" onClick={clearFilters} className="cursor-pointer text-sm font-medium text-[#A11212] hover:underline">{L('Clear filters', 'مسح الفلاتر')}</button>}
          <span className="ms-auto text-sm text-gray-500">{L(`Clients: ${shown.length}`, `العملاء: ${shown.length}`)}</span>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500">
              <tr>
                <th className="rounded-s-lg px-3 py-2.5 text-start font-medium">{L('Client', 'العميل')}</th>
                <th className="hidden px-3 py-2.5 text-start font-medium lg:table-cell">{L('Contact', 'التواصل')}</th>
                <th className="px-3 py-2.5 text-center font-medium">{L('Open works', 'أعمال مفتوحة')}</th>
                <th className="hidden px-3 py-2.5 text-end font-medium md:table-cell">{L('Received', 'المستلم')}</th>
                <th className="px-3 py-2.5 text-end font-medium">{L('Balance', 'المتبقي')}</th>
                <th className="hidden px-3 py-2.5 text-start font-medium xl:table-cell">{L('Last activity', 'آخر نشاط')}</th>
                <th className="rounded-e-lg px-2 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {shown.slice(0, limit).map(r => {
                const c = r.client;
                return (
                  <tr key={c.id} onClick={() => open(c.id)} className="cursor-pointer hover:bg-gray-50">
                    <td className="px-3 py-3">
                      <button type="button" className="cursor-pointer text-start font-medium text-gray-900">{nameOf(c)}</button>
                      {isIncomplete(c) && <span className="ms-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">{L('Incomplete', 'غير مكتمل')}</span>}
                      <span className="block max-w-xs truncate text-xs text-gray-500">
                        {[c.cr_number && `CR ${c.cr_number}`, c.industry].filter(Boolean).join(' · ')}
                      </span>
                      {viaPartner(c) && <span className="block max-w-xs truncate text-xs font-medium text-[#A11212]">{viaPartner(c)}</span>}
                    </td>
                    <td className="hidden px-3 py-3 lg:table-cell">
                      <span className="block text-gray-900">{contactName(c) || <span className="text-gray-400">{L('Not set', 'غير مسجل')}</span>}</span>
                      {contactPhone(c) && <span className="block text-xs text-gray-500" dir="ltr">{contactPhone(c)}</span>}
                    </td>
                    <td className="px-3 py-3 text-center text-gray-900">{r.open}</td>
                    <td className="hidden whitespace-nowrap px-3 py-3 text-end text-gray-900 md:table-cell">{omr(r.received)}</td>
                    <td className={`whitespace-nowrap px-3 py-3 text-end ${r.balance ? 'font-semibold text-red-600' : 'text-gray-400'}`}>{omr(r.balance)}</td>
                    <td className="hidden whitespace-nowrap px-3 py-3 text-gray-600 xl:table-cell">{shortDate(r.last)}</td>
                    <td className="whitespace-nowrap px-2 py-3 text-end" onClick={e => e.stopPropagation()}>
                      <button type="button" onClick={() => openPortal(c)} title={c.portal_access_sent ? L('Portal login created', 'تم إنشاء دخول البوابة') : L('Create portal login', 'إنشاء دخول البوابة')} className={`cursor-pointer rounded-lg p-2 hover:bg-gray-100 ${c.portal_access_sent ? 'text-green-600' : 'text-gray-500'}`}>
                        {c.portal_access_sent ? <CheckCircle2 size={15} /> : <KeyRound size={15} />}
                      </button>
                      <button type="button" onClick={() => whatsApp(c)} disabled={!contactPhone(c)} title={contactPhone(c) ? 'WhatsApp' : L('No phone number', 'لا يوجد رقم')} className="cursor-pointer rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-green-700 disabled:cursor-default disabled:opacity-30">
                        <MessageCircle size={15} />
                      </button>
                      <ChevronRight size={15} className="inline text-gray-300 rtl:rotate-180" />
                    </td>
                  </tr>
                );
              })}
              {shown.length === 0 && (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-gray-500">{L('No clients match.', 'لا يوجد عملاء مطابقون.')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {shown.length > limit && (
          <button type="button" onClick={() => setLimit(n => n + PAGE)} className={`${plain} mt-3 w-full`}>{L('Show more', 'عرض المزيد')}</button>
        )}
      </section>
      </>)}

      {selected && (() => {
        const c = selected.client;
        const bills = invoices.filter(i => i.client_id === c.id);
        const detail = (label: string, value?: string | null) => (
          <div>
            <p className="text-xs text-gray-500">{label}</p>
            <p className="break-words text-sm font-medium text-gray-900">{value || '—'}</p>
          </div>
        );
        return (
          <div className="fixed inset-0 z-50 !mt-0 flex justify-end bg-black/40" onClick={() => setSelectedId(null)}>
            <div role="dialog" aria-modal="true" aria-label={nameOf(c)} className="flex h-full w-full max-w-2xl flex-col bg-white shadow-xl" onClick={e => e.stopPropagation()}>
              <div className="flex items-start justify-between gap-3 border-b border-gray-100 p-5">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-500">{isCompany(c) ? <Building2 size={18} /> : <User size={18} />}</span>
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-semibold text-gray-900">{nameOf(c)}</h2>
                    <p className="text-sm text-gray-500">{[c.cr_number && `CR ${c.cr_number}`, viaPartner(c), c.is_archived && L('Archived', 'مؤرشف')].filter(Boolean).join(' · ')}</p>
                  </div>
                </div>
                <button type="button" onClick={() => setSelectedId(null)} aria-label={L('Close', 'إغلاق')} className="cursor-pointer rounded-lg p-2 text-gray-500 hover:bg-gray-100"><X size={18} /></button>
              </div>

              <div className="grid grid-cols-3 gap-2 border-b border-gray-100 p-4 text-center">
                {[
                  [L('Open works', 'أعمال مفتوحة'), String(selected.open)],
                  [L('Received (OMR)', 'المستلم'), omr(selected.received)],
                  [L('Balance (OMR)', 'المتبقي'), omr(selected.balance)],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg bg-gray-50 p-2">
                    <p className="text-xs text-gray-500">{label}</p>
                    <p className="mt-0.5 font-semibold text-gray-900">{value}</p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
                <div className="flex rounded-lg border border-gray-200 p-0.5">
                  {([['works', L('Works', 'الأعمال')], ['money', L('Money', 'المالية')], ['details', L('Details and documents', 'البيانات والمستندات')]] as [Tab, string][]).map(([id, text]) => (
                    <button key={id} type="button" onClick={() => setTab(id)} className={`cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium ${tab === id ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>{text}</button>
                  ))}
                </div>
                {tab === 'works' && !c.is_archived && (
                  <button type="button" onClick={() => setAssigning(c.id)} className={primary}><Plus size={15} /> {L('Assign work', 'تكليف عمل')}</button>
                )}
                {tab === 'details' && (
                  <button type="button" onClick={() => setForm({ client: c })} className={primary}><Pencil size={14} /> {L('Edit client', 'تعديل العميل')}</button>
                )}
              </div>

              <div className="flex-1 space-y-4 overflow-y-auto p-4">
                {tab === 'works' && (
                  <ul className="divide-y divide-gray-100">
                    {selected.works.map(w => {
                      const dept = serviceDepartment(w.department_id);
                      const done = w.status === 'completed';
                      return (
                        <li key={w.id} className="py-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-gray-900">{w.title}</p>
                              <p className="text-xs text-gray-500">{[dept && departmentName(dept), staffName(w.employee_id) || L('Not assigned', 'غير معين')].filter(Boolean).join(' · ')}</p>
                              <p className={`text-xs ${isOpenOld(w) ? 'font-semibold text-red-600' : 'text-gray-500'}`}>
                                {L('Assigned', 'كُلّف')} {shortDate(w.created_at)}
                                {!done && ` · ${L(`${daysSince(w.created_at)} days`, `${daysSince(w.created_at)} يوم`)}`}
                                {done && w.completed_at && ` · ${L('Completed', 'أُنجز')} ${shortDate(w.completed_at)}`}
                              </p>
                            </div>
                            <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium capitalize ${done ? 'bg-green-50 text-green-700' : w.status === 'delayed' ? 'bg-amber-50 text-amber-700' : 'bg-blue-50 text-blue-700'}`}>
                              {done ? L('Completed', 'منجز') : w.status === 'delayed' ? L('Delayed', 'متأخر') : w.status === 'under_review' ? L('Under review', 'قيد المراجعة') : w.status === 'pending' ? L('Pending', 'قيد الانتظار') : L('Ongoing', 'جارٍ')}
                            </span>
                          </div>
                          <details className="mt-2">
                            <summary className="cursor-pointer text-xs font-medium text-gray-500 hover:text-gray-900">{L('Files', 'الملفات')} ({w.job_documents?.length || 0})</summary>
                            <div className="mt-2">
                              <JobDeliverableManager
                                jobId={w.id}
                                clientId={c.id}
                                jobTitle={w.title || ''}
                                existingDocuments={w.job_documents}
                                isAr={isAr}
                                onDocumentsUpdated={docs => setWorks(prev => prev.map(x => (x.id === w.id ? { ...x, job_documents: docs } : x)))}
                              />
                            </div>
                          </details>
                        </li>
                      );
                    })}
                    {selected.works.length === 0 && <li className="py-10 text-center text-sm text-gray-500">{L('No works for this client.', 'لا توجد أعمال لهذا العميل.')}</li>}
                  </ul>
                )}

                {tab === 'money' && (
                  <>
                    {selected.sales.length === 0 ? (
                      <p className="py-10 text-center text-sm text-gray-500">{L('No sales entries for this client.', 'لا توجد مبيعات لهذا العميل.')}</p>
                    ) : (
                      <table className="w-full text-sm">
                        <thead className="bg-gray-50 text-xs text-gray-500">
                          <tr>
                            <th className="rounded-s-lg px-2 py-2 text-start font-medium">{L('Service', 'الخدمة')}</th>
                            <th className="px-2 py-2 text-start font-medium">{L('Payment', 'الدفع')}</th>
                            <th className="px-2 py-2 text-end font-medium">{L('Received', 'المستلم')}</th>
                            <th className="rounded-e-lg px-2 py-2 text-end font-medium">{L('Balance', 'المتبقي')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {[...selected.sales].sort((a, b) => String(b.date).localeCompare(String(a.date))).map(d => (
                            <tr key={d.id}>
                              <td className="px-2 py-2.5">
                                <span className="block font-medium text-gray-900">{d.service || '—'}</span>
                                <span className="block text-xs text-gray-500">{[shortDate(d.date), d.employee_name].filter(Boolean).join(' · ')}</span>
                              </td>
                              <td className="px-2 py-2.5">
                                <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${d.status === 'Paid' ? 'bg-green-50 text-green-700' : d.status === 'Partial' ? 'bg-amber-50 text-amber-700' : 'bg-red-50 text-red-700'}`}>
                                  {d.status === 'Paid' ? L('Paid', 'مدفوع') : d.status === 'Partial' ? L('Part paid', 'مدفوع جزئياً') : L('Unpaid', 'غير مدفوع')}
                                </span>
                              </td>
                              <td className="px-2 py-2.5 text-end text-gray-900">{dsrCollectedAmount(d) ? omr(dsrCollectedAmount(d)) : '—'}</td>
                              <td className={`px-2 py-2.5 text-end ${balanceOf(d) ? 'font-medium text-red-600' : 'text-gray-400'}`}>{balanceOf(d) ? omr(balanceOf(d)) : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    {bills.length > 0 && (
                      <div>
                        <h3 className="mb-1 text-xs font-medium text-gray-500">{L('Invoices on file', 'الفواتير المسجلة')}</h3>
                        <ul className="divide-y divide-gray-100">
                          {bills.map(i => (
                            <li key={i.id} className="flex justify-between gap-3 py-2 text-sm">
                              <span className="text-gray-600">{shortDate(i.due_date)} · {i.status || '—'}</span>
                              <span className="font-medium text-gray-900">{omr(Number(i.amount || i.total_amount || 0))} OMR</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                )}

                {tab === 'details' && (
                  <>
                    <div className="grid grid-cols-2 gap-3 rounded-lg border border-gray-100 p-4">
                      {detail(L('Contact person', 'ممثل الشركة'), contactName(c))}
                      {detail(L('Phone', 'الهاتف'), contactPhone(c))}
                      {detail(L('Email', 'البريد'), contactEmail(c))}
                      {detail(L('Account owner', 'المسؤول'), staffName(c.assigned_employee_id))}
                      {detail(L('CR number', 'السجل التجاري'), c.cr_number)}
                      {detail(L('Tax number', 'الرقم الضريبي'), c.tax_number)}
                      {detail(L('Business activity', 'النشاط'), c.industry)}
                      {detail(L('Address', 'العنوان'), c.address)}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {contactPhone(c) && <button type="button" onClick={() => whatsApp(c)} className={plain}><MessageCircle size={15} /> WhatsApp</button>}
                      {contactPhone(c) && <a href={`tel:${contactPhone(c)}`} className={plain}><Phone size={15} /> {L('Call', 'اتصال')}</a>}
                      <button type="button" onClick={() => openPortal(c)} className={plain}><KeyRound size={15} /> {c.portal_access_sent ? L('Portal login', 'دخول البوابة') : L('Create portal login', 'إنشاء دخول البوابة')}</button>
                    </div>
                    <CompanyDocumentManager
                      key={c.id}
                      clientId={c.id}
                      companyName={nameOf(c)}
                      crNumber={c.cr_number}
                      taxNumber={c.tax_number}
                      vatNumber={c.tax_number}
                      existingDocuments={c.common_documents}
                      onDocumentsUpdated={docs => setClients(prev => prev.map(x => (x.id === c.id ? { ...x, common_documents: docs } : x)))}
                      isAr={isAr}
                    />
                    <div className="flex flex-wrap gap-2 border-t border-gray-100 pt-3">
                      {c.is_archived ? (
                        <>
                          <button type="button" onClick={() => void restore(c)} className={plain}>{L('Restore client', 'استعادة العميل')}</button>
                          <button type="button" onClick={() => void remove(c, selected.sales, selected.works)} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50"><Trash2 size={14} /> {L('Delete permanently', 'حذف نهائي')}</button>
                        </>
                      ) : (
                        <button type="button" onClick={() => void archive(c, selected.open)} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50"><Archive size={14} /> {L('Archive client', 'أرشفة العميل')}</button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {form && (
        <ClientForm
          client={form.client}
          others={clients}
          initialPartner={form.partner}
          onOpenExisting={found => void openExisting(found)}
          staff={staff}
          isAr={isAr}
          onClose={() => setForm(null)}
          onSaved={(saved, sendAccess) => {
            setForm(null);
            setClients(prev => (prev.some(c => c.id === saved.id) ? prev.map(c => (c.id === saved.id ? saved : c)) : [saved, ...prev]));
            setNotice({ text: L('Client saved.', 'تم حفظ العميل.') });
            if (sendAccess) openPortal(saved);
            void load();
          }}
        />
      )}

      {addingPartner && (
        <Modal title={L('Add partner', 'إضافة شريك')} onClose={() => setAddingPartner(false)} isAr={isAr}>
          <B2BPartnerForm
            isAr={isAr}
            existing={partners}
            onCancel={() => setAddingPartner(false)}
            onSaved={saved => {
              setAddingPartner(false);
              setPartners(prev => [...prev.filter(p => p.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)));
              setNotice({ text: L('Partner saved.', 'تم حفظ الشريك.') });
            }}
          />
        </Modal>
      )}

      {assigning && (
        <Modal title={L('Assign work', 'تكليف الأعمال')} onClose={() => setAssigning('')} isAr={isAr} wide>
          <ComboWork
            embedded
            isAr={isAr}
            clients={clients.filter(c => !c.is_archived).map(c => ({ id: c.id, name: nameOf(c), companyName: nameOf(c), registrationNumber: c.cr_number || undefined }))}
            clientId={assigning}
            onClientChange={setAssigning}
            onChanged={() => void load()}
          />
        </Modal>
      )}

      <PortalAccessCredentialModal
        isOpen={!!portal}
        onClose={() => setPortal(null)}
        target={portal}
        onSuccess={({ targetId }) => {
          setClients(prev => prev.map(c => (c.id === targetId ? { ...c, portal_access_sent: true } : c)));
          void load();
        }}
      />
    </div>
  );
}
