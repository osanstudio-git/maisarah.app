import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import { useTranslation } from 'react-i18next';
import {
  FilePlus,
  Calendar,
  Building2,
  Hash,
  DollarSign,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  RefreshCw,
  FileText,
  Clock,
  ArrowUpRight,
  Zap,
  Plus,
  Trash2,
  ClipboardCheck,
  Copy,
  Check,
  Briefcase,
  FileSignature,
} from 'lucide-react';
import { PrintButton } from '../../components/PrintButton';
import NumericInput from '../../components/common/NumericInput';
import EngagementLetterModal from '../../components/crm/EngagementLetterModal';
import BookkeepingProposalModal from '../../components/crm/BookkeepingProposalModal';
import {
  normalizeDepartmentId,
  isClientRelevantToDepartment,
  getDepartmentClientIdsFromDSR,
} from '../../utils/departmentScoping';
import { getDepartmentById } from '../../config/departments';
import { getDepartmentDocBlueprint } from '../../config/departmentDocuments';
import { getLocalTodayDate } from '../../utils/dsrSync';
import { addCustomChecklistItem } from '../../services/checklistService';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
interface Client {
  id: string;
  company_name: string;
  cr_number?: string | null;
  email?: string | null;
  phone?: string | null;
  assigned_employee_id?: string | null;
}

interface RecentInvoice {
  id: string;
  invoice_number: string;
  amount: number;
  status: string;
  due_date: string;
  created_at: string;
  clients?: { company_name: string } | null;
}

interface RecentQuote {
  id: string;
  quote_number: string;
  client_name: string;
  department_id?: string;
  service_details?: string;
  services?: string[];
  subtotal: number;
  vat_amount: number;
  total_amount: number;
  status: string;
  valid_until?: string;
  terms_conditions?: string;
  created_at: string;
}

interface QuoteLineItem {
  id: string;
  description: string;
  qty: number;
  rate: number;
}

type HubTab = 'quotation' | 'engagement' | 'checklist' | 'invoice';

const generateInvoiceNumber = () => {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `INV-${yy}${mm}-${rand}`;
};

