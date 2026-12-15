import { ServiceMultiSelect, ServiceSelect } from '../../components/common/ServicePicker';
import { departmentOfService, SERVICE_DEPARTMENT_IDS } from '../../utils/serviceCatalog';
import SalesCalls from './SalesCalls';
import { isCallNumber, lastDigits, waitingCall } from '../../utils/callList';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { debounce } from '../../utils/debounce';
import { supabase } from '../../lib/supabaseClient';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import {
  Users, Plus, Search, Filter, Phone, Mail, Building2, Tag,
  Clock, CheckCircle2, XCircle, AlertCircle, TrendingUp, RefreshCw,
  Layers, ChevronDown, Edit2, Trash2, DollarSign, Calendar, ArrowRight,
  ShieldCheck, AlertTriangle, Sparkles, UserPlus, FileText, Send, Check, X,
  Briefcase, CheckSquare, UserCheck, Key, Copy, Award, User, ExternalLink,
  CreditCard, Receipt, Download
} from 'lucide-react';
import { provisionClientOrMemberAuth, type ProvisionResult } from '../../utils/clientAuthProvisioner';
import { isDirectEmployeeMode } from '../../utils/workflowConfig';
import PortalAccessCredentialModal, { type PortalAccessTarget } from './PortalAccessCredentialModal';
import EngagementLetterModal from './EngagementLetterModal';
import LeadsTable from './LeadsTable';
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
import {
  type SalesStage,
  PIPELINE_COLUMNS,
  STAGE_CONFIG,
  SPEC_SOURCES,
  normalizeStage,
  parseLeadNotes,
  encodeLeadNotes,
  isFollowUpOverdue,
  type LeadMetadata
} from '../../utils/salesCrmSync';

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

