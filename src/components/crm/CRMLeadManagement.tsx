import { ServiceMultiSelect, ServiceSelect } from '../../components/common/ServicePicker';
import { departmentOfService, SERVICE_DEPARTMENT_IDS } from '../../utils/serviceCatalog';
import SalesCalls from './SalesCalls';
import { isCallNumber, lastDigits, waitingCall } from '../../utils/callList';
import React, { useState, useEffect, useCallback, useMemo, useRef, useDeferredValue } from 'react';
import { debounce } from '../../utils/debounce';
import { supabase } from '../../lib/supabaseClient';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import {
  Plus, Search, Building2, Tag, Clock, CheckCircle2, AlertCircle, TrendingUp, RefreshCw, Edit2, Trash2, DollarSign, Calendar, AlertTriangle, Sparkles, UserPlus, FileText, Send, Check, Briefcase, Award, Download
} from 'lucide-react';
import { provisionClientOrMemberAuth, type ProvisionResult } from '../../utils/clientAuthProvisioner';
import { isDirectEmployeeMode } from '../../utils/workflowConfig';
import PortalAccessCredentialModal, { type PortalAccessTarget } from './PortalAccessCredentialModal';
import EngagementLetterModal from './EngagementLetterModal';
import LeadsTable from './LeadsTable';
import LeadsBoard from './LeadsBoard';
import ConvertLeadModal, { type ConvertChoice } from './ConvertLeadModal';
import NumericInput from '../common/NumericInput';
import { loadStaff, sendWorkNotices, serviceDepartment, type StaffMember } from '../../utils/assignWork';
import { DEPARTMENTS as APP_DEPARTMENTS } from '../../config/departments';
import { readAll } from '../../utils/officeReport';
import DeliveryPayments from './DeliveryPayments';
import RepeatingWorks from './RepeatingWorks';
import { REPEATING_CYCLES } from '../../utils/workPayment';
import { ensureCompanyDocumentFolder } from '../../utils/companyFolder';
import PhoneInputWithCode from '../common/PhoneInputWithCode';
import ScopeSwitch from '../common/ScopeSwitch';
import HandedOverLeads from './HandedOverLeads';
import { LeadDuplicateList, useLeadDuplicateCheck } from './LeadDuplicates';
import ConvertedLeads from './ConvertedLeads';
import { wonValues } from '../../utils/wonValue';
import { useMyScope } from '../../utils/myScope';
import {
  type SalesStage,
  LEAD_STAGES,
  STAGE_CONFIG,
  SPEC_SOURCES,
  normalizeStage,
  parseLeadNotes,
  encodeLeadNotes,
  isFollowUpOverdue,
  type LeadMetadata
} from '../../utils/salesCrmSync';
import { copyLeadSource } from '../../utils/clientSource';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export type LeadStatus = SalesStage | 'quoted' | 'accepted' | 'rejected';
export type LeadPriority = 'low' | 'medium' | 'high' | 'urgent';
export type QuotationStatus = 'draft' | 'sent' | 'accepted' | 'rejected' | 'expired';

export interface CRMLead {
  id: string;
  contact_name: string;
  company_name?: string | null;
  phone?: string | null;
  email?: string | null;
  source: string;
  interested_service: string;
  department_id: string;
  estimated_value: number;
  status: SalesStage | string;
  priority: LeadPriority;
  assigned_to?: string | null;
  converted_client_id?: string | null;
  converted_at?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at?: string;
  assigned_profile?: { full_name: string; email: string } | null;
  portal_access_sent?: boolean;
  // Extended Sales CRM Properties
  probability: number;
  services: string[];
  owner: string;
  b2b_partner: string;
  referred_by?: LeadMetadata['referred_by'];
  handed_by?: LeadMetadata['handed_by'];
  handover_note?: string;
  handed_at?: string;
  expected_close?: string;
  next_followup?: string;
  closed_at?: string | null;
  delivery_status?: 'not_started' | 'in_progress' | 'completed';
  completed_at?: string | null;
  expected_completion?: string;
  user_notes?: string;
  activity_log?: Array<{ id: string; timestamp: string; action: string; details?: string; author?: string }>;
}

export interface QuotationRecord {
  id: string;
  quotation_number: string;
  lead_id: string;
  client_id?: string | null;
  title: string;
  service_details?: string | null;
  department_id: string;
  subtotal: number;
  vat_rate: number;
  vat_amount: number;
  total_amount: number;
  currency: string;
  status: QuotationStatus;
  valid_until?: string | null;
  terms_conditions?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at?: string;
}