const generateDocNumber = (prefix: string) => {
  const yr = new Date().getFullYear();
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${yr}-${rand}`;
};

const STATUS_CONFIG: Record<string, { label_ar: string; label_en: string; cls: string }> = {
  unpaid: { label_ar: 'غير مدفوعة', label_en: 'Unpaid', cls: 'bg-amber-100 text-amber-700' },
  paid: { label_ar: 'مدفوعة', label_en: 'Paid', cls: 'bg-green-100 text-green-700' },
  overdue: { label_ar: 'متأخرة', label_en: 'Overdue', cls: 'bg-red-100 text-red-700' },
  draft: { label_ar: 'مسودة', label_en: 'Draft', cls: 'bg-gray-100 text-gray-700' },
  sent: { label_ar: 'مرسل للعميل', label_en: 'Sent', cls: 'bg-blue-100 text-blue-700' },
  pending: { label_ar: 'قيد المراجعة', label_en: 'Pending', cls: 'bg-amber-100 text-amber-700' },
  approved: { label_ar: 'معتمد', label_en: 'Approved', cls: 'bg-emerald-100 text-emerald-700' },
  accepted: { label_ar: 'معتمد', label_en: 'Accepted', cls: 'bg-emerald-100 text-emerald-700' },
};

const StatusBadge = ({ status, isAr }: { status: string; isAr: boolean }) => {
  const c = STATUS_CONFIG[(status || '').toLowerCase()] || STATUS_CONFIG.draft;
  return (
    <span className={`px-2.5 py-0.5 text-[10px] font-bold rounded-full ${c.cls}`}>
      {isAr ? c.label_ar : c.label_en}
    </span>
  );
};

const FormField = ({
  label,
  icon,
  children,
}: {
  label: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) => (
  <div>
    <label className="flex items-center gap-1.5 text-xs font-bold text-gray-700 mb-1.5 uppercase tracking-wide">
      {icon && <span className="text-gray-400">{icon}</span>}
      {label}
    </label>
    {children}
  </div>
);

const inputCls =
  'w-full p-2.5 border border-gray-200 rounded-xl text-sm outline-none ' +
  'focus:border-red-700 focus:ring-2 focus:ring-red-700/10 transition-colors bg-white';

const InvoiceCreator = () => {
  const { t, i18n } = useTranslation();
  const { user, role, departmentId } = useAuth();
  const isAr = i18n.language === 'ar';

  const effectiveDeptId = useMemo(() => {
    return normalizeDepartmentId(departmentId || user?.user_metadata?.department_id || 'bookkeeping');
  }, [departmentId, user?.user_metadata?.department_id]);

  const deptConfig = useMemo(() => getDepartmentById(effectiveDeptId), [effectiveDeptId]);
  const deptServices = useMemo(() => deptConfig?.services || [], [deptConfig]);

  const [activeTab, setActiveTab] = useState<HubTab>('quotation');

  // Shared client state
  const [clients, setClients] = useState<Client[]>([]);
  const [loadingClients, setLoadingClients] = useState(true);

  // Saved lists
  const [recentInvoices, setRecentInvoices] = useState<RecentInvoice[]>([]);
  const [recentQuotes, setRecentQuotes] = useState<RecentQuote[]>([]);
  const [loadingRecent, setLoadingRecent] = useState(true);

  // Feedback message
  const [formMsg, setFormMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // ── TAB 1: Quotation Builder State ────────────────────────────────────────
  const initialBlueprint = useMemo(
    () => getDepartmentDocBlueprint(effectiveDeptId, deptServices[0]),
    [effectiveDeptId, deptServices]
  );

  const [quoteNumber, setQuoteNumber] = useState(() => generateDocNumber(initialBlueprint.quotePrefix));
  const [quoteClientId, setQuoteClientId] = useState('');
  const [quoteClientName, setQuoteClientName] = useState('');
  const [quoteClientCr, setQuoteClientCr] = useState('');
  const [quoteService, setQuoteService] = useState(deptServices[0] || '');
  const [quoteShowQty, setQuoteShowQty] = useState(false);
  const [quoteIncludeVat, setQuoteIncludeVat] = useState(true);
  const [quoteValidUntil, setQuoteValidUntil] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return getLocalTodayDate(d);
  });
  const [quoteLineItems, setQuoteLineItems] = useState<QuoteLineItem[]>([
    { id: 'li-1', description: deptServices[0] || 'Professional Service', qty: 1, rate: 0 },
  ]);
  const [quoteScope, setQuoteScope] = useState(() => initialBlueprint.scopeP1);
  const [quoteTerms, setQuoteTerms] = useState(() =>
    isAr ? initialBlueprint.quoteTermsAr : initialBlueprint.quoteTermsEn
  );
  const [savingQuote, setSavingQuote] = useState(false);

  // ── TAB 2: Engagement Letter / Proposal State ─────────────────────────────
  const [engClientId, setEngClientId] = useState('');
  const [engClientName, setEngClientName] = useState('');
  const [engClientCr, setEngClientCr] = useState('');
  const [engService, setEngService] = useState(deptServices[0] || '');
  const [engPeriod, setEngPeriod] = useState(() => `FY ${new Date().getFullYear()}`);
  const [engFeeOMR, setEngFeeOMR] = useState<number>(0);
  const [engagementModalOpen, setEngagementModalOpen] = useState(false);
  const [bookkeepingProposalOpen, setBookkeepingProposalOpen] = useState(false);

  // ── TAB 3: Document Checklist State ───────────────────────────────────────
  const [chkClientId, setChkClientId] = useState('');
  const [chkService, setChkService] = useState(deptServices[0] || '');
  const [chkItems, setChkItems] = useState<Array<{ titleEn: string; titleAr: string; selected: boolean }>>(() =>
    initialBlueprint.requiredDocs.map(d => ({ titleEn: d.en, titleAr: d.ar, selected: true }))
  );
  const [customDocTitle, setCustomDocTitle] = useState('');
  const [copiedChecklist, setCopiedChecklist] = useState(false);
  const [savingChecklist, setSavingChecklist] = useState(false);

  // ── TAB 4: Legacy Invoice Form State ──────────────────────────────────────
  const [isSubmittingInv, setIsSubmittingInv] = useState(false);
  const [showInvPreview, setShowInvPreview] = useState(false);
  const [formData, setFormData] = useState({
    client_id: '',
    invoice_number: generateInvoiceNumber(),
    amount: '',
    status: 'unpaid',
    due_date: '',
  });

  // Sync defaults when department / language finishes resolving
  useEffect(() => {
    const firstSvc = deptServices[0] || '';
    const bp = getDepartmentDocBlueprint(effectiveDeptId, firstSvc);
    setQuoteNumber(generateDocNumber(bp.quotePrefix));
    setQuoteService(firstSvc);
    setQuoteLineItems([{ id: 'li-1', description: firstSvc || 'Professional Service', qty: 1, rate: 0 }]);
    setQuoteScope(bp.scopeP1);
    setQuoteTerms(isAr ? bp.quoteTermsAr : bp.quoteTermsEn);
    setEngService(firstSvc);
    setChkService(firstSvc);
    setChkItems(bp.requiredDocs.map(d => ({ titleEn: d.en, titleAr: d.ar, selected: true })));
  }, [effectiveDeptId, deptServices, isAr]);

  // ── Data Fetching ─────────────────────────────────────────────────────────
  const fetchClients = useCallback(async () => {
    setLoadingClients(true);
    try {
      const [clientsRes, servicesRes] = await Promise.all([
        supabase
          .from('clients')
          .select('id, company_name, cr_number, email, phone, assigned_employee_id')
          .eq('is_archived', false)
          .order('company_name'),
        supabase.from('services').select('client_id, title, employee_id, department_id'),
      ]);
      const allClients = (clientsRes.data as Client[]) || [];
      if (role === 'manager') {
        setClients(allClients);
      } else {
        const clientDsrSet = getDepartmentClientIdsFromDSR(user?.id, effectiveDeptId);
        const svcList = (servicesRes.data as any[]) || [];
        const clientServicesMap = new Map<
          string,
          Array<{ title: string; employee_id?: string | null; department_id?: string | null }>
        >();
        for (const s of svcList) {
          if (!s.client_id) continue;
          if (!clientServicesMap.has(s.client_id)) clientServicesMap.set(s.client_id, []);
          clientServicesMap.get(s.client_id)!.push(s);
        }
        const scoped = allClients.filter(c =>
          isClientRelevantToDepartment(c as any, user?.id, effectiveDeptId, clientServicesMap, clientDsrSet)
        );
        setClients(scoped.length > 0 ? scoped : allClients.slice(0, 20));
      }
    } catch {
      setClients([]);
    }
    setLoadingClients(false);
  }, [role, user?.id, effectiveDeptId]);

  const fetchRecentDocs = useCallback(async () => {
    setLoadingRecent(true);
    try {
      let invQuery = supabase
        .from('invoices')
        .select('id, invoice_number, amount, status, due_date, created_at, clients(company_name)')
        .order('created_at', { ascending: false })
        .limit(5);
      if (user?.id) invQuery = invQuery.eq('created_by', user.id);

      let quoteQuery = supabase
        .from('quotations')
        .select('id, quote_number, client_name, department_id, service_details, services, subtotal, vat_amount, total_amount, status, valid_until, terms_conditions, created_at')
        .order('created_at', { ascending: false })
        .limit(8);

      if (role !== 'manager') {
        if (user?.id) {
          quoteQuery = quoteQuery.or(`created_by.eq.${user.id},department_id.eq.${effectiveDeptId}`);
        } else {
          quoteQuery = quoteQuery.eq('department_id', effectiveDeptId);
        }
      }

      const [invRes, quoteRes] = await Promise.all([invQuery, quoteQuery]);

      if (!invRes.error && invRes.data) {
        const formattedInv = (invRes.data as any[]).map(inv => ({
          ...inv,
          clients: Array.isArray(inv.clients) ? inv.clients[0] : inv.clients,
        }));
        setRecentInvoices(formattedInv as RecentInvoice[]);
      }

      if (!quoteRes.error && quoteRes.data) {
        setRecentQuotes(quoteRes.data as RecentQuote[]);
      }
    } catch (err) {
      console.warn('Error loading staff recent docs:', err);
    }
    setLoadingRecent(false);
  }, [user?.id, role, effectiveDeptId]);

  useEffect(() => {
    fetchClients();
    fetchRecentDocs();
  }, [fetchClients, fetchRecentDocs]);

  // ── Tab 1 Handlers (Quotation) ────────────────────────────────────────────
  const handleQuoteServiceChange = (svc: string) => {
    setQuoteService(svc);
    const bp = getDepartmentDocBlueprint(effectiveDeptId, svc);
    setQuoteScope(bp.scopeP1);
    setQuoteTerms(isAr ? bp.quoteTermsAr : bp.quoteTermsEn);
    setQuoteLineItems(prev => {
      if (prev.length === 1) {
        return [{ ...prev[0], description: svc || prev[0].description }];
      }
      return prev;
    });
  };

  const handleQuoteClientSelect = (cid: string) => {
    setQuoteClientId(cid);
    const matched = clients.find(c => c.id === cid);
    if (matched) {
      setQuoteClientName(matched.company_name);
      setQuoteClientCr(matched.cr_number || '');
    }
  };

  const quoteSubtotal = useMemo(
    () => quoteLineItems.reduce((sum, item) => sum + Number(item.qty || 1) * Number(item.rate || 0), 0),
    [quoteLineItems]
  );
  const quoteVat = useMemo(
    () => (quoteIncludeVat ? Number((quoteSubtotal * 0.05).toFixed(3)) : 0),
    [quoteSubtotal, quoteIncludeVat]
  );
  const quoteTotal = useMemo(() => Number((quoteSubtotal + quoteVat).toFixed(3)), [quoteSubtotal, quoteVat]);

  const handleSaveQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetName = quoteClientName.trim();
    if (!targetName) {
      setFormMsg({ type: 'err', text: isAr ? 'يرجى اختيار أو كتابة اسم العميل' : 'Please select or enter a client name' });
      return;
    }
    setSavingQuote(true);
    setFormMsg(null);
    try {
      const bp = getDepartmentDocBlueprint(effectiveDeptId, quoteService);
      const { error } = await supabase.from('quotations').insert([
        {
          quote_number: quoteNumber,
          client_id: quoteClientId || null,
          client_name: targetName,
          notes: `${bp.badgeEn} — ${targetName}${quoteClientCr ? ` (CR: ${quoteClientCr})` : ''}`,
          client_type: 'B2B',
          department_id: effectiveDeptId,
          services: quoteLineItems.map(i => i.description).filter(Boolean),
          service_details: quoteScope,
          subtotal: quoteSubtotal,
          vat_rate: quoteIncludeVat ? 5 : 0,
          vat_amount: quoteVat,
          total_amount: quoteTotal,
          status: 'sent',
          valid_until: quoteValidUntil || null,
          terms_conditions: quoteTerms,
          created_by: user?.id || null,
        },
      ]);
      if (error) throw error;

      setFormMsg({
        type: 'ok',
        text: isAr
          ? `تم حفظ عرض السعر ${quoteNumber} وإرساله للمتابعة!`
          : `Quotation ${quoteNumber} saved and synced with CRM & Management!`,
      });
      setQuoteNumber(generateDocNumber(bp.quotePrefix));
      fetchRecentDocs();
      setTimeout(() => setFormMsg(null), 5000);
    } catch (err: any) {
      setFormMsg({ type: 'err', text: err?.message || 'Failed to save quotation' });
    } finally {
      setSavingQuote(false);
    }
  };

  // ── Tab 2 Handlers (Engagement Letter) ────────────────────────────────────
  const handleEngClientSelect = (cid: string) => {
    setEngClientId(cid);
    const matched = clients.find(c => c.id === cid);
    if (matched) {
      setEngClientName(matched.company_name);
      setEngClientCr(matched.cr_number || '');
    }
  };

  // ── Tab 3 Handlers (Document Checklist) ───────────────────────────────────
  const handleChecklistServiceChange = (svc: string) => {
    setChkService(svc);
    const bp = getDepartmentDocBlueprint(effectiveDeptId, svc);
    setChkItems(bp.requiredDocs.map(d => ({ titleEn: d.en, titleAr: d.ar, selected: true })));
  };

  const handleCopyChecklist = () => {
    const selected = chkItems.filter(i => i.selected);
    const clientObj = clients.find(c => c.id === chkClientId);
    const header = isAr
      ? `المستندات المطلوبة لخدمة (${chkService})${clientObj ? ` - ${clientObj.company_name}` : ''}:`
      : `Required Documents for ${chkService}${clientObj ? ` — ${clientObj.company_name}` : ''}:`;
    const body = selected.map((i, idx) => `${idx + 1}. ${isAr ? i.titleAr : i.titleEn}`).join('\n');
    navigator.clipboard?.writeText(`${header}\n\n${body}`);
    setCopiedChecklist(true);
    setTimeout(() => setCopiedChecklist(false), 2500);
  };

  const handleSaveChecklistToClient = async () => {
    if (!chkClientId) {
      setFormMsg({ type: 'err', text: isAr ? 'يرجى اختيار العميل لحفظ القائمة' : 'Please select a client to save checklist items' });
      return;
    }
    const selected = chkItems.filter(i => i.selected);
    if (selected.length === 0) return;

    setSavingChecklist(true);
    setFormMsg(null);
    try {
      for (const item of selected) {
        await addCustomChecklistItem(
          chkClientId,
          effectiveDeptId,
          item.titleEn,
          item.titleAr,
          chkService || 'Service Requirements',
          `Added from Staff Docs Hub (${chkService})`
        );
      }
      setFormMsg({
        type: 'ok',
        text: isAr
          ? `تمت إضافة ${selected.length} مستنداً إلى قائمة متطلبات العميل بنجاح!`
          : `Saved ${selected.length} required documents to client checklist!`,
      });
      setTimeout(() => setFormMsg(null), 4000);
    } catch (err: any) {
      setFormMsg({ type: 'err', text: err?.message || 'Failed to save checklist' });
    } finally {
      setSavingChecklist(false);
    }
  };

  // ── Tab 4 Handler (Invoice Create) ────────────────────────────────────────
  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.client_id) {
      setFormMsg({ type: 'err', text: isAr ? 'يرجى اختيار العميل' : 'Please select a client' });
      return;
    }
    setIsSubmittingInv(true);
    setFormMsg(null);
    try {
      const { error } = await supabase.from('invoices').insert([
        {
          invoice_number: formData.invoice_number,
          client_id: formData.client_id,
          amount: parseFloat(formData.amount || '0'),
          status: formData.status,
          due_date: formData.due_date,
        },
      ]);
      if (error) throw error;

      setFormMsg({ type: 'ok', text: t('employee.invoiceCreatedSuccess') });
      setFormData({
        client_id: '',
        invoice_number: generateInvoiceNumber(),
        amount: '',
        status: 'unpaid',
        due_date: '',
      });
      setShowInvPreview(false);
      fetchRecentDocs();
      setTimeout(() => setFormMsg(null), 4000);
    } catch (err: any) {
      setFormMsg({ type: 'err', text: err.message || 'Error creating invoice' });
    } finally {
      setIsSubmittingInv(false);
    }
  };

  const selectedInvoiceClient = clients.find(c => c.id === formData.client_id);
  const currentEngBlueprint = getDepartmentDocBlueprint(effectiveDeptId, engService);

  return (
    <div className="space-y-6 pb-10 max-w-[1500px] mx-auto" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Page Header */}
      <div className="bg-white border border-gray-200 border-s-4 border-s-red-800 rounded-2xl p-6 shadow-xs flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-md bg-gray-100 border border-gray-200 text-[11px] font-bold text-gray-700 mb-2">
            <Briefcase size={13} className="text-red-800" />
            <span>{isAr ? deptConfig?.name_ar || deptConfig?.name : deptConfig?.name || 'Department Hub'}</span>
          </div>
          <h2 className="text-2xl font-black text-gray-900 tracking-tight">
            {isAr ? 'مركز مستندات العملاء وعروض الأسعار' : 'Client Documents, Quotes & Engagement Hub'}
          </h2>
          <p className="text-xs sm:text-sm text-gray-500 mt-1">
            {isAr
              ? 'إصدار عروض الأسعار، خطابات الارتباط، قوائم المستندات المطلوبة، وطلبات الفواتير حسب خدمات قسمك.'
              : 'Generate service-tailored quotations, engagement letters, document checklists, and invoice requests for your department.'}
          </p>
        </div>

        {/* Classic Navigation Tabs */}
        <div className="flex flex-wrap gap-1.5 bg-gray-100 p-1 rounded-xl border border-gray-200">
          {[
            { id: 'quotation' as HubTab, labelEn: 'Quotation', labelAr: 'عرض أسعار', icon: FileText },
            { id: 'engagement' as HubTab, labelEn: 'Engagement Letter', labelAr: 'خطاب ارتباط', icon: FileSignature },
            { id: 'checklist' as HubTab, labelEn: 'Doc Checklist', labelAr: 'قائمة مستندات', icon: ClipboardCheck },
            { id: 'invoice' as HubTab, labelEn: 'Invoice Request', labelAr: 'طلب فاتورة', icon: FilePlus },
          ].map(tab => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setFormMsg(null);
                }}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  active ? 'bg-white text-red-800 shadow-xs border border-gray-200' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                <Icon size={14} />
                <span>{isAr ? tab.labelAr : tab.labelEn}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Shared Status Alert */}
      {formMsg && (
        <div
          className={`p-4 text-sm rounded-xl flex items-center gap-3 border shadow-xs ${
            formMsg.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-red-50 text-red-700 border-red-200'
          }`}
        >
          {formMsg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
          <span className="font-bold">{formMsg.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* ── LEFT WORKSPACE (7 COLS) ─────────────────────────────────────── */}
        <div className="lg:col-span-7">
          {/* TAB 1: QUOTATION BUILDER */}
          {activeTab === 'quotation' && (
            <div className="bg-white rounded-2xl shadow-xs border border-gray-200 overflow-hidden">
              <div className="px-6 py-4 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-base text-gray-900">
                    {isAr ? 'إنشاء عرض أسعار مخصص للخدمة' : 'Service-Based Quotation Builder'}
                  </h3>
                  <p className="text-xs text-gray-500 font-mono mt-0.5">{quoteNumber}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setQuoteNumber(generateDocNumber(getDepartmentDocBlueprint(effectiveDeptId, quoteService).quotePrefix))}
                  className="p-2 text-gray-500 hover:text-red-800 hover:bg-white rounded-lg border border-transparent hover:border-gray-200 transition cursor-pointer"
                  title={isAr ? 'توليد رقم جديد' : 'Regenerate number'}
                >
                  <RefreshCw size={15} />
                </button>
              </div>

              <form onSubmit={handleSaveQuotation} className="p-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField label={isAr ? 'اختيار عميل مسجل' : 'Select Existing Client'} icon={<Building2 size={14} />}>
                    <select
                      value={quoteClientId}
                      onChange={e => handleQuoteClientSelect(e.target.value)}
                      className={inputCls}
                    >
                      <option value="">{loadingClients ? (isAr ? 'جاري التحميل...' : 'Loading...') : isAr ? '-- أو أدخل عميل جديد أدناه --' : '-- Or type new client below --'}</option>
                      {clients.map(c => (
                        <option key={c.id} value={c.id}>{c.company_name}</option>
                      ))}
                    </select>
                  </FormField>

                  <FormField label={isAr ? 'الخدمة الرئيسية في القسم' : 'Department Service'}>
                    <select
                      value={quoteService}
                      onChange={e => handleQuoteServiceChange(e.target.value)}
                      className={inputCls}
                    >
                      {deptServices.map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </FormField>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <FormField label={isAr ? 'اسم الشركة / العميل *' : 'Company / Client Name *'}>
                      <input
                        type="text"
                        required
                        value={quoteClientName}
                        onChange={e => setQuoteClientName(e.target.value)}
                        placeholder={isAr ? 'اسم الشركة...' : 'Enter client or company name...'}
                        className={inputCls}
                      />
                    </FormField>
                  </div>
                  <FormField label={isAr ? 'السجل التجاري (CR)' : 'CR Number'}>
                    <input
                      type="text"
                      maxLength={7}
                      value={quoteClientCr}
                      onChange={e => setQuoteClientCr(e.target.value.replace(/\D/g, ''))}
                      placeholder="1234567"
                      className={`${inputCls} font-mono`}
                    />
                  </FormField>
                </div>

                {/* Line Items */}
                <div className="border border-gray-200 rounded-xl p-4 bg-gray-50/60 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase text-gray-700 tracking-wide">
                      {isAr ? 'بنود الأتعاب والخدمات' : 'Service Fee Items (Custom Pricing)'}
                    </span>
                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={quoteShowQty}
                          onChange={e => setQuoteShowQty(e.target.checked)}
                          className="accent-red-800 rounded"
                        />
                        <span>{isAr ? 'إظهار الكمية' : 'Show Qty'}</span>
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setQuoteLineItems(prev => [
                            ...prev,
                            { id: `li-${Date.now()}`, description: quoteService || 'Service Item', qty: 1, rate: 0 },
                          ])
                        }
                        className="px-2.5 py-1 bg-white border border-gray-300 hover:border-red-700 text-red-800 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Plus size={13} /> {isAr ? 'إضافة بند' : 'Add Line'}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {quoteLineItems.map(item => (
                      <div key={item.id} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={item.description}
                          onChange={e =>
                            setQuoteLineItems(prev =>
                              prev.map(i => (i.id === item.id ? { ...i, description: e.target.value } : i))
                            )
                          }
                          placeholder={isAr ? 'وصف الخدمة...' : 'Service line description...'}
                          className="flex-1 p-2 bg-white border border-gray-200 rounded-lg text-xs outline-none focus:border-red-700"
                        />
                        {quoteShowQty && (
                          <NumericInput
                            min="1"
                            emptyValue={1}
                            placeholder="1"
                            value={item.qty}
                            onValueChange={val =>
                              setQuoteLineItems(prev => prev.map(i => (i.id === item.id ? { ...i, qty: val } : i)))
                            }
                            className="w-16 p-2 bg-white border border-gray-200 rounded-lg text-xs text-center outline-none focus:border-red-700"
                          />
                        )}
                        <div className="flex items-center gap-1">
                          <NumericInput
                            step="0.001"
                            min="0"
                            placeholder="0.000"
                            value={item.rate}
                            onValueChange={val =>
                              setQuoteLineItems(prev => prev.map(i => (i.id === item.id ? { ...i, rate: val } : i)))
                            }
                            className="w-28 p-2 bg-white border border-gray-200 rounded-lg text-xs font-bold text-end outline-none focus:border-red-700"
                          />
                          <span className="text-[11px] font-bold text-gray-500">OMR</span>
                        </div>
                        {quoteLineItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setQuoteLineItems(prev => prev.filter(i => i.id !== item.id))}
                            className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* VAT & Totals Bar */}
                  <div className="pt-3 border-t border-gray-200 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={quoteIncludeVat}
                          onChange={e => setQuoteIncludeVat(e.target.checked)}
                          className="accent-red-800 rounded w-4 h-4"
                        />
                        <span>{isAr ? 'إضافة ضريبة القيمة المضافة 5%' : 'Add 5% Oman VAT'}</span>
                      </label>
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="text-gray-500">{isAr ? 'ساري حتى:' : 'Valid Until:'}</span>
                        <input
                          type="date"
                          value={quoteValidUntil}
                          onChange={e => setQuoteValidUntil(e.target.value)}
                          className="p-1 bg-white border border-gray-200 rounded-lg text-xs outline-none focus:border-red-700"
                        />
                      </div>
                    </div>
                    <div className="text-end text-xs">
                      <span className="text-gray-500">{isAr ? 'الإجمالي:' : 'Total:'} </span>
                      <span className="text-base font-black text-red-800">OMR {quoteTotal.toFixed(3)}</span>
                    </div>
                  </div>
                </div>

                {/* Scope & Terms */}
                <FormField label={isAr ? 'نطاق العمل والمخرجات' : 'Scope of Work & Deliverables'}>
                  <textarea
                    rows={3}
                    value={quoteScope}
                    onChange={e => setQuoteScope(e.target.value)}
                    className={`${inputCls} text-xs resize-none`}
                  />
                </FormField>

                <FormField label={isAr ? 'الشروط والأحكام' : 'Payment & Validity Terms'}>
                  <textarea
                    rows={3}
                    value={quoteTerms}
                    onChange={e => setQuoteTerms(e.target.value)}
                    className={`${inputCls} text-xs resize-none`}
                  />
                </FormField>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <PrintButton
                    variant="secondary"
                    label={isAr ? 'معاينة وطباعة PDF' : 'Print Quotation PDF'}
                    data={{
                      type: 'quotation',
                      number: quoteNumber,
                      date: getLocalTodayDate(),
                      validUntil: quoteValidUntil,
                      notes: quoteScope,
                      terms: quoteTerms,
                      client: {
                        name: quoteClientName || 'Valued Client',
                        cr: quoteClientCr || '—',
                        vat: '—',
                        address: 'Sultanate of Oman',
                      },
                      items: quoteLineItems.map(i => ({
                        description: i.description,
                        qty: i.qty,
                        price: i.rate,
                        total: Number((i.qty * i.rate).toFixed(3)),
                      })),
                      totalAmount: quoteSubtotal,
                      vatAmount: quoteVat,
                      grandTotal: quoteTotal,
                      preparedBy: user?.email || 'Maisarah Staff',
                    }}
                  />

                  <button
                    type="submit"
                    disabled={savingQuote}
                    className="px-6 py-3 bg-red-800 hover:bg-red-900 disabled:opacity-60 text-white rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-2 shadow-sm cursor-pointer"
                  >
                    <CheckCircle2 size={16} />
                    <span>{savingQuote ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ وإرسال العرض' : 'Save & Record Quotation'}</span>
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* TAB 2: ENGAGEMENT LETTERS & PROPOSALS */}
          {activeTab === 'engagement' && (
            <div className="bg-white rounded-2xl shadow-xs border border-gray-200 overflow-hidden">
              <div className="px-6 py-4 bg-gray-50 border-b border-gray-200">
                <h3 className="font-bold text-base text-gray-900">
                  {isAr ? 'خطابات الارتباط والعروض الفنية للقسم' : 'Department Engagement Letters & Proposals'}
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  {isAr
                    ? 'يتم تكييف بنود الخطاب ونطاق العمل والمسؤوليات تلقائياً بناءً على الخدمة والقسم المختار.'
                    : 'Automatically adapts legal scope, deliverables, and responsibilities based on your department and service.'}
                </p>
              </div>

              <div className="p-6 space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField label={isAr ? 'اختر العميل' : 'Select Client'} icon={<Building2 size={14} />}>
                    <select
                      value={engClientId}
                      onChange={e => handleEngClientSelect(e.target.value)}
                      className={inputCls}
                    >
                      <option value="">{isAr ? '-- اختر العميل أو اكتب أدناه --' : '-- Select client or type below --'}</option>
                      {clients.map(c => (
                        <option key={c.id} value={c.id}>{c.company_name}</option>
                      ))}
                    </select>
                  </FormField>

                  <FormField label={isAr ? 'الخدمة المطلوبة' : 'Department Service'}>
                    <select
                      value={engService}
                      onChange={e => setEngService(e.target.value)}
                      className={inputCls}
                    >
                      {deptServices.map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </FormField>

                  <FormField label={isAr ? 'اسم الشركة (على الترويسة)' : 'Client / Company Name'}>
                    <input
                      type="text"
                      value={engClientName}
                      onChange={e => setEngClientName(e.target.value)}
                      placeholder={isAr ? 'اسم الشركة...' : 'Company LLC...'}
                      className={inputCls}
                    />
                  </FormField>

                  <FormField label={isAr ? 'رقم السجل التجاري (CR)' : 'CR Number'}>
                    <input
                      type="text"
                      maxLength={7}
                      value={engClientCr}
                      onChange={e => setEngClientCr(e.target.value.replace(/\D/g, ''))}
                      placeholder="1475532"
                      className={`${inputCls} font-mono`}
                    />
                  </FormField>

                  <FormField label={isAr ? 'الفترة / السنة المالية' : 'Period / Fiscal Year'}>
                    <input
                      type="text"
                      value={engPeriod}
                      onChange={e => setEngPeriod(e.target.value)}
                      placeholder="FY 2026 / Q1-Q4"
                      className={inputCls}
                    />
                  </FormField>

                  <FormField label={isAr ? 'الأتعاب المتفق عليها (ر.ع)' : 'Agreed Professional Fee (OMR)'}>
                    <NumericInput
                      min="0"
                      step="0.001"
                      placeholder="0.000"
                      value={engFeeOMR}
                      onValueChange={val => setEngFeeOMR(val)}
                      className={`${inputCls} font-bold`}
                    />
                  </FormField>
                </div>

                {/* Live Blueprint Summary Box */}
                <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-red-800">
                      {currentEngBlueprint.docTitle}
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-white border border-gray-200 text-gray-600">
                      {currentEngBlueprint.badgeEn}
                    </span>
                  </div>
                  <p className="text-xs text-gray-600 leading-relaxed">{currentEngBlueprint.scopeP1}</p>
                  <div className="pt-1 flex flex-wrap gap-1.5">
                    {currentEngBlueprint.deliverables.map((d, idx) => (
                      <span
                        key={idx}
                        className="text-[11px] bg-white border border-gray-200 rounded-md px-2 py-0.5 text-gray-700"
                      >
                        • {d}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setEngagementModalOpen(true)}
                    className="flex-1 min-w-[220px] py-3 px-4 bg-red-800 hover:bg-red-900 text-white rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                  >
                    <FileSignature size={16} />
                    <span>{isAr ? 'فتح استوديو خطاب الارتباط' : 'Open Engagement Letter Studio'}</span>
                  </button>

                  {(effectiveDeptId === 'bookkeeping' || effectiveDeptId === 'consultancy') && (
                    <button
                      type="button"
                      onClick={() => setBookkeepingProposalOpen(true)}
                      className="py-3 px-4 bg-white border border-red-800/30 text-red-800 hover:bg-red-50 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <FileText size={16} />
                      <span>{isAr ? 'عرض باقة مسك الدفاتر PDF' : 'Bookkeeping Retainer Proposal'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: REQUIRED DOCUMENT CHECKLIST */}
          {activeTab === 'checklist' && (
            <div className="bg-white rounded-2xl shadow-xs border border-gray-200 overflow-hidden">
              <div className="px-6 py-4 bg-gray-50 border-b border-gray-200">
                <h3 className="font-bold text-base text-gray-900">
                  {isAr ? 'قائمة المستندات المطلوبة من العميل' : 'Service Document Request Checklist'}
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  {isAr
                    ? 'اختر الخدمة ليتم تجهيز قائمة المستندات المطلوبة لنسخها أو إرفاقها بملف العميل.'
                    : 'Auto-generates required client documents for the selected service to copy or save to the client portal.'}
                </p>
              </div>

              <div className="p-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField label={isAr ? 'العميل (لحفظ القائمة في ملفه)' : 'Client (Optional for Saving)'}>
                    <select
                      value={chkClientId}
                      onChange={e => setChkClientId(e.target.value)}
                      className={inputCls}
                    >
                      <option value="">{isAr ? '-- اختر العميل --' : '-- Select Client --'}</option>
                      {clients.map(c => (
                        <option key={c.id} value={c.id}>{c.company_name}</option>
                      ))}
                    </select>
                  </FormField>

                  <FormField label={isAr ? 'نوع الخدمة' : 'Service'}>
                    <select
                      value={chkService}
                      onChange={e => handleChecklistServiceChange(e.target.value)}
                      className={inputCls}
                    >
                      {deptServices.map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </FormField>
                </div>

                <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
                  {chkItems.map((item, idx) => (
                    <label
                      key={idx}
                      className="flex items-center gap-3 p-3 bg-white hover:bg-gray-50 cursor-pointer text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={item.selected}
                        onChange={() =>
                          setChkItems(prev =>
                            prev.map((x, i) => (i === idx ? { ...x, selected: !x.selected } : x))
                          )
                        }
                        className="accent-red-800 rounded w-4 h-4 shrink-0"
                      />
                      <span className="font-medium text-gray-800 flex-1">
                        {isAr ? item.titleAr : item.titleEn}
                      </span>
                    </label>
                  ))}
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customDocTitle}
                    onChange={e => setCustomDocTitle(e.target.value)}
                    placeholder={isAr ? 'إضافة مستند مخصص آخر...' : 'Add another custom document requirement...'}
                    className={`${inputCls} flex-1 text-xs`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!customDocTitle.trim()) return;
                      setChkItems(prev => [
                        ...prev,
                        { titleEn: customDocTitle.trim(), titleAr: customDocTitle.trim(), selected: true },
                      ]);
                      setCustomDocTitle('');
                    }}
                    className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    + {isAr ? 'إضافة' : 'Add'}
                  </button>
                </div>

                <div className="flex flex-wrap justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={handleCopyChecklist}
                    className="px-4 py-2.5 bg-white border border-gray-300 hover:border-gray-400 text-gray-800 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer"
                  >
                    {copiedChecklist ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                    <span>{copiedChecklist ? (isAr ? 'تم النسخ!' : 'Copied!') : isAr ? 'نسخ للإرسال للعميل' : 'Copy for Client'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveChecklistToClient}
                    disabled={savingChecklist || !chkClientId}
                    className="px-5 py-2.5 bg-red-800 hover:bg-red-900 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer"
                  >
                    <ClipboardCheck size={15} />
                    <span>{savingChecklist ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ في ملف العميل' : 'Save to Client Checklist'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: INVOICE REQUEST (Preserved cleanly) */}
          {activeTab === 'invoice' && (
            <div className="bg-white rounded-2xl shadow-xs border border-gray-200 overflow-hidden">
              <div className="px-6 py-4 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <FilePlus size={20} className="text-red-800" />
                  <div>
                    <h3 className="font-bold text-base text-gray-900">{t('employee.createNewInvoice')}</h3>
                    <p className="text-gray-500 text-xs font-mono">{formData.invoice_number}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setFormData(p => ({ ...p, invoice_number: generateInvoiceNumber() }))}
                  title={isAr ? 'توليد رقم جديد' : 'Regenerate number'}
                  className="p-2 text-gray-500 hover:text-red-800 rounded-lg border border-transparent hover:border-gray-200 transition cursor-pointer"
                >
                  <RefreshCw size={15} />
                </button>
              </div>

              <form onSubmit={handleCreateInvoice} className="p-6 space-y-4">
                <FormField label={`${t('employee.selectClient')} *`} icon={<Building2 size={14} />}>
                  <div className="relative">
                    <select
                      required
                      value={formData.client_id}
                      onChange={e => setFormData(p => ({ ...p, client_id: e.target.value }))}
                      className={`${inputCls} appearance-none pe-9`}
                    >
                      <option value="" disabled>
                        {loadingClients ? t('employee.loading') : t('employee.chooseClient')}
                      </option>
                      {clients.map(c => (
                        <option key={c.id} value={c.id}>{c.company_name}</option>
                      ))}
                    </select>
                    <ChevronDown size={15} className="absolute end-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                  </div>
                </FormField>

                <FormField label={t('employee.invoiceNumber')} icon={<Hash size={14} />}>
                  <input
                    required
                    type="text"
                    value={formData.invoice_number}
                    onChange={e => setFormData(p => ({ ...p, invoice_number: e.target.value }))}
                    className={inputCls}
                  />
                </FormField>

                <div className="grid grid-cols-2 gap-4">
                  <FormField label={`${t('employee.amount')} (OMR)`} icon={<DollarSign size={14} />}>
                    <NumericInput
                      required
                      step="0.001"
                      min="0"
                      placeholder="0.000"
                      value={formData.amount}
                      onValueChange={val => setFormData(p => ({ ...p, amount: val > 0 ? String(val) : '' }))}
                      className={inputCls}
                    />
                  </FormField>

                  <FormField label={isAr ? 'الحالة' : 'Status'}>
                    <select
                      value={formData.status}
                      onChange={e => setFormData(p => ({ ...p, status: e.target.value }))}
                      className={inputCls}
                    >
                      <option value="unpaid">{isAr ? 'غير مدفوعة' : 'Unpaid'}</option>
                      <option value="paid">{isAr ? 'مدفوعة' : 'Paid'}</option>
                      <option value="overdue">{isAr ? 'متأخرة' : 'Overdue'}</option>
                    </select>
                  </FormField>
                </div>

                <FormField label={t('employee.dueDate')} icon={<Calendar size={14} />}>
                  <input
                    required
                    type="date"
                    value={formData.due_date}
                    onChange={e => setFormData(p => ({ ...p, due_date: e.target.value }))}
                    className={inputCls}
                  />
                </FormField>

                {formData.client_id && formData.amount && (
                  <button
                    type="button"
                    onClick={() => setShowInvPreview(!showInvPreview)}
                    className="w-full py-2.5 border border-dashed border-gray-300 rounded-xl text-xs text-gray-600 font-bold hover:border-red-700 hover:text-red-800 transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <FileText size={15} />
                    {showInvPreview ? (isAr ? 'إخفاء المعاينة' : 'Hide Preview') : isAr ? 'معاينة الفاتورة' : 'Preview Invoice'}
                  </button>
                )}

                {showInvPreview && (
                  <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 space-y-2 text-xs">
                    <div className="flex justify-between items-start">
                      <p className="font-bold text-gray-900">{selectedInvoiceClient?.company_name}</p>
                      <StatusBadge status={formData.status} isAr={isAr} />
                    </div>
                    <div className="flex justify-between text-gray-600">
                      <span>{formData.invoice_number}</span>
                      <span className="font-bold text-red-800">OMR {parseFloat(formData.amount || '0').toFixed(3)}</span>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmittingInv}
                  className="w-full bg-red-800 hover:bg-red-900 disabled:opacity-60 text-white font-bold uppercase tracking-wider py-3.5 rounded-xl transition flex items-center justify-center gap-2 text-xs shadow-sm cursor-pointer"
                >
                  {isSubmittingInv ? (
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <>
                      <FilePlus size={16} />
                      {t('employee.submitInvoice')}
                    </>
                  )}
                </button>

                <div className="flex items-center justify-center gap-1.5 text-[10px] text-gray-400 font-bold uppercase">
                  <Zap size={13} className="text-red-800" />
                  {t('employee.autoSyncNotice')}
                </div>
              </form>
            </div>
          )}
        </div>

        {/* ── RIGHT PANEL: RECENT QUOTES, ENGAGEMENTS & INVOICES (5 COLS) ───── */}
        <div className="lg:col-span-5 space-y-6">
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-white rounded-2xl p-4 shadow-xs border border-gray-200 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-50 text-red-800 flex items-center justify-center">
                <FileSignature size={18} />
              </div>
              <div>
                <div className="text-xl font-black text-gray-900">{recentQuotes.length}</div>
                <div className="text-[10px] text-gray-500 font-bold uppercase">
                  {isAr ? 'العروض والارتباطات' : 'Quotes & Letters'}
                </div>
              </div>
            </div>
            <div className="bg-white rounded-2xl p-4 shadow-xs border border-gray-200 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
                <Clock size={18} />
              </div>
              <div>
                <div className="text-xl font-black text-gray-900">{recentInvoices.length}</div>
                <div className="text-[10px] text-gray-500 font-bold uppercase">
                  {isAr ? 'طلبات الفواتير' : 'Recent Invoices'}
                </div>
              </div>
            </div>
          </div>

          {/* Saved Quotes & Engagement Letters */}
          <div className="bg-white rounded-2xl shadow-xs border border-gray-200 overflow-hidden">
            <div className="flex justify-between items-center px-5 py-4 border-b border-gray-100">
              <h3 className="font-bold text-sm text-gray-900 flex items-center gap-2">
                <FileText size={16} className="text-red-800" />
                {isAr ? 'أحدث عروض الأسعار وخطابات الارتباط' : 'Recent Quotes & Engagement Letters'}
              </h3>
              <button
                type="button"
                onClick={fetchRecentDocs}
                className="p-1.5 text-gray-400 hover:text-red-800 rounded-lg transition cursor-pointer"
              >
                <RefreshCw size={15} className={loadingRecent ? 'animate-spin' : ''} />
              </button>
            </div>

            {loadingRecent ? (
              <div className="flex justify-center p-10">
                <div className="animate-spin rounded-full h-7 w-7 border-b-2 border-red-800" />
              </div>
            ) : recentQuotes.length === 0 ? (
              <div className="text-center p-10 text-gray-400">
                <FileText size={32} className="mx-auto mb-2 opacity-30" />
                <p className="text-xs font-semibold">
                  {isAr ? 'لا توجد عروض أو خطابات ارتباط بعد' : 'No quotes or engagement letters recorded yet'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-gray-100">
                {recentQuotes.map(q => (
                  <div key={q.id} className="p-4 hover:bg-gray-50/70 transition-colors space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-xs text-gray-900 font-mono truncate">{q.quote_number || 'DOC'}</p>
                        <p className="text-xs font-semibold text-gray-700 truncate">{q.client_name}</p>
                        {q.services && q.services.length > 0 && (
                          <p className="text-[11px] text-gray-500 truncate mt-0.5">{q.services.join(', ')}</p>
                        )}
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className="font-bold text-xs text-red-800">
                          OMR {Number(q.total_amount || 0).toFixed(3)}
                        </span>
                        <StatusBadge status={q.status} isAr={isAr} />
                      </div>
                    </div>
                    <PrintButton
                      variant="secondary"
                      label={isAr ? 'طباعة العرض PDF' : 'Print PDF'}
                      data={{
                        type: 'quotation',
                        number: q.quote_number || 'DOC',
                        date: new Date(q.created_at).toLocaleDateString(),
                        validUntil: q.valid_until || '-',
                        notes: q.service_details || '',
                        terms: q.terms_conditions || '',
                        client: {
                          name: q.client_name || 'Valued Client',
                          cr: '—',
                          vat: '—',
                          address: 'Sultanate of Oman',
                        },
                        items: (q.services && q.services.length > 0 ? q.services : ['Professional Service']).map(s => ({
                          description: s,
                          qty: 1,
                          price: Number(q.subtotal || q.total_amount || 0),
                          total: Number(q.subtotal || q.total_amount || 0),
                        })),
                        totalAmount: Number(q.subtotal || q.total_amount || 0),
                        vatAmount: Number(q.vat_amount || 0),
                        grandTotal: Number(q.total_amount || 0),
                        preparedBy: user?.email || 'Maisarah Staff',
                      }}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Invoices */}
          {recentInvoices.length > 0 && (
            <div className="bg-white rounded-2xl shadow-xs border border-gray-200 overflow-hidden">
              <div className="flex justify-between items-center px-5 py-3.5 border-b border-gray-100">
                <h3 className="font-bold text-sm text-gray-900">
                  {isAr ? 'آخر الفواتير' : 'Recent Invoices'}
                </h3>
                <a
                  href="/accountant/invoices"
                  className="text-xs font-semibold text-red-800 hover:underline flex items-center gap-1"
                >
                  {isAr ? 'لوحة المحاسب' : 'Accounts'}
                  <ArrowUpRight size={13} />
                </a>
              </div>
              <div className="divide-y divide-gray-100">
                {recentInvoices.map(inv => (
                  <div key={inv.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-bold text-xs text-gray-900">{inv.invoice_number}</p>
                      <p className="text-[11px] text-gray-500 truncate">{inv.clients?.company_name || '—'}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-bold text-xs text-gray-900">OMR {inv.amount.toFixed(3)}</span>
                      <StatusBadge status={inv.status} isAr={isAr} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── MODALS: DEPARTMENT ENGAGEMENT LETTER & BOOKKEEPING PROPOSAL ── */}
      <EngagementLetterModal
        isOpen={engagementModalOpen}
        onClose={() => setEngagementModalOpen(false)}
        clientData={{
          clientName: engClientName || 'Valued Client',
          companyName: engClientName || 'Valued Client',
          crNumber: engClientCr || undefined,
          departmentId: effectiveDeptId,
          serviceType: engService,
          totalAmount: engFeeOMR,
          yearsCovered: engPeriod,
        }}
        onSave={async (letterData) => {
          try {
            const bp = getDepartmentDocBlueprint(effectiveDeptId, engService);
            const docNum = generateDocNumber(bp.engagementPrefix);
            const fee = Number(letterData.totalFeeOMR || 0);
            const { error } = await supabase.from('quotations').insert([
              {
                quote_number: docNum,
                client_id: engClientId || null,
                client_name: letterData.clientName || engClientName || 'Valued Client',
                client_type: 'B2B',
                department_id: effectiveDeptId,
                services: [engService || bp.docSubtitle],
                service_details: `${letterData.docTitle} (${letterData.yearsCovered}) — ${letterData.sec1Intro}`,
                notes: `${letterData.docTitle} for ${letterData.clientName} (CR: ${letterData.clientCr || '—'})`,
                subtotal: fee,
                vat_rate: 0,
                vat_amount: 0,
                total_amount: fee,
                status: 'sent',
                terms_conditions: Array.isArray(letterData.paymentTerms) ? letterData.paymentTerms.join('\n') : '',
                created_by: user?.id || null,
              },
            ]);
            if (error) throw error;
            setFormMsg({
              type: 'ok',
              text: isAr ? `تم حفظ خطاب الارتباط (${docNum}) بنجاح!` : `Engagement Letter (${docNum}) saved and synced!`,
            });
            fetchRecentDocs();
            setTimeout(() => setFormMsg(null), 4000);
          } catch (err: any) {
            alert((isAr ? 'فشل الحفظ: ' : 'Failed to save Engagement Letter: ') + err.message);
          }
        }}
      />

      <BookkeepingProposalModal
        isOpen={bookkeepingProposalOpen}
        onClose={() => setBookkeepingProposalOpen(false)}
        clientData={{
          clientName: engClientName || 'Valued Client',
          companyName: engClientName || 'Valued Client',
          totalAmount: engFeeOMR || undefined,
          monthlyFee: engFeeOMR || undefined,
        }}
      />
    </div>
  );
};

export default InvoiceCreator;