export default function CRMLeadManagement() {
  const { i18n } = useTranslation();
  const { user } = useAuth();
  const isAr = i18n.language === 'ar';
  const navigate = useNavigate();
  const [convertLead, setConvertLead] = useState<CRMLead | null>(null);

  const [leads, setLeads] = useState<CRMLead[]>([]);
  const [quotationsMap, setQuotationsMap] = useState<Record<string, QuotationRecord>>({});
  const [loading, setLoading] = useState(true);
  // 'pipeline' and 'table' are the two views of the Leads tab
  const [activeTab, setActiveTab] = useState<'pipeline' | 'table' | 'calls' | 'delivery' | 'recurring'>('pipeline');
  // numbers sent to sales people that nobody has called yet or finished with
  const [waitingCalls, setWaitingCalls] = useState(0);
  // works in Assign Work that repeat, for the tab badge
  const [repeatingCount, setRepeatingCount] = useState(0);
  useEffect(() => {
    supabase.from('services').select('status').in('duration_type', REPEATING_CYCLES)
      .then(({ data }) => { if (data) setRepeatingCount(data.filter((w: any) => w.status !== 'cancelled').length); });
  }, []);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('all');

  // B2B partner filter
  const [partnerFilter, setPartnerFilter] = useState('all');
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

  // Quotation Modal State
  const [selectedLeadForQuote, setSelectedLeadForQuote] = useState<CRMLead | null>(null);
  const [activeQuotation, setActiveQuotation] = useState<QuotationRecord | null>(null);
  const [isQuoteModalOpen, setIsQuoteModalOpen] = useState(false);
  const [isSavingQuote, setIsSavingQuote] = useState(false);
  const [quoteForm, setQuoteForm] = useState({
    title: '',
    service_details: '',
    subtotal: 0,
    vat_rate: 5,
    vat_amount: 0,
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
        setWaitingCalls(calls.filter(c => waitingCall(c.call, c.lead.status)).length);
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
    const isAudit = cleanDept === 'audit' || svc.includes('audit');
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
          ? '1. الأسعار المذكورة بالريال العماني وخاضعة لضريبة القيمة المضافة 5%.\n2. الدفع: 50% مقدماً عند بدء الإجراءات و 50% عند اعتماد الإقرار الضريبي.\n3. هذا العرض صالح لمدة 30 يوماً من تاريخ صدوره.'
          : '1. All prices in OMR and subject to 5% Oman VAT.\n2. Payment terms: 50% upon engagement, 50% upon filing completion.\n3. Valid for 30 calendar days from issue date.'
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
        ? '1. الأسعار المذكورة بالريال العماني وخاضعة لضريبة القيمة المضافة 5%.\n2. الدفع: 50% دفعة مقدمة عند بدء العمل و 50% عند الإنجاز والتسليم.\n3. هذا العرض صالح لمدة 30 يوماً من تاريخ إصداره.'
        : '1. All prices are in OMR and subject to 5% VAT.\n2. Payment terms: 50% upon engagement, 50% upon deliverable completion.\n3. Quotation valid for 30 calendar days from issue date.'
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

      const spec = getDocumentSpecForDepartment(lead.department_id, lead.interested_service);
      const subtotal = Number(lead.estimated_value) || 0;
      const vatRate = 5;
      const vatAmount = Number(((subtotal * vatRate) / 100).toFixed(3));
      const totalAmount = Number((subtotal + vatAmount).toFixed(3));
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
          vat_rate: vatRate,
          vat_amount: vatAmount,
          total_amount: totalAmount,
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
    quote: QuotationRecord,
    overrides?: {
      title?: string;
      service_details?: string;
      total_amount?: number;
      department_id?: string;
      valid_until?: string;
      employee_id?: string;
      create_invoice?: boolean;
      request_date?: string;
      existing_client_id?: string | 'new';
    }
  ): Promise<string | null> => {
    const finalTitle = overrides?.title || quote.title || lead.interested_service;
    const finalDetails = overrides?.service_details || quote.service_details || `Engagement for ${finalTitle}`;
    const finalBudget = overrides?.total_amount || quote.total_amount || lead.estimated_value;
    const finalDept = overrides?.department_id || lead.department_id || quote.department_id || 'audit';
    const finalDueDate = overrides?.valid_until || quote.valid_until || new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0];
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
          const { data: newClient, error: clientErr } = await supabase
            .from('clients')
            .insert([{
              company_name: companyOrContactName,
              contact_person: lead.contact_name,
              email: lead.email || null,
              phone: lead.phone || null,
              compliance_status: 'active'
            }])
            .select('id')
            .single();

          if (clientErr) throw clientErr;
          clientId = newClient.id;
          await ensureCompanyDocumentFolder(clientId, companyOrContactName);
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

      // 2. Update Quotation status & link client_id
      await supabase
        .from('quotations')
        .update({
          client_id: clientId,
          status: 'accepted',
          updated_at: new Date().toISOString()
        })
        .eq('id', quote.id);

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

      const { data: existingTask } = await supabase
        .from('services')
        .select('id')
        .eq('client_id', clientId)
        .eq('title', finalTitle)
        .maybeSingle();

      let createdServiceId: string | null = existingTask?.id || null;

      if (!existingTask) {
        const serviceRow: Record<string, any> = {
          client_id: clientId,
          title: finalTitle,
          description: `${finalDetails} | Contract Fee: OMR ${Number(finalBudget) || 0}`,
          department_id: finalDept,
          status: 'pending',
          priority: lead.priority || 'medium',
          employee_id: targetEmployeeId
        };
        if (overrides?.request_date) {
          serviceRow.request_date = overrides.request_date;
          serviceRow.charge_amount = Number(finalBudget) || 0;
          serviceRow.budget = Number(finalBudget) || 0;
        }
        let { data: newService, error: serviceErr } = await supabase.from('services').insert([serviceRow]).select('id').single();
        if (serviceErr && /request_date/i.test(serviceErr.message || '')) {
          // The request_date column is not in the database yet: save the work without it
          delete serviceRow.request_date;
          ({ data: newService, error: serviceErr } = await supabase.from('services').insert([serviceRow]).select('id').single());
        }

        if (serviceErr) throw serviceErr;
        createdServiceId = newService?.id || null;
      }

      // 3b. Generate Official Tax Invoice against the Service & Client
      try {
        const invoiceNum = `INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
        const subtotalNum = quote.subtotal || Number(finalBudget) || 0;
        const vatAmountNum = quote.vat_amount || +(subtotalNum * 0.05).toFixed(3);
        const totalAmountNum = quote.total_amount || +(subtotalNum + vatAmountNum).toFixed(3);

        const { data: existingInv } = await supabase
          .from('invoices')
          .select('id')
          .eq('client_id', clientId)
          .eq('service_id', createdServiceId)
          .maybeSingle();

        if (!existingInv && overrides?.create_invoice !== false) {
          await supabase.from('invoices').insert([{
            invoice_number: invoiceNum,
            client_id: clientId,
            service_id: createdServiceId,
            created_by: user?.id || null,
            amount: subtotalNum,
            tax_amount: vatAmountNum,
            total_amount: totalAmountNum,
            status: 'unpaid',
            issued_date: new Date().toISOString().split('T')[0],
            due_date: finalDueDate,
            invoice_type: 'tax_invoice',
            notes: `${finalTitle} (${lead.interested_service || 'Client Service'})`
          }]);
        }
      } catch (invErr) {
        console.warn('Initial invoice generation notice:', invErr);
      }

      // 4. Realtime Routing & Notification (Hierarchy Aware)
      const deptLabel = departmentName(serviceDepartment(finalDept) || finalDept, isAr);

      if (overrides?.employee_id) {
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
      let quote = await ensureDraftQuotationForLead(lead);
      quote = { ...quote, subtotal: choice.fee, vat_amount: 0, total_amount: choice.fee } as QuotationRecord;
      await supabase.from('quotations').update({ subtotal: quote.subtotal, vat_amount: quote.vat_amount, total_amount: quote.total_amount }).eq('id', quote.id);
      return await executeConversionToClientAndTask(lead, quote, {
        title: choice.title,
        total_amount: choice.fee,
        department_id: choice.department_id,
        employee_id: choice.employee_id,
        create_invoice: false,
        request_date: choice.request_date,
        existing_client_id: choice.existing_client_id,
      });
    } catch (err: any) {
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
            : `Activated ${res.membershipNumber} and dispatched credentials via email.`,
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

  // ── Update Lead Status with Strict Sales Rules ───────────────────────────
  const handleUpdateStatus = async (leadId: string, newStageRaw: SalesStage | string) => {
    const targetLead = leads.find(l => l.id === leadId);
    if (!targetLead) return;

    const newStatus = normalizeStage(newStageRaw);

    // RULE 1: A lead can't be saved as Won without a price and at least one service
    const dealValue = Number(targetLead.estimated_value) || 0;
    const hasServices = (targetLead.services && targetLead.services.length > 0) || Boolean(targetLead.interested_service);

    if (newStatus === 'won') {
      if (dealValue <= 0 || !hasServices) {
        setToast({
          show: true,
          title: isAr ? 'لا يمكن حفظ الصفقة كناجحة (Won)' : 'Cannot Mark as Won',
          message: isAr
            ? 'قواعد العمل: لا يمكن نقل الفرصة إلى (Won) دون تحديد سعر للصفقة واختيار خدمة واحدة على الأقل.'
            : 'Business Rule: A lead cannot be saved as Won without an agreed price and at least one service selected.',
          type: 'error'
        });
        return;
      }
    }

    // RULE 2: Moving to Won or Lost fills closed date; moving out clears it
    const isClosing = newStatus === 'won' || newStatus === 'lost';
    const updatedClosedAt = isClosing ? (targetLead.closed_at || new Date().toISOString()) : null;

    // Default probability by stage
    const newProbability = STAGE_CONFIG[newStatus]?.probability ?? targetLead.probability;

    // RULE 3: Stage changes written to activity log automatically
    const logEntry = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toISOString(),
      action: `Stage moved from "${STAGE_CONFIG[targetLead.status]?.labelEn || targetLead.status}" to "${STAGE_CONFIG[newStatus]?.labelEn || newStatus}"`,
      author: user?.user_metadata?.full_name || 'Staff'
    };
    const updatedLog = [logEntry, ...(targetLead.activity_log || [])];

    const updatedMeta: LeadMetadata = {
      probability: newProbability,
      services: targetLead.services,
      owner: targetLead.owner,
      b2b_partner: targetLead.b2b_partner,
      referred_by: targetLead.referred_by,
      expected_close: targetLead.expected_close,
      next_followup: targetLead.next_followup,
      closed_at: updatedClosedAt,
      delivery_status: targetLead.delivery_status,
      completed_at: targetLead.completed_at,
      activity_log: updatedLog
    };

    const encodedNotes = encodeLeadNotes(targetLead.user_notes || '', updatedMeta);

    // Optimistic UI update
    setLeads(prev => prev.map(l => l.id === leadId ? {
      ...l,
      status: newStatus,
      probability: newProbability,
      closed_at: updatedClosedAt,
      notes: encodedNotes,
      activity_log: updatedLog,
      updated_at: new Date().toISOString()
    } : l));

    try {
      const { error } = await supabase
        .from('crm_leads')
        .update({
          status: newStatus === 'won' ? 'accepted' : newStatus === 'lost' ? 'rejected' : newStatus,
          notes: encodedNotes,
          updated_at: new Date().toISOString()
        })
        .eq('id', leadId);

      if (error) throw error;

      if (newStatus === 'proposal_sent') {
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
      }

      if (newStatus === 'won') {
        let quote = quotationsMap[targetLead.id];
        if (!quote) {
          quote = await ensureDraftQuotationForLead(targetLead);
        }
        await executeConversionToClientAndTask(targetLead, quote);
        return;
      }

      setToast({
        show: true,
        title: isAr ? 'تم تحديث المرحلة' : 'Stage Updated',
        message: isAr
          ? `تم نقل الفرصة إلى مرحلة ${STAGE_CONFIG[newStatus]?.labelAr || newStatus} (${newProbability}%)`
          : `Lead moved to ${STAGE_CONFIG[newStatus]?.labelEn || newStatus} (${newProbability}%)`,
        type: 'success'
      });
    } catch (err: any) {
      fetchLeads(true);
      setToast({
        show: true,
        title: isAr ? 'خطأ' : 'Error',
        message: err.message || 'Could not update lead status',
        type: 'error'
      });
    }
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
        vat_rate: quote.vat_rate || 5,
        vat_amount: quote.vat_amount || 0,
        total_amount: quote.total_amount || 0,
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
      const vatRateNum = Number(quoteForm.vat_rate) || 5;
      const vatAmountNum = Number(((subtotalNum * vatRateNum) / 100).toFixed(3));
      const totalAmountNum = Number((subtotalNum + vatAmountNum).toFixed(3));

      const { error: quoteErr } = await supabase
        .from('quotations')
        .update({
          notes: quoteForm.title,
          service_details: quoteForm.service_details,
          subtotal: subtotalNum,
          vat_rate: vatRateNum,
          vat_amount: vatAmountNum,
          total_amount: totalAmountNum,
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

      if (quoteForm.status === 'accepted') {
        await executeConversionToClientAndTask(selectedLeadForQuote, activeQuotation, {
          title: quoteForm.title,
          service_details: quoteForm.service_details,
          total_amount: totalAmountNum,
          department_id: selectedLeadForQuote.department_id,
          valid_until: quoteForm.valid_until
        });
      } else {
        setToast({
          show: true,
          title: isAr ? 'تم حفظ عرض السعر' : 'Quotation Updated',
          message: isAr
            ? `تم تحديث عرض السعر (${activeQuotation.quotation_number}) بنجاح.`
            : `Quotation (${activeQuotation.quotation_number}) details saved successfully.`,
          type: 'success'
        });
      }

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

    // STRICT RULE: A lead cannot be saved as Won without a price and at least one service
    if (leadForm.stage === 'won') {
      if (numericValue <= 0 || selectedServices.length === 0) {
        setFormError(
          isAr
            ? 'قواعد العمل: لا يمكن حفظ الفرصة كناجحة (Won) دون تحديد سعر للصفقة واختيار خدمة واحدة على الأقل.'
            : 'Business Rule: A lead cannot be saved as Won without an agreed price and at least one service selected.'
        );
        return;
      }
    }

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

      const isClosing = leadForm.stage === 'won' || leadForm.stage === 'lost';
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
      } else if (editingLead.status !== leadForm.stage) {
        currentLog = [{
          id: `log-${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: `Stage changed from "${STAGE_CONFIG[editingLead.status]?.labelEn || editingLead.status}" to "${STAGE_CONFIG[leadForm.stage]?.labelEn || leadForm.stage}"`,
          author: user?.user_metadata?.full_name || 'Staff'
        }, ...currentLog];
      }

      const meta: LeadMetadata = {
        // keep what this form does not show: payments, recurring jobs and so on
        ...(editingLead ? parseLeadNotes(editingLead.notes).meta : {}),
        probability: Number(leadForm.probability) || (STAGE_CONFIG[leadForm.stage]?.probability ?? 10),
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

      const encodedNotes = encodeLeadNotes(leadForm.notes.trim(), meta);
      const dbStatus = leadForm.stage === 'won' ? 'accepted' : leadForm.stage === 'lost' ? 'rejected' : leadForm.stage;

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

        if (leadForm.stage === 'won' && editingLead.status !== 'won') {
          let quote = quotationsMap[editingLead.id];
          if (!quote) quote = await ensureDraftQuotationForLead(editingLead);
          await executeConversionToClientAndTask(editingLead, quote);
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
  const filteredLeads = useMemo(() => {
    return leads.filter(l => {
      const q = searchQuery.toLowerCase();
      const matchesQuery = !searchQuery ||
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

      return matchesQuery && matchesDept && matchesPartner;
    });
  }, [leads, searchQuery, departmentFilter, partnerFilter]);

  // ── Stats Summary with Weighted Forecast & Win Rate ───────────────────────
  const stats = useMemo(() => {
    const total = leads.length;
    const newCount = leads.filter(l => l.status === 'new').length;
    const wonCount = leads.filter(l => l.status === 'won').length;
    const lostCount = leads.filter(l => l.status === 'lost').length;
    const openLeads = leads.filter(l => l.status !== 'won' && l.status !== 'lost');

    const totalOpenPipeline = openLeads.reduce((acc, l) => acc + (Number(l.estimated_value) || 0), 0);
    const wonTotalValue = leads.filter(l => l.status === 'won').reduce((acc, l) => acc + (Number(l.estimated_value) || 0), 0);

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
  }, [leads]);

  const wonLeads = useMemo(() => leads.filter(l => l.status === 'won'), [leads]);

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
          { id: 'pipeline', label: isAr ? 'الصفقات' : 'Leads', count: leads.length },
          { id: 'calls', label: isAr ? 'مكالمات المبيعات' : 'Sales calls', count: waitingCalls },
          { id: 'delivery', label: isAr ? 'التنفيذ والمدفوعات' : 'Delivery & payments', count: stats.wonCount },
          { id: 'recurring', label: isAr ? 'الأعمال الدورية' : 'Repeating works', count: repeatingCount },
        ] as const).map(t => {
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

      {activeTab === 'calls' && <SalesCalls isAr={isAr} />}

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

      {/* ── Search & Filter Controls (Pipeline & Table views) ──────────── */}
      {(activeTab === 'pipeline' || activeTab === 'table') && (
        <div className="flex flex-col md:flex-row items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-gray-100 shadow-xs">
          <div className="relative w-full md:w-80">
            <Search size={16} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={isAr ? 'بحث بالاسم أو الشركة أو الخدمة...' : 'Search lead, company, service...'}
              className="w-full bg-gray-50 border border-gray-200 rounded-xl ps-10 pe-4 py-2 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
            {/* Department Filter */}
            <select
              value={departmentFilter}
              onChange={e => setDepartmentFilter(e.target.value)}
              aria-label={isAr ? 'القسم' : 'Department'}
              className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-700 focus:outline-none focus:border-[#A11212]"
            >
              <option value="all">{isAr ? 'جميع الأقسام' : 'All Departments'}</option>
              {SERVICE_DEPARTMENT_IDS.map(id => (
                <option key={id} value={id}>{departmentName(id, isAr)}</option>
              ))}
            </select>

            {/* Partner Filter (Step 6) */}
            <select
              value={partnerFilter}
              onChange={e => setPartnerFilter(e.target.value)}
              className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-700 focus:outline-none focus:border-[#A11212]"
            >
              <option value="all">{isAr ? 'جميع الشركاء' : 'All Partners'}</option>
              {allAvailablePartners.map(p => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>

            {/* View Mode Toggle */}
            <div className="flex bg-gray-100 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setActiveTab('pipeline')}
                className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${activeTab === 'pipeline' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-500 hover:text-gray-900'
                  }`}
              >
                {isAr ? 'لوحة كانبان' : 'Kanban'}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('table')}
                className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${activeTab === 'table' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-500 hover:text-gray-900'
                  }`}
              >
                {isAr ? 'جدول البيانات' : 'Table'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── KANBAN BOARD VIEW (7 STAGES) ─────────────────────────────────── */}
      {activeTab === 'pipeline' && (
        <div className="flex gap-4 overflow-x-auto pb-6 pt-1 min-h-[600px] scrollbar-thin">
          {PIPELINE_COLUMNS.map(col => {
            const colLeads = filteredLeads.filter(l => l.status === col.id);
            const colTotalValue = colLeads.reduce((acc, l) => acc + (Number(l.estimated_value) || 0), 0);
            return (
              <div
                key={col.id}
                className={`w-80 shrink-0 rounded-3xl border ${col.border} ${col.bg} p-3.5 flex flex-col`}
              >
                {/* Column Header */}
                <div className="pb-3 border-b border-gray-200/60 mb-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className={`w-2.5 h-2.5 rounded-full ${col.id === 'won' ? 'bg-emerald-500' :
                          col.id === 'lost' ? 'bg-rose-500' :
                            col.id === 'proposal_sent' ? 'bg-amber-500' :
                              col.id === 'negotiation' ? 'bg-purple-500' : 'bg-blue-500'
                        }`}></span>
                      <h3 className={`font-black text-xs uppercase tracking-wider ${col.color}`}>
                        {isAr ? col.labelAr : col.labelEn}
                      </h3>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-white text-gray-800 text-[10px] font-black border border-gray-200 shadow-2xs">
                      {colLeads.length}
                    </span>
                  </div>

                  {/* Column Values (Total & Weighted) */}
                  <div className="flex items-baseline justify-between text-[10px] pt-1 text-gray-500">
                    <span className="font-mono font-bold">
                      OMR {formatOMR(colTotalValue)}
                    </span>
                  </div>
                </div>

                {/* Column Lead Cards */}
                <div className="space-y-3 flex-1 overflow-y-auto max-h-[680px] pr-0.5">
                  {colLeads.length === 0 ? (
                    <div className="h-32 flex items-center justify-center border-2 border-dashed border-gray-200/80 rounded-2xl bg-white/40">
                      <p className="text-[11px] font-bold text-gray-400">{isAr ? 'لا توجد صفقات هنا' : 'No deals in stage'}</p>
                    </div>
                  ) : (
                    colLeads.map(lead => {
                      const linkedQuote = quotationsMap[lead.id];
                      const isQuotedOrAccepted = lead.status === 'proposal_sent' || lead.status === 'won' || !!linkedQuote;
                      const isConverted = !!lead.converted_client_id || lead.status === 'won';
                      const isOverdue = isFollowUpOverdue(lead.next_followup);
                      const servs = lead.services && lead.services.length > 0 ? lead.services : (lead.interested_service ? [lead.interested_service] : []);

                      return (
                        <div
                          key={lead.id}
                          className="bg-white p-3.5 rounded-2xl border border-gray-200/80 shadow-xs hover:shadow-md hover:border-gray-300 transition-all space-y-2.5 group"
                        >
                          {/* Header: Title, Edit, Priority */}
                          <div className="flex items-start justify-between gap-1.5">
                            <div className="min-w-0 flex-1">
                              <h4 className="font-black text-xs text-gray-900 group-hover:text-[#A11212] transition-colors truncate">
                                {lead.contact_name}
                              </h4>
                              {lead.company_name && (
                                <p className="text-[11px] font-bold text-gray-500 flex items-center gap-1 mt-0.5 truncate">
                                  <Building2 size={11} className="text-gray-400 shrink-0" />
                                  <span className="truncate">{lead.company_name}</span>
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleOpenEditModal(lead)}
                                className="p-1 rounded-lg text-gray-400 hover:text-gray-800 hover:bg-gray-100 transition-colors cursor-pointer"
                                title={isAr ? 'تعديل بيانات الصفقة' : 'Edit Deal'}
                              >
                                <Edit2 size={12} />
                              </button>
                              {(lead.priority === 'urgent' || lead.priority === 'high') && (
                                <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase ${lead.priority === 'urgent' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>
                                  {lead.priority}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Services Tags */}
                          {servs.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {servs.slice(0, 3).map((s, idx) => (
                                <span key={idx} className="bg-gray-50 border border-gray-200 text-gray-700 text-[9px] font-bold px-1.5 py-0.5 rounded-md">
                                  {s}
                                </span>
                              ))}
                              {servs.length > 3 && (
                                <span className="bg-gray-100 text-gray-500 text-[9px] font-bold px-1 py-0.5 rounded-md">
                                  +{servs.length - 3}
                                </span>
                              )}
                            </div>
                          )}

                          {/* Deal Value & Win Probability */}
                          <div className="bg-gray-50/90 p-2 rounded-xl border border-gray-100 flex items-center justify-between">
                            <div>
                              {Number(lead.estimated_value) > 0 ? (
                                <div className="font-mono font-black text-emerald-800 text-xs">
                                  OMR {formatOMR(lead.estimated_value)}
                                </div>
                              ) : (
                                <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 border border-amber-300">
                                  {isAr ? 'السعر قيد التحديد' : 'Price TBD'}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Owner & B2B Partner Row */}
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-gray-500 font-semibold">
                            {lead.owner && (
                              <span className="bg-gray-100 text-gray-700 px-1.5 py-0.5 rounded flex items-center gap-1">
                                <User size={10} className="text-gray-400" />
                                <span className="truncate max-w-[100px]">{lead.owner}</span>
                              </span>
                            )}
                            {lead.referred_by?.name && (
                              <span className="bg-amber-50 text-amber-700 border border-amber-200/60 px-1.5 py-0.5 rounded truncate max-w-[130px]" title={isAr ? 'أحيل بواسطة' : 'Referred by'}>
                                ↗ {lead.referred_by.name}
                              </span>
                            )}
                            {lead.b2b_partner && lead.b2b_partner !== 'None, direct client' && (
                              <span className="bg-indigo-50 text-indigo-700 border border-indigo-200/60 px-1.5 py-0.5 rounded truncate max-w-[120px]">
                                🏢 {lead.b2b_partner}
                              </span>
                            )}
                          </div>

                          {/* Follow-up Date Alert */}
                          {lead.next_followup && (
                            <div className={`text-[10px] font-bold p-1.5 rounded-lg flex items-center gap-1.5 ${isOverdue
                                ? 'bg-rose-100 text-rose-800 border border-rose-300/80 font-black'
                                : 'bg-gray-50 text-gray-600'
                              }`}>
                              {isOverdue ? <AlertTriangle size={12} className="text-rose-600 shrink-0" /> : <Clock size={11} className="text-gray-400 shrink-0" />}
                              <span>{isOverdue ? (isAr ? `متأخر: ${lead.next_followup}` : `Overdue: ${lead.next_followup}`) : (isAr ? `متابعة: ${lead.next_followup}` : `Follow-up: ${lead.next_followup}`)}</span>
                            </div>
                          )}

                          {/* Contact Info */}
                          <div className="space-y-0.5 text-[10px] text-gray-500 font-medium">
                            {lead.phone && (
                              <a href={`tel:${lead.phone}`} className="flex items-center gap-1 hover:text-[#A11212] truncate">
                                <Phone size={10} className="text-gray-400 shrink-0" />
                                <span>{lead.phone}</span>
                              </a>
                            )}
                          </div>

                          {/* Converted Badge */}
                          {isConverted && (
                            <div className="bg-emerald-50 text-emerald-800 p-1.5 rounded-xl border border-emerald-200 text-[10px] font-bold flex items-center gap-1">
                              <ShieldCheck size={12} className="text-emerald-600 shrink-0" />
                              <span className="truncate">{isAr ? 'تم التحويل لعميل وتوجيه المهمة' : 'Converted & Routed to HOD'}</span>
                            </div>
                          )}

                          {/* Quotation / Engagement Letter Button */}
                          {(() => {
                            const isAuditLead = lead.department_id === 'audit' || (lead.interested_service || '').toLowerCase().includes('audit');
                            return (
                              <>
                                {isQuotedOrAccepted && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenQuotationModal(lead)}
                                    className={`w-full flex items-center justify-between gap-1 border px-2.5 py-1.5 rounded-xl text-[11px] font-black transition-all shadow-2xs cursor-pointer ${
                                      isAuditLead
                                        ? 'bg-amber-50 hover:bg-amber-100 text-amber-950 border-amber-200/90'
                                        : 'bg-purple-50 hover:bg-purple-100 text-purple-900 border-purple-200/80'
                                    }`}
                                  >
                                    <div className="flex items-center gap-1 truncate">
                                      {isAuditLead ? <Award size={12} className="text-amber-700 shrink-0" /> : <FileText size={12} className="text-purple-700 shrink-0" />}
                                      <span className="truncate">{isAuditLead ? (isAr ? 'خطاب الارتباط (EL)' : 'Engagement Letter') : (isAr ? 'عرض السعر (QT)' : 'Quotation')}</span>
                                    </div>
                                    {linkedQuote && (
                                      <span className={`px-1.5 py-0.2 rounded text-[9px] font-black uppercase ${linkedQuote.status === 'accepted' ? 'bg-emerald-100 text-emerald-800' : isAuditLead ? 'bg-amber-200 text-amber-900' : 'bg-purple-200 text-purple-900'
                                        }`}>
                                        {linkedQuote.status}
                                      </span>
                                    )}
                                  </button>
                                )}

                                {!isConverted && (
                                  <button
                                    type="button"
                                    onClick={() => handleDirectConvertLead(lead)}
                                    className="w-full flex items-center justify-center gap-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200/80 px-2.5 py-1 rounded-xl text-[10px] font-black transition-all cursor-pointer"
                                    title={isAr ? 'تحويل فوري إلى عميل ومهمة عمل للقسم' : 'Direct Convert to Client & Task'}
                                  >
                                    <UserCheck size={11} className="text-emerald-700 shrink-0" />
                                    <span>{isAr ? 'تحويل فوري لعميل ومهمة' : 'Direct Convert to Client'}</span>
                                  </button>
                                )}
                              </>
                            );
                          })()}

                          {/* Portal Access Button: clients only */}
                          {lead.status !== 'won' ? null : lead.portal_access_sent ? (
                            <div className="w-full flex items-center justify-between gap-1 bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-1 rounded-xl text-[10px] font-black">
                              <span className="flex items-center gap-1 truncate">
                                <CheckCircle2 size={12} className="text-emerald-600" />
                                <span>{isAr ? 'بيانات البوابة مرسلة' : 'Portal Sent'}</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => handleOpenProvisionModal(lead)}
                                className="text-[9px] underline text-emerald-800 hover:text-emerald-950 cursor-pointer"
                              >
                                {isAr ? 'إعادة' : 'Resend'}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleOpenProvisionModal(lead)}
                              className="w-full flex items-center justify-center gap-1 bg-gray-50 hover:bg-red-50 text-[#A11212] border border-red-200/60 px-2 py-1 rounded-xl text-[10px] font-black transition-all cursor-pointer"
                            >
                              <UserCheck size={12} />
                              <span>{isAr ? 'تفعيل البوابة' : 'Provision Portal'}</span>
                            </button>
                          )}

                          {/* Stage Shift Selector */}
                          <div className="pt-2 border-t border-gray-100 flex items-center justify-between gap-1">
                            <span className="text-[9px] font-black uppercase text-gray-400">
                              {isAr ? 'المرحلة:' : 'Stage:'}
                            </span>
                            <select
                              value={lead.status}
                              onChange={e => handleUpdateStatus(lead.id, e.target.value)}
                              className="bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-[10px] font-black text-gray-700 focus:outline-none focus:border-[#A11212] cursor-pointer"
                            >
                              <option value="new">{isAr ? 'جديدة' : 'New'}</option>
                              <option value="contacted">{isAr ? 'تم التواصل' : 'Contacted'}</option>
                              <option value="consultation">{isAr ? 'استشارة' : 'Consultation'}</option>
                              <option value="proposal_sent">{isAr ? 'عرض سعر' : 'Proposal Sent'}</option>
                              <option value="negotiation">{isAr ? 'تفاوض' : 'Negotiation'}</option>
                              <option value="won">{isAr ? 'صفقة ناجحة' : 'Won'}</option>
                              <option value="lost">{isAr ? 'ملغاة' : 'Lost'}</option>
                            </select>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── TABLE VIEW ───────────────────────────────────────────────────── */}
      {activeTab === 'table' && (
        <LeadsTable
          leads={filteredLeads}
          quotationsMap={quotationsMap}
          isAr={isAr}
          deptLabel={lead => { const id = leadDepartment(lead); return id ? departmentName(id, isAr) : ''; }}
          overdueOnly={overdueOnly}
          onClearOverdue={() => setOverdueOnly(false)}
          onStage={handleUpdateStatus}
          onEdit={handleOpenEditModal}
          onQuote={handleOpenQuotationModal}
          onConvert={handleDirectConvertLead}
          onPortal={handleOpenProvisionModal}
          onAssign={lead => navigate(`/crm/combo/${lead.converted_client_id}`)}
        />
      )}

      {convertLead && (
        <ConvertLeadModal
          lead={convertLead}
          isAr={isAr}
          onClose={() => { setConvertLead(null); fetchLeads(true); }}
          onConfirm={confirmConvert}
          onAssignMore={clientId => { setConvertLead(null); navigate(`/crm/combo/${clientId}`); }}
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
          onCount={setRepeatingCount}
          onAssign={clientId => navigate(`/crm/combo/${clientId}`)}
        />
      )}

      {/* ── MODAL: PROVISION PORTAL ACCESS & CLUB INVITE (PHASE 4 STEP 2) ─── */}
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
                    <p><strong>{isAr ? 'كلمة المرور المؤقتة:' : 'Temp Password:'}</strong> <span className="font-mono bg-gray-100 px-1.5 py-0.5 rounded font-bold">{provisionResult.temporaryPassword}</span></p>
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
                <p>• {isAr ? 'إصدار بطاقة عضوية رقمية فريدة في نادي ميسرة للأعمال مع 200 نقطة ترحيبية.' : 'Generates a unique digital membership ID (MBC-2026-XXXX) with 200 bonus loyalty points.'}</p>
                <p>• {isAr ? 'إرسال بريد إلكتروني ترحيبي متجاوب مع الهواتف يحتوي على رابط البوابة وكلمة المرور المؤقتة.' : 'Dispatches a mobile-responsive welcome email with portal login credentials and temporary password.'}</p>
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
        const isAuditDoc = selectedLeadForQuote.department_id === 'audit' || activeQuotation.quotation_number.startsWith('EL-') || activeQuotation.title.toLowerCase().includes('audit');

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
                          ? (isAr ? 'خطاب ارتباط تدقيق الحسابات والتحويل' : 'Audit Engagement Letter (EL) & Client Conversion')
                          : (isAr ? 'عرض وتعديل عرض السعر والتحويل' : 'Quotation Proposal & Client Conversion')}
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

                <div className="bg-red-50/40 p-4 rounded-2xl border border-red-100 space-y-3">
                  <h4 className="text-[11px] font-black uppercase text-[#A11212] flex items-center gap-1.5">
                    <DollarSign size={14} />
                    <span>{isAr ? 'الأتعاب المهنية وضريبة القيمة المضافة (5%)' : 'Professional Fees & 5% Oman VAT'}</span>
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[10px] font-black text-gray-600 uppercase mb-1">
                        {isAr ? 'المبلغ الأساسي (OMR)' : 'Subtotal Fee (OMR)'}
                      </label>
                      <NumericInput
                        step="0.001"
                        min="0"
                        required
                        placeholder="0.000"
                        value={quoteForm.subtotal}
                        onValueChange={sub => {
                          const vat = Number(((sub * quoteForm.vat_rate) / 100).toFixed(3));
                          const tot = Number((sub + vat).toFixed(3));
                          setQuoteForm({
                            ...quoteForm,
                            subtotal: sub,
                            vat_amount: vat,
                            total_amount: tot
                          });
                        }}
                        className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-mono font-black text-gray-900 focus:outline-none focus:border-[#A11212]"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-black text-gray-600 uppercase mb-1">
                        {isAr ? 'ضريبة القيمة المضافة (5%)' : 'VAT 5% (OMR)'}
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        readOnly
                        value={quoteForm.vat_amount}
                        className="w-full bg-gray-100 border border-gray-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-gray-600 cursor-not-allowed"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-black text-gray-600 uppercase mb-1">
                        {isAr ? 'المبلغ الإجمالي الشامل (OMR)' : 'Total Amount (OMR)'}
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        readOnly
                        value={quoteForm.total_amount}
                        className="w-full bg-emerald-50 border border-emerald-300 rounded-xl px-3 py-2 text-xs font-mono font-black text-emerald-800 cursor-not-allowed"
                      />
                    </div>
                  </div>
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
                      <option value="accepted">
                        {isAuditDoc
                          ? (isAr ? 'معتمد وموقع (قبول وتوليد عميل ومهمة تدقيق)' : 'Signed & Accepted (Convert to Client & Audit Task)')
                          : (isAr ? 'مقبول (قبول وتحويل لعميل ومهمة HOD)' : 'Accepted (Convert & Route to HOD)')}
                      </option>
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

                {quoteForm.status === 'accepted' && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs space-y-1 text-emerald-900">
                    <div className="flex items-center gap-1.5 font-black">
                      <Sparkles size={14} className="text-emerald-600 shrink-0" />
                      <span>{isAr ? 'إجراء التحويل التلقائي عند الحفظ:' : 'Automated Conversion on Save:'}</span>
                    </div>
                    <p className="text-[11px] font-medium leading-relaxed">
                      {isAr
                        ? `سيتم تحويل الفرصة "${selectedLeadForQuote.contact_name}" إلى عميل نشط في النظام، وتوليد الفاتورة الضريبية، وإنشاء مهمة جديدة بقيمة OMR ${formatOMR(quoteForm.total_amount)} وتوجيه إشعار فوري لرئيس قسم (${selectedLeadForQuote.department_id}) لتكليف الموظف المختص.`
                        : `Will register "${selectedLeadForQuote.contact_name}" as an Active Client, issue pending tax invoice, generate deliverable task for OMR ${formatOMR(quoteForm.total_amount)}, and dispatch a Realtime alert to the ${selectedLeadForQuote.department_id.toUpperCase()} HOD for staff delegation.`}
                    </p>
                  </div>
                )}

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
                    className={`flex-1 text-white py-3 rounded-xl font-black text-xs uppercase transition-all shadow-md disabled:opacity-50 cursor-pointer ${quoteForm.status === 'accepted'
                        ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/20'
                        : 'bg-[#A11212] hover:bg-[#800e0e] shadow-[#A11212]/20'
                      }`}
                  >
                    {isSavingQuote
                      ? (isAr ? 'جاري التنفيذ والتحويل...' : 'Processing...')
                      : quoteForm.status === 'accepted'
                        ? (isAuditDoc
                            ? (isAr ? 'اعتماد خطاب الارتباط والتحويل لعميل ومهمة' : 'Sign & Accept Engagement Letter')
                            : (isAr ? 'قبول العرض والتحويل لعميل ومهمة' : 'Accept & Convert to Client'))
                        : (isAr ? 'حفظ التغييرات' : 'Save Document')
                    }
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
                        <option value="new">{isAr ? 'جديدة' : 'New'}</option>
                        <option value="contacted">{isAr ? 'تم التواصل' : 'Contacted'}</option>
                        <option value="consultation">{isAr ? 'استشارة' : 'Consultation'}</option>
                        <option value="proposal_sent">{isAr ? 'عرض سعر' : 'Proposal Sent'}</option>
                        <option value="negotiation">{isAr ? 'تفاوض' : 'Negotiation'}</option>
                        <option value="won">{isAr ? 'صفقة ناجحة' : 'Won'}</option>
                        <option value="lost">{isAr ? 'ملغاة' : 'Lost'}</option>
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