const formatOMR = (val: number) =>
  new Intl.NumberFormat('en-OM', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(val || 0);


const departmentName = (id: string, isAr: boolean) => (isAr ? APP_DEPARTMENTS[id]?.name_ar : APP_DEPARTMENTS[id]?.name) || id;

/** Older leads carry other department ids, so the service decides first */
const leadDepartment = (l: { interested_service?: string | null; department_id?: string | null }) =>
  departmentOfService(l.interested_service || '') || serviceDepartment(l.department_id);

/** Audit work gets an engagement letter; everything else a quotation */
const isAuditLead = (l: { interested_service?: string | null; department_id?: string | null }) => {
  const department = leadDepartment(l);
  return department ? department === 'audit' : (l.interested_service || '').toLowerCase().includes('audit');
};

export default function CRMLeadManagement() {
  const { i18n } = useTranslation();
  const { user } = useAuth();
  const isAr = i18n.language === 'ar';
  const navigate = useNavigate();
  const [convertLead, setConvertLead] = useState<CRMLead | null>(null);
  const [convertFailure, setConvertFailure] = useState('');

  const [leads, setLeads] = useState<CRMLead[]>([]);
  const [quotationsMap, setQuotationsMap] = useState<Record<string, QuotationRecord>>({});
  const [loading, setLoading] = useState(true);
  // 'pipeline' and 'table' are the two views of the Leads tab
  const [activeTab, setActiveTab] = useState<'pipeline' | 'table' | 'converted' | 'handed' | 'calls' | 'delivery' | 'recurring'>('pipeline');
  // numbers sent to sales people that nobody has called yet or finished with
  // who sent / holds each number nobody has finished with (for the badge)
  const [waitingList, setWaitingList] = useState<{ by?: string; to?: string | null }[]>([]);
  // works in Assign Work that repeat, for the tab badge
  const [repeatingCount, setRepeatingCount] = useState(0);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const deferredQuery = useDeferredValue(searchQuery);
  const [departmentFilter, setDepartmentFilter] = useState('all');

  // B2B partner filter
  const [partnerFilter, setPartnerFilter] = useState('all');
  // Period, sales person and source: they change the figures and the lists
  const [period, setPeriod] = useState<'all' | 'month' | 'last_month' | 'quarter' | 'year' | 'custom'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  // What each won lead is worth now (0 when its work was cancelled)
  const [wonValueMap, setWonValueMap] = useState<Record<string, number>>({});
  const lastWorkIdRef = useRef<string | null>(null);
  // Set by clicking the "Overdue follow-ups" card
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [registeredPartners, setRegisteredPartners] = useState<string[]>([]);
  const [referralClients, setReferralClients] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    let mounted = true;
    supabase.from('clients').select('id, company_name').eq('is_archived', false).order('company_name')
      .then(({ data }) => { if (mounted && data) setReferralClients(data.filter((c: any) => c.company_name).map((c: any) => ({ id: c.id, name: c.company_name }))); });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    let mounted = true;
    supabase
      .from('b2b_partners')
      .select('name')
      .order('name')
      .then(({ data }) => {
        if (mounted && data) setRegisteredPartners(data.map(p => p.name));
      });
    return () => {
      mounted = false;
    };
  }, []);

  const [staff, setStaff] = useState<StaffMember[]>([]);
  useEffect(() => { loadStaff().then(setStaff).catch(() => {}); }, []);

  // All / Mine (same rule as the CRM dashboard)
  const myName = staff.find(s => s.id === user?.id)?.name;
  const { scope, setScope, mine, locked, isMyWork, isMyLead } = useMyScope(user?.id, myName);
  useEffect(() => {
    supabase.from('services').select('status, assigned_by, client_id').in('duration_type', REPEATING_CYCLES)
      .then(({ data }) => {
        if (data) setRepeatingCount(data.filter((w: any) => w.status !== 'cancelled' && (!mine || isMyWork(w))).length);
      });
  }, [mine, isMyWork]);

  // Add / Edit Lead Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<CRMLead | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [leadForm, setLeadForm] = useState({
    contact_name: '',
    company_name: '',
    phone: '',
    email: '',
    source: 'Direct',
    services: [] as string[],
    owner: '',
    owner_id: '',
    b2b_partner: 'None, direct client',
    ref_type: 'client' as 'client' | 'partner' | 'person',
    ref_name: '',
    ref_client_id: '',
    ref_phone: '',
    stage: 'new' as SalesStage,
    estimated_value: '',
    probability: 10,
    expected_close: '',
    next_followup: '',
    priority: 'medium' as LeadPriority,
    notes: ''
  });

  // New lead: is it already a lead or a client? (names without capital/small letter differences)
  const leadDuplicates = useLeadDuplicateCheck(isAddModalOpen && !editingLead, {
    company: leadForm.company_name,
    contact: leadForm.contact_name,
    phone: leadForm.phone,
    email: leadForm.email,
  });

  // Quotation Modal State
  const [selectedLeadForQuote, setSelectedLeadForQuote] = useState<CRMLead | null>(null);
  const [activeQuotation, setActiveQuotation] = useState<QuotationRecord | null>(null);
  const [isQuoteModalOpen, setIsQuoteModalOpen] = useState(false);
  const [isSavingQuote, setIsSavingQuote] = useState(false);
  const [quoteForm, setQuoteForm] = useState({
    title: '',
    service_details: '',
    subtotal: 0,
    total_amount: 0,
    valid_until: '',
    terms_conditions: '',
    status: 'draft' as QuotationStatus
  });

  // Step 2 Provisioning State
  const [isProvisionModalOpen, setIsProvisionModalOpen] = useState(false);
  const [selectedLeadForProvision, setSelectedLeadForProvision] = useState<CRMLead | null>(null);
  const [provisionEmail, setProvisionEmail] = useState('');
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [provisionResult, setProvisionResult] = useState<ProvisionResult | null>(null);

  // Notification Toast
  const [toast, setToast] = useState<{ show: boolean; title: string; message: string; type: 'success' | 'error' | 'info' }>({
    show: false,
    title: '',
    message: '',
    type: 'success'
  });

  // 2-Page Engagement Letter Studio Modal
  const [isEngagementStudioOpen, setIsEngagementStudioOpen] = useState(false);
  const [selectedEngagementClient, setSelectedEngagementClient] = useState<any>(null);

  useEffect(() => {
    if (toast.show) {
      const timer = setTimeout(() => setToast(prev => ({ ...prev, show: false })), 5000);
      return () => clearTimeout(timer);
    }
  }, [toast.show]);

  // ── Fetch Leads & Linked Quotations ───────────────────────────────────────
  const fetchingLeadsRef = useRef(false);
  const leadsRefetchQueuedRef = useRef(false);

  const fetchLeads = useCallback(async (silent = false): Promise<void> => {
    // Overlap guard: a save, a realtime event and a manual refresh can all land together.
    if (fetchingLeadsRef.current) {
      leadsRefetchQueuedRef.current = true;
      return;
    }
    fetchingLeadsRef.current = true;
    if (!silent) setLoading(true);
    try {
      const [leadsRes, quotesRes] = await Promise.all([
        supabase
          .from('crm_leads')
          .select(`
            id, contact_name, company_name, phone, email, source,
            interested_service, department_id, estimated_value, status,
            priority, assigned_to, converted_client_id, converted_at,
            notes, created_at, updated_at,
            assigned_profile:profiles!assigned_to ( full_name, email )
          `)
          .order('created_at', { ascending: false }),
        supabase
          .from('quotations')
          .select('*')
          .order('created_at', { ascending: false })
      ]);

      if (leadsRes.error) throw leadsRes.error;
      if (leadsRes.data) {
        const parsed: CRMLead[] = (leadsRes.data as any[]).map(raw => {
          const { userNotes, meta } = parseLeadNotes(raw.notes);
          const normalized = normalizeStage(raw.status);
          const prob = typeof meta.probability === 'number'
            ? meta.probability
            : (STAGE_CONFIG[normalized]?.probability ?? 10);
          const servs = Array.isArray(meta.services) && meta.services.length > 0
            ? meta.services
            : (raw.interested_service ? [raw.interested_service] : []);

          return {
            ...raw,
            status: normalized,
            user_notes: userNotes,
            probability: prob,
            services: servs,
            owner: meta.owner || raw.assigned_profile?.full_name || 'Direct Sales',
            b2b_partner: meta.b2b_partner || 'None, direct client',
            referred_by: meta.referred_by,
            handed_by: meta.handed_by,
            handover_note: meta.handover_note,
            handed_at: meta.handed_at,
            expected_close: meta.expected_close || '',
            next_followup: meta.next_followup || '',
            closed_at: meta.closed_at || null,
            delivery_status: meta.delivery_status || 'not_started',
            completed_at: meta.completed_at || null,
            expected_completion: meta.expected_completion || '',
            activity_log: meta.activity_log || []
          };
        });
        // numbers being called have their own tab until the person shows interest
        const calls = parsed.map(l => ({ lead: l, call: parseLeadNotes(l.notes).meta.call }));
        setWaitingList(calls.filter(c => waitingCall(c.call, c.lead.status)).map(c => ({ by: c.call?.by, to: c.lead.assigned_to })));
        setLeads(calls.filter(c => !isCallNumber(c.call, c.lead.status)).map(c => c.lead));
      }

      if (quotesRes.data) {
        const qMap: Record<string, QuotationRecord> = {};
        quotesRes.data.forEach((q: any) => {
          if (q.lead_id) {
            qMap[q.lead_id] = {
              ...q,
              quotation_number: q.quotation_number || q.quote_number || '',
              title: q.title || q.notes || ''
            };
          }
        });
        setQuotationsMap(qMap);
      }
    } catch (err: any) {
      console.warn('Error fetching CRM data:', err.message);
    } finally {
      if (!silent) setLoading(false);
      fetchingLeadsRef.current = false;
      if (leadsRefetchQueuedRef.current) {
        leadsRefetchQueuedRef.current = false;
        void fetchLeads(true);
      }
    }
  }, []);

  useEffect(() => {
    fetchLeads();

    // Debounced so a burst of realtime events becomes one reload.
    const refetch = debounce(() => { void fetchLeads(true); }, 700);

    // Supabase Realtime Subscriptions for crm_leads, quotations, business_club_members
    const channel = supabase
      .channel('crm-leads-and-quotes-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_leads' }, refetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'quotations' }, refetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'business_club_members' }, refetch)
      .subscribe();

    return () => {
      refetch.cancel();
      supabase.removeChannel(channel);
    };
  }, [fetchLeads]);

  // Helper: Department-specific Document Rules (Engagement Letter vs Quotation)
  const getDocumentSpecForDepartment = (deptId: string, interestedService?: string) => {
    const cleanDept = (deptId || '').toLowerCase().trim();
    const svc = (interestedService || '').toLowerCase();
    const isAudit = cleanDept === 'audit' || (!cleanDept && svc.includes('audit'));
    const isTax = cleanDept === 'tax' || cleanDept === 'tax_vat' || svc.includes('vat') || svc.includes('tax');
    const isAccounting = cleanDept === 'accounting' || cleanDept === 'bookkeeping' || svc.includes('book') || svc.includes('account');
    const isAdvisory = cleanDept === 'advisory' || cleanDept === 'business_advisory' || cleanDept === 'consultancy' || svc.includes('feasib') || svc.includes('advis');
    const isLegal = cleanDept === 'legal' || cleanDept === 'liquidation' || svc.includes('cr') || svc.includes('legal');

    if (isAudit) {
      return {
        docType: 'engagement_letter' as const,
        prefix: 'EL',
        badgeEn: 'Engagement Letter (EL)',
        badgeAr: 'خطاب ارتباط تدقيق الحسابات',
        titleEn: 'Statutory Financial Audit Engagement Letter',
        titleAr: 'خطاب ارتباط تدقيق القوائم المالية',
        defaultDetails: 'Independent Statutory Financial Audit of Financial Statements for the Fiscal Year in accordance with International Standards on Auditing (ISA) and the Commercial Companies Law of the Sultanate of Oman.',
        defaultTerms: isAr
          ? '1. التزامات الإدارة: إعداد القوائم المالية وفق معايير المحاسبة الدولية (IFRS) وحفظ وتوفير كافة السجلات والدفاتر المحاسبية.\n2. مسؤوليات المدقق: إبداء الرأي المهني المستقل وإصدار تقرير مدقق الحسابات المعتمد وفق المعايير الدولية (ISA).\n3. السرية المهنية: التزام تام بالسرية وأخلاقيات المهنة وفق ميثاق IESBA وقوانين سلطنة عمان.\n4. الأتعاب: 50% دفعة مقدمة عند توقيع خطاب الارتباط و 50% عند تسليم مسودة التقرير النهائي.'
          : '1. Management Responsibility: Preparation and fair presentation of financial statements in accordance with IFRS, maintenance of internal controls, and full access to all accounting records.\n2. Auditor Duty: Independent audit opinion based on International Standards on Auditing (ISA) and Oman Commercial Companies Law.\n3. Professional Confidentiality: Full adherence to IESBA Code of Ethics.\n4. Fees: 50% upon signing this engagement letter, 50% upon draft audit report issuance.'
      };
    }

    if (isTax) {
      return {
        docType: 'quotation' as const,
        prefix: 'QT-TAX',
        badgeEn: 'Tax & VAT Quotation (QT)',
        badgeAr: 'عرض أسعار الضرائب والقيمة المضافة',
        titleEn: 'Tax & VAT Compliance Proposal',
        titleAr: 'عرض خدمات إقرارات الضرائب والقيمة المضافة',
        defaultDetails: 'Corporate Income Tax annual return filing, quarterly VAT returns submission, and Oman Tax Authority representation.',
        defaultTerms: isAr
          ? '1. الأسعار المذكورة بالريال العماني.\n2. الدفع: 50% مقدماً عند بدء الإجراءات و 50% عند اعتماد الإقرار الضريبي.\n3. هذا العرض صالح لمدة 30 يوماً من تاريخ صدوره.'
          : '1. All prices in OMR.\n2. Payment terms: 50% upon engagement, 50% upon filing completion.\n3. Valid for 30 calendar days from issue date.'
      };
    }

    if (isAccounting) {
      return {
        docType: 'quotation' as const,
        prefix: 'QT-ACC',
        badgeEn: 'Bookkeeping Quotation (QT)',
        badgeAr: 'عرض أسعار مسك الدفاتر المحاسبية',
        titleEn: 'Monthly Bookkeeping & Accounting Services Retainer',
        titleAr: 'عرض خدمات مسك الدفاتر الشهرية والتقارير المالية',
        defaultDetails: 'Monthly bank & ledger reconciliation, journal entries, trial balance, and monthly balance sheet / P&L statements.',
        defaultTerms: isAr
          ? '1. الأتعاب شهرية وتستحق في بداية كل شهر تعاقدي.\n2. تشمل الخدمة الدعم والاستشارات المحاسبية الدورية.\n3. العرض ساري لمدة 30 يوماً.'
          : '1. Monthly retainer due at commencement of each billing cycle.\n2. Includes monthly trial balance, reconciliation and financial statements.\n3. Valid for 30 days.'
      };
    }

    if (isAdvisory) {
      return {
        docType: 'quotation' as const,
        prefix: 'QT-ADV',
        badgeEn: 'Advisory Proposal (QT)',
        badgeAr: 'عرض الاستشارات المالية ودراسات الجدوى',
        titleEn: 'Financial Feasibility Study & Business Advisory',
        titleAr: 'عرض دراسة الجدوى والاستشارات المالية',
        defaultDetails: 'Market, financial and operational feasibility study, cash flow forecast, and break-even analysis.',
        defaultTerms: isAr
          ? '1. الدفع: 50% دفعة مقدمة و 50% عند تسليم الدراسة النهائية المعتمدة.\n2. تشمل الجلسات الاستشارية وعرض النموذج المالي.'
          : '1. 50% advance, 50% upon delivery of final approved study.\n2. Includes financial modeling review sessions.'
      };
    }

    if (isLegal) {
      return {
        docType: 'quotation' as const,
        prefix: 'QT-LEG',
        badgeEn: 'Corporate Services Quote (QT)',
        badgeAr: 'عرض تأسيس الشركات والشؤون القانونية',
        titleEn: 'Commercial Registration & Corporate Legal Services',
        titleAr: 'عرض تأسيس السجلات والخدمات التجارية',
        defaultDetails: 'Commercial registration amendment, Chamber of Commerce compliance, and municipal licensing.',
        defaultTerms: isAr
          ? '1. الرسوم الحكومية تدفع بموجب إيصالات سداد مستقلة.\n2. أتعاب المكتب تدفع 50% مقدماً و 50% عند اكتمال المستندات.'
          : '1. Government statutory fees are payable directly or upon receipt.\n2. Professional fee: 50% advance, 50% upon completion.'
      };
    }

    return {
      docType: 'quotation' as const,
      prefix: 'QT',
      badgeEn: 'Quotation Proposal (QT)',
      badgeAr: 'عرض أسعار معتمد',
      titleEn: 'Professional Services Proposal',
      titleAr: 'عرض خدمات مهنية متخصصة',
      defaultDetails: `Engagement for ${interestedService || 'professional services'} as requested by corporate client.`,
      defaultTerms: isAr
        ? '1. الأسعار المذكورة بالريال العماني.\n2. الدفع: 50% دفعة مقدمة عند بدء العمل و 50% عند الإنجاز والتسليم.\n3. هذا العرض صالح لمدة 30 يوماً من تاريخ إصداره.'
        : '1. All prices are in OMR.\n2. Payment terms: 50% upon engagement, 50% upon deliverable completion.\n3. Quotation valid for 30 calendar days from issue date.'
    };
  };

  // ── Idempotent Quotation / Engagement Letter Auto-Draft Generation ──────────
  const ensureDraftQuotationForLead = async (lead: CRMLead) => {
    try {
      const { data: existingQuote, error: checkErr } = await supabase
        .from('quotations')
        .select('*')
        .eq('lead_id', lead.id)
        .maybeSingle();

      if (checkErr) throw checkErr;

      if (existingQuote) {
        setQuotationsMap(prev => ({ ...prev, [lead.id]: existingQuote as QuotationRecord }));
        return existingQuote as QuotationRecord;
      }

      const spec = getDocumentSpecForDepartment(leadDepartment(lead), lead.interested_service);
      const subtotal = Number(lead.estimated_value) || 0;
      const randomSuffix = Math.floor(1000 + Math.random() * 9000);
      const quotationNumber = `${spec.prefix}-${new Date().getFullYear()}-${randomSuffix}`;
      const validUntil = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];

      const clientTitle = lead.company_name || lead.contact_name;
      const docTitle = isAr ? `${spec.titleAr} — ${clientTitle}` : `${spec.titleEn} — ${clientTitle}`;

      const { data: newQuote, error: insertErr } = await supabase
        .from('quotations')
        .insert([{
          quote_number: quotationNumber,
          lead_id: lead.id,
          client_id: lead.converted_client_id || null,
          notes: docTitle,
          service_details: spec.defaultDetails,
          department_id: lead.department_id || 'audit',
          subtotal: subtotal,
          vat_rate: 0,
          vat_amount: 0,
          total_amount: subtotal,
          currency: 'OMR',
          status: 'draft',
          valid_until: validUntil,
          terms_conditions: spec.defaultTerms,
          created_by: user?.id || null
        }])
        .select()
        .single();

      if (insertErr) throw insertErr;

      const createdRecord: QuotationRecord = {
        ...(newQuote as any),
        quotation_number: (newQuote as any)?.quote_number || quotationNumber,
        title: (newQuote as any)?.notes || docTitle
      };
      setQuotationsMap(prev => ({ ...prev, [lead.id]: createdRecord }));
      return createdRecord;
    } catch (err: any) {
      console.error('Error generating document:', err.message);
      throw err;
    }
  };

  // ── STEP 4: CONVERSION TO CLIENT, TASK GENERATION & HOD ROUTING ────────────
  const executeConversionToClientAndTask = async (
    lead: CRMLead,
    quote: QuotationRecord | null,
    overrides?: {
      title?: string;
      service_details?: string;
      total_amount?: number;
      department_id?: string;
      valid_until?: string;
      employee_id?: string;
      request_date?: string;
      existing_client_id?: string | 'new';
      work_action?: 'connect' | 'reassign' | 'new';
      work_id?: string;
    }
  ): Promise<string | null> => {
    const finalTitle = overrides?.title || quote?.title || lead.interested_service;
    const finalDetails = overrides?.service_details || quote?.service_details || `Engagement for ${finalTitle}`;
    const finalBudget = overrides?.total_amount || quote?.total_amount || lead.estimated_value;
    const finalDept = overrides?.department_id || lead.department_id || quote?.department_id || 'audit';
    const finalDueDate = overrides?.valid_until || quote?.valid_until || new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0];
    const companyOrContactName = lead.company_name || lead.contact_name;

    try {
      let clientId = lead.converted_client_id;

      // 1. Idempotency Check & Client Creation
      if (!clientId) {
        const forced = overrides?.existing_client_id;
        const { data: existingClient } = forced === 'new' ? { data: null } : forced ? { data: { id: forced } } : await supabase
          .from('clients')
          .select('id')
          .or(`company_name.eq."${companyOrContactName}",email.eq."${lead.email || ''}"`)
          .maybeSingle();

        if (existingClient?.id) {
          clientId = existingClient.id;
        } else {
          // The CR number and the sales person come with the lead, so the client shows under that person
          const leadCr = ((lead as any).cr_number || parseLeadNotes(lead.notes).meta.cr_number || lead.notes?.match(/CR Number:\s*(\d{7})/i)?.[1] || '').trim();
          const basicClient = {
            company_name: companyOrContactName,
            contact_person: lead.contact_name,
            email: lead.email || null,
            phone: lead.phone || null,
            compliance_status: 'active'
          };
          let { data: newClient, error: clientErr } = await supabase
            .from('clients')
            .insert([{ ...basicClient, cr_number: leadCr || null, assigned_employee_id: lead.assigned_to || null, lead_id: lead.id }])
            .select('id')
            .single();
          if (clientErr && /cr_number|assigned_employee_id|lead_id/i.test(clientErr.message || '')) {
            ({ data: newClient, error: clientErr } = await supabase.from('clients').insert([basicClient]).select('id').single());
          }

          if (clientErr || !newClient) throw clientErr || new Error('Client not created');
          clientId = newClient.id;
          await copyLeadSource(newClient.id, lead.notes);
          await ensureCompanyDocumentFolder(clientId, companyOrContactName);
        }

        // An existing client without a supervisor goes under the lead's sales person
        if (lead.assigned_to) {
          const { data: held } = await supabase.from('clients').select('assigned_employee_id').eq('id', clientId).maybeSingle();
          if (held && !held.assigned_employee_id) await supabase.from('clients').update({ assigned_employee_id: lead.assigned_to }).eq('id', clientId);
        }

        await supabase
          .from('crm_leads')
          .update({
            converted_client_id: clientId,
            converted_at: new Date().toISOString(),
            status: 'accepted',
            updated_at: new Date().toISOString()
          })
          .eq('id', lead.id);
      }

      // 2. Update Quotation status & link client_id (the quotation is optional)
      if (quote) {
        await supabase
          .from('quotations')
          .update({
            client_id: clientId,
            status: 'accepted',
            updated_at: new Date().toISOString()
          })
          .eq('id', quote.id);
      }

      // 3. Generate Service Deliverable Task with Hierarchy-aware routing
      const directMode = isDirectEmployeeMode();
      let targetEmployeeId: string | null = overrides?.employee_id || lead.assigned_to || null;

      // In Direct Mode, if not already assigned, pick staff member for that department
      if (directMode && !targetEmployeeId) {
        const { data: deptStaff } = await supabase
          .from('profiles')
          .select('id')
          .eq('department_id', finalDept)
          .limit(1)
          .maybeSingle();
        if (deptStaff?.id) {
          targetEmployeeId = deptStaff.id;
        }
      }

      // The work found by the window (same service, maybe another title), or one with exactly this title
      const { data: foundTask } = overrides?.work_action === 'new' ? { data: null }
        : overrides?.work_id
          ? await supabase.from('services').select('id, employee_id').eq('id', overrides.work_id).maybeSingle()
          : await supabase.from('services').select('id, employee_id, status').eq('client_id', clientId).eq('title', finalTitle).limit(10).then(r => ({ data: ((r.data as any[]) || []).find(w => w.status !== 'cancelled') || null }));
      const existingTask = foundTask as { id: string; employee_id: string | null } | null;

      let createdServiceId: string | null = existingTask?.id || null;
      // The same work is already there: connect to it, or hand it to the employee chosen now
      const connected = !!existingTask && overrides?.work_action !== 'reassign';
      if (existingTask && overrides?.work_action === 'reassign' && overrides.employee_id && existingTask.employee_id !== overrides.employee_id) {
        const { data: moved, error: moveErr } = await supabase.from('services').update({ employee_id: overrides.employee_id }).eq('id', existingTask.id).select('id');
        if (moveErr || !moved?.length) throw new Error(moveErr?.message || (isAr ? 'تعذر تغيير الموظف. قد لا تملك الصلاحية.' : 'Could not change the employee. You may not have permission.'));
      }

      // the work was there already: connect the quotation to it (skipped quietly if the column is missing)
      if (existingTask && quote) await supabase.from('services').update({ quotation_id: quote.id }).eq('id', existingTask.id);

      if (!existingTask) {
        const serviceRow: Record<string, any> = {
          client_id: clientId,
          title: finalTitle,
          description: `${finalDetails} | Contract Fee: OMR ${Number(finalBudget) || 0}${quote ? ` | Quotation ${(quote as any).quote_number || quote.quotation_number || ''}` : ''}`,
          department_id: finalDept,
          status: 'pending',
          priority: lead.priority || 'medium',
          employee_id: targetEmployeeId,
          ...(quote ? { quotation_id: quote.id } : {})
        };
        if (overrides?.request_date) {
          serviceRow.request_date = overrides.request_date;
          serviceRow.charge_amount = Number(finalBudget) || 0;
          serviceRow.budget = Number(finalBudget) || 0;
        }
        let { data: newService, error: serviceErr } = await supabase.from('services').insert([serviceRow]).select('id').single();
        if (serviceErr && /quotation_id/i.test(serviceErr.message || '')) {
          // the quotation link column is not in the database yet: the quotation number stays in the description
          delete serviceRow.quotation_id;
          ({ data: newService, error: serviceErr } = await supabase.from('services').insert([serviceRow]).select('id').single());
        }
        if (serviceErr && /request_date/i.test(serviceErr.message || '')) {
          // The request_date column is not in the database yet: save the work without it
          delete serviceRow.request_date;
          ({ data: newService, error: serviceErr } = await supabase.from('services').insert([serviceRow]).select('id').single());
        }

        if (serviceErr) throw serviceErr;
        createdServiceId = newService?.id || null;
      }

      lastWorkIdRef.current = createdServiceId;

      // 4. Realtime Routing & Notification (Hierarchy Aware)
      const deptLabel = departmentName(serviceDepartment(finalDept) || finalDept, isAr);

      if (connected) {
        setToast({
          show: true,
          title: isAr ? 'تم الربط بالعمل الموجود' : 'Linked to the existing work',
          message: isAr ? `العمل موجود بالفعل للعميل (${companyOrContactName}). لم يتم إنشاء عمل مكرر.` : `This work already exists for ${companyOrContactName}. No duplicate was created.`,
          type: 'success'
        });
      } else if (overrides?.employee_id) {
        await sendWorkNotices([{
          recipientId: overrides.employee_id,
          serviceId: createdServiceId || undefined,
          title: isAr ? `مهمة جديدة مسندة إليك (${deptLabel})` : `New Task Assigned (${deptLabel})`,
          message: [finalTitle, companyOrContactName].filter(Boolean).join(' — '),
        }]);
        setToast({
          show: true,
          title: isAr ? 'تم التحويل وتكليف الموظف' : 'Converted and assigned',
          message: isAr ? `تم إنشاء العميل (${companyOrContactName}) وتكليف الموظف.` : `Client (${companyOrContactName}) is ready and the work is assigned.`,
          type: 'success'
        });
      } else if (directMode) {
        // Direct Employee Dispatch (Flat Mode)
        // Only the assigned employee. With nobody assigned, nobody is notified.
        if (targetEmployeeId) await supabase.from('notifications').insert([{
          sender_id: user?.id || null,
          recipient_id: targetEmployeeId,
          user_id: targetEmployeeId,
          service_id: createdServiceId,
          ref_id: createdServiceId || null,
          ref_table: createdServiceId ? 'services' : null,
          title: isAr ? `مهمة جديدة مسندة إليك (${deptLabel})` : `New Task Assigned (${deptLabel})`,
          message: isAr
            ? `تم تحويل العميل "${companyOrContactName}" بقيمة OMR ${formatOMR(finalBudget)}. تم إسناد المهمة إليك مباشرة وتوليد الفاتورة لبدء العمل وسجل DSR.`
            : `Client "${companyOrContactName}" converted (OMR ${formatOMR(finalBudget)}). Assigned directly to you with pending invoice to begin execution and DSR register.`,
          type: 'job_assigned'
        }]);

        setToast({
          show: true,
          title: isAr ? 'تم التحويل والإسناد المباشر للموظف' : 'Lead Converted & Assigned to Employee',
          message: isAr
            ? `تم إنشاء حساب العميل (${companyOrContactName}) وإسناد المهمة وإصدار الفاتورة لموظف قسم (${deptLabel}) بنجاح.`
            : `Client (${companyOrContactName}) created, deliverable assigned, and invoice issued to ${deptLabel} staff.`,
          type: 'success'
        });
      } else {
        // HOD Queue Routing (Enterprise Mode)
        await supabase.from('notifications').insert([{
          sender_id: user?.id || null,
          recipient_role: 'department_head',
          service_id: createdServiceId,
          title: isAr ? `مهمة عميل جديدة بانتظار الإسناد (${deptLabel})` : `New Client Task Pending Delegation (${deptLabel})`,
          message: isAr
            ? `تم اعتماد العقد وعرض السعر للعميل "${companyOrContactName}" بقيمة OMR ${formatOMR(finalBudget)}. تم توجيه المهمة والفاتورة إلى رئيس قسم (${deptLabel}) لإسنادها للموظف المختص.`
            : `Quotation accepted for "${companyOrContactName}" (OMR ${formatOMR(finalBudget)}). Deliverable and invoice are ready for HOD (${deptLabel}) staff assignment.`,
          type: 'task_started'
        }]);

        setToast({
          show: true,
          title: isAr ? 'تم التحويل إلى عميل وتوجيه المهمة لرئيس القسم' : 'Lead Converted & Routed to HOD',
          message: isAr
            ? `تم إنشاء حساب العميل (${companyOrContactName}) وإدراج المهمة في طابور رئيس قسم (${deptLabel}) بنجاح.`
            : `Created client (${companyOrContactName}) and routed deliverable to the ${deptLabel} HOD delegation queue.`,
          type: 'success'
        });
      }

      fetchLeads(true);
      return clientId || null;
    } catch (err: any) {
      console.error('Conversion error:', err);
      setConvertFailure(err.message || 'Failed to complete client conversion and routing');
      setToast({
        show: true,
        title: isAr ? 'خطأ في عملية التحويل' : 'Conversion Error',
        message: err.message || 'Failed to complete client conversion and routing',
        type: 'error'
      });
      return null;
    }
  };

  // ── Direct 1-Click Lead to Client Conversion (For Fast-Track Services) ─────
  const handleDirectConvertLead = async (lead: CRMLead) => {
    if (lead.converted_client_id) {
      setToast({
        show: true,
        title: isAr ? 'تنبيه' : 'Notice',
        message: isAr ? 'تم تحويل هذه الفرصة مسبقاً إلى عميل نشط.' : 'This lead is already converted to a client.',
        type: 'info'
      });
      return;
    }

    setConvertLead(lead);
  };

  const confirmConvert = async (choice: ConvertChoice): Promise<string | null> => {
    const lead = convertLead;
    if (!lead) return null;
    try {
      setConvertFailure('');
      lastWorkIdRef.current = null;
      // No quotation is made here. If the lead has one, it is connected to the work and its amount is never changed.
      let quote: QuotationRecord | null = null;
      if (choice.quotation_id) {
        const { data: found } = await supabase.from('quotations').select('*').eq('id', choice.quotation_id).maybeSingle();
        if (found) quote = { ...(found as any), quotation_number: (found as any).quote_number } as QuotationRecord;
      }
      const clientId = await executeConversionToClientAndTask(lead, quote, {
        title: choice.title,
        total_amount: choice.fee,
        department_id: choice.department_id,
        employee_id: choice.employee_id,
        request_date: choice.request_date,
        existing_client_id: choice.existing_client_id,
        work_action: choice.work_action,
        work_id: choice.work_id,
      });
      if (clientId) {
        const quoteNumber = quote ? (quote as any).quote_number : '';
        const differs = quote && Math.abs(Number(quote.total_amount || 0) - choice.fee) > 0.0005;
        const { data: saved } = await supabase.from('crm_leads').select('notes').eq('id', lead.id).maybeSingle();
        const { userNotes, meta } = parseLeadNotes(saved?.notes);
        const now = new Date().toISOString();
        await supabase.from('crm_leads').update({
          ...(choice.fee > 0 ? { estimated_value: choice.fee } : {}),
          notes: encodeLeadNotes(userNotes, {
            ...meta,
            closed_at: meta.closed_at || now,
            work_ids: Array.from(new Set([...(meta.work_ids || []), ...(lastWorkIdRef.current ? [lastWorkIdRef.current] : [])])),
            activity_log: [{ id: `log-${Date.now()}`, timestamp: now, action: 'Converted to client', details: quote ? `Quotation ${quoteNumber} (OMR ${Number(quote.total_amount || 0).toFixed(3)})${differs ? ` — agreed fee OMR ${choice.fee.toFixed(3)}` : ''}` : 'No quotation', author: user?.user_metadata?.full_name || 'Staff' }, ...(meta.activity_log || [])],
          }),
        }).eq('id', lead.id);
        fetchLeads(true);
      }
      return clientId;
    } catch (err: any) {
      setConvertFailure(err.message || 'Direct conversion failed');
      setToast({ show: true, title: isAr ? 'خطأ في عملية التحويل' : 'Conversion Error', message: err.message || 'Direct conversion failed', type: 'error' });
      return null;
    }
  };

  // ── Phase 4 Step 2: Open Provision Portal Access Modal ────────────────────
  const handleOpenProvisionModal = (lead: CRMLead) => {
    setSelectedLeadForProvision(lead);
    setProvisionEmail(lead.email || '');
    setProvisionResult(null);
    setIsProvisionModalOpen(true);
  };

  const handleExecuteProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLeadForProvision) return;

    if (!provisionEmail.trim()) {
      setProvisionResult({ success: false, emailSent: false, error: isAr ? 'يرجى إدخال البريد الإلكتروني' : 'Email is required' });
      return;
    }

    setIsProvisioning(true);
    try {
      const res = await provisionClientOrMemberAuth({
        email: provisionEmail.trim(),
        fullName: selectedLeadForProvision.contact_name,
        companyName: selectedLeadForProvision.company_name,
        phone: selectedLeadForProvision.phone,
        clientType: selectedLeadForProvision.status === 'accepted' ? 'client' : 'club_member',
        clientId: selectedLeadForProvision.converted_client_id,
        leadId: selectedLeadForProvision.id
      });

      setProvisionResult(res);

      if (res.success) {
        setToast({
          show: true,
          title: isAr ? 'تم تفعيل العضوية وبوابة العميل' : 'Portal Access & Club Membership Active',
          message: isAr
            ? `تم تفعيل حساب (${res.membershipNumber}) وإرسال بيانات الدخول إلى البريد الإلكتروني.`
            : `Activated ${res.membershipNumber} and sent the sign-in details by email.`,
          type: 'success'
        });
        fetchLeads(true);
      }
    } catch (err: any) {
      setProvisionResult({ success: false, emailSent: false, error: err.message || 'Provisioning error' });
    } finally {
      setIsProvisioning(false);
    }
  };

  // ── Stage and follow-up changes from the board and the list ──────────────
  const failed = (message: string) => setToast({ show: true, title: isAr ? 'لم يتم الحفظ' : 'Not saved', message, type: 'error' });

  const handleUpdateStatus = async (leadId: string, newStageRaw: SalesStage | string) => {
    const targetLead = leads.find(l => l.id === leadId);
    if (!targetLead) return;
    const newStatus = normalizeStage(newStageRaw);
    if (newStatus === targetLead.status) return;

    // A converted client stays Won
    if (targetLead.converted_client_id && targetLead.status === 'won') return;
    // Won means a client and a work, so it goes through the Convert window
    if (newStatus === 'won' && !targetLead.converted_client_id) {
      setConvertLead(targetLead);
      return;
    }

    // Lost closes the deal and changes the win rate and figures, so ask first (and when undoing it)
    if (newStatus === 'lost' || targetLead.status === 'lost') {
      const who = targetLead.company_name || targetLead.contact_name;
      const to = isAr ? STAGE_CONFIG[newStatus]?.labelAr : STAGE_CONFIG[newStatus]?.labelEn;
      const ok = window.confirm(newStatus === 'lost'
        ? (isAr ? `نقل "${who}" إلى "خاسرة"؟\n\nستُغلق الفرصة وتتغير نسبة الفوز والأرقام.` : `Move "${who}" to Lost?\n\nThe lead is closed, and the win rate and figures change.`)
        : (isAr ? `إعادة فتح "${who}" ونقلها إلى "${to}"؟` : `Re-open "${who}" and move it to "${to}"?`));
      if (!ok) return;
    }

    const now = new Date().toISOString();
    // keep everything else stored with the lead, such as its call history
    const { userNotes, meta } = parseLeadNotes(targetLead.notes);
    const activityLog = [{
      id: `log-${Date.now()}`,
      timestamp: now,
      action: `Stage moved from "${STAGE_CONFIG[targetLead.status]?.labelEn || targetLead.status}" to "${STAGE_CONFIG[newStatus]?.labelEn || newStatus}"`,
      author: user?.user_metadata?.full_name || 'Staff'
    }, ...(meta.activity_log || [])];
    const closedAt = newStatus === 'won' || newStatus === 'lost' ? meta.closed_at || now : null;
    const notes = encodeLeadNotes(userNotes, {
      ...meta,
      probability: STAGE_CONFIG[newStatus]?.probability ?? meta.probability,
      closed_at: closedAt,
      activity_log: activityLog,
    });

    // show it at once
    setLeads(prev => prev.map(l => l.id === leadId ? { ...l, status: newStatus, closed_at: closedAt, notes, activity_log: activityLog, updated_at: now } : l));

    const { data, error } = await supabase
      .from('crm_leads')
      .update({ status: newStatus === 'won' ? 'accepted' : newStatus === 'lost' ? 'rejected' : newStatus, notes, updated_at: now })
      .eq('id', leadId)
      .select('id');

    if (error || !data?.length) {
      fetchLeads(true);
      failed(error?.message || (isAr ? 'قد لا تملك الصلاحية.' : 'You may not have permission.'));
      return;
    }

    if (newStatus === 'proposal_sent') {
      try {
        const quote = await ensureDraftQuotationForLead(targetLead);
        setToast({
          show: true,
          title: isAr ? 'تم إنشاء مسودة عرض السعر تلقائياً' : 'Draft Quotation Auto-Generated',
          message: isAr
            ? `تم إنشاء مسودة عرض السعر (${quote.quotation_number}) بقيمة OMR ${formatOMR(quote.total_amount)}.`
            : `Draft proposal (${quote.quotation_number}) generated with total OMR ${formatOMR(quote.total_amount)}.`,
          type: 'success'
        });
        return;
      } catch (err: any) {
        failed(err.message);
        return;
      }
    }

    setToast({
      show: true,
      title: isAr ? 'تم تحديث المرحلة' : 'Stage Updated',
      message: isAr
        ? `تم نقل الفرصة إلى مرحلة ${STAGE_CONFIG[newStatus]?.labelAr || newStatus}`
        : `Lead moved to ${STAGE_CONFIG[newStatus]?.labelEn || newStatus}`,
      type: 'success'
    });
  };

  // ── Hand a lead to a sales person (the CRM person already spoke to them) ──
  const [handOver, setHandOver] = useState<CRMLead | null>(null);
  const [handOverTo, setHandOverTo] = useState('');
  const [handOverNote, setHandOverNote] = useState('');
  const [handOverBusy, setHandOverBusy] = useState(false);
  const salesPeople = staff.filter(s => s.roles.includes('sales') && s.id !== user?.id);

  const confirmHandOver = async () => {
    const lead = handOver;
    const person = staff.find(s => s.id === handOverTo);
    if (!lead || !person) return;
    setHandOverBusy(true);
    try {
      const me = staff.find(s => s.id === user?.id)?.name || user?.user_metadata?.full_name || user?.email || 'CRM';
      // read the latest first, so nothing another person saved is lost
      const { data: saved, error: readError } = await supabase.from('crm_leads').select('notes, status').eq('id', lead.id).maybeSingle();
      if (readError) throw readError;
      const { userNotes, meta } = parseLeadNotes(saved ? saved.notes : lead.notes);
      const now = new Date().toISOString();
      const note = handOverNote.trim();
      const newMeta = {
        ...meta,
        owner: person.name,
        handed_by: { id: user?.id || '', name: me },
        handover_note: note,
        handed_at: now,
        activity_log: [{ id: `log-${Date.now()}`, timestamp: now, action: `Handed over to ${person.name}`, details: note || undefined, author: me }, ...(meta.activity_log || [])],
      };
      const update: Record<string, any> = { assigned_to: person.id, notes: encodeLeadNotes(userNotes, newMeta), updated_at: now };
      // a lead the CRM person has already spoken to is no longer "new"
      if ((saved?.status || lead.status) === 'new') update.status = 'contacted';
      const { data, error } = await supabase.from('crm_leads').update(update).eq('id', lead.id).select('id');
      if (error || !data?.length) throw new Error(error?.message || (isAr ? 'قد لا تملك الصلاحية.' : 'You may not have permission.'));
      await sendWorkNotices([{
        recipientId: person.id,
        leadId: lead.id,
        title: isAr ? `${me} سلّمك فرصة` : `${me} handed you a lead`,
        message: [lead.company_name || lead.contact_name, note].filter(Boolean).join(' — '),
      }]);
      setToast({ show: true, title: isAr ? 'تم التسليم' : 'Handed over', message: isAr ? `تم تسليم الفرصة إلى ${person.name}.` : `The lead was handed to ${person.name}.`, type: 'success' });
      setHandOver(null);
      setHandOverTo('');
      setHandOverNote('');
      fetchLeads(true);
    } catch (err: any) {
      failed(err.message || 'Could not hand over');
    } finally {
      setHandOverBusy(false);
    }
  };

  const handleSetFollowUp = async (lead: CRMLead, date: string) => {
    // read the latest first, so nothing another person saved is lost
    const { data: saved, error: readError } = await supabase.from('crm_leads').select('notes').eq('id', lead.id).maybeSingle();
    if (readError) return failed(readError.message);
    const { userNotes, meta } = parseLeadNotes(saved ? saved.notes : lead.notes);
    const { data, error } = await supabase
      .from('crm_leads')
      .update({ notes: encodeLeadNotes(userNotes, { ...meta, next_followup: date }), updated_at: new Date().toISOString() })
      .eq('id', lead.id)
      .select('id');
    if (error || !data?.length) return failed(error?.message || (isAr ? 'قد لا تملك الصلاحية.' : 'You may not have permission.'));
    fetchLeads(true);
  };

  // ── Open View/Edit Quotation Modal ─────────────────────────────────────────
  const handleOpenQuotationModal = async (lead: CRMLead) => {
    setSelectedLeadForQuote(lead);
    let quote = quotationsMap[lead.id];

    if (!quote) {
      try {
        quote = await ensureDraftQuotationForLead(lead);
      } catch { }
    }

    if (quote) {
      setActiveQuotation(quote);
      setQuoteForm({
        title: quote.title,
        service_details: quote.service_details || '',
        subtotal: quote.subtotal,
        total_amount: quote.subtotal || 0,
        valid_until: quote.valid_until || '',
        terms_conditions: quote.terms_conditions || '',
        status: quote.status
      });
    }

    setIsQuoteModalOpen(true);
  };

  // ── Save Quotation Modifications ──────────────────────────────────────────
  const handleSaveQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuotation || !selectedLeadForQuote) return;

    setIsSavingQuote(true);
    try {
      const subtotalNum = Number(quoteForm.subtotal) || 0;

      const { error: quoteErr } = await supabase
        .from('quotations')
        .update({
          notes: quoteForm.title,
          service_details: quoteForm.service_details,
          subtotal: subtotalNum,
          vat_rate: 0,
          vat_amount: 0,
          total_amount: subtotalNum,
          valid_until: quoteForm.valid_until || null,
          terms_conditions: quoteForm.terms_conditions,
          status: quoteForm.status,
          updated_at: new Date().toISOString()
        })
        .eq('id', activeQuotation.id);

      if (quoteErr) throw quoteErr;

      if (subtotalNum !== selectedLeadForQuote.estimated_value) {
        await supabase
          .from('crm_leads')
          .update({ estimated_value: subtotalNum, updated_at: new Date().toISOString() })
          .eq('id', selectedLeadForQuote.id);
      }

      setToast({
        show: true,
        title: isAr ? 'تم حفظ عرض السعر' : 'Quotation Updated',
        message: isAr
          ? `تم تحديث عرض السعر (${activeQuotation.quotation_number}) بنجاح.`
          : `Quotation (${activeQuotation.quotation_number}) details saved successfully.`,
        type: 'success'
      });

      setIsQuoteModalOpen(false);
      fetchLeads(true);
    } catch (err: any) {
      setToast({
        show: true,
        title: isAr ? 'خطأ' : 'Error',
        message: err.message || 'Failed to update quotation',
        type: 'error'
      });
    } finally {
      setIsSavingQuote(false);
    }
  };

  // ── Open Add / Edit Modal Helpers ─────────────────────────────────────────
  const handleOpenAddModal = () => {
    setEditingLead(null);
    setFormError(null);
    setLeadForm({
      contact_name: '',
      company_name: '',
      phone: '',
      email: '',
      source: 'Direct',
      services: [],
      owner: user?.user_metadata?.full_name || 'Staff Member',
      owner_id: user?.id || '',
      b2b_partner: 'None, direct client',
      ref_type: 'client',
      ref_name: '',
      ref_client_id: '',
      ref_phone: '',
      stage: 'new',
      estimated_value: '',
      probability: 10,
      expected_close: '',
      next_followup: '',
      priority: 'medium',
      notes: ''
    });
    setIsAddModalOpen(true);
  };

  const handleOpenEditModal = (lead: CRMLead) => {
    setEditingLead(lead);
    setFormError(null);
    const servs = lead.services && lead.services.length > 0
      ? lead.services
      : (lead.interested_service ? [lead.interested_service] : []);

    setLeadForm({
      contact_name: lead.contact_name || '',
      company_name: lead.company_name || '',
      phone: lead.phone || '',
      email: lead.email || '',
      source: lead.source || 'Direct',
      services: servs,
      owner: lead.owner || user?.user_metadata?.full_name || 'Staff Member',
      owner_id: lead.assigned_to || '',
      b2b_partner: lead.b2b_partner || 'None, direct client',
      ref_type: lead.referred_by?.type || 'client',
      ref_name: lead.referred_by?.name || '',
      ref_client_id: lead.referred_by?.client_id || '',
      ref_phone: lead.referred_by?.phone || '',
      stage: normalizeStage(lead.status),
      estimated_value: lead.estimated_value > 0 ? String(lead.estimated_value) : '',
      probability: typeof lead.probability === 'number' ? lead.probability : (STAGE_CONFIG[lead.status]?.probability ?? 10),
      expected_close: lead.expected_close || '',
      next_followup: lead.next_followup || '',
      priority: lead.priority || 'medium',
      notes: lead.user_notes || ''
    });
    setIsAddModalOpen(true);
  };

  // ── Create or Edit Lead with Strict Rules ─────────────────────────────────
  const handleSaveLead = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!leadForm.contact_name.trim()) {
      setFormError(isAr ? 'يرجى إدخال اسم جهة الاتصال' : 'Contact name is required');
      return;
    }
    // a country code on its own is not a phone number
    const phone = leadForm.phone.replace(/\D/g, '').length >= 8 ? leadForm.phone.trim() : '';
    if (leadForm.phone.trim() && !phone) {
      setFormError(isAr ? 'رقم الهاتف غير مكتمل' : 'The phone number is not complete');
      return;
    }
    if (!phone && !leadForm.email.trim()) {
      setFormError(isAr ? 'يرجى إدخال رقم الهاتف أو البريد الإلكتروني' : 'Provide at least phone or email');
      return;
    }

    const numericValue = parseFloat(leadForm.estimated_value) || 0;
    const selectedServices = leadForm.services || [];

    // A converted client stays Won. Others become Won in the Convert window, after saving.
    const locked = !!editingLead?.converted_client_id && editingLead.status === 'won';
    const convertAfter = !!editingLead && !editingLead.converted_client_id && leadForm.stage === 'won' && editingLead.status !== 'won';
    const stage: SalesStage = locked ? 'won' : convertAfter ? normalizeStage(editingLead!.status) : leadForm.stage;

    setIsSubmitting(true);
    try {
      // the same phone or email may already be a lead or a client
      if (!editingLead) {
        const [leadRows, clientRows] = await Promise.all([
          readAll('crm_leads', 'id, contact_name, company_name, phone, email'),
          readAll('clients'),
        ]);
        const digits = lastDigits(phone);
        const email = leadForm.email.trim().toLowerCase();
        const same = (r: any) => (digits.length === 8 && lastDigits(r.phone) === digits) || (!!email && String(r.email || '').trim().toLowerCase() === email);
        const lead = leadRows.rows.find(same);
        const client = clientRows.rows.find(same);
        const found = client ? `${isAr ? 'عميل' : 'client'} "${client.company_name}"` : lead ? `${isAr ? 'فرصة' : 'lead'} "${lead.company_name || lead.contact_name}"` : '';
        if (found && !window.confirm(isAr
          ? `هذا الهاتف أو البريد موجود بالفعل: ${found}. هل تضيفه مرة أخرى؟`
          : `This phone or email is already saved: ${found}.\n\nAdd it again?`)) return;
      }

      const isClosing = stage === 'won' || stage === 'lost';
      const closedAt = isClosing ? (editingLead?.closed_at || new Date().toISOString()) : null;

      // Activity log entry
      let currentLog = editingLead?.activity_log || [];
      if (!editingLead) {
        currentLog = [{
          id: `log-${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: 'Lead created',
          author: user?.user_metadata?.full_name || 'Staff'
        }];
      } else if (editingLead.status !== stage) {
        currentLog = [{
          id: `log-${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: `Stage changed from "${STAGE_CONFIG[editingLead.status]?.labelEn || editingLead.status}" to "${STAGE_CONFIG[stage]?.labelEn || stage}"`,
          author: user?.user_metadata?.full_name || 'Staff'
        }, ...currentLog];
      }

      const meta: LeadMetadata = {
        // keep what this form does not show: payments, recurring jobs and so on
        ...(editingLead ? parseLeadNotes(editingLead.notes).meta : {}),
        probability: Number(leadForm.probability) || (STAGE_CONFIG[stage]?.probability ?? 10),
        services: selectedServices,
        owner: leadForm.owner || user?.user_metadata?.full_name || 'Direct Sales',
        b2b_partner: leadForm.b2b_partner || 'None, direct client',
        referred_by: leadForm.source === 'Referral' && leadForm.ref_name.trim()
          ? {
              type: leadForm.ref_type,
              name: leadForm.ref_name.trim(),
              ...(leadForm.ref_type === 'client' && leadForm.ref_client_id ? { client_id: leadForm.ref_client_id } : {}),
              ...(leadForm.ref_type === 'person' && leadForm.ref_phone.trim() ? { phone: leadForm.ref_phone.trim() } : {}),
            }
          : undefined,
        expected_close: leadForm.expected_close || '',
        next_followup: leadForm.next_followup || '',
        closed_at: closedAt,
        delivery_status: editingLead?.delivery_status || 'not_started',
        completed_at: editingLead?.completed_at || null,
        activity_log: currentLog
      };

      const primaryService = selectedServices[0] || '';
      const matchedDept = departmentOfService(primaryService) || serviceDepartment(editingLead?.department_id) || null;

      // the owner is a real person, so the lead reaches their portal
      const ownerName = staff.find(x => x.id === leadForm.owner_id)?.name;
      if (ownerName) meta.owner = ownerName;
      const newOwner = !!leadForm.owner_id && leadForm.owner_id !== (editingLead?.assigned_to || '');
      // giving the lead to someone else is a hand-over: keep who did it
      if (newOwner && leadForm.owner_id !== user?.id) {
        meta.handed_by = { id: user?.id || '', name: myName || user?.user_metadata?.full_name || user?.email || 'CRM' };
        meta.handed_at = new Date().toISOString();
      }

      const encodedNotes = encodeLeadNotes(leadForm.notes.trim(), meta);
      const dbStatus = stage === 'won' ? 'accepted' : stage === 'lost' ? 'rejected' : stage;

      if (editingLead) {
        const { data: updated, error } = await supabase
          .from('crm_leads')
          .update({
            ...(newOwner ? { assigned_to: leadForm.owner_id } : {}),
            contact_name: leadForm.contact_name.trim(),
            company_name: leadForm.company_name.trim() || null,
            phone: phone || null,
            email: leadForm.email.trim() || null,
            source: leadForm.source,
            interested_service: primaryService,
            department_id: matchedDept,
            estimated_value: numericValue,
            priority: leadForm.priority,
            status: dbStatus,
            notes: encodedNotes,
            updated_at: new Date().toISOString()
          })
          .eq('id', editingLead.id)
          .select('id');

        if (error) throw error;
        if (!updated?.length) throw new Error(isAr ? 'لم يتم الحفظ. قد لا تملك الصلاحية.' : 'Not saved. You may not have permission.');

        if (convertAfter) {
          setConvertLead({
            ...editingLead,
            contact_name: leadForm.contact_name.trim(),
            company_name: leadForm.company_name.trim() || null,
            phone: phone || null,
            email: leadForm.email.trim() || null,
            interested_service: primaryService,
            services: selectedServices,
            department_id: matchedDept || '',
            estimated_value: numericValue,
            assigned_to: leadForm.owner_id || editingLead.assigned_to,
          });
        }

        setToast({
          show: true,
          title: isAr ? 'تم تحديث بيانات الفرصة' : 'Lead Updated Successfully',
          message: isAr ? `تم تحديث ملف (${leadForm.contact_name}) بنجاح.` : `Lead details for ${leadForm.contact_name} saved.`,
          type: 'success'
        });
      } else {
        const { data: inserted, error } = await supabase
          .from('crm_leads')
          .insert([{
            contact_name: leadForm.contact_name.trim(),
            company_name: leadForm.company_name.trim() || null,
            phone: phone || null,
            email: leadForm.email.trim() || null,
            source: leadForm.source,
            interested_service: primaryService,
            department_id: matchedDept,
            estimated_value: numericValue,
            priority: leadForm.priority,
            status: dbStatus,
            assigned_to: leadForm.owner_id || user?.id || null,
            notes: encodedNotes
          }])
          .select('id');

        if (error) throw error;
        if (!inserted?.length) throw new Error(isAr ? 'لم يتم الحفظ. قد لا تملك الصلاحية.' : 'Not saved. You may not have permission.');

        setToast({
          show: true,
          title: isAr ? 'تمت إضافة الفرصة بنجاح' : 'Lead Created Successfully',
          message: isAr ? 'تم تسجيل الفرصة بنجاح في خط الأنابيب.' : 'Lead has been added to the sales pipeline.',
          type: 'success'
        });
      }

      if (newOwner && leadForm.owner_id !== user?.id) {
        await sendWorkNotices([{
          recipientId: leadForm.owner_id,
          title: isAr ? 'فرصة جديدة لك' : 'A lead was given to you',
          message: leadForm.company_name.trim() || leadForm.contact_name.trim(),
        }]);
      }

      setIsAddModalOpen(false);
      setEditingLead(null);
      fetchLeads(true);
    } catch (err: any) {
      setFormError(err.message || 'Failed to save lead');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ── Delete Lead ────────────────────────────────────────────────────────────
  const handleDeleteLead = async (leadId: string) => {
    if (!window.confirm(isAr ? 'هل أنت متأكد من رغبتك في حذف سجل هذه الفرصة نهائياً؟' : 'Are you sure you want to permanently delete this lead?')) {
      return;
    }
    try {
      const { error } = await supabase.from('crm_leads').delete().eq('id', leadId);
      if (error) throw error;
      setToast({
        show: true,
        title: isAr ? 'تم حذف الفرصة' : 'Lead Deleted',
        message: isAr ? 'تم حذف سجل الفرصة نهائياً من خط الأنابيب.' : 'Lead record removed permanently.',
        type: 'success'
      });
      setIsAddModalOpen(false);
      setEditingLead(null);
      fetchLeads(true);
    } catch (err: any) {
      setToast({
        show: true,
        title: isAr ? 'خطأ' : 'Error',
        message: err.message || 'Could not delete lead',
        type: 'error'
      });
    }
  };

  // ── Step 2: Payment Ledger Helpers ─────────────────────────────────────────
  // ── Filtered Leads ─────────────────────────────────────────────────────────
  // Leads in view: everyone's, or only mine
  const scopedLeads = useMemo(() => (mine ? leads.filter(isMyLead) : leads), [leads, mine, isMyLead]);
  const waitingCalls = mine ? waitingList.filter(w => w.by === user?.id || w.to === user?.id).length : waitingList.length;

  // Won leads are dated by when they were converted, the others by when they were added
  const dayOfLead = (l: CRMLead) => {
    const stamp = l.status === 'won' ? (l.converted_at || l.closed_at || l.updated_at || l.created_at) : l.created_at;
    const d = new Date(stamp);
    return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const range = useMemo(() => {
    const n = new Date(); const y = n.getFullYear(); const m = n.getMonth();
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (period === 'month') return [iso(new Date(y, m, 1)), iso(new Date(y, m + 1, 0))];
    if (period === 'last_month') return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))];
    if (period === 'quarter') { const q = Math.floor(m / 3) * 3; return [iso(new Date(y, q, 1)), iso(new Date(y, q + 3, 0))]; }
    if (period === 'year') return [`${y}-01-01`, `${y}-12-31`];
    if (period === 'custom') return [fromDate, toDate];
    return ['', ''];
  }, [period, fromDate, toDate]);
  const viewLeads = useMemo(() => scopedLeads.filter(l => {
    const d = dayOfLead(l);
    if (range[0] && d < range[0]) return false;
    if (range[1] && d > range[1]) return false;
    if (ownerFilter !== 'all' && l.owner !== ownerFilter) return false;
    if (sourceFilter !== 'all' && (l.source || '') !== sourceFilter) return false;
    return true;
  }), [scopedLeads, range, ownerFilter, sourceFilter]);
  const convertedLeads = useMemo(() => viewLeads.filter(l => l.status === 'won'), [viewLeads]);
  // the Converted tab's search (the tab count stays the full number)
  const shownConverted = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return convertedLeads;
    return convertedLeads.filter(l => [l.contact_name, l.company_name, l.phone, l.email, (l as any).interested_service, l.owner]
      .some(v => String(v || '').toLowerCase().includes(q)));
  }, [convertedLeads, deferredQuery]);
  const ownerOptions = useMemo(() => Array.from(new Set(scopedLeads.map(l => l.owner).filter(Boolean))).sort(), [scopedLeads]);
  const sourceOptions = useMemo(() => Array.from(new Set(scopedLeads.map(l => l.source).filter(Boolean))).sort(), [scopedLeads]);
  useEffect(() => {
    let alive = true;
    wonValues(leads.map(l => ({ id: l.id, status: l.status, converted_client_id: l.converted_client_id, estimated_value: Number(l.estimated_value) || 0, work_ids: parseLeadNotes(l.notes).meta.work_ids })))
      .then(map => { if (alive) setWonValueMap(map); });
    return () => { alive = false; };
  }, [leads]);

  const filteredLeads = useMemo(() => {
    return viewLeads.filter(l => {
      const q = deferredQuery.toLowerCase();
      const matchesQuery = !deferredQuery ||
        l.contact_name.toLowerCase().includes(q) ||
        (l.company_name && l.company_name.toLowerCase().includes(q)) ||
        (l.email && l.email.toLowerCase().includes(q)) ||
        (l.phone && l.phone.includes(q)) ||
        l.interested_service.toLowerCase().includes(q) ||
        (l.owner && l.owner.toLowerCase().includes(q)) ||
        (l.b2b_partner && l.b2b_partner.toLowerCase().includes(q)) ||
        (l.services && l.services.some(s => s.toLowerCase().includes(q))) ||
        (l.user_notes && l.user_notes.toLowerCase().includes(q));

      const matchesDept = departmentFilter === 'all' || leadDepartment(l) === departmentFilter;
      const matchesPartner = partnerFilter === 'all' || (l.b2b_partner || 'None, direct client') === partnerFilter;

      // A lead that became a client lives in the client list now, not here
      const movedToClient = !!l.converted_client_id && l.status === 'won';

      return matchesQuery && matchesDept && matchesPartner && !movedToClient;
    });
  }, [viewLeads, deferredQuery, departmentFilter, partnerFilter]);

  // ── Stats Summary with Weighted Forecast & Win Rate ───────────────────────
  const stats = useMemo(() => {
    const total = viewLeads.length;
    const newCount = viewLeads.filter(l => l.status === 'new').length;
    const wonCount = viewLeads.filter(l => l.status === 'won').length;
    const lostCount = viewLeads.filter(l => l.status === 'lost').length;
    const openLeads = viewLeads.filter(l => l.status !== 'won' && l.status !== 'lost');

    const totalOpenPipeline = openLeads.reduce((acc, l) => acc + (Number(l.estimated_value) || 0), 0);
    const wonTotalValue = viewLeads.filter(l => l.status === 'won').reduce((acc, l) => acc + (wonValueMap[l.id] ?? (Number(l.estimated_value) || 0)), 0);

    const closedCount = wonCount + lostCount;
    const winRate = closedCount > 0 ? Math.round((wonCount / closedCount) * 100) : (total > 0 ? Math.round((wonCount / total) * 100) : 0);

    const overdueFollowups = openLeads.filter(l => isFollowUpOverdue(l.next_followup)).length;
    const tbdCount = openLeads.filter(l => !l.estimated_value || Number(l.estimated_value) <= 0).length;

    return {
      total,
      newCount,
      wonCount,
      lostCount,
      totalOpenPipeline,
      wonTotalValue,
      winRate,
      overdueFollowups,
      tbdCount
    };
  }, [viewLeads, wonValueMap]);

  // Leads a CRM person handed to sales (Mine = the ones I handed over)
  const handedLeads = useMemo(
    () => leads.filter(l => !!l.handed_by && (!mine || l.handed_by.id === user?.id)),
    [leads, mine, user?.id]
  );

  const wonLeads = useMemo(() => scopedLeads.filter(l => l.status === 'won'), [scopedLeads]);

  // Registered B2B partners, plus any name already saved on a lead
  const allAvailablePartners = useMemo(() => {
    const set = new Set<string>(['None, direct client', ...registeredPartners]);
    leads.forEach(l => {
      if (l.b2b_partner) set.add(l.b2b_partner);
    });
    return Array.from(set);
  }, [registeredPartners, leads]);

  const handleExportCSV = (targetLeads = leads, filenamePrefix = 'maisarah-crm-deals') => {
    const headers = ['ID', 'Contact Name', 'Company Name', 'Phone', 'Email', 'Source', 'Services', 'Department',
      'Deal Value (OMR)', 'Stage', 'Owner', 'B2B Partner', 'Next Follow-up Date', 'Created At', 'Notes'];

    const rows = targetLeads.map(l => [
      l.id,
      l.contact_name,
      l.company_name || '',
      l.phone || '',
      l.email || '',
      l.source || '',
      (l.services?.length ? l.services : [l.interested_service || '']).join('; '),
      leadDepartment(l) ? departmentName(leadDepartment(l), false) : '',
      (Number(l.estimated_value) || 0).toFixed(3),
      STAGE_CONFIG[l.status]?.labelEn || l.status,
      l.owner || '',
      l.b2b_partner || '',
      l.next_followup || '',
      l.created_at ? new Date(l.created_at).toISOString().split('T')[0] : '',
      (l.user_notes || '').replace(/[\r\n]+/g, ' '),
    ]);

    const csvContent = [
      headers.map(h => `"${h.replace(/"/g, '""')}"`).join(','),
      ...rows.map(row => row.map(val => `"${String(val).replace(/"/g, '""')}"`).join(','))
    ].join('\r\n');

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${filenamePrefix}-${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setToast({
      show: true,
      title: isAr ? 'تم تصدير ملف CSV بنجاح' : 'CSV Export Completed',
      message: isAr
        ? `تم تنزيل بيانات ${targetLeads.length} صفقة متضمنةً كافة التفاصيل المالية والخدمات.`
        : `Exported ${targetLeads.length} deals with complete financial and service data.`,
      type: 'success'
    });
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300" dir={isAr ? 'rtl' : 'ltr'}>

      {/* ── Toast Alert ─────────────────────────────────────────────────── */}
      {toast.show && (
        <div className={`fixed top-6 end-6 z-50 flex items-center gap-3 px-5 py-4 rounded-2xl shadow-2xl border backdrop-blur-md transition-all duration-300 animate-in fade-in slide-in-from-top-4 ${
            toast.type === 'success'
              ? 'bg-emerald-900/95 text-emerald-100 border-emerald-500/30'
              : toast.type === 'info'
              ? 'bg-blue-900/95 text-blue-100 border-blue-500/30'
              : 'bg-red-900/95 text-red-100 border-red-500/30'
          }`}>
          {toast.type === 'success' ? (
            <CheckCircle2 size={20} className="text-emerald-400 shrink-0" />
          ) : toast.type === 'info' ? (
            <AlertCircle size={20} className="text-blue-400 shrink-0" />
          ) : (
            <AlertCircle size={20} className="text-red-400 shrink-0" />
          )}
          <div>
            <p className="text-xs font-black uppercase tracking-wider">{toast.title}</p>
            <p className="text-xs font-semibold mt-0.5 text-white/90">{toast.message}</p>
          </div>
        </div>
      )}

      {/* ── Page header ─────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">{isAr ? 'الفرص والصفقات' : 'Lead Pipeline'}</h1>
          <p className="text-sm text-gray-500">{isAr ? 'من أول تواصل حتى التنفيذ والتحصيل' : 'From first contact to delivery and payment'}</p>
        </div>
        <div className="flex items-center gap-2">
          {!locked && <ScopeSwitch scope={scope} onChange={setScope} isAr={isAr} />}
          <button
            type="button"
            onClick={() => fetchLeads()}
            title={isAr ? 'تحديث' : 'Refresh'}
            className="h-10 w-10 inline-flex items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-600 hover:bg-gray-50 cursor-pointer"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          <button
            type="button"
            onClick={() => handleExportCSV()}
            className="h-10 inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
          >
            <Download size={15} />
            <span className="hidden sm:inline">{isAr ? 'تصدير CSV' : 'Export CSV'}</span>
          </button>
          <button
            type="button"
            onClick={handleOpenAddModal}
            className="h-10 inline-flex items-center gap-2 rounded-lg bg-[#A11212] px-4 text-sm font-medium text-white hover:bg-[#850e0e] cursor-pointer"
          >
            <Plus size={15} />
            {isAr ? 'إضافة صفقة' : 'Add lead'}
          </button>
        </div>
      </div>

      {/* ── Tabs ────────────────────────────────────────────────────────── */}
      <div className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-gray-200">
        {([
          { id: 'pipeline', label: isAr ? 'الصفقات' : 'Leads', count: scopedLeads.length },
          { id: 'converted', label: isAr ? 'المحوّلة' : 'Converted', count: convertedLeads.length },
          { id: 'handed', label: isAr ? 'المسلّمة' : 'Handed over', count: handedLeads.length },
          { id: 'calls', label: isAr ? 'مكالمات المبيعات' : 'Sales calls', count: waitingCalls },
          { id: 'delivery', label: isAr ? 'التنفيذ والمدفوعات' : 'Delivery & payments', count: stats.wonCount },
          { id: 'recurring', label: isAr ? 'الأعمال الدورية' : 'Repeating works', count: repeatingCount },
        ] as const).filter(t => !locked || (t.id !== 'handed' && t.id !== 'delivery')).map(t => {
          const active = activeTab === t.id || (t.id === 'pipeline' && activeTab === 'table');
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`-mb-px inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium cursor-pointer ${
                active ? 'border-[#A11212] text-[#A11212]' : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              {t.label}
              <span className="rounded-full bg-gray-100 px-2 text-xs text-gray-600">{t.count}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'calls' && <SalesCalls isAr={isAr} mineOnly={mine} />}

      {/* ── Period, sales person and source ─────────────────────────────── */}
      {(activeTab === 'pipeline' || activeTab === 'table' || activeTab === 'converted') && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {activeTab === 'converted' && (
            <div className="relative min-w-[200px] flex-1">
              <Search size={14} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder={isAr ? 'بحث بالاسم أو الشركة أو الخدمة...' : 'Search lead, company, service...'}
                aria-label={isAr ? 'بحث' : 'Search'}
                className="w-full rounded-md border border-gray-300 bg-white px-2.5 py-2 ps-8 font-medium text-gray-700 outline-none focus:border-[#A11212]"
              />
            </div>
          )}
          <select value={period} onChange={e => setPeriod(e.target.value as typeof period)} aria-label={isAr ? 'الفترة' : 'Period'} className="rounded-md border border-gray-300 bg-white px-2.5 py-2 font-medium text-gray-700 outline-none focus:border-[#A11212]">
            <option value="all">{isAr ? 'كل الفترات' : 'All time'}</option>
            <option value="month">{isAr ? 'هذا الشهر' : 'This month'}</option>
            <option value="last_month">{isAr ? 'الشهر الماضي' : 'Last month'}</option>
            <option value="quarter">{isAr ? 'هذا الربع' : 'This quarter'}</option>
            <option value="year">{isAr ? 'هذه السنة' : 'This year'}</option>
            <option value="custom">{isAr ? 'فترة مخصصة' : 'Custom range'}</option>
          </select>
          {period === 'custom' && (
            <>
              <input type="date" value={fromDate} max={toDate || undefined} onChange={e => setFromDate(e.target.value)} aria-label={isAr ? 'من' : 'From'} className="rounded-md border border-gray-300 bg-white px-2.5 py-2 font-medium text-gray-700 outline-none focus:border-[#A11212]" />
              <input type="date" value={toDate} min={fromDate || undefined} onChange={e => setToDate(e.target.value)} aria-label={isAr ? 'إلى' : 'To'} className="rounded-md border border-gray-300 bg-white px-2.5 py-2 font-medium text-gray-700 outline-none focus:border-[#A11212]" />
            </>
          )}
          <select value={ownerFilter} onChange={e => setOwnerFilter(e.target.value)} aria-label={isAr ? 'مندوب المبيعات' : 'Sales person'} className="rounded-md border border-gray-300 bg-white px-2.5 py-2 font-medium text-gray-700 outline-none focus:border-[#A11212]">
            <option value="all">{isAr ? 'كل المسؤولين' : 'All sales people'}</option>
            {ownerOptions.map(o => <option key={o} value={o}>{o}</option>)}
          </select>
          <select value={sourceFilter} onChange={e => setSourceFilter(e.target.value)} aria-label={isAr ? 'المصدر' : 'Source'} className="rounded-md border border-gray-300 bg-white px-2.5 py-2 font-medium text-gray-700 outline-none focus:border-[#A11212]">
            <option value="all">{isAr ? 'كل المصادر' : 'All sources'}</option>
            {sourceOptions.map(o => <option key={o} value={o}>{o}</option>)}
          </select>
          {(period !== 'all' || ownerFilter !== 'all' || sourceFilter !== 'all') && (
            <button type="button" className="cursor-pointer font-bold text-[#A11212]" onClick={() => { setPeriod('all'); setFromDate(''); setToDate(''); setOwnerFilter('all'); setSourceFilter('all'); }}>{isAr ? 'مسح الفلاتر' : 'Clear filters'}</button>
          )}
        </div>
      )}

      {activeTab === 'converted' && (
        <ConvertedLeads leads={shownConverted} values={wonValueMap} isAr={isAr} onOpenClient={id => navigate(`/crm/clients/${id}`)} onConvert={handleDirectConvertLead} />
      )}

      {/* ── Pipeline figures (the other tabs have their own) ───────────── */}
      {(activeTab === 'pipeline' || activeTab === 'table') && (
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 rtl:divide-x-reverse divide-gray-100 rounded-xl border border-gray-200 bg-white">
          {[
            {
              label: isAr ? 'الصفقات المفتوحة' : 'Open pipeline',
              value: `OMR ${formatOMR(stats.totalOpenPipeline)}`,
              note: stats.tbdCount > 0 ? (isAr ? `${stats.tbdCount} قيد التسعير` : `${stats.tbdCount} without a price`) : ''
            },
            { label: isAr ? 'الإيراد المكسوب' : 'Won', value: `OMR ${formatOMR(stats.wonTotalValue)}`, note: `${stats.wonCount} ${isAr ? 'صفقة' : 'deals'}` },
            { label: isAr ? 'معدل النجاح' : 'Win rate', value: `${stats.winRate}%`, note: `${stats.wonCount}/${stats.wonCount + stats.lostCount} ${isAr ? 'مغلقة' : 'closed'}` },
            { label: isAr ? 'متابعات متأخرة' : 'Overdue follow-ups', value: String(stats.overdueFollowups), note: stats.overdueFollowups > 0 ? (isAr ? 'اضغط للعرض' : 'Click to view') : '', alert: stats.overdueFollowups > 0, open: stats.overdueFollowups > 0 },
          ].map(k => (
            <div
              key={k.label}
              className={`px-4 py-3 ${(k as any).open ? 'cursor-pointer hover:bg-red-50/40' : ''}`}
              {...((k as any).open ? {
                role: 'button',
                tabIndex: 0,
                onClick: () => { setOverdueOnly(true); setActiveTab('table'); },
                onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter') { setOverdueOnly(true); setActiveTab('table'); } },
              } : {})}
            >
              <p className="text-xs text-gray-500">{k.label}</p>
              <p className={`mt-1 text-lg font-semibold ${k.alert ? 'text-[#A11212]' : 'text-gray-900'}`}>{k.value}</p>
              {k.note && <p className="text-xs text-gray-400">{k.note}</p>}
            </div>
          ))}
        </div>
      )}

      {/* ── Board and list ───────────────────────────────────────────────── */}
      {(activeTab === 'pipeline' || activeTab === 'table') && (() => {
        const handlers = {
          onStage: handleUpdateStatus,
          onFollowUp: handleSetFollowUp,
          onEdit: handleOpenEditModal,
          onQuote: handleOpenQuotationModal,
          onConvert: handleDirectConvertLead,
          onPortal: handleOpenProvisionModal,
          onAssign: (lead: CRMLead) => navigate(`/crm/combo/${lead.converted_client_id}`),
          onHandOver: (lead: CRMLead) => { setHandOver(lead); setHandOverTo(''); setHandOverNote(''); },
        };
        const isAudit = isAuditLead;
        const field = 'rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs font-medium text-gray-700 outline-none focus:border-[#A11212]';
        const toolbar = (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search size={14} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder={isAr ? 'بحث بالاسم أو الشركة أو الخدمة...' : 'Search lead, company, service...'}
                className={`${field} w-full ps-8`}
              />
            </div>
            <select value={departmentFilter} onChange={e => setDepartmentFilter(e.target.value)} aria-label={isAr ? 'القسم' : 'Department'} className={field}>
              <option value="all">{isAr ? 'جميع الأقسام' : 'All Departments'}</option>
              {SERVICE_DEPARTMENT_IDS.map(id => <option key={id} value={id}>{departmentName(id, isAr)}</option>)}
            </select>
            {leads.some(l => l.b2b_partner && l.b2b_partner !== 'None, direct client') && (
              <select value={partnerFilter} onChange={e => setPartnerFilter(e.target.value)} aria-label={isAr ? 'الشريك' : 'Partner'} className={field}>
                <option value="all">{isAr ? 'جميع الشركاء' : 'All Partners'}</option>
                {allAvailablePartners.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
            )}
            <div className="flex rounded-md bg-gray-100 p-0.5">
              {([['pipeline', isAr ? 'اللوحة' : 'Board'], ['table', isAr ? 'القائمة' : 'List']] as const).map(([id, label]) => (
                <button key={id} type="button" onClick={() => setActiveTab(id)}
                  className={`cursor-pointer rounded px-3 py-1.5 text-xs font-bold ${activeTab === id ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-500 hover:text-gray-900'}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        );
        return activeTab === 'pipeline' ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-gray-200 bg-white p-3">{toolbar}</div>
            <LeadsBoard {...handlers} leads={filteredLeads} quotationsMap={quotationsMap} isAr={isAr} isAudit={isAudit} />
          </div>
        ) : (
          <LeadsTable
            {...handlers}
            leads={filteredLeads}
            quotationsMap={quotationsMap}
            isAr={isAr}
            isAudit={isAudit}
            toolbar={toolbar}
            deptLabel={lead => { const id = leadDepartment(lead); return id ? departmentName(id, isAr) : ''; }}
            overdueOnly={overdueOnly}
            onClearOverdue={() => setOverdueOnly(false)}
          />
        );
      })()}

      {convertLead && (
        <ConvertLeadModal
          lead={convertLead}
          isAr={isAr}
          failure={convertFailure}
          onClose={() => { setConvertLead(null); setConvertFailure(''); fetchLeads(true); }}
          onConfirm={confirmConvert}
          onAssignMore={clientId => { setConvertLead(null); navigate(`/crm/combo/${clientId}`); }}
        />
      )}

      {activeTab === 'handed' && (
        <HandedOverLeads
          leads={handedLeads}
          quotationsMap={quotationsMap}
          isAr={isAr}
          onOpenClient={id => navigate(`/crm/clients/${id}`)}
          onOpenLead={handleOpenEditModal}
        />
      )}

      {activeTab === 'delivery' && (
        <DeliveryPayments
          leads={wonLeads}
          isAr={isAr}
          onConvert={handleDirectConvertLead}
          onAssign={clientId => navigate(`/crm/combo/${clientId}`)}
        />
      )}

      {activeTab === 'recurring' && (
        <RepeatingWorks
          staff={staff}
          isAr={isAr}
          isMine={mine ? isMyWork : undefined}
          onCount={setRepeatingCount}
          onAssign={clientId => navigate(`/crm/combo/${clientId}`)}
        />
      )}

      {/* ── MODAL: PROVISION PORTAL ACCESS & CLUB INVITE (PHASE 4 STEP 2) ─── */}
      {handOver && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-4" onMouseDown={e => { if (e.target === e.currentTarget && !handOverBusy) setHandOver(null); }}>
          <div className="w-full max-w-md space-y-4 rounded-xl bg-white p-5 shadow-2xl" dir={isAr ? 'rtl' : 'ltr'} role="dialog" aria-modal="true">
            <div>
              <h3 className="text-base font-bold text-gray-900">{isAr ? 'تسليم لموظف مبيعات' : 'Hand over to sales'}</h3>
              <p className="text-xs text-gray-500">{handOver.company_name || handOver.contact_name}</p>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-gray-600">{isAr ? 'موظف المبيعات' : 'Sales person'}</label>
              <select value={handOverTo} onChange={e => setHandOverTo(e.target.value)} className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]">
                <option value="">{isAr ? 'اختر...' : 'Choose…'}</option>
                {salesPeople.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              {salesPeople.length === 0 && <p className="mt-1 text-xs text-amber-700">{isAr ? 'لا يوجد موظفو مبيعات.' : 'There are no sales people yet.'}</p>}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-gray-600">{isAr ? 'ملاحظة للموظف (اختياري)' : 'Note for them (optional)'}</label>
              <textarea value={handOverNote} onChange={e => setHandOverNote(e.target.value)} rows={3} placeholder={isAr ? 'مثال: العميل يريد تقديم الضريبة، اتصل به غداً' : 'e.g. Wants VAT filing, call him tomorrow'} className="w-full resize-none rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-[#A11212]" />
            </div>
            <p className="text-xs text-gray-500">{isAr ? 'ستبقى الفرصة ضمن "خاصتي" لديك مع علامة التسليم.' : 'The lead stays in your "Mine" view, marked as handed over.'}</p>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={handOverBusy} onClick={() => setHandOver(null)} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 cursor-pointer">{isAr ? 'إلغاء' : 'Cancel'}</button>
              <button type="button" disabled={handOverBusy || !handOverTo} onClick={confirmHandOver} className="rounded-lg bg-[#A11212] px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50 cursor-pointer">
                {handOverBusy ? (isAr ? 'جارٍ التسليم…' : 'Handing over…') : (isAr ? 'تسليم' : 'Hand over')}
              </button>
            </div>
          </div>
        </div>
      )}

      {isProvisionModalOpen && selectedLeadForProvision && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl border border-gray-100 overflow-hidden my-8" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="p-6 border-b border-gray-100 flex items-center justify-between bg-gradient-to-r from-red-50 to-amber-50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[#A11212] text-white flex items-center justify-center font-black shadow-md shadow-[#A11212]/20">
                  <Award size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-gray-900">
                    {isAr ? 'تفعيل بوابة العميل وبطاقة نادي ميسرة' : 'Provision Portal & Business Club Card'}
                  </h3>
                  <p className="text-xs text-gray-500 font-medium">
                    {selectedLeadForProvision.contact_name} {selectedLeadForProvision.company_name ? `• ${selectedLeadForProvision.company_name}` : ''}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsProvisionModalOpen(false)}
                className="p-2 hover:bg-gray-200 rounded-full transition-colors text-gray-400"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleExecuteProvision} className="p-6 space-y-4">
              {/* Success Result Box */}
              {provisionResult?.success && (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-2 text-emerald-900">
                  <div className="flex items-center gap-2 font-black text-xs">
                    <CheckCircle2 size={16} className="text-emerald-600" />
                    <span>{isAr ? 'تم تفعيل العضوية وإرسال البريد بنجاح!' : 'Member Account & Card Activated!'}</span>
                  </div>
                  <div className="bg-white/80 p-3 rounded-xl text-xs space-y-1 font-semibold border border-emerald-200/50">
                    <p><strong>{isAr ? 'رقم العضوية:' : 'Membership ID:'}</strong> <span className="font-mono text-[#A11212] font-black">{provisionResult.membershipNumber}</span></p>
                    {provisionResult.isClient
                      ? <p><strong>{isAr ? 'كلمة المرور المؤقتة:' : 'Temp Password:'}</strong> <span className="font-mono bg-gray-100 px-1.5 py-0.5 rounded font-bold">{provisionResult.temporaryPassword}</span></p>
                      : <p><strong>{isAr ? 'الدخول:' : 'Sign in:'}</strong> {isAr ? 'برمز عبر البريد في' : 'with an email code at'} <bdi dir="ltr">club.maisarah.net</bdi></p>}
                    <p><strong>{isAr ? 'حالة الإرسال:' : 'Email Status:'}</strong> {provisionResult.emailSent ? (isAr ? 'تم إرسال بريد الترحيب بنجاح ✅' : 'Welcome Email Dispatched via Resend ✅') : (isAr ? 'جاهز (محاكاة محلية)' : 'Ready (Mock fallback)')}</p>
                  </div>
                </div>
              )}

              {provisionResult?.error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-bold flex items-center gap-2">
                  <AlertCircle size={15} />
                  <span>{provisionResult.error}</span>
                </div>
              )}

              {/* Recipient Details */}
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                    {isAr ? 'البريد الإلكتروني المستلم *' : 'Recipient Email Address *'}
                  </label>
                  <input
                    type="email"
                    required
                    value={provisionEmail}
                    onChange={e => setProvisionEmail(e.target.value)}
                    placeholder="client@company.om"
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  />
                </div>
              </div>

              {/* Privilege Highlights */}
              <div className="bg-gray-50 p-3.5 rounded-2xl border border-gray-200/70 text-[11px] space-y-1.5 text-gray-700 font-medium">
                <p className="font-bold text-gray-900">{isAr ? 'ماذا سيتلقى العضو عند الإرسال؟' : 'What happens upon provisioning?'}</p>
                <p>• {isAr ? 'إنشاء حساب مستخدم في Supabase Auth مع صلاحية عميل (Client).' : 'Creates Supabase Auth credentials for the client.'}</p>
                <p>• {isAr ? 'إصدار بطاقة عضوية رقمية فريدة في نادي ميسرة للأعمال مع 100 نقطة ترحيبية.' : 'Generates a unique digital membership ID (MBC-2026-XXXX) with 100 welcome points.'}</p>
                <p>• {selectedLeadForProvision?.status === 'accepted' || selectedLeadForProvision?.converted_client_id
                  ? (isAr ? 'إرسال بريد إلكتروني ترحيبي متجاوب مع الهواتف يحتوي على رابط البوابة وكلمة المرور المؤقتة.' : 'Dispatches a mobile-responsive welcome email with portal login credentials and temporary password.')
                  : (isAr ? 'إرسال بريد ترحيبي برابط النادي. يدخل العضو برمز عبر البريد بدون كلمة مرور.' : 'Sends a welcome email with the Club link. The member signs in with an email code, no password.')}</p>
              </div>

              {/* Action Buttons */}
              <div className="flex gap-3 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsProvisionModalOpen(false)}
                  className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 py-3 rounded-xl font-black text-xs uppercase"
                >
                  {isAr ? 'إغلاق' : 'Close'}
                </button>
                <button
                  type="submit"
                  disabled={isProvisioning}
                  className="flex-1 bg-[#A11212] hover:bg-[#850e0e] text-white py-3 rounded-xl font-black text-xs uppercase transition-all shadow-md shadow-[#A11212]/20 disabled:opacity-50"
                >
                  {isProvisioning ? (isAr ? 'جاري التفعيل والإرسال...' : 'Provisioning...') : (isAr ? 'تفعيل وإرسال الدعوة ✉️' : 'Activate & Send Invite ✉️')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL: VIEW / EDIT QUOTATION OR ENGAGEMENT LETTER (STEPS 3 & 4) ── */}
      {isQuoteModalOpen && activeQuotation && selectedLeadForQuote && (() => {
        const isAuditDoc = isAuditLead(selectedLeadForQuote);

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/60 backdrop-blur-sm p-4 overflow-y-auto">
            <div className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl border border-gray-100 overflow-hidden my-8" dir={isAr ? 'rtl' : 'ltr'}>
              <div className={`p-6 border-b border-gray-100 flex items-center justify-between ${isAuditDoc ? 'bg-amber-50/70 border-amber-100' : 'bg-purple-50/50'}`}>
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-2xl flex items-center justify-center font-black ${isAuditDoc ? 'bg-amber-200 text-amber-900 shadow-xs shadow-amber-300' : 'bg-purple-100 text-purple-800'}`}>
                    {isAuditDoc ? <Award size={20} /> : <FileText size={20} />}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-black text-gray-900">
                        {isAuditDoc
                          ? (isAr ? 'خطاب ارتباط تدقيق الحسابات' : 'Audit Engagement Letter (EL)')
                          : (isAr ? 'عرض وتعديل عرض السعر' : 'Quotation Proposal')}
                      </h3>
                      <span className={`font-mono text-xs font-black px-2.5 py-0.5 rounded-full ${isAuditDoc ? 'bg-amber-200 text-amber-950 border border-amber-300' : 'bg-purple-200/80 text-purple-900'}`}>
                        {activeQuotation.quotation_number}
                      </span>
                    </div>
                    <p className="text-xs text-gray-500 font-medium mt-0.5">
                      {selectedLeadForQuote.contact_name} {selectedLeadForQuote.company_name ? `• ${selectedLeadForQuote.company_name}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {isAuditDoc && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedEngagementClient({
                          clientName: selectedLeadForQuote.contact_name,
                          companyName: selectedLeadForQuote.company_name || selectedLeadForQuote.contact_name,
                          crNumber: (selectedLeadForQuote as any).cr_number || '',
                          email: selectedLeadForQuote.email || '',
                          phone: selectedLeadForQuote.phone || '',
                          serviceType: 'Annual Statutory Audit',
                          totalAmount: quoteForm.total_amount,
                          quoteNumber: activeQuotation.quotation_number,
                        });
                        setIsEngagementStudioOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#800000] hover:bg-[#600000] text-white rounded-xl text-xs font-black shadow-sm transition-all cursor-pointer"
                      title={isAr ? 'فتح استوديو خطاب الارتباط المكون من صفحتين مطابق للنموذج الرسمي' : 'Open 2-Page Official Engagement Letter Studio'}
                    >
                      <Award size={14} className="text-amber-300" />
                      <span>{isAr ? 'استوديو خطاب الارتباط (2-Page)' : '2-Page Audit Letter'}</span>
                    </button>
                  )}
                  <button
                    onClick={() => setIsQuoteModalOpen(false)}
                    className="p-2 hover:bg-gray-200 rounded-full transition-colors text-gray-400"
                  >
                    ✕
                  </button>
                </div>
              </div>

              <form onSubmit={handleSaveQuotation} className="p-6 space-y-4">
                <div>
                  <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                    {isAuditDoc
                      ? (isAr ? 'موضوع خطاب الارتباط والخدمة التدقيقية *' : 'Engagement Letter Subject / Audit Service *')
                      : (isAr ? 'عنوان عرض السعر والخدمة *' : 'Quotation Title / Service *')}
                  </label>
                  <input
                    type="text"
                    required
                    value={quoteForm.title}
                    onChange={e => setQuoteForm({ ...quoteForm, title: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">{isAr ? 'الأتعاب (OMR)' : 'Fee (OMR)'}</label>
                  <NumericInput
                    step="0.001"
                    min="0"
                    required
                    placeholder="0.000"
                    value={quoteForm.subtotal}
                    onValueChange={fee => setQuoteForm({ ...quoteForm, subtotal: fee, total_amount: fee })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                    {isAuditDoc
                      ? (isAr ? 'نطاق ومسؤوليات التدقيق (Audit Scope of Work)' : 'Statutory Audit Scope of Work & Responsibilities')
                      : (isAr ? 'نطاق العمل والتفاصيل الفنية (Scope of Work)' : 'Detailed Scope of Work & Deliverables')}
                  </label>
                  <textarea
                    rows={3}
                    value={quoteForm.service_details}
                    onChange={e => setQuoteForm({ ...quoteForm, service_details: e.target.value })}
                    placeholder={isAr ? 'أدخل تفاصيل ومخرجات الخدمة المتفق عليها...' : 'Describe service deliverables and milestones...'}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                      {isAuditDoc
                        ? (isAr ? 'حالة خطاب الارتباط' : 'Engagement Letter Status')
                        : (isAr ? 'حالة عرض السعر (Quotation Status)' : 'Proposal Status')}
                    </label>
                    <select
                      value={quoteForm.status}
                      onChange={e => setQuoteForm({ ...quoteForm, status: e.target.value as QuotationStatus })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                    >
                      <option value="draft">{isAr ? 'مسودة (Draft)' : 'Draft'}</option>
                      <option value="sent">{isAr ? 'تم الإرسال للعميل (Sent)' : 'Sent to Client'}</option>
                      {quoteForm.status === 'accepted' && <option value="accepted">{isAr ? 'مقبول' : 'Accepted'}</option>}
                      <option value="rejected">{isAr ? 'مرفوض (Rejected)' : 'Rejected'}</option>
                      <option value="expired">{isAr ? 'منتهي الصلاحية (Expired)' : 'Expired'}</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                      {isAr ? 'تاريخ استحقاق / انتهاء الصلاحية' : 'Valid Until / Target Due Date'}
                    </label>
                    <input
                      type="date"
                      value={quoteForm.valid_until}
                      onChange={e => setQuoteForm({ ...quoteForm, valid_until: e.target.value })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                    {isAuditDoc
                      ? (isAr ? 'شروط وأحكام خطاب الارتباط (Engagement Terms & Standards)' : 'Engagement Terms, ISA Standards & Responsibilities')
                      : (isAr ? 'الشروط والأحكام (Terms & Conditions)' : 'Terms & Conditions')}
                  </label>
                  <textarea
                    rows={2}
                    value={quoteForm.terms_conditions}
                    onChange={e => setQuoteForm({ ...quoteForm, terms_conditions: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  />
                </div>

                <div className="flex gap-3 pt-3 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => setIsQuoteModalOpen(false)}
                    className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 py-3 rounded-xl font-black text-xs uppercase"
                  >
                    {isAr ? 'إغلاق' : 'Close'}
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingQuote}
                    className="flex-1 text-white py-3 rounded-xl font-black text-xs uppercase transition-all shadow-md disabled:opacity-50 cursor-pointer bg-[#A11212] hover:bg-[#800e0e] shadow-[#A11212]/20"
                  >
                    {isSavingQuote ? (isAr ? 'جاري الحفظ...' : 'Saving...') : (isAr ? 'حفظ التغييرات' : 'Save Document')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* ── MODAL: ADD / EDIT LEAD RECORD ──────────────────────────────── */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl border border-gray-100 overflow-hidden my-8 max-h-[92vh] flex flex-col" dir={isAr ? 'rtl' : 'ltr'}>
            {/* Modal Header */}
            <div className="p-6 border-b border-gray-100 flex items-center justify-between bg-gradient-to-r from-red-50/50 to-gray-50/50 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[#A11212]/10 text-[#A11212] flex items-center justify-center font-black shrink-0">
                  {editingLead ? <Edit2 size={20} /> : <UserPlus size={20} />}
                </div>
                <div>
                  <h3 className="text-base font-black text-gray-900">
                    {editingLead
                      ? (isAr ? 'تعديل تفاصيل الصفقة والعميل' : 'Edit Deal & Lead Record')
                      : (isAr ? 'تسجيل صفقة / فرصة جديدة' : 'Add New Lead / Deal')}
                  </h3>
                  <p className="text-xs text-gray-500 font-medium">
                    {editingLead
                      ? (editingLead.company_name || editingLead.contact_name)
                      : (isAr ? 'أدخل بيانات التواصل والخدمات المطلوبة' : 'Capture prospective client contact and requested services')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsAddModalOpen(false);
                  setEditingLead(null);
                }}
                className="p-2 hover:bg-gray-200 rounded-full transition-colors text-gray-400 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Error Banner */}
            {formError && (
              <div className="mx-6 mt-4 p-3.5 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-800 font-bold flex items-start gap-2.5 shrink-0">
                <AlertCircle size={16} className="text-red-600 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            {/* Form Body - Scrollable */}
            <form onSubmit={handleSaveLead} className="p-6 space-y-5 overflow-y-auto flex-1">
              {/* Section 1: Client Details */}
              <div className="space-y-3">
                <div className="text-[11px] font-black uppercase text-gray-400 tracking-wider flex items-center gap-1.5">
                  <Building2 size={13} className="text-gray-500" />
                  <span>{isAr ? 'بيانات العميل والجهة' : 'Client & Entity Details'}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-black text-gray-700 uppercase mb-1">
                      {isAr ? 'اسم الشركة / المؤسسة' : 'Company / Business Entity'}
                    </label>
                    <input
                      type="text"
                      value={leadForm.company_name}
                      onChange={e => setLeadForm({ ...leadForm, company_name: e.target.value })}
                      placeholder={isAr ? 'مثال: شركة مسقط للخدمات ش.م.م' : 'e.g. Muscat Services LLC'}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-black text-gray-700 uppercase mb-1">
                      {isAr ? 'اسم جهة الاتصال *' : 'Contact Person *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={leadForm.contact_name}
                      onChange={e => setLeadForm({ ...leadForm, contact_name: e.target.value })}
                      placeholder={isAr ? 'مثال: سالم البوسعيدي' : 'e.g. Salim Al-Busaidi'}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-black text-gray-700 uppercase mb-1">
                      {isAr ? 'رقم الهاتف / واتساب (أو البريد)' : 'Phone / WhatsApp (or email)'}
                    </label>
                    <PhoneInputWithCode
                      value={leadForm.phone}
                      onChange={val => setLeadForm({ ...leadForm, phone: val })}
                      selectClassName="px-2 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 focus:outline-none focus:border-[#A11212] shrink-0 cursor-pointer"
                      inputClassName="flex-1 min-w-0 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-black text-gray-700 uppercase mb-1">
                      {isAr ? 'البريد الإلكتروني' : 'Email Address'}
                    </label>
                    <input
                      type="email"
                      value={leadForm.email}
                      onChange={e => setLeadForm({ ...leadForm, email: e.target.value })}
                      placeholder="client@company.om"
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                    />
                  </div>
                </div>
                {!editingLead && (
                  <LeadDuplicateList
                    isAr={isAr}
                    {...leadDuplicates}
                    onOpenLead={id => {
                      const found = leads.find(l => l.id === id);
                      if (found) handleOpenEditModal(found);
                    }}
                    onOpenClient={id => { setIsAddModalOpen(false); navigate(`/crm/clients/${id}`); }}
                  />
                )}
              </div>

              {/* Section 2: Services (Tick as many as apply or leave empty for "To be decided") */}
              <div className="space-y-2 pt-2 border-t border-gray-100">
                <div className="flex items-center justify-between">
                  <div className="text-[11px] font-black uppercase text-gray-400 tracking-wider flex items-center gap-1.5">
                    <Tag size={13} className="text-gray-500" />
                    <span>{isAr ? 'الخدمات المطلوبة' : 'Services'}</span>
                  </div>
                  <span className="text-[10px] text-gray-400 font-semibold">
                    {leadForm.services.length === 0
                      ? (isAr ? 'متروكة فارغة = السعر لم يحدد بعد' : 'Empty = To be decided')
                      : `${leadForm.services.length} ${isAr ? 'محددة' : 'selected'}`}
                  </span>
                </div>
                <ServiceMultiSelect isAr={isAr} value={leadForm.services} onChange={services => setLeadForm(prev => ({ ...prev, services }))} />
              </div>

              {/* Section 3: Lead Source, Owner & B2B Partner */}
              <div className="space-y-3 pt-2 border-t border-gray-100">
                <div className="text-[11px] font-black uppercase text-gray-400 tracking-wider flex items-center gap-1.5">
                  <Briefcase size={13} className="text-gray-500" />
                  <span>{isAr ? 'المسؤول والشريك والمصدر' : 'Source, Owner & B2B Partner'}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-black text-gray-700 uppercase mb-1">
                      {isAr ? 'مصدر الفرصة' : 'Lead Source'}
                    </label>
                    <select
                      value={leadForm.source}
                      onChange={e => setLeadForm({ ...leadForm, source: e.target.value })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                    >
                      {!SPEC_SOURCES.some(s => s.id === leadForm.source) && <option value={leadForm.source}>{leadForm.source}</option>}
                      {SPEC_SOURCES.map(s => (
                        <option key={s.id} value={s.id}>{isAr ? s.ar : s.en}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-black text-gray-700 uppercase mb-1">
                      {isAr ? 'مسؤول المبيعات (Owner)' : 'Owner (Salesperson)'}
                    </label>
                    <select
                      value={leadForm.owner_id}
                      onChange={e => setLeadForm({ ...leadForm, owner_id: e.target.value })}
                      aria-label={isAr ? 'مسؤول المبيعات' : 'Owner'}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                    >
                      {!staff.some(x => x.id === leadForm.owner_id) && <option value={leadForm.owner_id}>{leadForm.owner || (isAr ? 'غير محدد' : 'Not set')}</option>}
                      {staff
                        .filter(x => x.id === leadForm.owner_id || x.id === user?.id || x.roles.includes('sales') || x.roles.includes('crm'))
                        .map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-black text-gray-700 uppercase mb-1">
                      {isAr ? 'الشريك التجاري (B2B)' : 'B2B Partner'}
                    </label>
                    <select
                      value={leadForm.b2b_partner}
                      onChange={e => setLeadForm({ ...leadForm, b2b_partner: e.target.value })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                    >
                      {allAvailablePartners.map(partner => (
                        <option key={partner} value={partner}>
                          {partner === 'None, direct client' ? (isAr ? 'لا يوجد (عميل مباشر)' : 'None, direct client') : partner}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {leadForm.source === 'Referral' && (
                  <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3 space-y-3">
                    <p className="text-[11px] font-black text-gray-700 uppercase">{isAr ? 'من أحال هذه الفرصة؟' : 'Referred by'}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {([
                        { id: 'client', en: 'Existing client', ar: 'عميل حالي' },
                        { id: 'partner', en: 'B2B partner', ar: 'شريك B2B' },
                        { id: 'person', en: 'Other person', ar: 'شخص آخر' },
                      ] as const).map(o => (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() => setLeadForm({ ...leadForm, ref_type: o.id, ref_name: '', ref_client_id: '', ref_phone: '' })}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${leadForm.ref_type === o.id ? 'bg-[#A11212] text-white border-[#A11212]' : 'bg-white text-gray-700 border-gray-200 hover:border-gray-300'}`}
                        >
                          {isAr ? o.ar : o.en}
                        </button>
                      ))}
                    </div>

                    {leadForm.ref_type === 'client' && (
                      <div>
                        <input
                          type="text"
                          list="referral-clients-list"
                          value={leadForm.ref_name}
                          onChange={e => {
                            const name = e.target.value;
                            const found = referralClients.find(c => c.name === name);
                            setLeadForm({ ...leadForm, ref_name: name, ref_client_id: found?.id || '' });
                          }}
                          placeholder={isAr ? 'ابحث عن عميل...' : 'Search a client...'}
                          className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                        />
                        <datalist id="referral-clients-list">
                          {referralClients.map(c => <option key={c.id} value={c.name} />)}
                        </datalist>
                        {leadForm.ref_name && !leadForm.ref_client_id && (
                          <p className="text-[10px] text-amber-600 mt-1">{isAr ? 'لم يتم ربطه بعميل مسجل، سيُحفظ كاسم فقط.' : 'Not matched to a registered client. It will be saved as a name only.'}</p>
                        )}
                      </div>
                    )}

                    {leadForm.ref_type === 'partner' && (
                      <select
                        value={leadForm.ref_name}
                        onChange={e => setLeadForm({ ...leadForm, ref_name: e.target.value, b2b_partner: e.target.value || 'None, direct client' })}
                        className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                      >
                        <option value="">{isAr ? '— اختر الشريك —' : '— Select partner —'}</option>
                        {allAvailablePartners.filter(p => p !== 'None, direct client').map(p => <option key={p} value={p}>{p}</option>)}
                      </select>
                    )}

                    {leadForm.ref_type === 'person' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          value={leadForm.ref_name}
                          onChange={e => setLeadForm({ ...leadForm, ref_name: e.target.value })}
                          placeholder={isAr ? 'اسم الشخص' : 'Person name'}
                          className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                        />
                        <input
                          type="text"
                          value={leadForm.ref_phone}
                          onChange={e => setLeadForm({ ...leadForm, ref_phone: e.target.value })}
                          placeholder={isAr ? 'الهاتف (اختياري)' : 'Phone (optional)'}
                          className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Section 4: Stage, Deal Value & Win Probability (Shown when editing an established deal) */}
              {editingLead && (
                <div className="space-y-3 pt-2 border-t border-gray-100">
                  <div className="text-[11px] font-black uppercase text-gray-400 tracking-wider flex items-center gap-1.5">
                    <TrendingUp size={13} className="text-gray-500" />
                    <span>{isAr ? 'المرحلة والقيمة' : 'Stage & value'}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-black text-gray-700 uppercase mb-1">
                        {isAr ? 'مرحلة خط الأنابيب *' : 'Pipeline Stage *'}
                      </label>
                      <select
                        value={leadForm.stage}
                        disabled={!!editingLead.converted_client_id && editingLead.status === 'won'}
                        onChange={e => {
                          const newStage = e.target.value as SalesStage;
                          const defaultProb = STAGE_CONFIG[newStage]?.probability ?? 10;
                          setLeadForm({
                            ...leadForm,
                            stage: newStage,
                            probability: defaultProb
                          });
                        }}
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-black text-gray-900 focus:outline-none focus:border-[#A11212]"
                      >
                        {LEAD_STAGES.map(st => <option key={st} value={st}>{isAr ? STAGE_CONFIG[st].labelAr : STAGE_CONFIG[st].labelEn}</option>)}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-black text-gray-700 uppercase mb-1">
                        {isAr ? 'قيمة الصفقة (OMR)' : 'Deal Value (OMR)'}
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        min="0"
                        value={leadForm.estimated_value}
                        onChange={e => setLeadForm({ ...leadForm, estimated_value: e.target.value })}
                        placeholder={isAr ? 'فارغ = السعر لم يحدد (TBD)' : 'Empty = Price TBD'}
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                      />
                      <div className="text-[10px] text-gray-400 mt-1">
                        {isAr ? 'اتركه فارغاً ليكون "Price TBD"' : 'Leave empty for "Price TBD"'}
                      </div>
                    </div>

                  </div>

                  {/* Validation Reminder Note */}
                  <div className="p-2.5 bg-amber-50 border border-amber-200/60 rounded-xl text-[11px] text-amber-800 font-semibold flex items-center gap-2">
                    <AlertTriangle size={14} className="text-amber-600 shrink-0" />
                    <span>
                      {isAr
                        ? 'قاعدة أعمال: لا يمكن نقل الصفقة إلى مرحلة ناجحة (Won) دون تحديد قيمة الصفقة واختيار خدمة واحدة على الأقل.'
                        : 'Business Rule: A lead cannot be marked as Won without a deal price and at least one selected service.'}
                    </span>
                  </div>
                </div>
              )}

              {/* Section 5: Dates */}
              <div className="space-y-3 pt-2 border-t border-gray-100">
                <div className="text-[11px] font-black uppercase text-gray-400 tracking-wider flex items-center gap-1.5">
                  <Calendar size={13} className="text-gray-500" />
                  <span>{isAr ? 'المواعيد' : 'Dates'}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-black text-gray-700 uppercase mb-1">
                      {isAr ? 'تاريخ المتابعة القادمة' : 'Next Follow-up Date'}
                    </label>
                    <input
                      type="date"
                      value={leadForm.next_followup}
                      onChange={e => setLeadForm({ ...leadForm, next_followup: e.target.value })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                    />
                  </div>

                </div>
              </div>

              {/* Section 6: Notes */}
              <div className="space-y-1.5 pt-2 border-t border-gray-100">
                <label className="block text-[11px] font-black text-gray-700 uppercase">
                  {isAr ? 'ملاحظات وتفاصيل الاحتياج' : 'Notes & Client Requirements'}
                </label>
                <textarea
                  rows={3}
                  value={leadForm.notes}
                  onChange={e => setLeadForm({ ...leadForm, notes: e.target.value })}
                  placeholder={isAr ? 'أدخل أي متطلبات خاصة، شروط دفع، أو تفاصيل تم التفاهم عليها...' : 'Add notes, client context, or deal specifics...'}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                />
              </div>

              {/* Section 7: Activity Log (If editing existing lead) */}
              {editingLead && editingLead.activity_log && editingLead.activity_log.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-gray-100">
                  <div className="text-[11px] font-black uppercase text-gray-400 tracking-wider flex items-center gap-1.5">
                    <Clock size={13} className="text-gray-500" />
                    <span>{isAr ? 'سجل النشاط والتنقلات السابقة' : 'Visits, notes & stage history'}</span>
                  </div>
                  <div className="bg-gray-50 rounded-2xl p-3 max-h-36 overflow-y-auto space-y-2 border border-gray-200/60">
                    {editingLead.activity_log.map((log, idx) => (
                      <div key={log.id || idx} className="text-[11px] flex items-start gap-2 text-gray-600">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#A11212] mt-1.5 shrink-0" />
                        <div className="flex-1">
                          <span className="font-bold text-gray-800">{log.action}</span>
                          {log.details && <p className="text-[10px] text-gray-500">{log.details}</p>}
                          <div className="text-[9px] text-gray-400 flex items-center gap-2 mt-0.5">
                            <span>{new Date(log.timestamp).toLocaleString()}</span>
                            {log.author && <span>• {log.author}</span>}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Footer Actions */}
              <div className="flex items-center gap-3 pt-3 border-t border-gray-100 shrink-0">
                {editingLead && (
                  <button
                    type="button"
                    onClick={() => handleDeleteLead(editingLead.id)}
                    className="p-3 bg-red-50 hover:bg-red-100 text-red-700 rounded-xl font-black text-xs uppercase flex items-center gap-1 transition-colors cursor-pointer"
                    title={isAr ? 'حذف سجل الصفقة' : 'Delete Lead'}
                  >
                    <Trash2 size={14} />
                    <span className="hidden sm:inline">{isAr ? 'حذف' : 'Delete'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setIsAddModalOpen(false);
                    setEditingLead(null);
                  }}
                  className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 py-3 rounded-xl font-black text-xs uppercase cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 bg-[#A11212] hover:bg-[#850e0e] text-white py-3 rounded-xl font-black text-xs uppercase transition-all shadow-md shadow-[#A11212]/20 disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting
                    ? (isAr ? 'جاري الحفظ...' : 'Saving...')
                    : editingLead
                      ? (isAr ? 'حفظ تعديلات الصفقة' : 'Save Changes')
                      : (isAr ? 'تسجيل الصفقة' : 'Register Deal')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── PORTAL ACCESS CREDENTIAL MODAL ── */}
      <PortalAccessCredentialModal
        isOpen={isProvisionModalOpen}
        onClose={() => {
          setIsProvisionModalOpen(false);
          setSelectedLeadForProvision(null);
        }}
        target={selectedLeadForProvision ? {
          id: selectedLeadForProvision.id,
          type: selectedLeadForProvision.status === 'accepted' ? 'client' : 'lead',
          name: selectedLeadForProvision.contact_name,
          companyName: selectedLeadForProvision.company_name,
          email: selectedLeadForProvision.email || '',
          phone: selectedLeadForProvision.phone,
          portalAccessSent: selectedLeadForProvision.portal_access_sent
        } : null}
        onSuccess={() => {
          fetchLeads(true);
        }}
      />

      {/* ── 2-PAGE AUDIT ENGAGEMENT LETTER STUDIO MODAL ── */}
      <EngagementLetterModal
        isOpen={isEngagementStudioOpen}
        onClose={() => {
          setIsEngagementStudioOpen(false);
          setSelectedEngagementClient(null);
        }}
        clientData={selectedEngagementClient}
      />

    </div>
  );
}
