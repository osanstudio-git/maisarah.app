import { waLink } from '../../utils/whatsapp';
import QuotationStudioModal from '../../components/crm/QuotationStudioModal';
import { ServiceMultiSelect, ServiceSelect } from '../../components/common/ServicePicker';
import { departmentOfService } from '../../utils/serviceCatalog';
import { getAllDepartments } from '../../config/departments';
import React, { useState, useEffect, useCallback, useRef, useMemo, useDeferredValue } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Users, Target, Clock, PlusCircle, AlertCircle, FileText, CheckCircle2,
  ChevronRight, XCircle, ArrowUpRight, BarChart2, ShieldCheck, Download,
  Trash2, Edit, Award, Sparkles, Building2, UserPlus, FileCheck, Check, ArrowRight,
  TrendingUp, RefreshCw, AlertTriangle, Calendar, Layers, Activity, Loader2,
  PhoneCall, MessageSquare, Send, DollarSign, X, ExternalLink, Filter, Printer, Plus, CheckCheck, Briefcase, KeyRound,
  Search, User
} from 'lucide-react';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from 'recharts';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import { useMyScope } from '../../utils/myScope';
import { parseLeadNotes } from '../../utils/salesCrmSync';
import EngagementLetterModal from '../../components/crm/EngagementLetterModal';
import BookkeepingProposalModal from '../../components/crm/BookkeepingProposalModal';
import TaxInvoiceModal from '../../components/crm/TaxInvoiceModal';
import PaymentReceiptModal from '../../components/crm/PaymentReceiptModal';
import CRMLeadManagement from '../../components/crm/CRMLeadManagement';
import BusinessClubAdmin from '../../components/crm/BusinessClubAdmin';
import CRMB2BPartners from '../../components/crm/CRMB2BPartners';
import { ClientSourceFields } from '../../components/common/ClientSourceFields';
import { clientSplitText, copyLeadSource, emptySource, isPartnerClient, isReferralColumnError, needsNoPortal, noPortalText, REFERRAL_SQL_MESSAGE, sourceColumns, sourceError, sourceKind, sourceLabel } from '../../utils/clientSource';
import { B2BPartnerForm } from '../../components/crm/B2BPartnerForm';
import ModernCRMDashboard from '../../components/crm/ModernCRMDashboard';
import type { B2BPartner } from '../../components/crm/CRMB2BPartners';
import { clientIdForQuoteName, findSavedClient } from '../../utils/clientMatch';
import PeriodGrid from '../../components/common/PeriodGrid';
import { DateRangeFilter } from '../../components/common/DateRangeFilter';
import { inRange, useDateRange } from '../../utils/dateRange';
import { needsPeriod, periodText } from '../../utils/workPeriod';
import { taxServiceKind } from '../../utils/taxPeriod';
import { DuplicateList, findDuplicates, useDuplicateCheck, type ExistingClient } from '../../components/crm/ClientDuplicates';
import { createLeadForQuote, findOpenLeadFor, markLeadQuotedById } from '../../utils/quoteLead';
import { encodeLetterNotes, letterClientData } from '../../utils/letterStore';
import { draftNumber, isEngagementNotes, savedStudio, sendDraft, studioNotes } from '../../utils/draftDocs';
import ImportWorksFromDSRModal from '../../components/crm/ImportWorksFromDSRModal';
import { departmentOfJob, loadStaff, notifyHeadsOfServices, sendWorkNotices, serviceDepartment, type StaffMember } from '../../utils/assignWork';
import { ensureCompanyDocumentFolder } from '../../utils/companyFolder';
import ComboWork from '../../components/crm/ComboWork';
import { debounce } from '../../utils/debounce';
import ClientDetailView from '../../components/crm/ClientDetailView';
import ClientEditModal from '../../components/crm/ClientEditModal';
import { formatDateDMY } from '../../components/common/DateDMYInput';
import PortalAccessCredentialModal, { type PortalAccessTarget } from '../../components/crm/PortalAccessCredentialModal';
import NumericInput from '../../components/common/NumericInput';
import PhoneInputWithCode from '../../components/common/PhoneInputWithCode';

// --- Types & Interfaces ---
interface Lead {
  id: string;
  name: string;
  representativeName?: string;
  email: string;
  phone: string;
  companyName?: string;
  source?: 'b2b' | 'referral' | 'social_media' | 'direct' | 'website' | 'other' | string;
  status: 'interested' | 'called' | 'whatsapp_connected' | 'quoted' | 'not_interested' | 'converted' | 'cold' | 'warm' | 'hot' | string;
  qualificationColor: 'red' | 'yellow' | 'green';
  pipelineStep: 'follow_up' | 'add_data' | 'connect' | 'update' | 'sort' | string;
  followUpDate?: string;
  notes: string;
  created_at: string;
  isClubMember?: boolean;
  activityHistory?: string[];
  portal_access_sent?: boolean;
  estimated_value?: number;
  department_id?: string;
  interested_service?: string;
  deal_stage?: string;
}

interface Client {
  id: string;
  name: string;
  email: string;
  phone: string;
  companyPhone?: string;
  type: 'B2B' | 'B2C';
  companyName?: string;
  registrationNumber?: string;
  b2b_partner_id?: string;
  b2b_partner_name?: string;
  partner_role?: string;
  referred_by_name?: string;
  servicesPackage: string[];
  overallManager: string; // The Account Owner
  departments?: string[]; // Departments of the client's works, else the account owner's
  delegatedServices: Record<string, string>; // e.g. {"Tax & VAT": "Khalfan Al-Abri", "Audit": "Ali Al-Harthy"}
  created_at: string;
  monthlyBilling: number;
  yearlyBilling: number;
  activityHistory: string[];
  contractExpiryDate?: string;
  isClubMember?: boolean;
  portal_access_sent?: boolean;
  portal_sent_at?: string;
  portal_user_id?: string;
}

interface Quotation {
  id: string;
  quoteNumber?: string;
  leadId?: string | null;
  clientName: string;
  representativeName?: string;
  email?: string;
  phone?: string;
  companyName?: string;
  registrationNumber?: string;
  type: 'B2B' | 'B2C';
  serviceType: string;
  servicesPackage?: string[];
  subtotal?: number;
  vatAmount?: number;
  budget: number;
  status: 'draft' | 'sent' | 'approved' | 'declined' | 'pending' | 'invoiced';
  created_at?: string;
  createdBy?: string;
  notes?: string;
  /** The client's own answer in the portal */
  clientDecision?: 'accepted' | 'rejected' | null;
  clientReason?: string | null;
  version?: number;
}

const DEFAULT_STAFF = [
  { id: '2b71648c-86a0-454a-8c46-ad0a69cf8664', name: 'Ali Al-Harthy', dept: 'Audit' },
  { id: 'e8fbb851-713d-473a-83f3-dd1da4aa81b4', name: 'Afrah Khan', dept: 'Tax & VAT' }
];

const MOCK_EMPLOYEES = DEFAULT_STAFF;

export default function CRMPortal() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';

  // --- Core React Router hooks ---
  const location = useLocation();
  const navigate = useNavigate();
  const { clientId: routeClientId, partnerId: routePartnerId } = useParams();

  // Derived active tab from current URL pathname
  const getActiveTabFromPath = () => {
    const path = location.pathname;
    if (path.includes('/crm/b2b')) return 'b2b';
    if (path.includes('/crm/leads')) return 'pipeline';
    if (path.includes('/crm/quotations') || path.includes('/crm/engagement-letter')) return 'quotations';
    if (path.includes('/crm/clients')) return 'clients';
    if (path.includes('/crm/combo')) return 'combo_work';
    if (path.includes('/crm/club')) return 'club';
    return 'dashboard';
  };

  const activeTab = getActiveTabFromPath();

  const handleTabChange = (tabId: string) => {
    if (tabId === 'dashboard') navigate('/crm/dashboard');
    else if (tabId === 'b2b') navigate('/crm/b2b');
    else if (tabId === 'quotations') navigate('/crm/quotations');
    else if (tabId === 'pipeline') navigate('/crm/leads');
    else if (tabId === 'clients') navigate('/crm/clients');
    else if (tabId === 'combo_work') navigate('/crm/combo');
    else if (tabId === 'club') navigate('/crm/club');
  };

  // ── Supabase-backed state ─────────────────────────────────────────────────
  const [leads, setLeads] = useState<Lead[]>([]);
  const [allClients, setClients] = useState<Client[]>([]);
  const [allQuotations, setQuotations] = useState<Quotation[]>([]);
  const [allPartners, setB2bPartnersList] = useState<any[]>([]);

  // A sales person sees only their own clients, quotations and B2B partners.
  // Everyone else (CRM, manager) keeps seeing everything.
  const { user: me, role: myRole } = useAuth();
  const salesOnly = myRole === 'sales';
  const myScope = useMyScope(me?.id, me?.user_metadata?.full_name);
  const [myLeadIds, setMyLeadIds] = useState<Set<string>>(new Set());
  const [myPartnerNames, setMyPartnerNames] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!salesOnly || !me?.id) return;
    let alive = true;
    supabase.from('crm_leads').select('id, notes').eq('assigned_to', me.id).then(({ data }) => {
      if (!alive) return;
      setMyLeadIds(new Set((data || []).map((l: any) => l.id)));
      setMyPartnerNames(new Set((data || []).map((l: any) => String(parseLeadNotes(l.notes).meta.b2b_partner || '').trim().toLowerCase()).filter(n => n && !n.startsWith('none'))));
    });
    return () => { alive = false; };
  }, [salesOnly, me?.id]);
  // Until the sales person's clients are loaded nothing is shown, instead of showing everything
  const clients = useMemo(
    () => (salesOnly ? (myScope.ready ? allClients.filter(c => myScope.isMyClient(c.id)) : []) : allClients),
    [salesOnly, allClients, myScope],
  );
  const quotations = useMemo(
    () => (salesOnly ? allQuotations.filter(q => q.createdBy === me?.id || (!!q.leadId && myLeadIds.has(q.leadId))) : allQuotations),
    [salesOnly, allQuotations, me?.id, myLeadIds],
  );
  // A sales person's own clients change with every convert, new client or new work: load them again
  // whenever the clients are loaded again, so a client just made is not hidden until a page reload
  const reloadScope = myScope.reload;
  useEffect(() => { if (salesOnly) reloadScope(); }, [salesOnly, allClients, reloadScope]);
  const b2bPartnersList = useMemo(() => {
    if (!salesOnly) return allPartners;
    const linked = new Set(clients.map(c => c.b2b_partner_id).filter(Boolean));
    return allPartners.filter(p => linked.has(p.id) || myPartnerNames.has(String(p.name || '').trim().toLowerCase()));
  }, [salesOnly, allPartners, clients, myPartnerNames]);
  // The company dashboard and the Business Club are for CRM and managers, not for sales
  useEffect(() => {
    if (salesOnly && (activeTab === 'dashboard' || activeTab === 'club')) navigate('/sales', { replace: true });
  }, [salesOnly, activeTab, navigate]);

  // ── Unified Clients & B2B Hub View States ──
  const [clientHubView, setClientHubView] = useState<'all_clients' | 'b2b_partners' | 'b2b_clients' | 'direct_clients' | 'referred_clients'>('all_clients');
  const [clientSearchTerm, setClientSearchTerm] = useState('');
  const deferredClientSearch = useDeferredValue(clientSearchTerm);
  const [clientLimit, setClientLimit] = useState(50);
  const [quoteLimit, setQuoteLimit] = useState(50);
  const [selectedB2BFilter, setSelectedB2BFilter] = useState('all');
  const [clientManagerFilter, setClientManagerFilter] = useState('all');
  // Direct clients tab: everyone, login sent, or no login yet
  const [portalFilter, setPortalFilter] = useState<'all' | 'sent' | 'none'>('all');
  const [showDsrWorksImport, setShowDsrWorksImport] = useState(false);

  // Sync route (/crm/b2b vs /crm/clients) with the sub-view
  useEffect(() => {
    if (location.pathname.includes('/crm/b2b')) {
      setClientHubView('b2b_partners');
    } else if (location.pathname.includes('/crm/clients')) {
      setClientHubView(prev => prev === 'b2b_partners' ? 'all_clients' : prev);
    }
  }, [location.pathname]);
  // Safe RFC4122 v4 UUID generator with fallback for non-secure origins
  const generateUUID = (): string => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  };

  const [dbLoading, setDbLoading] = useState(true);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  // ── Map Supabase row → Lead interface ────────────────────────────────────
  const mapLead = (row: any): Lead => ({
    id: row.id,
    name: row.contact_name ?? row.name ?? '',
    representativeName: row.representative_name ?? row.contact_name ?? row.name ?? '',
    email: row.email ?? '',
    phone: row.phone ?? '',
    companyName: row.company_name ?? undefined,
    source: row.source ?? 'b2b',
    status: row.status ?? 'interested',
    qualificationColor: (row.status === 'accepted' || row.status === 'converted' || row.status === 'quoted' || row.status === 'won') ? 'green' : (row.status === 'contacted' || row.status === 'called' || row.status === 'whatsapp_connected') ? 'yellow' : 'red',
    pipelineStep: row.pipeline_step ?? (row.status === 'new' ? 'connect' : row.status === 'contacted' ? 'follow_up' : row.status === 'quoted' ? 'update' : 'sort'),
    followUpDate: row.follow_up_date ?? undefined,
    notes: row.notes ?? '',
    created_at: row.created_at?.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
    isClubMember: row.is_club_member ?? false,
    activityHistory: row.activity_history ?? [],
    estimated_value: Number(row.estimated_value || row.deal_value || row.budget || 0),
    department_id: row.department_id || '',
    interested_service: row.interested_service || row.service_details || row.service_name || '',
    deal_stage: row.deal_stage || row.status || '',
  });

  // ── Map Supabase row → Client interface ──────────────────────────────────
  const mapClient = (
    row: any,
    servicesMap?: Map<string, string[]>,
    managerMap?: Map<string, string>,
    billingMap?: Map<string, number>,
    deptMap?: Map<string, string[]>
  ): Client => {
    const rawServices = row.services_package || [];
    const dbServices = servicesMap?.get(row.id) || [];
    const combinedServices = Array.from(new Set([...(Array.isArray(rawServices) ? rawServices : []), ...dbServices]));

    const computedManager = managerMap?.get(row.id) || row.overall_manager || '';
    const computedBilling = (row.monthly_billing && Number(row.monthly_billing) > 0)
      ? Number(row.monthly_billing)
      : (billingMap?.get(row.id) || 0);

    return {
      id: row.id,
      name: row.contact_person ?? row.full_name ?? row.company_name ?? row.name ?? '',
      email: row.email ?? '',
      phone: row.phone ?? '',
      companyPhone: row.company_phone ?? undefined,
      type: row.client_type ?? row.type ?? 'B2B',
      companyName: row.company_name ?? undefined,
      registrationNumber: row.cr_number ?? row.registration_number ?? undefined,
      b2b_partner_id: row.b2b_partner_id ?? undefined,
      b2b_partner_name: row.b2b_partner_name ?? undefined,
      partner_role: row.partner_role ?? undefined,
      referred_by_name: row.referred_by_name ?? undefined,
      servicesPackage: combinedServices,
      overallManager: computedManager,
      departments: deptMap?.get(row.id) || [],
      delegatedServices: row.delegated_services ?? {},
      created_at: row.created_at?.slice(0, 10) ?? '',
      monthlyBilling: computedBilling,
      yearlyBilling: computedBilling * 12,
      activityHistory: row.activity_history ?? [],
      contractExpiryDate: row.contract_expiry_date ?? undefined,
      isClubMember: row.is_club_member ?? false,
      portal_access_sent: !!row.portal_access_sent || !!row.portal_user_id,
      portal_sent_at: row.portal_sent_at ?? undefined,
      portal_user_id: row.portal_user_id ?? undefined,
    };
  };

  // ── Portal Access Modal State ─────────────────────────────────────────────
  const [portalTarget, setPortalTarget] = useState<PortalAccessTarget | null>(null);
  const [isPortalModalOpen, setIsPortalModalOpen] = useState(false);

  // ── Map Supabase row → Quotation interface ───────────────────────────────
  const mapQuotation = (row: any): Quotation => ({
    id: row.id,
    quoteNumber: row.quotation_number ?? row.quote_number ?? `QT-2026-${row.id.slice(0, 4)}`,
    leadId: row.lead_id ?? null,
    clientName: row.client_name ?? row.title ?? '',
    representativeName: row.representative_name ?? row.client_name ?? row.title ?? '',
    email: row.email ?? '',
    phone: row.phone ?? '',
    companyName: row.company_name ?? undefined,
    registrationNumber: row.registration_number ?? row.cr_number ?? undefined,
    type: row.client_type ?? 'B2B',
    serviceType: Array.isArray(row.services) ? row.services.join(', ') : (row.service_details ?? row.service_type ?? 'Bookkeeping & Tax'),
    servicesPackage: Array.isArray(row.services) ? row.services : ['Tax & VAT'],
    subtotal: row.subtotal ?? row.total_amount ?? 0,
    vatAmount: row.vat_amount ?? 0,
    budget: row.total_amount ?? row.subtotal ?? 0,
    status: row.status ?? 'pending',
    clientDecision: row.client_decision ?? null,
    clientReason: row.client_reason ?? null,
    version: row.version ?? 1,
    created_at: row.created_at?.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
    createdBy: row.created_by ?? undefined,
    notes: row.notes ?? '',
  });

  const [staffList, setStaffList] = useState(DEFAULT_STAFF);

  // ── Fetch all data from Supabase ─────────────────────────────────────────
  // Overlap guard: if a reload is already running, remember to run exactly one more
  // afterwards instead of launching 8 parallel full-table queries again.
  const fetchingAllRef = useRef(false);
  const refetchQueuedRef = useRef(false);

  const fetchAll = useCallback(async (isInitial = false): Promise<void> => {
    if (fetchingAllRef.current) {
      refetchQueuedRef.current = true;
      return;
    }
    fetchingAllRef.current = true;
    if (isInitial) setDbLoading(true);
    try {
      const [crmLeadsRes, leadsRes, clientsRes, quotesRes, profilesRes, servicesRes, clientJobsRes, b2bPartnersRes, staffList] = await Promise.all([
        supabase.from('crm_leads').select('*').order('created_at', { ascending: false }),
        supabase.from('leads').select('*').order('created_at', { ascending: false }),
        supabase.from('clients').select('*').order('created_at', { ascending: false }),
        supabase.from('quotations').select('*').order('created_at', { ascending: false }),
        supabase.from('profiles').select('id, full_name, email, role'),
        supabase.from('services').select('id, client_id, title, department_id, employee_id, status'),
        supabase.from('client_jobs').select('id, client_id, service_type, billing_type, status, amount'),
        supabase.from('b2b_partners').select('*').order('created_at', { ascending: false }),
        loadStaff().catch(() => []),
      ]);

      const allLeadsMap = new Map<string, Lead>();
      if (crmLeadsRes.data) {
        crmLeadsRes.data.forEach(r => allLeadsMap.set(r.id, mapLead(r)));
      }
      if (leadsRes.data) {
        leadsRes.data.forEach(r => {
          if (!allLeadsMap.has(r.id)) allLeadsMap.set(r.id, mapLead(r));
        });
      }
      setLeads(Array.from(allLeadsMap.values()));

      // Build real services, manager, and billing maps from database
      const clientServicesMap = new Map<string, string[]>();
      const clientManagerMap = new Map<string, string>();
      const clientBillingMap = new Map<string, number>();
      const clientDeptMap = new Map<string, string[]>();

      if (servicesRes.data) {
        for (const s of servicesRes.data) {
          if (!s.client_id || s.status === 'cancelled') continue;
          const dept = serviceDepartment(s.department_id);
          if (dept) {
            const dl = clientDeptMap.get(s.client_id) || [];
            if (!dl.includes(dept)) dl.push(dept);
            clientDeptMap.set(s.client_id, dl);
          }
          const cleanTitle = (s.title || '').split(' - ')[0].trim();
          if (cleanTitle) {
            const list = clientServicesMap.get(s.client_id) || [];
            if (!list.includes(cleanTitle)) list.push(cleanTitle);
            clientServicesMap.set(s.client_id, list);
          }
        }
      }

      const staffNames = new Map<string, string>(
        (profilesRes.data || []).map((p: any) => [p.id, p.full_name || p.email])
      );
      for (const c of clientsRes.data || []) {
        const name = staffNames.get(c.assigned_employee_id);
        if (name) clientManagerMap.set(c.id, name);

        // No works yet: the client belongs to the account owner's department (same rule as the client page)
        if (!clientDeptMap.has(c.id)) {
          const owner = staffList.find(p => p.id === c.assigned_employee_id)
            || staffList.find(p => p.name === (name || c.overall_manager));
          if (owner?.departments.length) clientDeptMap.set(c.id, owner.departments);
        }
      }

      if (clientJobsRes.data) {
        for (const job of clientJobsRes.data) {
          // a cancelled job (duplicate or dropped deal) adds no service and no billing
          if (!job.client_id || job.status === 'cancelled') continue;
          if (job.service_type) {
            const types = job.service_type.split(',').map((t: string) => t.trim()).filter(Boolean);
            const list = clientServicesMap.get(job.client_id) || [];
            for (const t of types) {
              if (!list.includes(t)) list.push(t);
            }
            clientServicesMap.set(job.client_id, list);
          }
          if (job.amount && Number(job.amount) > 0) {
            clientBillingMap.set(job.client_id, (clientBillingMap.get(job.client_id) || 0) + Number(job.amount));
          }
        }
      }

      if (clientsRes.data) {
        setClients(clientsRes.data.filter((row: any) => !row.is_archived).map(row => mapClient(row, clientServicesMap, clientManagerMap, clientBillingMap, clientDeptMap)));
      }
      if (quotesRes.data) setQuotations(quotesRes.data.map(mapQuotation));
      if (b2bPartnersRes.data) {
        setB2bPartnersList(b2bPartnersRes.data.filter((p: any) => !p.id?.startsWith('b2b-0')));
      }
      if (profilesRes.data && profilesRes.data.length > 0) {
        const fetchedStaff = profilesRes.data.filter(p => p.role !== 'client').map(p => ({
          id: p.id,
          name: p.full_name || p.email,
          dept: p.role === 'department_head' ? 'Department Head' : p.role.toUpperCase()
        }));
        setStaffList(fetchedStaff);
      }
    } catch (err) {
      console.error('CRM fetchAll error:', err);
    } finally {
      if (isInitial) setDbLoading(false);
      fetchingAllRef.current = false;
      if (refetchQueuedRef.current) {
        refetchQueuedRef.current = false;
        void fetchAll(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchAll(true);

    // One save fires realtime events on several tables (clients, services, client_jobs,
    // quotations...). Debounce so the burst collapses into a single reload.
    const refetch = debounce(() => { void fetchAll(false); }, 700);

    const ch = supabase
      .channel('crm_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_leads' }, refetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads' }, refetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'clients' }, refetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'quotations' }, refetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, refetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'client_jobs' }, refetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'b2b_partners' }, refetch)
      .subscribe();

    channelRef.current = ch;
    return () => {
      refetch.cancel();
      supabase.removeChannel(ch);
    };
  }, [fetchAll]);

  const [tips, setTips] = useState([
    { id: 'tip_1', title: 'GCC VAT Filing Guide', content: 'Ensure all input tax credits match custom clearance bills of entry for smooth filing.', date: '2026-08-01', category: 'Tax' },
    { id: 'tip_2', title: 'Financial Audit Readiness', content: 'Keep general ledgers reconciled and payroll PASI tax registries up to date before Q4 audit.', date: '2026-08-05', category: 'Audit' },
    { id: 'tip_3', title: 'SME Feasibility Checklists', content: 'For bank loan approvals, include a detailed 3-year cash flow projections model and sensitivity matrices.', date: '2026-08-10', category: 'Advisory' }
  ]);
  const [clubSearch, setClubSearch] = useState('');

  // WhatsApp States
  const [whatsAppModalOpen, setWhatsAppModalOpen] = useState(false);
  const [whatsAppTargetUser, setWhatsAppTargetUser] = useState<{ name: string; phone: string } | null>(null);
  const [whatsAppBroadcastMode, setWhatsAppBroadcastMode] = useState(false);
  const [selectedBroadcastTip, setSelectedBroadcastTip] = useState<{ title: string; content: string } | null>(null);
  const [whatsAppTemplate, setWhatsAppTemplate] = useState('welcome');
  const [whatsAppCustomText, setWhatsAppCustomText] = useState('');
  const [apiDispatching, setApiDispatching] = useState(false);
  const [apiProgress, setApiProgress] = useState(0);
  const [apiLogs, setApiLogs] = useState<string[]>([]);

  // Dossier & Logs States
  const [selectedLeadForHistory, setSelectedLeadForHistory] = useState<Lead | null>(null);
  const [newClientLogText, setNewClientLogText] = useState('');
  const [newLeadLogText, setNewLeadLogText] = useState('');

  // Pipeline View Mode & Filters
  const [pipelineViewMode, setPipelineViewMode] = useState<'kanban' | 'list'>('kanban');
  const [leadSearchQuery, setLeadSearchQuery] = useState('');
  const [leadStatusFilter, setLeadStatusFilter] = useState('all');
  const [leadStepFilter, setLeadStepFilter] = useState('all');

  // (localStorage sync removed — data is now persisted in Supabase)

  // Generate dynamic alerts (stale leads and expiring contracts)
  const dynamicAlerts = React.useMemo(() => {
    const alertsList: { type: 'stale_lead' | 'expiry'; title: string; desc: string }[] = [];

    // 1. Check for stale leads (> 7 days in follow_up or connect)
    leads.forEach(lead => {
      if (lead.pipelineStep === 'follow_up' || lead.pipelineStep === 'connect') {
        const created = new Date(lead.created_at);
        const today = new Date();
        const diffTime = Math.abs(today.getTime() - created.getTime());
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        if (diffDays > 7) {
          alertsList.push({
            type: 'stale_lead',
            title: isAr ? 'تحذير: فرصة معلقة قديمة' : 'Warning: Stale Lead',
            desc: isAr
              ? `العميل المحتمل ${lead.name} معلق في خطوة "${lead.pipelineStep === 'follow_up' ? 'المتابعة' : 'الاتصال'}" منذ ${diffDays} أيام.`
              : `Lead ${lead.name} has been stuck in "${lead.pipelineStep === 'follow_up' ? 'Follow-up' : 'Connect'}" step for ${diffDays} days.`,
          });
        }
      }
    });

    // 2. Check for contract expiries (within 30 days)
    clients.forEach(client => {
      if (client.contractExpiryDate) {
        const expiry = new Date(client.contractExpiryDate);
        const today = new Date();
        const diffTime = expiry.getTime() - today.getTime();
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        if (diffDays >= 0 && diffDays <= 30) {
          alertsList.push({
            type: 'expiry',
            title: isAr ? 'تنبيه: انتهاء عقد قريب' : 'Alert: Contract Expiring Soon',
            desc: isAr
              ? `عقد ${client.companyName || client.name} ينتهي خلال ${diffDays} يوم (${client.contractExpiryDate}).`
              : `Contract for ${client.companyName || client.name} expires in ${diffDays} days (${client.contractExpiryDate}).`,
          });
        }
      }
    });

    return alertsList;
  }, [leads, clients, isAr]);

  // --- Lead Qualification / Conversion States ---
  const [qualifyingLead, setQualifyingLead] = useState<Lead | null>(null);
  const [selectedAssignee, setSelectedAssignee] = useState(MOCK_EMPLOYEES[0].name);
  const [isSubmittingConvert, setIsSubmittingConvert] = useState(false);
  const [convertForm, setConvertForm] = useState({
    manager: '',
    services: ['Audit'] as string[],
    subType: 'Statutory audit',
    billingAmount: '750',
    workScopeNotes: '',
    sendPortalAccess: true,
  });

  const openConvertModal = (lead: Lead) => {
    setQualifyingLead(lead);
    setConvertForm({
      manager: staffList[0]?.name || MOCK_EMPLOYEES[0].name,
      services: ['Audit'],
      subType: 'Statutory audit',
      billingAmount: '750',
      workScopeNotes: lead.notes || '',
      sendPortalAccess: true,
    });
  };

  // --- Onboarding Client Modal/Form States ---
  const [showOnboardingModal, setShowOnboardingModal] = useState(false);
  const [isSubmittingOnboard, setIsSubmittingOnboard] = useState(false);
  const [onboardFormMsg, setOnboardFormMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [onboardIntakeMode, setOnboardIntakeMode] = useState<'quick' | 'full'>('quick');
  const [clientType, setClientType] = useState<'B2B' | 'B2C'>('B2B');
  const getInitialOnboardForm = (managerName?: string) => ({
    // B2B Channel Linking
    b2bPartnerId: '',
    b2bPartnerName: '',

    // Core Contacts & Identifiers
    name: '',
    position: 'General Manager / Owner',
    email: '',
    phone: '',
    companyPhone: '',
    companyName: '',
    registrationNumber: '',
    preferredCommunication: 'whatsapp' as 'whatsapp' | 'phone' | 'email',

    // Company Information (Page 1)
    industry: 'Trading & Services',
    yearEstablished: '2023',
    numberOfEmployees: '5-20',
    companyAddress: 'Muscat, Sultanate of Oman',
    website: '',
    socialMedia: '',

    // Current Business Status (Page 1)
    dealingWithAuditFirm: 'no' as 'yes' | 'no',
    accountingSoftware: 'QuickBooks / Zoho',
    currentAuditors: '',

    // Services of Interest & Future Plans (Page 1)
    servicePackage: [] as string[],
    futurePlans: [] as string[],

    // Follow-up & Opportunity Pipeline (Page 2)
    leadSource: 'B2B Referral Channel',
    proposalRequired: 'yes' as 'yes' | 'no',
    estimatedOpportunityValue: 0,
    probabilityOfClosing: 80,
    expectedClosingDate: new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0],
    assignedConsultant: managerName || MOCK_EMPLOYEES[0].name,
    priority: 'high' as 'high' | 'medium' | 'low',
    meetingNotes: '',
    afterMeetingChecklist: ['Quotation Company Profile are sent', 'Add to CRM'] as string[],

    // Operations & Assignments
    overallManager: managerName || MOCK_EMPLOYEES[0].name,
    initialActivity: '',
    monthlyBilling: 0,
    contractExpiryDate: '',
    isClubMember: false,
    autoQuotation: true
  });

  const [onboardForm, setOnboardForm] = useState(getInitialOnboardForm());

  const handleOpenOnboardWithPartner = (partnerId?: string, partnerName?: string) => {
    openNewClientModal('b2b', partnerId, partnerName);
  };

  // Client chosen on the Assign Work page (from the address /crm/combo/<client>)
  const [selectedClientForCombo, setSelectedClientForCombo] = useState<string>(routeClientId && location.pathname.includes('/crm/combo') ? routeClientId : '');
  useEffect(() => {
    if (routeClientId && location.pathname.includes('/crm/combo')) setSelectedClientForCombo(routeClientId);
  }, [routeClientId, location.pathname]);

  // --- Export & Approval States ---
  const [isVpSignedOff, setIsVpSignedOff] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);



  // --- Client History Detail View Modal ---
  const [selectedClientForHistory, setSelectedClientForHistory] = useState<Client | null>(null);
  const [clientToEdit, setClientToEdit] = useState<string | null>(null);

  // ── Mini-CRM Log & Interaction Modal ──────────────────────────────────────
  const [isLogModalOpen, setIsLogModalOpen] = useState(false);
  const [selectedLeadForLog, setSelectedLeadForLog] = useState<Lead | null>(null);
  const [logForm, setLogForm] = useState({
    type: 'call' as 'call' | 'whatsapp' | 'meeting' | 'note',
    status: 'interested' as Lead['status'],
    notes: '',
    followUpDate: new Date(Date.now() + 3 * 86400000).toISOString().split('T')[0],
  });

  // ── Quotation Builder & Studio States ────────────────────────────────────
  const [showQuotationModal, setShowQuotationModal] = useState(false);
  const [editingQuoteId, setEditingQuoteId] = useState<string | null>(null);
  const [isSubmittingQuotation, setIsSubmittingQuotation] = useState(false);
  const [quoteForm, setQuoteForm] = useState({
    leadId: '' as string | null,
    clientName: '',
    representativeName: '',
    companyName: '',
    email: '',
    phone: '',
    clientType: 'B2B' as 'B2B' | 'B2C',
    preparedBy: 'Maisarah Corporate Team',
    activity: 'Corporate Business Advisory',
    services: ['Tax & VAT'] as string[],
    baseAmount: '350',
    notes: '',
  });

  // Dynamic Interactive Builder options (Line items, docs, timeline, etc.)
  const [quoteLineItems, setQuoteLineItems] = useState<{ id: string; description: string; qty: number; rate: number }[]>([
    { id: '1', description: 'Tax & VAT Advisory & Compliance Services', qty: 1, rate: 350 }
  ]);
  const [quoteDiscount, setQuoteDiscount] = useState<number>(0);
  const [quoteDocsRequired, setQuoteDocsRequired] = useState<string[]>([
    'COLOR PASSPORT COPIES OF SHAREHOLDERS',
    'COLOR PHOTO OF THE SHARE HOLDER',
    'EMAIL ID',
    'CONTACT NUMBER',
    'DOCUMENTS PROVIDING PREVIOUS EXPERIENCE IN THE SAME LINE OF BUSINESS OR EDUCATION CERTIFICATE'
  ]);
  const [customDocInput, setCustomDocInput] = useState('');


  const [quotePaymentSchedule, setQuotePaymentSchedule] = useState({
    preset: '50_50' as '50_50' | 'full_advance' | 'completion' | 'custom',
    advanceTerms: 'Upon signing the quotation: 50%',
    balanceTerms: 'Upon completion of Visa / Service: 50%'
  });

  const [quoteImportantNotes, setQuoteImportantNotes] = useState<string[]>([
    'All government fees are subject to change without prior notice.',
    'All external approval fees shall be paid by the client as per voucher issued.',
    'Industrial activity fees will be charged based on the specific activity selected.',
    'This quotation is issued based on general business activity. Any variation in cost will be communicated before proceeding.'
  ]);

  const [quoteShowQty, setQuoteShowQty] = useState(true);
  const [quotePresentationMode, setQuotePresentationMode] = useState<'detailed' | 'simple'>('detailed');
  const [quotationSearchQuery, setQuotationSearchQuery] = useState('');
  const [quoteRange, setQuoteRange] = useDateRange('quotations');
  const [openQuoteMenuId, setOpenQuoteMenuId] = useState<string | null>(null);
  const [quotationStatusFilter, setQuotationStatusFilter] = useState<'all' | 'pending' | 'draft' | 'approved' | 'invoiced'>('all');
  const [quoteTypeFilter, setQuoteTypeFilter] = useState<'all' | 'quote' | 'letter'>('all');
  const [editingLetterId, setEditingLetterId] = useState<string | null>(null);

  // ── Document Studio Modal States ──────────────────────────────────────────
  const [engagementModalOpen, setEngagementModalOpen] = useState(false);
  const [bookkeepingProposalModalOpen, setBookkeepingProposalModalOpen] = useState(false);
  const [taxInvoiceModalOpen, setTaxInvoiceModalOpen] = useState(false);
  const [paymentReceiptModalOpen, setPaymentReceiptModalOpen] = useState(false);
  const [activeDocumentClient, setActiveDocumentClient] = useState<any>(null);

  // Quick Create Engagement Letter handler with route navigation
  const handleOpenCreateEngagementLetter = (initialClient?: any) => {
    const defaultData = {
      clientName: initialClient?.companyName || initialClient?.clientName || initialClient?.name || '',
      companyName: initialClient?.companyName || initialClient?.clientName || initialClient?.name || '',
      crNumber: initialClient?.crNumber || '',
      email: initialClient?.email || '',
      phone: initialClient?.phone || '',
      serviceType: 'Annual Statutory Audit',
      totalAmount: initialClient?.budget || initialClient?.amount || 450,
      subtotal: initialClient?.subtotal || 450,
      vatAmount: 0,
      quoteNumber: `EL-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`
    };
    setEditingLetterId(null);
    setActiveDocumentClient(defaultData);
    setEngagementModalOpen(true);
    if (!location.pathname.includes('/crm/engagement-letter')) {
      navigate('/crm/quotations?create=engagement', { replace: false });
    }
  };

  // A quotation saved without a lead: offer the open lead it most likely belongs to,
  // so the lead, quotation and conversion stay one record (no second lead)
  const askLinkOpenLead = async (p: { company?: string; contact?: string; phone?: string }): Promise<string | null> => {
    const match = await findOpenLeadFor(p);
    if (!match) return null;
    const ok = window.confirm(isAr
      ? `هذه الجهة موجودة كفرصة مفتوحة:\n${match.name}${match.owner ? `\nالمسؤول: ${match.owner}` : ''}\n\nربط هذا العرض بهذه الفرصة؟`
      : `This matches an open lead:\n${match.name}${match.owner ? `\nOwner: ${match.owner}` : ''}\n\nLink this quotation to that lead?`);
    return ok ? match.id : null;
  };

  // "Make quotation" / "Engagement letter" on a lead (/crm/quotations?lead=…&doc=letter):
  // the document opens filled from the lead and is saved linked to it
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const leadId = params.get('lead');
    if (!leadId) return;
    const asLetter = params.get('doc') === 'letter';
    navigate('/crm/quotations', { replace: true });
    void supabase.from('crm_leads').select('*').eq('id', leadId).maybeSingle().then(({ data: l, error }) => {
      if (error || !l) { alert(error?.message || (isAr ? 'لم يتم العثور على الفرصة.' : 'The lead was not found.')); return; }
      const { meta } = parseLeadNotes(l.notes);
      const company = (l.company_name || '').trim();
      const person = (l.contact_name || '').trim();
      const cr = String(meta.cr_number || l.notes?.match(/CR Number:\s*(\d{7})/i)?.[1] || '');
      const value = Number(l.estimated_value) || 0;
      const service = (meta.services && meta.services[0]) || l.interested_service || '';
      if (asLetter) {
        handleOpenCreateEngagementLetter({ companyName: company || person, crNumber: cr, email: l.email || '', phone: l.phone || '', ...(value > 0 ? { amount: value, subtotal: value } : {}) });
        setActiveDocumentClient((prev: any) => ({ ...(prev || {}), leadId: l.id }));
        return;
      }
      openQuotationModalForLead();
      setQuoteForm(prev => ({
        ...prev,
        leadId: l.id,
        clientName: company && person ? `${person} (${company})` : company || person,
        representativeName: person,
        companyName: company,
        email: l.email || '',
        phone: l.phone || '',
        clientType: company ? 'B2B' : 'B2C',
        activity: company ? 'Corporate Business Advisory' : 'Individual Financial Services',
        services: service ? [service] : prev.services,
        baseAmount: value > 0 ? String(value) : prev.baseAmount,
      }));
      if (service || value > 0) setQuoteLineItems([{ id: '1', description: service || 'Professional services', qty: 1, rate: value }]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  // "New quotation" on a client request: the form opens filled from the request
  useEffect(() => {
    const requestId = new URLSearchParams(location.search).get('request');
    if (!requestId) return;
    navigate('/crm/quotations', { replace: true });
    void supabase.from('client_requests').select('*').eq('id', requestId).maybeSingle().then(({ data: r, error }) => {
      if (error || !r) { alert(error?.message || (isAr ? 'لم يتم العثور على الطلب.' : 'The request was not found.')); return; }
      openQuotationModalForLead();
      const company = r.company_name || '';
      const person = r.contact_name || '';
      setQuoteForm(prev => ({
        ...prev,
        clientName: company && person ? `${person} (${company})` : company || person,
        representativeName: person,
        companyName: company,
        phone: r.phone || '',
        clientType: company ? 'B2B' : 'B2C',
        notes: [r.ref_no, r.details].filter(Boolean).join(' · '),
      }));
      setQuoteLineItems([{ id: '1', description: [r.service_name, r.financial_year && `(${isAr ? 'السنة المالية' : 'Financial year'} ${r.financial_year})`].filter(Boolean).join(' '), qty: 1, rate: 0 }]);
      setQuoteRequest({ id: r.id, clientId: r.client_id || null });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  // Synchronize route with Engagement Letter Studio
  useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    if (location.pathname === '/crm/engagement-letter' || searchParams.get('create') === 'engagement') {
      if (!engagementModalOpen) {
        setActiveDocumentClient((prev: any) => prev || {
          clientName: '',
          companyName: '',
          crNumber: '',
          serviceType: 'Annual Statutory Audit',
          totalAmount: 450,
          subtotal: 450,
          vatAmount: 0,
          quoteNumber: `EL-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`
        });
        setEngagementModalOpen(true);
      }
    }
  }, [location.pathname, location.search]);

  const convertNumberToWords = (num: number): string => {
    if (!num || num <= 0) return 'Zero Omani Rials Only';
    const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

    const inWords = (n: number): string => {
      if (n < 20) return a[n];
      if (n < 100) return b[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + a[n % 10] : '');
      if (n < 1000) return a[Math.floor(n / 100)] + ' Hundred' + (n % 100 !== 0 ? ' ' + inWords(n % 100) : '');
      if (n < 1000000) return inWords(Math.floor(n / 1000)) + ' Thousand' + (n % 1000 !== 0 ? ' ' + inWords(n % 1000) : '');
      return n.toString();
    };

    const whole = Math.floor(num);
    const baisa = Math.round((num - whole) * 1000);
    let result = inWords(whole) + ' Omani Rial';
    if (whole !== 1) result += 's';
    if (baisa > 0) {
      result += ' and ' + inWords(baisa) + ' Baisa';
    }
    result += ' Only';
    return result;
  };

    // ── Unified Client Onboarding Modal State (Normal & B2B) ──────────────────
  const [showClientModal, setShowClientModal] = useState(false);
  const [clientCategory, setClientCategory] = useState<'normal' | 'b2b' | 'partner'>('b2b');
  const [workStaff, setWorkStaff] = useState<StaffMember[]>([]);
  const [initialTaskRows, setInitialTaskRows] = useState<Record<string, { employeeId: string; fee: string }>>({});
  const [partnersVersion, setPartnersVersion] = useState(0);
  const [isSubmittingClient, setIsSubmittingClient] = useState(false);
  const [clientForm, setClientForm] = useState({
    name: '',
    companyName: '',
    registrationNumber: '',
    email: '',
    phone: '',
    source: emptySource(),
    services: [] as string[],
    notes: '',
    sendPortalAccess: false,
    createFolder: true,
    createTask: false,
    createDSR: false,
    dsrAmount: '',
    dsrPaymentStatus: 'Unpaid' as 'Paid' | 'Partial' | 'Unpaid',
    dsrPaymentMethod: 'Bank transfer' as 'Bank transfer' | 'Mobile Payment' | 'POS' | 'Cash',
  });

  useEffect(() => {
    if (showClientModal && workStaff.length === 0) loadStaff().then(setWorkStaff).catch(() => {});
  }, [showClientModal]);

  // Warn about an existing client while the new one is being typed
  const typedClient = {
    name: clientCategory === 'b2b' ? clientForm.companyName : clientForm.name,
    cr: clientCategory === 'b2b' ? clientForm.registrationNumber : '',
    phone: clientForm.phone,
    email: clientForm.email,
  };
  const duplicates = useDuplicateCheck(showClientModal && clientCategory !== 'partner', typedClient);
  const [clientFormError, setClientFormError] = useState('');
  // Years or quarters ticked for each tax service of the new client
  const [clientPeriods, setClientPeriods] = useState<Record<string, string[]>>({});
  const [clientNotice, setClientNotice] = useState('');

  useEffect(() => {
    if (!clientNotice) return;
    const timer = window.setTimeout(() => setClientNotice(''), 5000);
    return () => window.clearTimeout(timer);
  }, [clientNotice]);

  const openExistingClient = async (client: ExistingClient) => {
    if (client.is_archived) {
      const { data, error } = await supabase.from('clients').update({ is_archived: false }).eq('id', client.id).select('id');
      if (error || !data?.length) {
        setClientFormError(isAr ? 'تعذرت استعادة العميل. اطلب ذلك من المدير.' : 'The client could not be restored. Ask the manager to do it.');
        return;
      }
      await fetchAll();
    }
    setShowClientModal(false);
    navigate(`/crm/clients/${client.id}`);
  };

  const openNewClientModal = (category: 'normal' | 'b2b' | 'partner' = 'b2b', partnerId?: string, partnerName?: string) => {
    setClientCategory(category);
    setClientFormError('');
    setClientPeriods({});
    setClientForm({
      name: '',
      companyName: '',
      registrationNumber: '',
      email: '',
      phone: '',
      source: emptySource({ id: partnerId, name: partnerName }),
      services: [],
      notes: '',
      sendPortalAccess: false,
      createFolder: true,
      createTask: false,
      createDSR: false,
      dsrAmount: '',
      dsrPaymentStatus: 'Unpaid',
      dsrPaymentMethod: 'Bank transfer',
    });
    setShowClientModal(true);
  };

// ── Direct Client Onboarding Modal ───────────────────────────────────────
  const [showDirectClientModal, setShowDirectClientModal] = useState(false);
  const [isSubmittingDirectClient, setIsSubmittingDirectClient] = useState(false);
  const [directClientForm, setDirectClientForm] = useState({
    name: '',
    companyName: '',
    registrationNumber: '',
    email: '',
    phone: '',
    clientType: 'B2C' as 'B2B' | 'B2C',
    b2bPartnerId: '',
    services: ['Business Advisory'] as string[],
    manager: DEFAULT_STAFF[0].name,
    sendPortalAccess: false,
  });

  // ── Quick Add Lead Modal (Minimal Lead Capture) ─────────────────────────
  const [showQuickAddLeadModal, setShowQuickAddLeadModal] = useState(false);
  const [isSubmittingQuickLead, setIsSubmittingQuickLead] = useState(false);
  const [quickLeadForm, setQuickLeadForm] = useState({
    name: '',
    companyName: '',
    phone: '',
    email: '',
    source: 'b2b' as Lead['source'],
    status: 'interested' as Lead['status'],
    notes: '',
  });

  const handleQuickAddLeadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingQuickLead) return;
    setIsSubmittingQuickLead(true);
    try {
      const newLead = {
        contact_name: quickLeadForm.name,
        company_name: quickLeadForm.companyName || null,
        phone: quickLeadForm.phone,
        email: quickLeadForm.email || `${quickLeadForm.name.toLowerCase().replace(/\s+/g, '.')}@client.om`,
        source: quickLeadForm.source,
        interested_service: 'Tax & VAT Advisory',
        status: quickLeadForm.status === 'hot' || quickLeadForm.status === 'warm' ? 'contacted' : 'new',
        priority: 'medium',
        notes: quickLeadForm.notes,
      };

      const { error: crmErr } = await supabase.from('crm_leads').insert([newLead]);
      if (crmErr) {
        // Fallback to leads table
        await supabase.from('leads').insert([{
          name: quickLeadForm.name,
          company_name: quickLeadForm.companyName || null,
          phone: quickLeadForm.phone,
          email: quickLeadForm.email || `${quickLeadForm.name.toLowerCase().replace(/\s+/g, '.')}@client.om`,
          source: quickLeadForm.source,
          status: quickLeadForm.status,
          pipeline_step: 'follow_up',
          notes: quickLeadForm.notes,
          activity_history: [`${new Date().toISOString().slice(0, 10)} - Lead captured via Quick Add Lead`],
        }]);
      }

      setShowQuickAddLeadModal(false);
      setQuickLeadForm({ name: '', companyName: '', phone: '', email: '', source: 'b2b', status: 'interested', notes: '' });
      // Lead is already saved: refresh the list in the background instead of blocking the button.
      void fetchAll(false);
    } catch (err) {
      console.error('Error adding lead:', err);
      alert('Error creating lead. Please check inputs.');
    } finally {
      setIsSubmittingQuickLead(false);
    }
  };

  // ── Handlers for New Mini-CRM Features ───────────────────────────────────
  const openLogModal = (lead: Lead) => {
    setSelectedLeadForLog(lead);
    setLogForm({
      type: 'call',
      status: lead.status || 'interested',
      notes: '',
      followUpDate: lead.followUpDate || new Date(Date.now() + 3 * 86400000).toISOString().split('T')[0],
    });
    setIsLogModalOpen(true);
  };

  const handleSaveLogSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLeadForLog) return;
    try {
      const today = new Date().toISOString().split('T')[0];
      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const logEntry = `${today} ${timeStr} [${logForm.type.toUpperCase()}]: ${logForm.notes}`;
      const updatedHistory = [...(selectedLeadForLog.activityHistory || []), logEntry];

      await Promise.allSettled([
        supabase.from('crm_leads').update({
          status: logForm.status === 'hot' || logForm.status === 'warm' ? 'contacted' : logForm.status,
          notes: logForm.notes ? `${selectedLeadForLog.notes || ''}\n${logEntry}` : selectedLeadForLog.notes,
        }).eq('id', selectedLeadForLog.id),
        supabase.from('leads').update({
          status: logForm.status,
          follow_up_date: logForm.followUpDate,
          activity_history: updatedHistory,
        }).eq('id', selectedLeadForLog.id)
      ]);

      alert(isAr ? 'تم تسجيل التفاعل وتحديث حالة العميل المحتمل بنجاح!' : 'Interaction logged & lead status updated successfully!');
      setIsLogModalOpen(false);
      fetchAll();
    } catch (err: any) {
      alert(err.message || 'Error saving interaction log');
    }
  };

  // A quotation started from a client request is linked to it, and to the client's company
  const [quoteRequest, setQuoteRequest] = useState<{ id: string; clientId: string | null } | null>(null);

  const openQuotationModalForLead = (lead?: Lead) => {
    setEditingQuoteId(null);
    setQuoteRequest(null);
    if (lead) {
      setQuoteForm({
        leadId: lead.id,
        clientName: lead.companyName ? `${lead.name} (${lead.companyName})` : lead.name,
        representativeName: lead.name,
        companyName: lead.companyName || '',
        email: lead.email,
        phone: lead.phone,
        clientType: lead.companyName ? 'B2B' : 'B2C',
        preparedBy: 'Maisarah Corporate Team',
        activity: lead.companyName ? 'Corporate Business Advisory' : 'Individual Financial Services',
        services: ['Tax & VAT'],
        baseAmount: '350',
        notes: lead.notes || '',
      });
      setQuoteLineItems([
        { id: '1', description: lead.notes ? `Scope: ${lead.notes}` : 'Tax & VAT Advisory & Compliance Services', qty: 1, rate: 350 }
      ]);
    } else {
      setQuoteForm({
        leadId: null,
        clientName: '',
        representativeName: '',
        companyName: '',
        email: '',
        phone: '',
        clientType: 'B2B',
        preparedBy: 'Maisarah Corporate Team',
        activity: 'Corporate Business Advisory',
        services: ['Tax & VAT'],
        baseAmount: '350',
        notes: '',
      });
      setQuoteLineItems([
        { id: '1', description: 'Tax & VAT Advisory & Compliance Services', qty: 1, rate: 350 }
      ]);
    }
    setShowQuotationModal(true);
  };

  const openEditQuotationModal = (quote: Quotation) => {
    setEditingQuoteId(quote.id);
    // saved with everything typed: open it exactly as it was
    const saved = savedStudio(quote.notes);
    if (saved) {
      setQuoteForm(saved.form);
      setQuoteLineItems(saved.items);
      setQuoteDiscount(saved.discount || 0);
      setQuoteDocsRequired(saved.docs);
      setQuotePaymentSchedule(saved.schedule);
      setQuoteImportantNotes(saved.notes);
      setQuoteShowQty(saved.showQty);
      setQuotePresentationMode(saved.mode);
      setShowQuotationModal(true);
      return;
    }
    const subtotal = quote.subtotal || quote.budget || 350;
    setQuoteForm({
      leadId: quote.leadId || null,
      clientName: quote.clientName,
      representativeName: quote.representativeName || quote.clientName,
      companyName: quote.companyName || '',
      email: quote.email || '',
      phone: quote.phone || '',
      clientType: quote.type || 'B2B',
      preparedBy: 'Maisarah Corporate Team',
      activity: quote.type === 'B2B' ? 'Corporate Business Advisory' : 'Individual Financial Services',
      services: quote.servicesPackage || ['Tax & VAT'],
      baseAmount: subtotal.toString(),
      notes: '',
    });
    setQuoteLineItems([
      { id: '1', description: quote.serviceType || 'Financial & Tax Advisory Services', qty: 1, rate: subtotal }
    ]);
    setShowQuotationModal(true);
  };

  const handleSaveQuotationSubmit = async (asDraft = false) => {
    if (isSubmittingQuotation) return;
    setIsSubmittingQuotation(true);

    try {
      const lineSubtotal = quoteLineItems.reduce((acc, item) => acc + (item.qty * item.rate), 0);
      const baseAmt = Math.max(0, lineSubtotal - quoteDiscount);
      const vatAmt = 0;
      const totalAmt = +baseAmt.toFixed(3);
      const serviceNamesList = quoteLineItems.map(i => i.description);
      const serviceDetailsStr = serviceNamesList.join(', ');

      const finalClientName = quoteForm.companyName
        ? (quoteForm.clientName && quoteForm.clientName !== quoteForm.companyName
          ? `${quoteForm.companyName} (${quoteForm.clientName})`
          : quoteForm.companyName)
        : (quoteForm.clientName || 'Valued Client');

      const studio = {
        form: quoteForm, items: quoteLineItems, discount: quoteDiscount, docs: quoteDocsRequired,
        schedule: quotePaymentSchedule, notes: quoteImportantNotes, showQty: quoteShowQty, mode: quotePresentationMode,
      };

      // Tells the lead it was quoted (only when a quotation is really sent)
      const markLeadQuoted = async (leadId: string, quoteNum: string) => {
        await Promise.allSettled([
          supabase.from('crm_leads').update({ status: 'quoted', estimated_value: totalAmt }).eq('id', leadId),
          supabase.from('leads').update({
            status: 'quoted',
            pipeline_step: 'update',
            activity_history: [
              ...(leads.find(l => l.id === leadId)?.activityHistory || []),
              `${new Date().toISOString().split('T')[0]} - Quotation #${quoteNum} generated for OMR ${totalAmt}.`,
            ],
          }).eq('id', leadId),
        ]);
      };

      if (editingQuoteId) {
        const { error } = await supabase.from('quotations').update({
          client_name: finalClientName,
          notes: studioNotes(quoteForm.companyName || quoteForm.clientName ? `Proposal for ${quoteForm.companyName || quoteForm.clientName}` : 'Proposal', studio),
          ...(asDraft ? { status: 'draft' } : {}),
          client_type: quoteForm.clientType,
          services: serviceNamesList.length > 0 ? serviceNamesList : quoteForm.services,
          service_details: serviceDetailsStr,
          subtotal: baseAmt,
          vat_amount: vatAmt,
          total_amount: totalAmt,
        }).eq('id', editingQuoteId);

        if (error) throw error;

        if (asDraft) {
          alert(isAr ? 'تم حفظ المسودة.' : 'Draft saved.');
        } else {
          // a draft becomes a real quotation now
          const num = `QT-2026-${Math.floor(1000 + Math.random() * 9000)}`;
          if (await sendDraft(editingQuoteId, 'sent', num)) {
            const cid = clientIdForQuoteName(finalClientName, allClients.map(c => ({ id: c.id, company_name: c.companyName || c.name, cr_number: c.registrationNumber })));
            const draftRow = quotations.find(q => q.id === editingQuoteId);
            let leadId: string | null = quoteForm.leadId || draftRow?.leadId || null;
            let linkedNow = false;
            if (!leadId) {
              leadId = await askLinkOpenLead({ company: quoteForm.companyName, contact: quoteForm.representativeName || quoteForm.clientName, phone: quoteForm.phone });
              if (leadId) {
                linkedNow = true;
                await supabase.from('quotations').update({ lead_id: leadId }).eq('id', editingQuoteId);
              }
            }
            if (!leadId && !cid) {
              const { data: auth } = await supabase.auth.getUser();
              leadId = await createLeadForQuote({
                contactName: quoteForm.clientName, companyName: quoteForm.companyName, phone: quoteForm.phone, email: quoteForm.email,
                services: serviceNamesList, value: totalAmt, owner: auth.user?.user_metadata?.full_name, userId: auth.user?.id,
              });
              if (leadId) await supabase.from('quotations').update({ lead_id: leadId }).eq('id', editingQuoteId);
            }
            if (leadId && (quoteForm.leadId || linkedNow)) await markLeadQuoted(leadId, num);
            alert(isAr ? `تم إنشاء عرض السعر برقم ${num}.` : `Quotation #${num} created from your draft.`);
          } else {
            alert(isAr ? 'تم تحديث عرض السعر بنجاح!' : 'Quotation updated successfully!');
          }
        }
      } else {
        const quoteNum = asDraft ? draftNumber('QT') : `QT-2026-${Math.floor(1000 + Math.random() * 9000)}`;

        const quoteClientId = quoteRequest?.clientId || clientIdForQuoteName(finalClientName, allClients.map(c => ({ id: c.id, company_name: c.companyName || c.name, cr_number: c.registrationNumber })));
        // Not from a lead and not a registered client: add it to the lead pipeline
        let quoteLeadId: string | null = quoteForm.leadId || null;
        let linkedNow = false;
        const { data: auth } = await supabase.auth.getUser();
        if (!asDraft && !quoteLeadId) {
          quoteLeadId = await askLinkOpenLead({ company: quoteForm.companyName, contact: quoteForm.representativeName || quoteForm.clientName, phone: quoteForm.phone });
          linkedNow = !!quoteLeadId;
        }
        if (!asDraft && !quoteLeadId && !quoteClientId) {
          quoteLeadId = await createLeadForQuote({
            contactName: quoteForm.clientName,
            companyName: quoteForm.companyName,
            phone: quoteForm.phone,
            email: quoteForm.email,
            services: serviceNamesList,
            value: totalAmt,
            owner: auth.user?.user_metadata?.full_name,
            userId: auth.user?.id,
          });
        }

        const { error } = await supabase.from('quotations').insert([{
          quote_number: quoteNum,
          created_by: auth.user?.id || null,
          client_id: quoteRequest?.clientId || quoteClientId,
          ...(quoteRequest ? { request_id: quoteRequest.id } : {}),
          lead_id: quoteLeadId,
          client_name: finalClientName,
          notes: studioNotes(quoteForm.companyName || quoteForm.clientName ? `Proposal for ${quoteForm.companyName || quoteForm.clientName}` : 'Service Proposal', studio),
          client_type: quoteForm.clientType,
          services: serviceNamesList.length > 0 ? serviceNamesList : quoteForm.services,
          service_details: serviceDetailsStr,
          subtotal: baseAmt,
          vat_amount: vatAmt,
          total_amount: totalAmt,
          status: asDraft ? 'draft' : 'sent',
          valid_until: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
        }]);

        if (error) throw error;

        if (!asDraft && quoteLeadId && (quoteForm.leadId || linkedNow)) await markLeadQuoted(quoteLeadId, quoteNum);

        alert(asDraft
          ? (isAr ? 'تم حفظ المسودة.' : 'Draft saved.')
          : (isAr ? `تم إنشاء عرض السعر برقم ${quoteNum} بنجاح!` : `Quotation #${quoteNum} created successfully!`));
      }

      setShowQuotationModal(false);
      setEditingQuoteId(null);
      setQuoteRequest(null);
      await fetchAll();
    } catch (err: any) {
      alert(err.message || 'Error saving quotation');
    } finally {
      setIsSubmittingQuotation(false);
    }
  };

  const handleArchiveClient = async (client: Client) => {
    const label = client.companyName || client.name;
    const ok = window.confirm(isAr
      ? `أرشفة العميل "${label}"؟ سيختفي من القائمة، ولا يتم حذف أي بيانات.`
      : `Archive "${label}"? It will disappear from this list. No data is deleted.`);
    if (!ok) return;
    const { error } = await supabase.from('clients').update({ is_archived: true }).eq('id', client.id);
    if (error) { alert(error.message); return; }
    setClients(prev => prev.filter(c => c.id !== client.id));
  };

  const handleClientAcceptsQuote = async (quotation: Quotation) => {
    const who = quotation.companyName || quotation.clientName;
    const ref = quotation.quoteNumber || quotation.id;

    // Accepted before (then re-opened): only put the status back, with the first acceptance date.
    // A new job, DSR entry and conversion date would all be duplicates.
    const { data: earlierJobs, error: jobsError } = await supabase
      .from('client_jobs')
      .select('id, created_at')
      .eq('quotation_id', quotation.id)
      .order('created_at', { ascending: true })
      .limit(1);
    if (jobsError) {
      alert(isAr ? 'تعذر التحقق من الأعمال السابقة لهذا العرض. حاول مرة أخرى.' : 'Could not check the earlier works of this quotation. Please try again.');
      return;
    }
    const firstAccepted = earlierJobs?.[0]?.created_at as string | undefined;
    if (firstAccepted) {
      const when = new Date(firstAccepted).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      if (!window.confirm(isAr
        ? `عرض السعر ${ref} مقبول سابقاً بتاريخ ${when}.\n\nإعادته إلى "مقبول" فقط، بنفس التاريخ القديم؟\nلن يتم إنشاء عمل جديد أو قيد DSR جديد.`
        : `Quotation ${ref} was already accepted on ${when}.\n\nOnly mark it accepted again, with the old date?\nNo new work, DSR entry or date will be made.`)) return;
      const { error } = await supabase.from('quotations').update({ status: 'approved', approved_at: firstAccepted }).eq('id', quotation.id);
      if (error) { alert(error.message); return; }
      alert(isAr ? `عاد عرض السعر ${ref} إلى "مقبول" بتاريخه القديم.` : `Quotation ${ref} is accepted again, with its old date.`);
      fetchAll();
      return;
    }

    const ok = window.confirm(isAr
      ? `تأكيد قبول العميل "${who}"؟
سيتم إضافة العميل (إن لم يكن مسجلاً) وإشعار رئيس القسم لإسناد العمل، وإشعار المحاسب. يُضاف قيد DSR عند بدء العمل أو تسجيل دفعة.`
      : `Confirm that "${who}" accepted this quotation?

This will add the client (if not already registered), tell the department head to assign the work, and tell the accountant. The DSR line comes when the work starts or a payment is recorded.`);
    if (!ok) return;
    try {
      await supabase.from('quotations').update({ status: 'approved' }).eq('id', quotation.id);

      if (quotation.leadId) {
        await Promise.allSettled([
          supabase.from('crm_leads').update({ status: 'accepted', converted_at: new Date().toISOString() }).eq('id', quotation.leadId),
          supabase.from('leads').update({ status: 'converted', pipeline_step: 'sort' }).eq('id', quotation.leadId)
        ]);
      }

      // Look in the saved clients themselves (CR, then name in any letter case), not only this screen's list,
      // so accepting a quotation never adds the same company twice
      const existingClientId = clientIdForQuoteName(
        quotation.companyName || quotation.clientName,
        allClients.map(c => ({ id: c.id, company_name: c.companyName || c.name, cr_number: c.registrationNumber }))
      ) || (await findSavedClient(quotation.companyName || quotation.clientName, quotation.registrationNumber, isAr))?.id || null;
      let newClient: { id: string } | null = existingClientId ? { id: existingClientId } : null;
      if (!newClient) {
        const { data: created, error: clientErr } = await supabase.from('clients').insert([{
          company_name: quotation.companyName || quotation.clientName,
          contact_person: quotation.representativeName || quotation.clientName,
          // the CR lets the next quotation or DSR entry find this client
          cr_number: (quotation.registrationNumber || '').replace(/\D/g, '').length === 7 ? (quotation.registrationNumber || '').replace(/\D/g, '') : null,
          email: quotation.email || '',
          phone: quotation.phone || '',
          monthly_billing: quotation.budget,
          source: quotation.type === 'B2B' ? 'b2b' : 'direct',
          ...(salesOnly && me?.id ? { assigned_employee_id: me.id } : {}),
        }]).select().maybeSingle();
        if (clientErr) console.warn('Client insert notice:', clientErr.message);
        newClient = created;
        if (created && quotation.leadId) {
          const { data: lead } = await supabase.from('crm_leads').select('notes').eq('id', quotation.leadId).maybeSingle();
          await copyLeadSource(created.id, lead?.notes);
        }
      }
      if (newClient) {
        await supabase.from('quotations').update({ client_id: newClient.id }).eq('id', quotation.id);
        if (quotation.leadId) {
          await supabase.from('crm_leads').update({ converted_client_id: newClient.id }).eq('id', quotation.leadId);
        }
      }

      const serviceName = quotation.serviceType || 'Bookkeeping & Tax';
      await supabase.from('client_jobs').insert([{
        client_id: newClient ? newClient.id : null,
        quotation_id: quotation.id,
        service_type: serviceName,
        billing_type: 'one_time',
        status: 'pending',
        amount: quotation.subtotal || quotation.budget,
        vat_amount: quotation.vatAmount || 0,
        description: `New Job Task from Accepted Quote #${quotation.quoteNumber || quotation.id}. Client: ${quotation.clientName}`,
        deadline: new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0],
      }]);

      await notifyHeadsOfServices([serviceName], 'New Client Job Task — Quote Accepted!', `Client "${quotation.clientName}" accepted quote (${serviceName}).`);

      await supabase.from('notifications').insert([{
        role: 'accountant',
        type: 'general',
        title: 'Quotation approved',
        message: `Quotation for "${quotation.clientName}" approved. Amount: OMR ${quotation.budget.toFixed(3)}. The Sales Register line comes when the work starts or a payment is recorded.`,
        ref_id: quotation.id,
        ref_table: 'quotations',
      }]);

      // No Sales Register line here: accepting is an agreement, not money. The unpaid line is added
      // when the assigned person starts the work (linked to that work), so it is never there twice.

      alert(isAr
        ? `تم قبول عرض السعر رقم ${quotation.quoteNumber || quotation.id}! تم إضافة العميل وإرسال المهمة لرئيس القسم بنجاح! 🎉`
        : `🎉 Client Accepted Quote #${quotation.quoteNumber || quotation.id}! Client onboarded & Job Task sent to HOD!`
      );
      fetchAll();
    } catch (err: any) {
      alert(err.message || 'Error processing quote acceptance');
    }
  };

  const handleResetQuoteStatus = async (quotation: Quotation) => {
    const ref = quotation.quoteNumber || quotation.id;
    const who = quotation.companyName || quotation.clientName;
    if (!window.confirm(isAr
      ? `إعادة فتح عرض السعر ${ref} (${who})؟\n\nسيعود إلى "مرسل" ويخرج من المبيعات المقبولة حتى يُقبل مرة أخرى.\nالعميل والأعمال وقيود DSR تبقى كما هي.`
      : `Re-open quotation ${ref} (${who})?\n\nIt goes back to Sent and leaves the accepted sales until it is accepted again.\nThe client, works and DSR entries stay as they are.`)) return;
    try {
      const { error } = await supabase.from('quotations').update({ status: 'sent' }).eq('id', quotation.id);
      if (error) throw error;
      alert(isAr ? 'تم إعادة تعيين حالة عرض السعر إلى "معلق/مرسل"!' : 'Quotation status reset to Pending/Sent!');
      fetchAll();
    } catch (err: any) {
      alert(err.message || 'Error resetting quote status');
    }
  };

  const handleDeleteQuote = async (quotation: Quotation) => {
    const label = (quotation as any).quote_number || (quotation as any).quoteNumber || 'this quotation';
    if (!window.confirm(isAr ? 'حذف عرض السعر نهائياً؟' : 'Delete ' + label + ' permanently? This cannot be undone.')) return;
    try {
      const { error } = await supabase.from('quotations').delete().eq('id', quotation.id);
      if (error) throw error;
      fetchAll();
    } catch (err: any) {
      alert(err.message || 'Could not delete the quotation');
    }
  };

  const handleClientSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingClient) return;
    setIsSubmittingClient(true);
    setClientFormError('');

    try {
      const isCorporate = clientCategory === 'b2b';
      const crTyped = isCorporate ? clientForm.registrationNumber.trim() : '';
      if (crTyped && crTyped.length !== 7) {
        setClientFormError(isAr ? 'السجل التجاري يتكون من 7 أرقام. أكمله أو اتركه فارغاً.' : 'A CR number has 7 digits. Complete it or leave it empty.');
        setIsSubmittingClient(false);
        return;
      }

      // Check again against the latest list: a colleague may have added this client meanwhile
      const latest = await duplicates.reload();
      const found = latest ? findDuplicates(typedClient, latest) : [];
      if (found.some(d => d.sameCr)) {
        setClientFormError(isAr ? 'لم يتم الحفظ: هذا السجل التجاري مسجل لعميل موجود (انظر أعلاه).' : 'Not saved: this CR number belongs to an existing client (see above).');
        setIsSubmittingClient(false);
        return;
      }
      const shown = new Set(duplicates.matches.map(d => d.client.id));
      if (found.some(d => !shown.has(d.client.id))) {
        setClientFormError(isAr ? 'وجدنا عميلاً مشابهاً (انظر أعلاه). اضغط حفظ مرة أخرى إذا كان مختلفاً.' : 'A similar client was just found (see above). Press Save again if yours is different.');
        setIsSubmittingClient(false);
        return;
      }

      if (clientForm.createTask && clientForm.services.length > 0) {
        const missing = clientForm.services.find(srv => !initialTaskRows[srv]?.employeeId);
        if (missing) {
          setClientFormError(isAr ? `اختر الموظف للخدمة: ${missing}` : `Please choose an employee for: ${missing}`);
          setIsSubmittingClient(false);
          return;
        }
        const noPeriod = clientForm.services.find(srv => needsPeriod(srv) && !clientPeriods[srv]?.length);
        if (noPeriod) {
          setClientFormError(isAr ? `حدد الفترة للخدمة: ${noPeriod}` : `Please choose the period for: ${noPeriod}`);
          setIsSubmittingClient(false);
          return;
        }
      }
      const sourceProblem = sourceError(clientForm.source, isAr);
      if (sourceProblem) throw new Error(sourceProblem);
      const contactName = (clientForm.name || '').trim();
      const company = isCorporate ? (clientForm.companyName || contactName).trim() : contactName;
      const cleanEmail = clientForm.email?.trim() || null;
      const cleanPhone = clientForm.phone?.trim() || null;
      const cleanCr = isCorporate ? (clientForm.registrationNumber?.trim() || null) : null;

      if (!contactName && !company) {
        throw new Error(isAr ? 'يرجى إدخال اسم العميل أو اسم المنشأة' : 'Please enter contact person or company name');
      }

      // A referral-only client is ours: no partner goes on its Sales Register lines
      const selectedPartner = clientForm.source.kind === 'b2b'
        ? { id: clientForm.source.partnerId || null, name: clientForm.source.partnerName.trim() }
        : null;
      const expiryDate = new Date(Date.now() + 365 * 86400000).toISOString().split('T')[0];

      // 1. Insert into clients table with automatic missing-column fallback
      const clientInsertPayload: Record<string, any> = {
        company_name: company,
        contact_person: contactName,
        cr_number: cleanCr,
        email: cleanEmail,
        phone: cleanPhone,
        monthly_billing: 0,
        contract_expiry_date: expiryDate,
        source: 'direct',
        client_type: isCorporate ? 'B2B' : 'B2C',
        ...sourceColumns(clientForm.source),
        notes: clientForm.notes || null,
        ...(salesOnly && me?.id ? { assigned_employee_id: me.id } : {}),
      };

      let newClient: any = null;
      let clientErr: any = null;

      for (let attempt = 0; attempt < 6; attempt++) {
        const res = await supabase.from('clients').insert([clientInsertPayload]).select().maybeSingle();
        newClient = res.data;
        clientErr = res.error;

        const missingMatch = clientErr?.message?.match(/Could not find the '([^']+)' column/i)
          || clientErr?.message?.match(/column ["']?([a-zA-Z0-9_]+)["']? of relation/i);
        const missingCol = missingMatch?.[1];
        if (clientErr && isReferralColumnError(missingCol)) throw new Error(REFERRAL_SQL_MESSAGE);
        if (clientErr && missingCol && missingCol in clientInsertPayload) {
          delete clientInsertPayload[missingCol];
          continue;
        }
        break;
      }

      if (clientErr) throw clientErr;

      // 1b. Create company document folder if requested
      if (clientForm.createFolder && newClient?.id) {
        void Promise.resolve(ensureCompanyDocumentFolder(newClient.id, company)).catch(err => console.warn('Company folder notice:', err));
      }

      // 2. Create tasks/jobs only if requested
      let firstServiceId: string | undefined;
      let firstDeptId = 'bookkeeping';
      if (clientForm.createTask && clientForm.services.length > 0) {
        const notesSuffix = clientForm.notes?.trim() ? ` — ${clientForm.notes.trim()}` : '';
        const notices: any[] = [];
        for (const srv of clientForm.services) {
          const row = initialTaskRows[srv];
          const dept = departmentOfService(srv) || 'bookkeeping';
          firstDeptId = dept;
          const fee = parseFloat(row?.fee || '') || 0;
          // One task covers every year or quarter ticked
          const title = srv + periodText(srv, clientPeriods[srv] || []);

          const payload: any = {
            client_id: newClient ? newClient.id : null,
            title,
            description: `${title} for ${company}${notesSuffix}`,
            department_id: dept,
            employee_id: row.employeeId,
            status: 'pending',
            charge_amount: fee,
            budget: fee,
          };
          let res = await supabase.from('services').insert([payload]).select('id').maybeSingle();
          if (res.error && /charge_amount|budget|description/.test(res.error.message)) {
            const { charge_amount, budget, description, ...basic } = payload;
            res = await supabase.from('services').insert([basic]).select('id').maybeSingle();
          }
          if (res.error) { console.warn('Initial task not saved:', res.error.message); continue; }
          if (!firstServiceId && res.data?.id) firstServiceId = res.data.id;

          const job = await supabase.from('client_jobs').insert([{
            client_id: newClient ? newClient.id : null,
            service_type: title,
            billing_type: 'one_time',
            status: 'pending',
            assigned_employee: row.employeeId,
            amount: fee,
            vat_amount: 0, // no VAT on office work
            description: `${title} for ${company}${notesSuffix}`,
          }]);
          if (job.error) console.warn('client_jobs not saved:', job.error.message);

          notices.push({
            recipientId: row.employeeId,
            serviceId: res.data?.id,
            title: isAr ? 'تم تكليفك بعمل جديد' : 'New work assigned to you',
            message: `${title} — ${company}${fee ? `. ${isAr ? 'الأتعاب' : 'Fee'}: OMR ${fee.toFixed(3)}` : ''}`,
          });
        }
        await sendWorkNotices(notices);
      }

      // 4. Send notification to HOD
      if (!(clientForm.createTask && clientForm.services.length > 0)) await notifyHeadsOfServices(clientForm.services, isCorporate ? 'New B2B Client Onboarded' : 'New Direct Client Onboarded', `Client "${company}" added. Services: ${clientForm.services.join(', ')}.`);

      // 5. Open portal access modal if checked and email provided
      if (clientForm.sendPortalAccess && cleanEmail) {
        setPortalTarget({
          id: newClient ? newClient.id : 'client',
          type: 'client',
          name: contactName,
          companyName: company,
          email: cleanEmail,
          phone: cleanPhone || '',
          portalAccessSent: false
        });
        setIsPortalModalOpen(true);
      } else {
        setClientNotice(isAr ? `تم حفظ العميل "${company}".` : `Client "${company}" saved.`);
      }

      setShowClientModal(false);
      setClientForm({
        name: '',
        companyName: '',
        registrationNumber: '',
        email: '',
        phone: '',
        source: emptySource(),
        services: [],
        notes: '',
        sendPortalAccess: false,
        createFolder: true,
        createTask: false,
        createDSR: false,
        dsrAmount: '',
        dsrPaymentStatus: 'Unpaid',
        dsrPaymentMethod: 'Bank transfer',
      });
      await fetchAll();
    } catch (err: any) {
      console.error('Error adding client:', err);
      setClientFormError((isAr ? 'لم يتم حفظ العميل: ' : 'The client was not saved: ') + (err.message || ''));
    } finally {
      setIsSubmittingClient(false);
    }
  };

  const handleDirectClientSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingDirectClient) return;
    setIsSubmittingDirectClient(true);

    try {
      const billing = parseFloat(directClientForm.billingAmount) || 0;
      const expiryDate = new Date(Date.now() + 365 * 86400000).toISOString().split('T')[0];

      const contactName = (directClientForm.name || '').trim();
      const company = (directClientForm.companyName || contactName).trim();
      const cleanEmail = directClientForm.email?.trim() || null;
      const cleanPhone = directClientForm.phone?.trim() || null;
      const cleanCr = directClientForm.registrationNumber?.trim() || null;

      if (!contactName && !company) {
        throw new Error(isAr ? 'يرجى إدخال اسم العميل أو اسم المنشأة' : 'Please enter contact person or company name');
      }

      const selectedPartner = b2bPartnersList.find(p => p.id === directClientForm.b2bPartnerId);
      const isCorporate = Boolean(directClientForm.companyName.trim());

      // 1. Insert into clients table
      let { data: newClient, error: clientErr } = await supabase.from('clients').insert([{
        company_name: company,
        contact_person: contactName,
        cr_number: cleanCr,
        email: cleanEmail,
        phone: cleanPhone,
        monthly_billing: 0,
        contract_expiry_date: expiryDate,
        source: selectedPartner ? 'b2b' : 'direct',
        client_type: isCorporate ? 'B2B' : 'B2C',
        b2b_partner_id: selectedPartner ? selectedPartner.id : null,
        b2b_partner_name: selectedPartner ? selectedPartner.name : null,
      }]).select().maybeSingle();

      if (clientErr && clientErr.message?.includes('client_type')) {
        const retry = await supabase.from('clients').insert([{
          company_name: company,
          contact_person: contactName,
          cr_number: cleanCr,
          email: cleanEmail,
          phone: cleanPhone,
          monthly_billing: 0,
          contract_expiry_date: expiryDate,
          source: selectedPartner ? 'b2b' : 'direct',
          b2b_partner_id: selectedPartner ? selectedPartner.id : null,
          b2b_partner_name: selectedPartner ? selectedPartner.name : null,
        }]).select().maybeSingle();
        newClient = retry.data;
        clientErr = retry.error;
      }

      if (clientErr) throw clientErr;

      // 2. Insert into client_jobs
      if (directClientForm.services.length > 0) {
        await supabase.from('client_jobs').insert([{
          client_id: newClient ? newClient.id : null,
          service_type: directClientForm.services.join(', '),
          billing_type: 'one_time',
          status: 'pending',
          amount: 0,
          vat_amount: 0,
          description: `Client Task for ${company}`,
          deadline: new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0],
        }]);

        // 3. Insert into services table for immediate tracking
        for (const srv of directClientForm.services) {
          // the same department names the department pages filter on (tax_vat, income_tax, bookkeeping ...)
          const dept = departmentOfJob({ title: srv }) || 'bookkeeping';

          await supabase.from('services').insert([{
            client_id: newClient ? newClient.id : null,
            title: `${srv} - ${company}`,
            department_id: dept,
            status: 'ongoing'
          }]);
        }
      }

      // 4. Send notification to HOD
      await notifyHeadsOfServices(directClientForm.services, 'New Client Onboarded', `Client "${company}" added. Services: ${directClientForm.services.join(', ')}.`);

      // 5. Open portal access modal if checked and email provided
      if (directClientForm.sendPortalAccess && cleanEmail) {
        setPortalTarget({
          id: newClient ? newClient.id : 'direct-client',
          type: 'client',
          name: contactName,
          companyName: company,
          email: cleanEmail,
          phone: cleanPhone || '',
          portalAccessSent: false
        });
        setIsPortalModalOpen(true);
      } else {
        alert(isAr ? 'تم إضافة العميل وحفظ البيانات في قاعدة البيانات بنجاح!' : '🎉 Client successfully onboarded and saved to database!');
      }

      setShowDirectClientModal(false);
      setDirectClientForm({
        name: '',
        companyName: '',
        registrationNumber: '',
        email: '',
        phone: '',
        clientType: 'B2C',
        b2bPartnerId: '',
        services: ['Business Advisory'],
        manager: DEFAULT_STAFF[0].name,
        sendPortalAccess: false
      });
      await fetchAll();
    } catch (err: any) {
      console.error('Error adding direct client:', err);
      alert(err.message || 'Error adding direct client');
    } finally {
      setIsSubmittingDirectClient(false);
    }
  };

  // --- Lead Onboarding & Submission logic (Supabase) ---
  const handleOnboardSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingOnboard) return;
    setIsSubmittingOnboard(true);
    setOnboardFormMsg(null);

    // Timeout helper to prevent UI freezing on stalled network requests (supports both Promise and Supabase thenables)
    const runWithTimeout = <T,>(promise: PromiseLike<T>, ms = 6000): Promise<T> => {
      let timer: any;
      const timeoutPromise = new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Network request timed out')), ms);
      });
      return Promise.race([
        Promise.resolve(promise).then(res => { clearTimeout(timer); return res; }),
        timeoutPromise
      ]);
    };

    try {
      const clientName = (clientType === 'B2B' ? (onboardForm.companyName || onboardForm.name) : onboardForm.name).trim();
      if (!clientName) {
        throw new Error(isAr ? 'يرجى إدخال اسم العميل أو المنشأة' : 'Please enter Client or Company name');
      }

      const calculatedBilling = onboardForm.monthlyBilling || 0;

      const expiryDate = onboardForm.contractExpiryDate ||
        new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

      // Safe RFC4122 v4 UUID generated beforehand
      const finalClientId = generateUUID();

      const clientPayload: any = {
        id: finalClientId,
        ...(salesOnly && me?.id ? { assigned_employee_id: me.id } : {}),
        company_name: clientName,
        contact_person: (onboardForm.name || clientName).trim(),
        cr_number: clientType === 'B2B' ? (onboardForm.registrationNumber?.trim() || null) : null,
        email: onboardForm.email?.trim() || null,
        phone: onboardForm.phone?.trim() || null,
        monthly_billing: calculatedBilling,
        contract_expiry_date: expiryDate,
        source: clientType === 'B2B' ? (onboardForm.leadSource || 'b2b') : 'direct',
        compliance_status: 'Active',
        is_club_member: !!onboardForm.isClubMember,
        b2b_partner_id: onboardForm.b2bPartnerId || null,
        b2b_partner_name: onboardForm.b2bPartnerName || null,
        industry: onboardForm.industry || null,
        year_established: onboardForm.yearEstablished || null,
        employees_count: onboardForm.numberOfEmployees || null,
        company_address: onboardForm.companyAddress || null,
        website: onboardForm.website || null,
        preferred_communication: onboardForm.preferredCommunication || 'whatsapp',
        dealing_with_audit_firm: onboardForm.dealingWithAuditFirm || 'no',
        accounting_software: onboardForm.accountingSoftware || null,
        current_auditors: onboardForm.currentAuditors || null,
        services_of_interest: onboardForm.servicePackage || [],
        priority: onboardForm.priority || 'high',
        meeting_notes: onboardForm.meetingNotes || null,
        estimated_opportunity_value: onboardForm.estimatedOpportunityValue || calculatedBilling,
      };

      // 1. Insert into clients table with timeout protection
      let insertErr: any = null;
      try {
        const res = await runWithTimeout(supabase.from('clients').insert([clientPayload]));
        insertErr = res.error;
      } catch (timeoutErr) {
        console.warn('Clients extended insert timed out or failed, falling back:', timeoutErr);
        insertErr = { message: 'Timed out' };
      }

      if (insertErr) {
        console.warn('Extended client insert notice, falling back to core schema:', insertErr.message);
        const corePayload = {
          id: finalClientId,
          company_name: clientPayload.company_name,
          contact_person: clientPayload.contact_person,
          cr_number: clientPayload.cr_number,
          email: clientPayload.email,
          phone: clientPayload.phone,
          monthly_billing: clientPayload.monthly_billing,
          contract_expiry_date: clientPayload.contract_expiry_date,
          source: clientPayload.source,
          compliance_status: 'Active',
        };
        try {
          const retry = await runWithTimeout(supabase.from('clients').insert([corePayload]));
          if (retry.error) {
            console.warn('Core client insert warning:', retry.error.message);
          }
        } catch (retryErr) {
          console.warn('Core client retry error:', retryErr);
        }
      }

      // 2. Optimistic State Update for instantaneous UI responsiveness
      const newClientObj: Client = {
        id: finalClientId,
        name: onboardForm.name || clientName,
        companyName: clientType === 'B2B' ? clientName : undefined,
        registrationNumber: onboardForm.registrationNumber || undefined,
        email: onboardForm.email,
        phone: onboardForm.phone,
        companyPhone: onboardForm.companyPhone || undefined,
        type: clientType,
        servicesPackage: onboardForm.servicePackage,
        overallManager: onboardForm.overallManager,
        delegatedServices: {},
        monthlyBilling: calculatedBilling,
        yearlyBilling: calculatedBilling * 12,
        created_at: new Date().toISOString().slice(0, 10),
        contractExpiryDate: expiryDate,
        isClubMember: !!onboardForm.isClubMember,
        activityHistory: onboardForm.initialActivity ? [`${new Date().toISOString().slice(0, 10)} - ${onboardForm.initialActivity}`] : []
      };

      setClients(prev => [newClientObj, ...prev.filter(c => c.id !== finalClientId)]);

      setOnboardFormMsg({
        type: 'ok',
        text: isAr
          ? `🎉 تم تسجيل وإدخال العميل "${clientName}" بنجاح!`
          : `🎉 Client "${clientName}" registered & onboarded successfully!`
      });

      // 3. Dispatch secondary tasks (Quotations, Jobs, Deliverable Services, Notifications) asynchronously in background
      const secondaryTasks: Promise<any>[] = [];

      // A. Auto-create quotation in Studio (strictly matching Supabase schema)
      if (onboardForm.autoQuotation && onboardForm.servicePackage.length > 0) {
        const quoteRows = onboardForm.servicePackage.map(pkg => {
          const budget = 0;
          const vatAmt = 0;
          const quoteNum = `QT-2026-${Math.floor(1000 + Math.random() * 9000)}`;
          return {
            client_id: finalClientId,
            quote_number: quoteNum,
            client_name: clientName,
            client_type: clientType,
            services: [pkg],
            subtotal: budget,
            vat_amount: vatAmt,
            total_amount: 0,
            status: 'pending',
            valid_until: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
          };
        });
        secondaryTasks.push(Promise.resolve(supabase.from('quotations').insert(quoteRows)));
      }

      // B. Create client_jobs and services deliverables for each selected service
      if (onboardForm.servicePackage.length > 0) {
        for (const serviceName of onboardForm.servicePackage) {
          const rate = 0;
          // the same department names the department pages filter on (tax_vat, income_tax, bookkeeping ...)
          const deptId = departmentOfJob({ title: serviceName }) || 'audit';

          secondaryTasks.push(
            Promise.resolve(supabase.from('client_jobs').insert([{
              client_id: finalClientId,
              service_type: serviceName,
              billing_type: 'monthly',
              status: 'pending',
              amount: rate,
              vat_amount: 0,
              description: `Onboarded Client Work: ${serviceName} for ${clientName}`,
              deadline: new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0],
            }]))
          );

          secondaryTasks.push(
            Promise.resolve(supabase.from('services').insert([{
              client_id: finalClientId,
              department_id: deptId,
              title: `${serviceName} - ${clientName}`,
              description: onboardForm.initialActivity || `Client service deliverable for ${serviceName}. Assigned Manager: ${onboardForm.overallManager}`,
              status: 'ongoing',
            }]))
          );
        }
      }

      // C. HOD Notification
      secondaryTasks.push(
        notifyHeadsOfServices(onboardForm.servicePackage, 'New Client Onboarded via CRM', `Client "${clientName}" onboarded. Services: ${onboardForm.servicePackage.join(', ') || 'General'}.`)
      );

      // Execute secondary tasks asynchronously without blocking the UI
      Promise.allSettled(secondaryTasks)
        .then(() => fetchAll(false))
        .catch(syncErr => console.warn('Background onboarding sync notice:', syncErr));

      // Close modal smoothly after visual confirmation
      setTimeout(() => {
        setShowOnboardingModal(false);
        setOnboardForm(getInitialOnboardForm(staffList[0]?.name || DEFAULT_STAFF[0]?.name || 'Ali Al-Harthy'));
        setOnboardFormMsg(null);
      }, 600);

    } catch (err: any) {
      console.error('Error during client onboarding:', err);
      setOnboardFormMsg({
        type: 'err',
        text: err.message || (isAr ? 'حدث خطأ أثناء تسجيل العميل' : 'Error processing client onboarding')
      });
    } finally {
      setIsSubmittingOnboard(false);
    }
  };

  // --- Shift lead pipeline step (Supabase) ---
  const shiftLeadStep = async (leadId: string, nextStep: Lead['pipelineStep']) => {
    const lead = leads.find(l => l.id === leadId);
    if (!lead) return;

    if (nextStep === 'sort') openConvertModal(lead);

    const today = new Date().toISOString().slice(0, 10);
    const logEntry = `${today} - Stage shifted to: ${nextStep.replace('_', ' ')}`;
    const updatedHistory = [...(lead.activityHistory || []), logEntry];

    // Optimistic UI update
    setLeads(prev => prev.map(l =>
      l.id === leadId ? { ...l, pipelineStep: nextStep, activityHistory: updatedHistory } : l
    ));

    // Persist to Supabase
    await supabase.from('leads').update({
      pipeline_step: nextStep,
      activity_history: updatedHistory,
    }).eq('id', leadId);
  };

  // --- Lead Qualification / Conversion to Client (Supabase) ---
  const handleConfirmQualification = async () => {
    if (!qualifyingLead || isSubmittingConvert) return;
    setIsSubmittingConvert(true);

    try {
      const expiryDate = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const billing = parseFloat(convertForm.billingAmount) || 750;
      const managerName = convertForm.manager || staffList[0]?.name || MOCK_EMPLOYEES[0].name;
      const selectedServices = convertForm.services.length > 0 ? convertForm.services : ['Audit'];
      const detailedService = `${selectedServices.join(', ')} (${convertForm.subType})`;

      // 1. The company may already be a client (added from the DSR or another form): use it, never a second copy
      const savedClient = await findSavedClient(qualifyingLead.companyName || qualifyingLead.name, '', isAr);
      let newClientRow: any = savedClient ? { id: savedClient.id } : null;
      let clientErr: any = null;
      if (!newClientRow) {
        const row: Record<string, unknown> = {
          company_name: qualifyingLead.companyName || qualifyingLead.name,
          email: qualifyingLead.email,
          phone: qualifyingLead.phone,
          monthly_billing: billing,
          contract_expiry_date: expiryDate,
          lead_id: qualifyingLead.id,
          source: qualifyingLead.companyName ? 'b2b' : 'direct',
        };
        let inserted = await supabase.from('clients').insert([row]).select().maybeSingle();
        // clients.lead_id points at crm_leads; a lead from the older leads table is saved without the link
        if (inserted.error && /lead_id/.test(inserted.error.message)) {
          const { lead_id, ...withoutLead } = row;
          inserted = await supabase.from('clients').insert([withoutLead]).select().maybeSingle();
        }
        newClientRow = inserted.data;
        clientErr = inserted.error;
      }

      if (clientErr) throw clientErr;
      if (newClientRow?.id && !savedClient) {
        const { data: lead } = await supabase.from('crm_leads').select('notes').eq('id', qualifyingLead.id).maybeSingle();
        await copyLeadSource(newClientRow.id, lead?.notes);
      }

      // 2. Insert Job Task for HOD Workspace
      const { error: jobErr } = await supabase.from('client_jobs').insert([{
        client_id: newClientRow.id,
        service_type: detailedService,
        billing_type: 'one_time',
        status: 'pending',
        amount: billing,
        vat_amount: 0, // no VAT on office work
        description: convertForm.workScopeNotes || `Converted Lead Job Task: ${detailedService}`,
        deadline: new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0],
      }]);
      if (jobErr) console.error('Error creating client job:', jobErr);

      // 3. Mark lead as converted
      await supabase.from('leads').update({
        status: 'converted',
        pipeline_step: 'sort',
        activity_history: [
          ...(qualifyingLead.activityHistory || []),
          `${new Date().toISOString().slice(0, 10)} - Converted to client with service (${detailedService}).`,
        ],
      }).eq('id', qualifyingLead.id);

      // 4. Notify HOD
      await notifyHeadsOfServices([detailedService], 'Lead Converted & Job Task Created', `Client "${qualifyingLead.name}" onboarded for ${detailedService}. Manager: ${managerName}.`);

      if (convertForm.sendPortalAccess && qualifyingLead.email) {
        setPortalTarget({
          id: newClientRow.id,
          type: 'client',
          name: qualifyingLead.name,
          companyName: qualifyingLead.companyName,
          email: qualifyingLead.email,
          phone: qualifyingLead.phone,
          portalAccessSent: false
        });
        setIsPortalModalOpen(true);
      } else {
        alert(isAr
          ? `تم تحويل الفرصة إلى عميل بنجاح وإرسال مهمة العمل لرئيس القسم!`
          : `🎉 Lead Converted to Client! Job Task dispatched to HOD workspace!`
        );
      }

      setLeads(prev => prev.filter(l => l.id !== qualifyingLead.id));
      setQualifyingLead(null);
      await fetchAll();
    } catch (err: any) {
      alert(err.message || 'Error converting lead');
    } finally {
      setIsSubmittingConvert(false);
    }
  };

  // --- Update Combo Work Settings (Real Database & Real-Time Sync) ---
  // --- Approve Quotation (Supabase) ---
  // --- Trigger Lead Export ---
  const handleExportData = () => {
    if (!isVpSignedOff) {
      setShowExportModal(true);
      return;
    }
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Client', 'Company', 'CR Number', 'Phone', 'Email', 'Channel', 'B2B Partner', 'Services', 'Department', 'Portal Access', 'Client Since'];
    const rows = filteredClients.map(c => [
      c.name,
      c.companyName || '',
      c.registrationNumber || '',
      c.phone,
      c.email,
      c.b2b_partner_id || c.b2b_partner_name ? 'B2B' : 'Direct',
      c.b2b_partner_name || '',
      (c.servicesPackage || []).join('; '),
      (c.departments || []).join('; '),
      c.portal_access_sent ? 'Active' : 'Not sent',
      c.created_at,
    ]);
    const csv = '\uFEFF' + [header, ...rows].map(r => r.map(esc).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Maisarah_Clients_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };



  // WhatsApp helper functions
  const getInterpolatedWhatsAppText = () => {
    if (whatsAppBroadcastMode) {
      if (selectedBroadcastTip) {
        return `Maisarah Business Club Tip of the Week: *${selectedBroadcastTip.title}* - ${selectedBroadcastTip.content}. Access more guides inside your Maisarah portal.`;
      }
      return `Welcome to Maisarah Business Club! Read weekly tax tips inside the portal.`;
    }
    if (!whatsAppTargetUser) return '';
    const name = whatsAppTargetUser.name;
    if (whatsAppTemplate === 'welcome') {
      return `Dear *${name}*, Welcome to the Maisarah Business Club! We are thrilled to support your corporate growth. Feel free to access our exclusive tips and reach out to your Account Manager anytime.`;
    }
    if (whatsAppTemplate === 'vat') {
      return `Dear *${name}*, This is a tax compliance reminder from Maisarah. The Q3 VAT filing portal is closing shortly. Please upload your transaction spreadsheets to your Client Vault.`;
    }
    return whatsAppCustomText;
  };

  const handleOpenWhatsAppWeb = () => {
    const text = getInterpolatedWhatsAppText();
    const url = (whatsAppBroadcastMode ? '' : waLink(whatsAppTargetUser?.phone, text)) || waLink(null, text);
    window.open(url, '_blank');
  };

  const startWhatsAppSimulation = () => {
    setApiProgress(0);
    setApiDispatching(true);
    setApiLogs(['Initializing Secure WhatsApp Gateway (Meta Cloud API)...']);

    setTimeout(() => {
      setApiLogs(prev => [...prev, 'Authenticating credentials... Token verified.']);
      setApiProgress(20);
    }, 850);

    setTimeout(() => {
      const recipientCount = whatsAppBroadcastMode
        ? clients.filter(c => c.isClubMember).length
        : 1;
      setApiLogs(prev => [...prev, `Compiling payload. Total messages queued: ${recipientCount}`]);
      setApiProgress(40);
    }, 1600);

    setTimeout(() => {
      if (whatsAppBroadcastMode) {
        const clubRecipients = clients.filter(c => c.isClubMember);
        clubRecipients.forEach((rec, idx) => {
          setTimeout(() => {
            setApiLogs(prev => [...prev, `Dispatched to ${rec.companyName || rec.name} (${rec.phone}) - [DELIVERED]`]);
            setApiProgress(prev => Math.min(prev + (50 / Math.max(clubRecipients.length, 1)), 95));
          }, idx * 400);
        });
      } else if (whatsAppTargetUser) {
        setApiLogs(prev => [...prev, `Dispatched to ${whatsAppTargetUser.name} (${whatsAppTargetUser.phone}) - [DELIVERED]`]);
        setApiProgress(80);
      }
    }, 2400);

    const completeTime = whatsAppBroadcastMode
      ? 2400 + (clients.filter(c => c.isClubMember).length * 400) + 500
      : 3400;

    setTimeout(() => {
      setApiLogs(prev => [...prev, 'WhatsApp campaign dispatch finished successfully. Connection closed.']);
      setApiProgress(100);
      setApiDispatching(false);
    }, completeTime);
  };

  // Advanced Logs & Reminders helper functions
  const handleAddClientLog = (clientId: string) => {
    if (!newClientLogText.trim()) return;
    const today = new Date().toISOString().split('T')[0];
    const logEntry = `${today} - ${newClientLogText.trim()}`;

    setClients(prev => prev.map(c => {
      if (c.id === clientId) {
        const updatedHistory = [...c.activityHistory, logEntry];
        // Instantly sync modal state
        setSelectedClientForHistory({ ...c, activityHistory: updatedHistory });
        return { ...c, activityHistory: updatedHistory };
      }
      return c;
    }));
    setNewClientLogText('');
  };

  const handleAddLeadLog = (leadId: string) => {
    if (!newLeadLogText.trim()) return;
    const today = new Date().toISOString().split('T')[0];
    const logEntry = `${today} - ${newLeadLogText.trim()}`;

    setLeads(prev => prev.map(l => {
      if (l.id === leadId) {
        const updatedHistory = [...(l.activityHistory || []), logEntry];
        // Instantly sync modal state
        setSelectedLeadForHistory({ ...l, activityHistory: updatedHistory });
        return { ...l, activityHistory: updatedHistory };
      }
      return l;
    }));
    setNewLeadLogText('');
  };

  const filteredLeads = leads.filter(lead => {
    const matchesSearch =
      lead.name.toLowerCase().includes(leadSearchQuery.toLowerCase()) ||
      (lead.companyName && lead.companyName.toLowerCase().includes(leadSearchQuery.toLowerCase())) ||
      lead.email.toLowerCase().includes(leadSearchQuery.toLowerCase()) ||
      lead.id.toLowerCase().includes(leadSearchQuery.toLowerCase());

    const matchesStep = leadStepFilter === 'all' || lead.pipelineStep === leadStepFilter;
    const matchesStatus = leadStatusFilter === 'all' || lead.status === leadStatusFilter;

    return matchesSearch && matchesStep && matchesStatus;
  });

  const filteredClients = useMemo(() => {
    return clients.filter(c => {
      // 1. Hub sub-tab segmentation
      if (clientHubView === 'b2b_clients') {
        if (!isPartnerClient(c)) return false;
      } else if (clientHubView === 'direct_clients') {
        if (isPartnerClient(c)) return false;
        if (portalFilter === 'sent' && !c.portal_access_sent) return false;
        if (portalFilter === 'none' && c.portal_access_sent) return false;
      } else if (clientHubView === 'referred_clients') {
        if (sourceKind(c) !== 'referral') return false;
      }

      // 2. Specific B2B Partner filter dropdown
      if (selectedB2BFilter !== 'all') {
        if (c.b2b_partner_id !== selectedB2BFilter) return false;
      }

      // 3. Manager filter dropdown
      if (clientManagerFilter !== 'all') {
        if (!(c.departments || []).includes(clientManagerFilter)) return false;
      }

      // 4. Search query
      if (deferredClientSearch.trim()) {
        const q = deferredClientSearch.toLowerCase();
        const matchName = (c.name || '').toLowerCase().includes(q);
        const matchComp = (c.companyName || '').toLowerCase().includes(q);
        const matchCR = (c.registrationNumber || '').toLowerCase().includes(q);
        const matchEmail = (c.email || '').toLowerCase().includes(q);
        const matchPhone = (c.phone || '').includes(q);
        const matchPartner = (c.b2b_partner_name || '').toLowerCase().includes(q);
        if (!matchName && !matchComp && !matchCR && !matchEmail && !matchPhone && !matchPartner) {
          return false;
        }
      }

      return true;
    });
  }, [clients, clientHubView, portalFilter, selectedB2BFilter, clientManagerFilter, deferredClientSearch]);

  // Client opened from the list (route: /crm/clients/:clientId)
  const selectedClientDetail = routeClientId ? clients.find(c => c.id === routeClientId) || null : null;
  // A sales person opening a client that is on record but not (yet) in their list: check their list
  // again once before saying no, since it may be older than the client
  const clientOnRecord = routeClientId ? allClients.some(c => c.id === routeClientId) : false;
  const recheckedFor = useRef('');
  useEffect(() => {
    if (!salesOnly || !routeClientId || selectedClientDetail || !clientOnRecord || recheckedFor.current === routeClientId) return;
    recheckedFor.current = routeClientId;
    reloadScope();
  }, [salesOnly, routeClientId, selectedClientDetail, clientOnRecord, reloadScope]);
  const checkingClient = salesOnly && !!routeClientId && !selectedClientDetail && clientOnRecord && (!myScope.ready || !myScope.fresh);

  const openAssignTasksForClient = (client: Client) => {
    setSelectedClientForCombo(client.id);
    navigate(`/crm/combo/${client.id}`);
  };

  const openPortalAccessForClient = (client: Client) => {
    setPortalTarget({
      id: client.id,
      type: 'client',
      name: client.name,
      companyName: client.companyName,
      email: client.email,
      phone: client.phone,
      portalAccessSent: !!client.portal_access_sent
    });
    setIsPortalModalOpen(true);
  };

  if (dbLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center space-y-3">
          <Loader2 size={36} className="animate-spin text-[#A11212] mx-auto" />
          <p className="text-sm font-bold text-gray-500">Loading CRM data...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 animate-in fade-in duration-300" dir={isAr ? 'rtl' : 'ltr'}>

      {/* --- Tab Content Areas --- */}

      {/* 1. DASHBOARD INSIGHTS TAB */}
      {activeTab === 'dashboard' && (
        <ModernCRMDashboard isAr={isAr} />
      )}

      {/* 2 & 3. LEAD PIPELINE TAB (Phase 3 crm_leads) */}
      {activeTab === 'pipeline' && (
        <CRMLeadManagement />
      )}

      {clientToEdit && (
        <ClientEditModal
          clientId={clientToEdit}
          isAr={isAr}
          onClose={() => setClientToEdit(null)}
          onSaved={saved => setClients(prev => prev.map(c => c.id === saved.id ? {
            ...c,
            companyName: saved.companyName,
            name: saved.contactName || saved.companyName,
            email: saved.email,
            phone: saved.phone,
            registrationNumber: saved.registrationNumber || undefined,
          } : c))}
        />
      )}

      {/* 4 & 2. UNIFIED CLIENTS & B2B HUB TAB */}
      {(activeTab === 'clients' || activeTab === 'b2b') && routeClientId && (
        selectedClientDetail ? (
          <ClientDetailView
            client={selectedClientDetail}
            isAr={isAr}
            onBack={() => navigate('/crm/clients')}
            onAssignTasks={() => openAssignTasksForClient(selectedClientDetail)}
            onPortalAccess={() => openPortalAccessForClient(selectedClientDetail)}
            onOpenPartner={() => {
              if (selectedClientDetail.b2b_partner_id) navigate(`/crm/b2b/${selectedClientDetail.b2b_partner_id}`);
              else navigate('/crm/b2b');
            }}
            onViewLogs={() => setSelectedClientForHistory(selectedClientDetail)}
            onEdit={() => setClientToEdit(selectedClientDetail.id)}
          />
        ) : (
          <div className="rounded-xl border border-gray-200 bg-white px-6 py-14 text-center">
            <Users size={28} className="mx-auto mb-3 text-gray-300" />
            <p className="text-sm font-medium text-gray-700">
              {checkingClient
                ? (isAr ? 'جارٍ فتح العميل…' : 'Opening the client…')
                : salesOnly && clientOnRecord
                  ? (isAr ? 'هذا العميل تابع لمسؤول مبيعات آخر' : 'This client belongs to another sales person')
                  : (isAr ? 'لم يتم العثور على هذا العميل' : 'This client could not be found')}
            </p>
            <button
              type="button"
              onClick={() => navigate('/crm/clients')}
              className="mt-3 text-sm font-medium text-[#A11212] hover:underline cursor-pointer"
            >
              {isAr ? 'العودة إلى العملاء' : 'Back to clients'}
            </button>
          </div>
        )
      )}

      {(activeTab === 'clients' || activeTab === 'b2b') && !routeClientId && (() => {
        const hubTabs: { id: typeof clientHubView; en: string; ar: string; count: number; path: string }[] = [
          { id: 'all_clients', en: 'All clients', ar: 'كل العملاء', count: clients.length, path: '/crm/clients' },
          { id: 'direct_clients', en: 'Direct clients', ar: 'العملاء المباشرون', count: clients.filter(c => !isPartnerClient(c)).length, path: '/crm/clients' },
          { id: 'b2b_clients', en: 'Via partners', ar: 'عن طريق الشركاء', count: clients.filter(isPartnerClient).length, path: '/crm/clients' },
          { id: 'b2b_partners', en: 'B2B partners', ar: 'شركاء B2B', count: b2bPartnersList.length, path: '/crm/b2b' },
        ];
        const fmtOmr = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 });
        const isPartnersTab = activeTab === 'b2b';
        const hubView: typeof clientHubView = isPartnersTab
          ? 'b2b_partners'
          : clientHubView === 'direct_clients' || clientHubView === 'b2b_clients' ? clientHubView : 'all_clients';
        const directRows = clients.filter(c => !isPartnerClient(c));
        const directSent = directRows.filter(c => c.portal_access_sent).length;

        if (routePartnerId) {
          return (
            <CRMB2BPartners
              clients={clients}
              staffList={staffList}
              onOpenOnboardModal={handleOpenOnboardWithPartner}
              onRefreshClients={() => fetchAll(false)}
              routePartnerId={routePartnerId}
              onOpenPartner={id => navigate(`/crm/b2b/${id}`)}
              onBackToList={() => navigate('/crm/b2b')}
              onOpenClient={id => navigate(`/crm/clients/${id}`)}
            />
          );
        }

        return (
          <div className="space-y-5">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-gray-900">{isAr ? 'العملاء وشركاء B2B' : 'Clients & B2B'}</h3>
                <p className="text-sm text-gray-500">
                  {isAr ? 'اضغط على أي عميل لعرض ملفه الكامل.' : 'Select a client to open their full profile.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openNewClientModal(isPartnersTab ? 'partner' : 'b2b')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#A11212] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#860e0e] transition-colors cursor-pointer"
                >
                  {isPartnersTab ? <Building2 size={15} /> : <UserPlus size={15} />}
                  {isPartnersTab ? (isAr ? 'إضافة شريك' : 'Add partner') : (isAr ? 'إضافة عميل' : 'Add client')}
                </button>
              </div>
            </div>

            {/* View tabs */}
            <div className="flex flex-wrap gap-1 border-b border-gray-200">
              {hubTabs.map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setClientHubView(t.id);
                    setPortalFilter('all');
                    setClientLimit(50);
                    if (t.id !== 'b2b_clients' && t.id !== 'all_clients') setSelectedB2BFilter('all');
                    if (t.path === '/crm/b2b' && activeTab !== 'b2b') navigate('/crm/b2b');
                    if (t.path === '/crm/clients' && activeTab !== 'clients') navigate('/crm/clients');
                  }}
                  className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${hubView === t.id
                    ? 'border-[#A11212] text-[#A11212]'
                    : 'border-transparent text-gray-500 hover:text-gray-800'
                    }`}
                >
                  {isAr ? t.ar : t.en}
                  <span className={`rounded-full px-2 py-0.5 text-xs ${hubView === t.id ? 'bg-red-50 text-[#A11212]' : 'bg-gray-100 text-gray-500'}`}>{t.count}</span>
                </button>
              ))}
            </div>

            {/* VIEW: B2B Partners Network Component */}
            {hubView === 'b2b_partners' ? (
              <CRMB2BPartners
                key={partnersVersion}
                clients={clients}
                staffList={staffList}
                onOpenOnboardModal={handleOpenOnboardWithPartner}
                onRefreshClients={() => fetchAll(false)}
                onOpenPartner={id => navigate(`/crm/b2b/${id}`)}
                onBackToList={() => navigate('/crm/b2b')}
                onOpenClient={id => navigate(`/crm/clients/${id}`)}
              />
            ) : (
              <div className="rounded-xl border border-gray-200 bg-white">
                {/* Toolbar */}
                <div className="flex flex-col lg:flex-row lg:items-center gap-3 border-b border-gray-200 px-4 py-3">
                  <div className="relative flex-1">
                    <Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                      type="text"
                      placeholder={isAr ? 'ابحث بالاسم أو الشركة أو السجل التجاري أو الهاتف أو الشريك' : 'Search name, company, CR, phone or partner'}
                      value={clientSearchTerm}
                      onChange={(e) => setClientSearchTerm(e.target.value)}
                      className="w-full rounded-lg border border-gray-200 bg-white py-2 ps-9 pe-3 text-sm outline-none focus:border-[#A11212]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {hubView !== 'direct_clients' && <select
                      value={selectedB2BFilter}
                      onChange={(e) => setSelectedB2BFilter(e.target.value)}
                      className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none focus:border-[#A11212] cursor-pointer"
                    >
                      <option value="all">{isAr ? 'كل شركاء B2B' : 'All partners'}</option>
                      {b2bPartnersList.map(p => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>}
                    <select
                      value={clientManagerFilter}
                      onChange={(e) => setClientManagerFilter(e.target.value)}
                      className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none focus:border-[#A11212] cursor-pointer"
                    >
                      <option value="all">{isAr ? 'كل الأقسام' : 'All departments'}</option>
                      {getAllDepartments().map(d => (
                        <option key={d.id} value={d.id}>{isAr ? d.name_ar : d.name}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setShowDsrWorksImport(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
                    >
                      <FileText size={14} />
                      {isAr ? 'أعمال من DSR' : 'Works from DSR'}
                    </button>
                    <button
                      type="button"
                      onClick={handleExportData}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
                    >
                      <Download size={14} />
                      {isAr ? 'تصدير' : 'Export'}
                    </button>
                  </div>
                </div>

                {/* Direct clients: who can get notifications (portal login) */}
                {hubView === 'direct_clients' && (
                  <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 px-4 py-2.5">
                    {([
                      ['all', isAr ? 'الكل' : 'All', directRows.length, ''],
                      ['sent', isAr ? 'تم إرسال الدخول' : 'Login sent', directSent, 'bg-green-500'],
                      ['none', isAr ? 'بدون دخول بعد' : 'No login yet', directRows.length - directSent, 'bg-gray-300'],
                    ] as ['all' | 'sent' | 'none', string, number, string][]).map(([id, text, count, dot]) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={portalFilter === id}
                        onClick={() => { setPortalFilter(id); setClientLimit(50); }}
                        className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors cursor-pointer ${portalFilter === id
                          ? 'border-gray-900 bg-gray-900 text-white'
                          : 'border-gray-200 bg-white text-gray-600 hover:border-gray-400'}`}
                      >
                        {dot && <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />}
                        {text}
                        <span className={portalFilter === id ? 'text-white/70' : 'text-gray-400'}>{count}</span>
                      </button>
                    ))}
                    <span className="text-xs text-gray-500 sm:ms-2">
                      {isAr ? 'الإشعارات والرسائل تصل فقط للعملاء الذين لديهم دخول للبوابة.' : 'Notifications and messages only reach clients with a portal login.'}
                    </span>
                  </div>
                )}

                {/* Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-start">
                    <thead className="bg-gray-50 text-xs text-gray-500">
                      <tr>
                        <th className="px-4 py-2.5 font-medium text-start">{isAr ? 'العميل' : 'Client'}</th>
                        <th className="px-4 py-2.5 font-medium text-start">{isAr ? 'القناة' : 'Channel'}</th>
                        <th className="px-4 py-2.5 font-medium text-start">{isAr ? 'الخدمات' : 'Services'}</th>
                        <th className="px-4 py-2.5 font-medium text-start">{isAr ? 'البوابة' : 'Portal'}</th>
                        <th className="w-32" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {filteredClients.slice(0, clientLimit).map((client: Client) => (
                        <tr
                          key={client.id}
                          tabIndex={0}
                          role="link"
                          onClick={() => navigate(`/crm/clients/${client.id}`)}
                          onKeyDown={(e) => { if (e.key === 'Enter') navigate(`/crm/clients/${client.id}`); }}
                          className="cursor-pointer hover:bg-gray-50 focus:bg-gray-50 focus:outline-none transition-colors"
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-500">
                                {client.companyName ? <Building2 size={16} /> : <User size={16} />}
                              </div>
                              <div className="min-w-0">
                                <p className="truncate font-medium text-gray-900">{client.companyName || client.name}</p>
                                <p className="truncate text-xs text-gray-500">
                                  {client.registrationNumber ? `CR ${client.registrationNumber}` : (client.phone || client.email || '—')}
                                </p>
                                {!client.registrationNumber && (
                                  <span className="mt-0.5 inline-block rounded bg-amber-50 border border-amber-200 px-1.5 text-[10px] font-semibold text-amber-700">{isAr ? 'بيانات ناقصة' : 'Incomplete'}</span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {sourceKind(client) !== 'direct' ? (
                              <span className="inline-block rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                                {sourceLabel(client, isAr)}
                              </span>
                            ) : (
                              <span className="text-xs text-gray-500">{isAr ? 'مباشر' : 'Direct'}</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {client.servicesPackage && client.servicesPackage.length > 0 ? (
                              <div className="flex flex-wrap items-center gap-1">
                                {client.servicesPackage.slice(0, 2).map((s: string) => (
                                  <span key={s} className="rounded-md bg-gray-100 px-2 py-0.5 text-xs text-gray-700">{s}</span>
                                ))}
                                {client.servicesPackage.length > 2 && (
                                  <span className="text-xs text-gray-400">+{client.servicesPackage.length - 2}</span>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-gray-300">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {needsNoPortal(client) ? (
                              <span className="text-xs text-gray-400">{noPortalText(client, isAr)}</span>
                            ) : client.portal_access_sent ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-green-700">
                                <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
                                {isAr ? 'تم إرسال الدخول' : 'Login sent'}
                              </span>
                            ) : (
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1.5 text-xs text-gray-400">
                                  <span className="h-1.5 w-1.5 rounded-full bg-gray-300" />
                                  {isAr ? 'غير مرسلة' : 'Not sent'}
                                </span>
                                {hubView === 'direct_clients' && (
                                  <button
                                    type="button"
                                    onClick={e => { e.stopPropagation(); openPortalAccessForClient(client); }}
                                    className="rounded-lg border border-[#A11212]/30 bg-red-50 px-2.5 py-1 text-xs font-medium text-[#A11212] hover:bg-red-100 cursor-pointer"
                                  >
                                    {isAr ? 'إرسال دخول البوابة' : 'Send portal access'}
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="pe-3 text-end">
                            <div className="flex items-center justify-end gap-2 text-gray-300">
                              <button
                                type="button"
                                onClick={e => { e.stopPropagation(); openAssignTasksForClient(client); }}
                                className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:border-[#A11212] hover:text-[#A11212] cursor-pointer"
                              >
                                {isAr ? 'تكليف عمل' : 'Assign work'}
                              </button>
                              {!salesOnly && <button
                                type="button"
                                title={isAr ? 'أرشفة العميل' : 'Archive client'}
                                onClick={e => { e.stopPropagation(); void handleArchiveClient(client); }}
                                className="rounded-lg border border-gray-200 bg-white p-1.5 text-gray-400 hover:border-red-300 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 size={13} />
                              </button>}
                              <ChevronRight size={16} className="rtl:rotate-180" />
                            </div>
                          </td>
                        </tr>
                      ))}

                      {filteredClients.length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-6 py-14 text-center">
                            <Users size={28} className="mx-auto mb-3 text-gray-300" />
                            <p className="text-sm font-medium text-gray-700">
                              {clients.length === 0
                                ? (isAr ? 'لا يوجد عملاء بعد' : 'No clients yet')
                                : (isAr ? 'لا توجد نتائج مطابقة' : 'No matching clients')}
                            </p>
                            <p className="mt-1 text-sm text-gray-500">
                              {clients.length === 0
                                ? (isAr ? 'اضغط «إضافة عميل» للبدء.' : 'Click "Add client" to get started.')
                                : (isAr ? 'جرّب تغيير البحث أو الفلاتر.' : 'Try changing the search or filters.')}
                            </p>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {filteredClients.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-4 py-2.5 text-xs text-gray-500">
                    <span>{isAr
                      ? `عرض ${Math.min(clientLimit, filteredClients.length)} من ${filteredClients.length} عميل (الإجمالي ${clients.length}: ${clientSplitText(clients, true)})`
                      : `Showing ${Math.min(clientLimit, filteredClients.length)} of ${filteredClients.length} clients (${clients.length} in total: ${clientSplitText(clients, false)})`}</span>
                    {filteredClients.length > clientLimit && (
                      <button type="button" onClick={() => setClientLimit(n => n + 50)} className="min-h-9 rounded-lg border border-gray-200 px-3 font-bold text-gray-700 hover:bg-gray-50">{isAr ? 'عرض المزيد' : 'Show more'}</button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* 4. COMBO WORK TAB */}
      {activeTab === 'combo_work' && (
        <ComboWork
          mineSwitch
          clients={clients}
          clientId={selectedClientForCombo}
          onClientChange={id => { setSelectedClientForCombo(id); navigate(id ? `/crm/combo/${id}` : '/crm/combo', { replace: true }); }}
          onChanged={() => fetchAll(false)}
          isAr={isAr}
        />
      )}

      {/* 4.5. QUOTATIONS STUDIO TAB */}
      {activeTab === 'quotations' && (() => {
        const PENDING = ['pending', 'sent'];
        const isPending = (s: string) => PENDING.includes(s);
        const filterMatch = (q: Quotation, f: typeof quotationStatusFilter) =>
          f === 'all' || q.status === f || (f === 'pending' && isPending(q.status));
        const isDraftQ = (q: Quotation) => q.status === 'draft';
        const searchTerm = quotationSearchQuery.trim().toLowerCase();
        const isLetter = (q: Quotation) => isEngagementNotes(q.notes);
        const ofType = quotations.filter(q => quoteTypeFilter === 'all' || isLetter(q) === (quoteTypeFilter === 'letter'));
        const creatorName = (id?: string) => staffList.find(s => s.id === id)?.name || '';
        const openSavedLetter = (q: Quotation) => {
          setOpenQuoteMenuId(null);
          setActiveDocumentClient(letterClientData({ notes: q.notes, clientName: q.clientName, total: q.budget, number: q.quoteNumber }));
          setEditingLetterId(q.id);
          setEngagementModalOpen(true);
        };
        const visibleQuotes = ofType
          .filter(q => filterMatch(q, quotationStatusFilter))
          .filter(q => inRange(q.created_at, quoteRange))
          .filter(q =>
            !searchTerm ||
            (q.clientName || '').toLowerCase().includes(searchTerm) ||
            (q.quoteNumber || q.id || '').toLowerCase().includes(searchTerm) ||
            (q.serviceType || '').toLowerCase().includes(searchTerm)
          );

        const pendingCount = quotations.filter(q => isPending(q.status)).length;
        const approvedCount = quotations.filter(q => q.status === 'approved' || q.status === 'invoiced').length;
        const pipelineValue = quotations.filter(q => !isDraftQ(q)).reduce((sum, q) => sum + (q.budget || 0), 0);
        const fmt = (n?: number) => (n || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });

        const statusMeta = (s: string) => {
          if (s === 'approved' || s === 'invoiced')
            return { cls: 'bg-green-50 text-green-700 border-green-200', en: s === 'invoiced' ? 'Invoiced' : 'Approved', ar: s === 'invoiced' ? 'مفوتر' : 'معتمد' };
          if (s === 'declined' || s === 'rejected')
            return { cls: 'bg-red-50 text-red-700 border-red-200', en: 'Rejected', ar: 'مرفوض' };
          if (s === 'draft')
            return { cls: 'bg-gray-100 text-gray-600 border-gray-200', en: 'Draft', ar: 'مسودة' };
          return { cls: 'bg-amber-50 text-amber-700 border-amber-200', en: 'Pending', ar: 'بانتظار الموافقة' };
        };

        const tabs: { id: typeof quotationStatusFilter; en: string; ar: string; count: number }[] = [
          { id: 'all', en: 'All', ar: 'الكل', count: ofType.length },
          { id: 'pending', en: 'Pending', ar: 'قيد الانتظار', count: ofType.filter(q => filterMatch(q, 'pending')).length },
          { id: 'draft', en: 'Drafts', ar: 'المسودات', count: ofType.filter(q => isDraftQ(q)).length },
          { id: 'approved', en: 'Approved', ar: 'معتمد', count: ofType.filter(q => filterMatch(q, 'approved')).length },
        ];

        const docs: { kind: 'engagement' | 'bookkeeping' | 'invoice' | 'receipt'; en: string; ar: string }[] = [
          { kind: 'engagement', en: 'Engagement Letter', ar: 'خطاب ارتباط' },
          { kind: 'bookkeeping', en: 'Bookkeeping Proposal', ar: 'عرض مسك الدفاتر' },
          { kind: 'invoice', en: 'Tax Invoice', ar: 'فاتورة ضريبية' },
          { kind: 'receipt', en: 'Payment Receipt', ar: 'إيصال دفع' },
        ];

        const openDoc = (q: Quotation, kind: typeof docs[number]['kind']) => {
          setOpenQuoteMenuId(null);
          const base = {
            clientName: q.clientName,
            companyName: q.companyName || q.clientName,
            serviceType: q.serviceType,
            totalAmount: q.budget,
            email: q.email,
            phone: q.phone,
          };
          const quoteNumber = q.quoteNumber || q.id;
          const subtotal = q.subtotal || q.budget;
          if (kind === 'engagement' && isLetter(q)) {
            openSavedLetter(q);
          } else if (kind === 'engagement') {
            setEditingLetterId(null);
            setActiveDocumentClient({ ...base, subtotal, vatAmount: q.vatAmount || 0, quoteNumber });
            setEngagementModalOpen(true);
          } else if (kind === 'bookkeeping') {
            setActiveDocumentClient({ ...base, monthlyFee: subtotal });
            setBookkeepingProposalModalOpen(true);
          } else if (kind === 'invoice') {
            setActiveDocumentClient({ ...base, subtotal, vatAmount: q.vatAmount || 0, quoteNumber });
            setTaxInvoiceModalOpen(true);
          } else {
            setActiveDocumentClient({ ...base, quoteNumber });
            setPaymentReceiptModalOpen(true);
          }
        };

        const kpis = [
          { en: 'Total quotations', ar: 'إجمالي عروض الأسعار', value: String(quotations.filter(q => !isDraftQ(q)).length), tone: 'text-gray-900' },
          { en: 'Pending', ar: 'بانتظار الموافقة', value: String(pendingCount), tone: 'text-amber-600' },
          { en: 'Approved', ar: 'معتمدة', value: String(approvedCount), tone: 'text-green-600' },
          { en: 'Pipeline value', ar: 'قيمة العروض', value: `OMR ${fmt(pipelineValue)}`, tone: 'text-[#A11212]' },
        ];

        return (
          <div className="space-y-5">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-gray-900">{isAr ? 'عروض الأسعار' : 'Quotations'}</h3>
                <p className="text-sm text-gray-500">
                  {isAr ? 'أنشئ عروض الأسعار وتابع الموافقات وأصدر المستندات الرسمية.' : 'Create quotations, track approvals and issue official documents.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setOpenQuoteMenuId(openQuoteMenuId === '__top' ? null : '__top')}
                    aria-haspopup="menu"
                    aria-expanded={openQuoteMenuId === '__top'}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
                  >
                    <FileText size={15} />
                    {isAr ? 'المستندات' : 'Documents'}
                  </button>
                  {openQuoteMenuId === '__top' && (
                    <>
                      <button type="button" aria-label="Close menu" className="fixed inset-0 z-10 cursor-default" onClick={() => setOpenQuoteMenuId(null)} />
                      <div role="menu" className="absolute end-0 top-full z-20 mt-1 w-56 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
                        {([
                          { kind: 'bookkeeping', en: 'Bookkeeping Proposal', ar: 'عرض مسك الدفاتر' },
                          { kind: 'invoice', en: 'Tax Invoice', ar: 'فاتورة ضريبية' },
                          { kind: 'receipt', en: 'Payment Receipt', ar: 'إيصال دفع' },
                        ] as const).map(d => (
                          <button
                            key={d.kind}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenQuoteMenuId(null);
                              setActiveDocumentClient({ clientName: '', companyName: '', serviceType: '', totalAmount: 0, subtotal: 0, vatAmount: 0, quoteNumber: '' });
                              if (d.kind === 'bookkeeping') setBookkeepingProposalModalOpen(true);
                              else if (d.kind === 'invoice') setTaxInvoiceModalOpen(true);
                              else setPaymentReceiptModalOpen(true);
                            }}
                            className="block w-full px-3.5 py-2 text-start text-sm text-gray-700 hover:bg-gray-50 cursor-pointer"
                          >
                            {isAr ? d.ar : d.en}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleOpenCreateEngagementLetter()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
                >
                  <Plus size={15} />
                  {isAr ? 'خطاب ارتباط' : 'Engagement letter'}
                </button>
                <button
                  type="button"
                  onClick={() => openQuotationModalForLead()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#A11212] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#860e0e] transition-colors cursor-pointer"
                >
                  <Plus size={15} />
                  {isAr ? 'عرض سعر جديد' : 'New quotation'}
                </button>
              </div>
            </div>

            {/* Summary */}
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 rtl:divide-x-reverse divide-gray-100 rounded-xl border border-gray-200 bg-white">
              {kpis.map(k => (
                <div key={k.en} className="px-4 py-3.5">
                  <p className="text-xs text-gray-500">{isAr ? k.ar : k.en}</p>
                  <p className={`mt-1 text-xl font-semibold ${k.tone}`}>{k.value}</p>
                </div>
              ))}
            </div>

            {/* List */}
            <div className="rounded-xl border border-gray-200 bg-white">
              {/* Document type */}
              <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 px-4 py-3">
                <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5">
                  {([
                    { id: 'all', en: 'All documents', ar: 'كل المستندات', n: quotations.length },
                    { id: 'quote', en: 'Quotations', ar: 'عروض الأسعار', n: quotations.filter(q => !isLetter(q)).length },
                    { id: 'letter', en: 'Engagement letters', ar: 'خطابات الارتباط', n: quotations.filter(isLetter).length },
                  ] as const).map(o => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => setQuoteTypeFilter(o.id)}
                      className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer ${quoteTypeFilter === o.id ? 'bg-white text-[#A11212] shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}
                    >
                      {isAr ? o.ar : o.en}
                      <span className="ms-1.5 text-xs text-gray-400">{o.n}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Toolbar */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-gray-200 px-4 py-3">
                <div className="flex flex-wrap gap-1">
                  {tabs.map(t => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setQuotationStatusFilter(t.id)}
                      className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer ${quotationStatusFilter === t.id
                        ? 'bg-gray-900 text-white'
                        : 'text-gray-600 hover:bg-gray-100'
                        }`}
                    >
                      {isAr ? t.ar : t.en}
                      <span className={`ms-1.5 text-xs ${quotationStatusFilter === t.id ? 'text-gray-300' : 'text-gray-400'}`}>{t.count}</span>
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <DateRangeFilter isAr={isAr} value={quoteRange} onChange={setQuoteRange} />
                </div>
                <div className="relative w-full md:w-72">
                  <Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    placeholder={isAr ? 'بحث برقم العرض أو اسم العميل' : 'Search quote no. or client'}
                    value={quotationSearchQuery}
                    onChange={e => setQuotationSearchQuery(e.target.value)}
                    className="w-full rounded-lg border border-gray-200 bg-white py-2 ps-9 pe-3 text-sm outline-none focus:border-[#A11212]"
                  />
                </div>
              </div>

              {/* Column heads */}
              {visibleQuotes.length > 0 && (
                <div className="hidden lg:grid grid-cols-[1.2fr_1.6fr_0.8fr_1fr_0.9fr_auto] items-center gap-4 border-b border-gray-100 bg-gray-50 px-4 py-2 text-xs font-medium text-gray-500">
                  <span>{isAr ? 'رقم العرض' : 'Quote'}</span>
                  <span>{isAr ? 'العميل والخدمة' : 'Client & service'}</span>
                  <span>{isAr ? 'التاريخ' : 'Date'}</span>
                  <span className="text-end">{isAr ? 'المبلغ' : 'Amount'}</span>
                  <span>{isAr ? 'الحالة' : 'Status'}</span>
                  <span className="text-end">{isAr ? 'إجراءات' : 'Actions'}</span>
                </div>
              )}

              {/* Rows */}
              <div className="divide-y divide-gray-100">
                {visibleQuotes.slice(0, quoteLimit).map(q => {
                  const sm = statusMeta(q.status);
                  const pending = isPending(q.status);
                  const rejected = q.status === 'declined' || (q.status as string) === 'rejected';
                  return (
                    <div
                      key={q.id}
                      className="grid grid-cols-1 lg:grid-cols-[1.2fr_1.6fr_0.8fr_1fr_0.9fr_auto] items-center gap-x-4 gap-y-2 px-4 py-3.5 hover:bg-gray-50/60"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-gray-900">{q.quoteNumber || q.id}</span>
                        <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] font-medium text-gray-600">{q.type}</span>
                      </div>

                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-gray-900">{q.clientName}</p>
                        <p className="truncate text-xs text-gray-500">{q.serviceType}</p>
                      </div>

                      <div className="text-sm text-gray-600 tabular-nums">
                        {q.created_at ? formatDateDMY(q.created_at) : '—'}
                        {creatorName(q.createdBy) && (
                          <p className="truncate text-xs text-gray-500">{isAr ? 'بواسطة' : 'By'} {creatorName(q.createdBy)}</p>
                        )}
                      </div>

                      <div className="lg:text-end">
                        <p className="text-sm font-semibold text-gray-900 tabular-nums">OMR {fmt(q.budget)}</p>
                        {q.vatAmount ? (
                          <p className="text-xs text-gray-500 tabular-nums">
                            {isAr ? 'شامل ضريبة' : 'incl. VAT'} {fmt(q.vatAmount)}
                          </p>
                        ) : null}
                      </div>

                      <div>
                        <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${sm.cls}`}>
                          {isAr ? sm.ar : sm.en}
                        </span>
                        {(q.version || 1) > 1 && <span className="ms-1 text-xs text-gray-500">v{q.version}</span>}
                        {q.clientDecision === 'accepted' && (
                          <p className="mt-1 text-xs font-medium text-green-700">{isAr ? 'قبله العميل في البوابة' : 'Client accepted in the portal'}</p>
                        )}
                        {q.clientDecision === 'rejected' && (
                          <p className="mt-1 break-words text-xs text-red-700">{isAr ? 'رفضه العميل' : 'Client declined'}{q.clientReason ? `: ${q.clientReason}` : ''}</p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 lg:justify-end">
                        {pending && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleClientAcceptsQuote(q)}
                              className="rounded-md bg-green-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-green-800 transition-colors cursor-pointer"
                              title={isAr ? 'قبول العميل وإنشاء مهمة لرئيس القسم' : 'Client accepted: onboard and create HOD task'}
                            >
                              {isAr ? 'قبول العميل' : 'Client accepted'}
                            </button>
                          </>
                        )}
                        {(!pending) && (
                          <button
                            type="button"
                            onClick={() => handleResetQuoteStatus(q)}
                            className="rounded-md border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 transition-colors cursor-pointer"
                            title={isAr ? 'إعادة الحالة إلى قيد الانتظار' : 'Reset status back to pending'}
                          >
                            {isAr ? 'إعادة فتح' : 'Re-open'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => (isLetter(q) ? openSavedLetter(q) : openEditQuotationModal(q))}
                          className="inline-flex items-center gap-1 rounded-md border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
                        >
                          <Edit size={13} />
                          {isAr ? 'تعديل' : 'Edit'}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteQuote(q)}
                          title={isAr ? 'حذف' : 'Delete'}
                          className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>

                        {/* Documents menu */}
                        {!rejected && (
                          <div className="relative">
                            <button
                              type="button"
                              onClick={() => setOpenQuoteMenuId(openQuoteMenuId === q.id ? null : q.id)}
                              aria-haspopup="menu"
                              aria-expanded={openQuoteMenuId === q.id}
                              className="inline-flex items-center gap-1 rounded-md border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
                            >
                              <FileText size={13} />
                              {isAr ? 'المستندات' : 'Documents'}
                            </button>
                            {openQuoteMenuId === q.id && (
                              <>
                                <button
                                  type="button"
                                  aria-label="Close menu"
                                  className="fixed inset-0 z-10 cursor-default"
                                  onClick={() => setOpenQuoteMenuId(null)}
                                />
                                <div
                                  role="menu"
                                  className="absolute end-0 top-full z-20 mt-1 w-52 rounded-lg border border-gray-200 bg-white py-1 shadow-lg"
                                >
                                  {docs.map(d => (
                                    <button
                                      key={d.kind}
                                      type="button"
                                      role="menuitem"
                                      onClick={() => openDoc(q, d.kind)}
                                      className="block w-full px-3 py-2 text-start text-sm text-gray-700 hover:bg-gray-50 cursor-pointer"
                                    >
                                      {isAr ? d.ar : d.en}
                                    </button>
                                  ))}
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {visibleQuotes.length > quoteLimit && (
                <div className="flex justify-center border-t border-gray-100 py-3">
                  <button type="button" onClick={() => setQuoteLimit(n => n + 50)} className="min-h-9 rounded-lg border border-gray-200 px-4 text-xs font-bold text-gray-700 hover:bg-gray-50">{isAr ? `عرض المزيد (${visibleQuotes.length - quoteLimit})` : `Show more (${visibleQuotes.length - quoteLimit} left)`}</button>
                </div>
              )}

              {/* Empty states */}
              {visibleQuotes.length === 0 && (
                <div className="px-6 py-14 text-center">
                  <FileText size={28} className="mx-auto mb-3 text-gray-300" />
                  <p className="text-sm font-medium text-gray-700">
                    {quotations.length === 0
                      ? (isAr ? 'لا توجد عروض أسعار بعد' : 'No quotations yet')
                      : (isAr ? 'لا توجد نتائج مطابقة' : 'No matching quotations')}
                  </p>
                  <p className="mt-1 text-sm text-gray-500">
                    {quotations.length === 0
                      ? (isAr ? 'اضغط «عرض سعر جديد» لإنشاء أول عرض.' : 'Click "New quotation" to create your first one.')
                      : (isAr ? 'جرّب تغيير الفلتر أو كلمة البحث.' : 'Try a different filter or search term.')}
                  </p>
                </div>
              )}
            </div>
          </div>
        );
      })()}


      {/* 7. BUSINESS CLUB ADMIN SPACE */}
      {activeTab === 'club' && (
        <BusinessClubAdmin />
      )}

      {/* --- MODALS & POPUPS --- */}

      {/* A. Comprehensive B2B Client Onboarding & Intake Modal (Maisarah 2-Page Form) */}
      {false && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 backdrop-blur-xs p-4 overflow-y-auto">
          <form onSubmit={handleOnboardSubmit} className="bg-white rounded-3xl w-full max-w-3xl shadow-2xl overflow-hidden my-6 animate-in fade-in zoom-in duration-200 border border-gray-100">
            {/* Modal Header */}
            <div className="p-6 border-b border-gray-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-gray-50/70">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-red-50 text-[#A11212] flex items-center justify-center font-black">
                  <FileText size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-gray-900 uppercase tracking-wider">
                    {isAr ? 'استمارة تسجيل ومعلومات عميل B2B' : 'B2B Client Information & Onboarding Form'}
                  </h3>
                  <p className="text-[10px] text-gray-400 font-bold">
                    {isAr ? 'مطابقة لنموذج ميسرة الرسمي لاستيعاب العملاء الجدد وربطهم بشركاء B2B' : 'Official Maisarah intake dossier linked with B2B Channel attribution'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 self-end sm:self-auto">
                {/* Mode Toggle: Fast vs Full Dossier */}
                <div className="bg-gray-200/80 p-1 rounded-xl flex gap-1">
                  <button
                    type="button"
                    onClick={() => setOnboardIntakeMode('quick')}
                    className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all ${onboardIntakeMode === 'quick' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-500 hover:text-gray-800'
                      }`}
                  >
                    ⚡ {isAr ? 'تسجيل سريع' : 'Fast Mode'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOnboardIntakeMode('full')}
                    className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all ${onboardIntakeMode === 'full' ? 'bg-[#A11212] text-white shadow-xs' : 'text-gray-500 hover:text-gray-800'
                      }`}
                  >
                    📋 {isAr ? 'ملف متكامل (صفحتين)' : 'Full 2-Page Form'}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowOnboardingModal(false)}
                  className="p-1.5 hover:bg-gray-200/70 rounded-xl text-gray-400 hover:text-gray-700 transition-colors"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-6 max-h-[72vh] overflow-y-auto">
              {/* Account Category Switcher & B2B Partner Selector */}
              <div className="bg-gray-50 p-4 rounded-2xl border border-gray-150 space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">
                    {isAr ? 'تصنيف الحساب والشريك المرجعي' : 'Account Category & Referral Channel'}
                  </span>
                  <div className="flex gap-1 bg-white p-1 rounded-xl border border-gray-200">
                    <button
                      type="button"
                      onClick={() => setClientType('B2B')}
                      className={`px-3 py-1 rounded-lg text-xs font-black uppercase tracking-wider transition-colors ${clientType === 'B2B' ? 'bg-[#A11212] text-white' : 'text-gray-500 hover:text-gray-900'
                        }`}
                    >
                      B2B Corporate
                    </button>
                    <button
                      type="button"
                      onClick={() => setClientType('B2C')}
                      className={`px-3 py-1 rounded-lg text-xs font-black uppercase tracking-wider transition-colors ${clientType === 'B2C' ? 'bg-[#A11212] text-white' : 'text-gray-500 hover:text-gray-900'
                        }`}
                    >
                      B2C Standard
                    </button>
                  </div>
                </div>

                {clientType === 'B2B' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-gray-200">
                    <div>
                      <label className="block text-[10px] font-black text-gray-600 uppercase tracking-widest mb-1">
                        {isAr ? 'شريك وقناة B2B المرجعية' : 'Attributed B2B Partner / Channel'}
                      </label>
                      <select
                        value={onboardForm.b2bPartnerName || (onboardForm.b2bPartnerId ? 'Al-Tasheel Sanad Services Group' : '')}
                        onChange={(e) => {
                          const val = e.target.value;
                          setOnboardForm({
                            ...onboardForm,
                            b2bPartnerName: val,
                            leadSource: val ? `B2B: ${val}` : 'B2B Referral Channel'
                          });
                        }}
                        className="w-full bg-white border border-gray-200 rounded-xl px-3.5 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                      >
                        <option value="">-- Direct Corporate / Independent B2B --</option>
                        <option value="Al-Tasheel Sanad Services Group">Al-Tasheel Sanad Services Group (Muscat)</option>
                        <option value="Oman Legal & Corporate Advisory Chambers">Oman Legal & Corporate Advisory (Al-Mouj)</option>
                        <option value="Sohar Industrial Holding B2B Cluster">Sohar Industrial Holding Cluster (Freezone)</option>
                        <option value="Duqm Business & Startup Incubator">Duqm Business & Startup Incubator (SEZAD)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-black text-gray-600 uppercase tracking-widest mb-1">
                        {isAr ? 'قناة ورود العميل (Lead Source)' : 'Lead Source Note'}
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Sanad Al-Khuwair / Law firm referral"
                        value={onboardForm.leadSource}
                        onChange={(e) => setOnboardForm({ ...onboardForm, leadSource: e.target.value })}
                        className="w-full bg-white border border-gray-200 rounded-xl px-3.5 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* 1. COMPANY INFORMATION (Page 1 of Maisarah Form) */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 border-b border-gray-150 pb-2">
                  <Building2 size={15} className="text-[#A11212]" />
                  <h4 className="text-xs font-black text-gray-900 uppercase tracking-wider">
                    {isAr ? '1. معلومات الشركة والمنشأة (Company Information)' : '1. Company Information (Page 1)'}
                  </h4>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-1">
                      {isAr ? 'اسم الشركة *' : 'Company Name *'}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. OSBIC Engineering & Contracting LLC"
                      value={onboardForm.companyName}
                      onChange={(e) => setOnboardForm({ ...onboardForm, companyName: e.target.value })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-1">
                      CR
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={7}
                      placeholder="e.g. 1361665"
                      value={onboardForm.registrationNumber}
                      onChange={(e) => setOnboardForm({ ...onboardForm, registrationNumber: e.target.value.replace(/\D/g, '').slice(0, 7) })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                    />
                  </div>
                </div>

                {onboardIntakeMode === 'full' && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                    <div>
                      <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Industry / Sector</label>
                      <input
                        type="text"
                        placeholder="Oil & Gas, Logistics, Trading..."
                        value={onboardForm.industry}
                        onChange={(e) => setOnboardForm({ ...onboardForm, industry: e.target.value })}
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Year Established</label>
                      <input
                        type="text"
                        placeholder="e.g. 2021"
                        value={onboardForm.yearEstablished}
                        onChange={(e) => setOnboardForm({ ...onboardForm, yearEstablished: e.target.value })}
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Number of Employees</label>
                      <input
                        type="text"
                        placeholder="e.g. 15 Employees"
                        value={onboardForm.numberOfEmployees}
                        onChange={(e) => setOnboardForm({ ...onboardForm, numberOfEmployees: e.target.value })}
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                      />
                    </div>
                  </div>
                )}

                {onboardIntakeMode === 'full' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Company Address / Location</label>
                      <input
                        type="text"
                        placeholder="Building 44, Al-Khuwair, Muscat"
                        value={onboardForm.companyAddress}
                        onChange={(e) => setOnboardForm({ ...onboardForm, companyAddress: e.target.value })}
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Website & Social Media</label>
                      <input
                        type="text"
                        placeholder="www.company.om / @company_om"
                        value={onboardForm.website}
                        onChange={(e) => setOnboardForm({ ...onboardForm, website: e.target.value })}
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* 2. CONTACT PERSON (Page 1 of Maisarah Form) */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 border-b border-gray-150 pb-2">
                  <Users size={15} className="text-[#A11212]" />
                  <h4 className="text-xs font-black text-gray-900 uppercase tracking-wider">
                    {isAr ? '2. الشخص المسؤول ومعلومات التواصل (Contact Person)' : '2. Contact Person Details (Page 1)'}
                  </h4>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-1">
                      {isAr ? 'الاسم الكامل للمسؤول *' : 'Contact Full Name *'}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Shahad Al-Harthi"
                      value={onboardForm.name}
                      onChange={(e) => setOnboardForm({ ...onboardForm, name: e.target.value })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-1">
                      {isAr ? 'رقم الهاتف الجوال (WhatsApp) *' : 'Mobile Number (WhatsApp) *'}
                    </label>
                    <PhoneInputWithCode
                      required
                      value={onboardForm.phone}
                      onChange={(val) => setOnboardForm({ ...onboardForm, phone: val })}
                      selectClassName="px-2.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:border-[#A11212] shrink-0 cursor-pointer"
                      inputClassName="flex-1 min-w-0 bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-1">
                      {isAr ? 'البريد الإلكتروني' : 'Email Address'}
                    </label>
                    <input
                      type="email"
                      placeholder="contact@company.om"
                      value={onboardForm.email}
                      onChange={(e) => setOnboardForm({ ...onboardForm, email: e.target.value })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                    />
                  </div>
                </div>

                {onboardIntakeMode === 'full' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1 bg-gray-50/50 p-3 rounded-2xl border border-gray-150">
                    <div>
                      <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Position / Job Title</label>
                      <input
                        type="text"
                        placeholder="Managing Director / Finance Head"
                        value={onboardForm.position}
                        onChange={(e) => setOnboardForm({ ...onboardForm, position: e.target.value })}
                        className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Preferred Communication</label>
                      <div className="flex gap-4 pt-1.5 text-xs font-bold text-gray-700">
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="radio"
                            name="comm"
                            checked={onboardForm.preferredCommunication === 'whatsapp'}
                            onChange={() => setOnboardForm({ ...onboardForm, preferredCommunication: 'whatsapp' })}
                            className="text-[#A11212] accent-[#A11212]"
                          />
                          <span>WhatsApp</span>
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="radio"
                            name="comm"
                            checked={onboardForm.preferredCommunication === 'phone'}
                            onChange={() => setOnboardForm({ ...onboardForm, preferredCommunication: 'phone' })}
                            className="text-[#A11212] accent-[#A11212]"
                          />
                          <span>Phone Call</span>
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="radio"
                            name="comm"
                            checked={onboardForm.preferredCommunication === 'email'}
                            onChange={() => setOnboardForm({ ...onboardForm, preferredCommunication: 'email' })}
                            className="text-[#A11212] accent-[#A11212]"
                          />
                          <span>Email</span>
                        </label>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* 3. CURRENT BUSINESS STATUS & SOFTWARE (Page 1) */}
              {onboardIntakeMode === 'full' && (
                <div className="space-y-3 bg-red-900/5 p-4 rounded-2xl border border-red-900/10">
                  <div className="flex items-center gap-2 border-b border-red-900/10 pb-2">
                    <Briefcase size={15} className="text-[#A11212]" />
                    <h4 className="text-xs font-black text-gray-900 uppercase tracking-wider">
                      {isAr ? '3. الوضع المحاسبي والتدقيق الحالي (Current Business Status)' : '3. Current Audit & Accounting Status (Page 1)'}
                    </h4>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[10px] font-black text-gray-500 uppercase mb-1">
                        Dealing with other audit firms?
                      </label>
                      <select
                        value={onboardForm.dealingWithAuditFirm}
                        onChange={(e) => setOnboardForm({ ...onboardForm, dealingWithAuditFirm: e.target.value as any })}
                        className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                      >
                        <option value="no">No (First time / Switching)</option>
                        <option value="yes">Yes (Currently engaged)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-black text-gray-500 uppercase mb-1">
                        Accounting Software Used
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. QuickBooks, Zoho Books, Odoo, Tally, Excel"
                        value={onboardForm.accountingSoftware}
                        onChange={(e) => setOnboardForm({ ...onboardForm, accountingSoftware: e.target.value })}
                        className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-black text-gray-500 uppercase mb-1">
                        Current Auditors (If Any)
                      </label>
                      <input
                        type="text"
                        placeholder="Previous audit firm name"
                        value={onboardForm.currentAuditors}
                        onChange={(e) => setOnboardForm({ ...onboardForm, currentAuditors: e.target.value })}
                        className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* 4. SERVICES OF INTEREST (Page 1 of Maisarah Form) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-gray-150 pb-2">
                  <div className="flex items-center gap-2">
                    <Layers size={15} className="text-[#A11212]" />
                    <h4 className="text-xs font-black text-gray-900 uppercase tracking-wider">
                      {isAr ? '4. الخدمات المطلوبة (Services of Interest)' : '4. Services of Interest (Page 1)'}
                    </h4>
                  </div>
                  <span className="text-[10px] text-[#A11212] font-black">
                    Selected: {onboardForm.servicePackage.length} Services
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 bg-gray-50 p-4 rounded-2xl border border-gray-150">
                  {[
                    'Audit & Assurance',
                    'Accounting & Bookkeeping',
                    'VAT Services',
                    'Tax Consultation',
                    'Corporate Tax',
                    'Feasibility Study',
                    'Financial Reporting',
                    'Business Advisory',
                    'CFO Services',
                    'Business Valuation',
                    'Internal Audit',
                    'Payroll Services',
                    'Company Formation'
                  ].map(service => {
                    const isChecked = onboardForm.servicePackage.includes(service);
                    return (
                      <label
                        key={service}
                        className={`flex items-center gap-2 p-2 rounded-xl border text-xs font-bold cursor-pointer transition-all ${isChecked
                          ? 'bg-red-50 border-red-200 text-[#A11212]'
                          : 'bg-white border-gray-200 text-gray-700 hover:border-gray-300'
                          }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setOnboardForm(prev => ({
                              ...prev,
                              servicePackage: checked
                                ? [...prev.servicePackage, service]
                                : prev.servicePackage.filter(s => s !== service)
                            }));
                          }}
                          className="w-4 h-4 rounded text-[#A11212] accent-[#A11212]"
                        />
                        <span className="truncate">{service}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* 5. FUTURE PLANS (Page 1 of Maisarah Form) */}
              {onboardIntakeMode === 'full' && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 border-b border-gray-150 pb-2">
                    <TrendingUp size={15} className="text-[#A11212]" />
                    <h4 className="text-xs font-black text-gray-900 uppercase tracking-wider">
                      {isAr ? '5. الخطط المستقبلية وتوسعات العميل (Future Plans)' : '5. Future Plans & Growth Objectives (Page 1)'}
                    </h4>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-gray-50/70 p-3.5 rounded-2xl border border-gray-150">
                    {[
                      'Business Expansion',
                      'Seeking Investment',
                      'Bank Financing',
                      'Government Tender',
                      'New Branch',
                      'Cost Reduction',
                      'Digital Transformation'
                    ].map(plan => {
                      const isChecked = onboardForm.futurePlans.includes(plan);
                      return (
                        <label
                          key={plan}
                          className={`flex items-center gap-2 p-2 rounded-xl border text-[11px] font-bold cursor-pointer transition-all ${isChecked
                            ? 'bg-amber-50 border-amber-200 text-amber-900'
                            : 'bg-white border-gray-200 text-gray-650 hover:border-gray-300'
                            }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setOnboardForm(prev => ({
                                ...prev,
                                futurePlans: checked
                                  ? [...prev.futurePlans, plan]
                                  : prev.futurePlans.filter(p => p !== plan)
                              }));
                            }}
                            className="w-3.5 h-3.5 rounded text-amber-600 accent-amber-600"
                          />
                          <span className="truncate">{plan}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 6. FOLLOW-UP, OPPORTUNITY VALUE & PRIORITY (Page 2 of Maisarah Form) */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 border-b border-gray-150 pb-2">
                  <Target size={15} className="text-[#A11212]" />
                  <h4 className="text-xs font-black text-gray-900 uppercase tracking-wider">
                    {isAr ? '6. المتابعة، التقييم والفرصة المالية (Follow-up & Opportunity Value - Page 2)' : '6. Follow-up & Financial Opportunity (Page 2)'}
                  </h4>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-1">
                      <span>Monthly Billing (OMR)</span>
                    </label>
                    <NumericInput
                      step="0.001"
                      min="0"
                      value={onboardForm.monthlyBilling}
                      onValueChange={(val) => setOnboardForm({ ...onboardForm, monthlyBilling: val })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                      placeholder="0.000"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-1">
                      Priority Level
                    </label>
                    <select
                      value={onboardForm.priority}
                      onChange={(e) => setOnboardForm({ ...onboardForm, priority: e.target.value as any })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                    >
                      <option value="high">🔴 High Priority (Immediate Deal)</option>
                      <option value="medium">🟡 Medium Priority (Active Follow-up)</option>
                      <option value="low">🟢 Standard / Long-term</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-1">
                      Assigned Account Manager
                    </label>
                    <select
                      value={onboardForm.overallManager}
                      onChange={(e) => setOnboardForm({ ...onboardForm, overallManager: e.target.value })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                    >
                      {staffList.map(emp => (
                        <option key={emp.id} value={emp.name}>{emp.name} ({emp.dept})</option>
                      ))}
                    </select>
                  </div>
                </div>

                {onboardIntakeMode === 'full' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                    <div>
                      <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">
                        Proposal Required & Win Probability (%)
                      </label>
                      <div className="flex gap-2">
                        <select
                          value={onboardForm.proposalRequired}
                          onChange={(e) => setOnboardForm({ ...onboardForm, proposalRequired: e.target.value as any })}
                          className="w-1/2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                        >
                          <option value="yes">Proposal: YES</option>
                          <option value="no">Proposal: NO</option>
                        </select>
                        <NumericInput
                          placeholder="Probability %"
                          value={onboardForm.probabilityOfClosing}
                          onValueChange={(val) => setOnboardForm({ ...onboardForm, probabilityOfClosing: val })}
                          className="w-1/2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Expected Closing Date</label>
                      <input
                        type="date"
                        value={onboardForm.expectedClosingDate}
                        onChange={(e) => setOnboardForm({ ...onboardForm, expectedClosingDate: e.target.value })}
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* 7. MEETING NOTES & AFTER-MEETING CHECKLIST (Page 2) */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 border-b border-gray-150 pb-2">
                  <CheckCircle2 size={15} className="text-[#A11212]" />
                  <h4 className="text-xs font-black text-gray-900 uppercase tracking-wider">
                    {isAr ? '7. ملاحظات الاجتماع والإجراءات اللاحقة (After Meeting Actions - Page 2)' : '7. Meeting Notes & Next Actions (Page 2)'}
                  </h4>
                </div>

                <div>
                  <textarea
                    placeholder="e.g. Discussed annual statutory audit requirements, VAT filing schedule for 2026..."
                    value={onboardForm.meetingNotes || onboardForm.initialActivity}
                    onChange={(e) => setOnboardForm({ ...onboardForm, meetingNotes: e.target.value, initialActivity: e.target.value })}
                    rows={2}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212] resize-none"
                  />
                </div>

                {onboardIntakeMode === 'full' && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {[
                      'Quotation Company Profile are sent',
                      'Second Meeting Scheduled',
                      'Site Visit',
                      'Proposal Presentation',
                      'Follow-up Call',
                      'Add to CRM'
                    ].map(action => {
                      const isChecked = onboardForm.afterMeetingChecklist.includes(action);
                      return (
                        <label
                          key={action}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[10px] font-black uppercase cursor-pointer transition-all ${isChecked
                            ? 'bg-green-50 border-green-200 text-green-800'
                            : 'bg-white border-gray-200 text-gray-500 hover:border-gray-300'
                            }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setOnboardForm(prev => ({
                                ...prev,
                                afterMeetingChecklist: checked
                                  ? [...prev.afterMeetingChecklist, action]
                                  : prev.afterMeetingChecklist.filter(a => a !== action)
                              }));
                            }}
                            className="w-3.5 h-3.5 rounded text-green-700 accent-green-700"
                          />
                          <span>{action}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 8. BUSINESS CLUB & AUTO QUOTATION TRIGGER */}
              <div className="p-4 bg-red-900/5 rounded-2xl border border-red-900/10 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <label className="flex items-center gap-2 text-xs font-bold text-gray-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onboardForm.isClubMember}
                    onChange={(e) => setOnboardForm({ ...onboardForm, isClubMember: e.target.checked })}
                    className="w-4 h-4 rounded text-[#A11212] accent-[#A11212]"
                  />
                  <span>{isAr ? 'عضو بنادي ميسرة للأعمال (خصم الشركاء 10%)' : 'Maisarah Business Club Member (10% Partner Benefit)'}</span>
                </label>

                <label className="flex items-center gap-2 text-xs font-bold text-gray-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onboardForm.autoQuotation}
                    onChange={(e) => setOnboardForm({ ...onboardForm, autoQuotation: e.target.checked })}
                    className="w-4 h-4 rounded text-[#A11212] accent-[#A11212]"
                  />
                  <span>Auto-create Quotations in Studio</span>
                </label>
              </div>

              {/* Status Message (Success / Error) */}
              {onboardFormMsg && (
                <div className={`p-4 rounded-xl flex items-center gap-3 text-xs font-bold animate-in fade-in ${onboardFormMsg.type === 'ok'
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-rose-50 text-rose-800 border border-rose-200'
                  }`}>
                  {onboardFormMsg.type === 'ok' ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
                  )}
                  <span>{onboardFormMsg.text}</span>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-6 border-t border-gray-100 flex gap-3 bg-gray-50/70">
              <button
                type="button"
                onClick={() => setShowOnboardingModal(false)}
                disabled={isSubmittingOnboard}
                className="flex-1 bg-white border border-gray-200 text-gray-700 py-3 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-gray-100 transition-colors disabled:opacity-50"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={isSubmittingOnboard}
                className="flex-1 bg-[#A11212] text-white py-3 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-[#800e0e] transition-colors disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg shadow-red-900/15"
              >
                {isSubmittingOnboard ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                    <span>Processing Registration...</span>
                  </>
                ) : (
                  <span>{isAr ? 'تسجيل العميل وتوزيع المهام' : 'Register & Onboard Client'}</span>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* B. Lead Qualification & Convert to Client Modal */}
      {qualifyingLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden p-6 space-y-4 animate-in fade-in zoom-in duration-200">
            <div className="flex justify-between items-center border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 bg-green-50 rounded-xl flex items-center justify-center text-green-700">
                  <CheckCircle2 size={20} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-gray-900 uppercase tracking-wide">
                    {isAr ? 'تحويل الفرصة إلى عميل' : 'Qualify & Convert Lead to Client'}
                  </h3>
                  <p className="text-[11px] text-gray-500 font-bold">
                    {qualifyingLead.name} ({qualifyingLead.companyName || 'B2C Client'})
                  </p>
                </div>
              </div>
              <button onClick={() => setQualifyingLead(null)} className="p-1 hover:bg-gray-100 rounded-full text-gray-400">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={(e) => { e.preventDefault(); handleConfirmQualification(); }} className="space-y-4 text-xs">
              {/* Account Manager / HOD Selection */}
              <div>
                <label className="block font-bold text-gray-700 mb-1">
                  {isAr ? 'تعيين المدير المسؤول / رئيس القسم *' : 'Assign Account Manager / HOD *'}
                </label>
                <select
                  value={convertForm.manager}
                  onChange={(e) => setConvertForm(p => ({ ...p, manager: e.target.value }))}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                >
                  {staffList.map(emp => (
                    <option key={emp.id} value={emp.name}>
                      {emp.name} ({emp.dept})
                    </option>
                  ))}
                </select>
              </div>

              {/* Service Categories */}
              <div>
                <label className="block font-bold text-gray-700 mb-1">
                  {isAr ? 'الخدمات المطلوبة *' : 'Select Required Services *'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {['Tax & VAT', 'Audit', 'Bookkeeping', 'Business Advisory'].map(srv => (
                    <label key={srv} className="flex items-center gap-2 bg-gray-50 border p-2 rounded-xl cursor-pointer">
                      <input
                        type="checkbox"
                        checked={convertForm.services.includes(srv)}
                        onChange={e => {
                          if (e.target.checked) setConvertForm(p => ({ ...p, services: [...p.services, srv] }));
                          else setConvertForm(p => ({ ...p, services: p.services.filter(s => s !== srv) }));
                        }}
                        className="rounded accent-green-600 w-4 h-4"
                      />
                      <span className="font-bold text-gray-700">{srv}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Service Sub-Type / Audit Specification */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    {isAr ? 'نوع التدقيق / التفاصيل الفنية' : 'Service Sub-type / Audit Type'}
                  </label>
                  <ServiceSelect isAr={isAr} value={convertForm.subType} onChange={subType => setConvertForm(p => ({ ...p, subType }))} />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    {isAr ? 'قيمة العقد المتفق عليها (OMR) *' : 'Agreed Contract Amount (OMR) *'}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    required
                    value={convertForm.billingAmount}
                    onChange={(e) => setConvertForm(p => ({ ...p, billingAmount: e.target.value }))}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-bold outline-none text-green-700 focus:border-[#A11212]"
                  />
                </div>
              </div>

              {/* Work Scope / HOD Instructions */}
              <div>
                <label className="block font-bold text-gray-700 mb-1">
                  {isAr ? 'تفاصيل العمل ومواصفات الخدمة لرئيس القسم *' : 'Work Details & Specific HOD Scope *'}
                </label>
                <textarea
                  rows={3}
                  required
                  placeholder={isAr ? 'أدخل تفاصيل ومواصفات العمل المطلوبة من موظفي التدقيق...' : 'e.g. Conduct financial audit for FY2025 records. Client requires preliminary draft within 3 weeks.'}
                  value={convertForm.workScopeNotes}
                  onChange={(e) => setConvertForm(p => ({ ...p, workScopeNotes: e.target.value }))}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs font-medium outline-none focus:border-[#A11212]"
                />
              </div>

              {/* Portal Access Toggle */}
              <div className="flex items-center gap-2.5 p-3.5 bg-emerald-50/70 rounded-2xl border border-emerald-200">
                <input
                  type="checkbox"
                  id="convertPortalAccessCheck"
                  checked={convertForm.sendPortalAccess}
                  onChange={(e) => setConvertForm(p => ({ ...p, sendPortalAccess: e.target.checked }))}
                  className="w-4 h-4 text-emerald-600 accent-emerald-600 rounded cursor-pointer"
                />
                <label htmlFor="convertPortalAccessCheck" className="text-xs font-black text-emerald-950 cursor-pointer select-none">
                  {isAr ? '🔑 إنشاء حساب بوابة العميل وإرسال بيانات الدخول الآن' : '🔑 Create Client Portal Access & Send Credentials Now'}
                </label>
              </div>

              <div className="flex gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setQualifyingLead(null)}
                  className="flex-1 bg-gray-100 text-gray-700 py-3 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-gray-200 transition-colors"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingConvert}
                  className="flex-1 bg-green-700 hover:bg-green-800 text-white py-3 rounded-xl font-black text-xs uppercase tracking-wider transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isSubmittingConvert ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      <span>{isAr ? 'جاري التحويل...' : 'Converting...'}</span>
                    </>
                  ) : (
                    <span>{isAr ? 'تحويل لعميل وإرسال المهمة' : 'Convert & Dispatch HOD Task'}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* C. Export Verification warning popup */}
      {showExportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 backdrop-blur-xs p-4">
          <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl p-6 text-center space-y-4">
            <div className="w-12 h-12 bg-red-50 rounded-full flex items-center justify-center text-[#A11212] mx-auto">
              <AlertTriangle size={24} />
            </div>
            <h3 className="text-sm font-black text-gray-900 uppercase tracking-wide">Export Restricted</h3>
            <p className="text-xs text-gray-500 font-bold leading-relaxed">
              You cannot export the client registry spreadsheet without VP Verification. Please toggle the **VP Export Sign-off** checklist at the top of the directory to authenticate your download.
            </p>
            <button
              onClick={() => setShowExportModal(false)}
              className="w-full bg-gray-100 hover:bg-gray-200 text-gray-700 py-3 rounded-xl font-black text-xs uppercase transition-all"
            >
              Understand
            </button>
          </div>
        </div>
      )}

      {/* D. Client History & Activity Logs Modal */}
      {selectedClientForHistory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 backdrop-blur-xs p-4">
          <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl p-6 space-y-4">
            <div className="flex justify-between items-center border-b pb-3">
              <h3 className="text-xs font-black uppercase tracking-wider text-[#A11212]">Account History Logs</h3>
              <button onClick={() => setSelectedClientForHistory(null)} className="text-gray-400 hover:text-gray-600">
                <XCircle size={18} />
              </button>
            </div>
            <div className="p-4 bg-gray-50 rounded-2xl border border-gray-150">
              <h4 className="font-black text-sm text-gray-900">{selectedClientForHistory.companyName || selectedClientForHistory.name}</h4>
              <p className="text-[10px] text-gray-500 mt-1 font-bold">Onboarded: {selectedClientForHistory.created_at}</p>
              {selectedClientForHistory.contractExpiryDate && (
                <p className={`text-[10px] mt-1.5 font-black ${(new Date(selectedClientForHistory.contractExpiryDate).getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24) <= 30
                  ? 'text-red-700'
                  : 'text-green-700'
                  }`}>
                  {isAr ? 'تاريخ انتهاء العقد: ' : 'Contract Expiry Date: '} {selectedClientForHistory.contractExpiryDate}
                </p>
              )}
            </div>
            <div className="space-y-2 max-h-[30vh] overflow-y-auto pe-1">
              {selectedClientForHistory.activityHistory.map((log, index) => (
                <div key={index} className="flex gap-3 items-start p-3 bg-white border border-gray-100 rounded-xl shadow-xs">
                  <Activity size={14} className="text-gray-400 mt-0.5" />
                  <span className="text-xs font-medium text-gray-700">{log}</span>
                </div>
              ))}
            </div>

            {/* Add Log Form */}
            <div className="border-t border-gray-100 pt-3 space-y-2">
              <label className="block text-[9px] font-black text-gray-455 uppercase tracking-wider">Log New Interaction</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="e.g. Sent tax update document, Callback requested..."
                  value={newClientLogText}
                  onChange={(e) => setNewClientLogText(e.target.value)}
                  className="flex-1 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                />
                <button
                  type="button"
                  onClick={() => handleAddClientLog(selectedClientForHistory.id)}
                  className="bg-[#A11212] hover:bg-[#800e0e] text-white px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all"
                >
                  Log
                </button>
              </div>
            </div>

            <button
              onClick={() => setSelectedClientForHistory(null)}
              className="w-full bg-[#A11212] hover:bg-[#800e0e] text-white py-3 rounded-xl font-black text-xs uppercase transition-all"
            >
              Close Dossier
            </button>
          </div>
        </div>
      )}

      {/* E. Lead Details & Activity Logs Modal */}
      {selectedLeadForHistory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 backdrop-blur-xs p-4">
          <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl p-6 space-y-4">
            <div className="flex justify-between items-center border-b pb-3">
              <h3 className="text-xs font-black uppercase tracking-wider text-[#A11212]">Lead Details & History</h3>
              <button onClick={() => setSelectedLeadForHistory(null)} className="text-gray-400 hover:text-gray-600">
                <XCircle size={18} />
              </button>
            </div>

            {/* Lead Meta Information Card */}
            <div className="p-4 bg-gray-50 rounded-2xl border border-gray-155 grid grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-[8px] uppercase text-gray-400 font-black">Lead Name</p>
                <p className="font-black text-gray-950 text-sm mt-0.5">{selectedLeadForHistory.name}</p>
              </div>
              <div>
                <p className="text-[8px] uppercase text-gray-400 font-black">Company Name</p>
                <p className="font-black text-gray-950 text-sm mt-0.5">{selectedLeadForHistory.companyName || 'B2C'}</p>
              </div>
              <div>
                <p className="text-[8px] uppercase text-gray-400 font-black">Contact Email</p>
                <p className="font-bold text-gray-600 mt-0.5">{selectedLeadForHistory.email}</p>
              </div>
              <div>
                <p className="text-[8px] uppercase text-gray-400 font-black">Contact Phone</p>
                <p className="font-bold text-gray-600 mt-0.5">{selectedLeadForHistory.phone}</p>
              </div>
            </div>

            {/* Lead Status Details */}
            <div className="flex justify-between items-center bg-red-900/5 p-4 rounded-xl border border-red-900/10">
              <div>
                <span className="text-[8px] font-black uppercase text-gray-400 tracking-wider">Funnel Phase</span>
                <p className="text-xs font-black text-gray-900 capitalize mt-0.5">{selectedLeadForHistory.pipelineStep.replace('_', ' ')}</p>
              </div>
              <div className="text-end">
                <span className="text-[8px] font-black uppercase text-gray-400 tracking-wider">Interest Level</span>
                <p className="text-xs font-black text-[#A11212] uppercase tracking-wide mt-0.5">{selectedLeadForHistory.status}</p>
              </div>
            </div>

            {/* Lead Log Timeline */}
            <div>
              <label className="block text-[10px] font-black text-gray-450 uppercase tracking-widest mb-1.5 font-bold">Interaction History Logs</label>
              <div className="space-y-2 max-h-[22vh] overflow-y-auto pe-1">
                {(selectedLeadForHistory.activityHistory || []).map((log, index) => (
                  <div key={index} className="flex gap-3 items-start p-3 bg-white border border-gray-100 rounded-xl shadow-xs">
                    <Activity size={14} className="text-gray-400 mt-0.5" />
                    <span className="text-xs font-medium text-gray-700">{log}</span>
                  </div>
                ))}
                {(!selectedLeadForHistory.activityHistory || selectedLeadForHistory.activityHistory.length === 0) && (
                  <p className="text-xs text-gray-400 italic text-center p-3 bg-gray-50 rounded-xl border">No activities logged yet.</p>
                )}
              </div>
            </div>

            {/* Add Log Form */}
            <div className="border-t border-gray-100 pt-3 space-y-2">
              <label className="block text-[9px] font-black text-gray-455 uppercase tracking-wider">Log New Interaction</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="e.g. Completed intro meeting, Requested pricing info..."
                  value={newLeadLogText}
                  onChange={(e) => setNewLeadLogText(e.target.value)}
                  className="flex-1 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                />
                <button
                  type="button"
                  onClick={() => handleAddLeadLog(selectedLeadForHistory.id)}
                  className="bg-[#A11212] hover:bg-[#800e0e] text-white px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all"
                >
                  Log
                </button>
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSelectedLeadForHistory(null)}
                className="flex-1 bg-[#A11212] text-white py-3 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-[#800e0e] transition-all"
              >
                Close Dossier
              </button>
            </div>
          </div>
        </div>
      )}

      {/* D. WhatsApp Dispatcher & Gateway Simulator Modal */}
      {whatsAppModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 backdrop-blur-xs p-4">
          <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-green-500 animate-pulse" />
                <h3 className="text-sm font-black text-gray-900 uppercase tracking-wider">
                  {whatsAppBroadcastMode ? 'WhatsApp Broadcast Campaign' : 'WhatsApp Contact Manager'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setWhatsAppModalOpen(false);
                  setApiLogs([]);
                  setApiProgress(0);
                }}
                className="p-1.5 hover:bg-gray-100 rounded-lg"
              >
                <XCircle size={18} className="text-gray-400" />
              </button>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto flex-1">
              {/* Recipient Details */}
              <div className="bg-gray-50 p-4 rounded-2xl border border-gray-100 text-xs font-bold text-gray-700">
                <p className="text-[10px] uppercase text-gray-400 mb-1">Target Audience</p>
                {whatsAppBroadcastMode ? (
                  <p className="text-gray-900 text-sm">All Active Business Club Members ({clients.filter(c => c.isClubMember).length} Recipients)</p>
                ) : (
                  <p className="text-gray-900 text-sm">{whatsAppTargetUser?.name} ({whatsAppTargetUser?.phone})</p>
                )}
              </div>

              {/* Template Options (Only for Single User Contact) */}
              {!whatsAppBroadcastMode && (
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">Select Message Template</label>
                  <select
                    value={whatsAppTemplate}
                    onChange={(e) => setWhatsAppTemplate(e.target.value)}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                  >
                    <option value="welcome">Welcome to Business Club</option>
                    <option value="vat">Q3 VAT Compliance Reminder</option>
                    <option value="custom">Custom Message (Free text)</option>
                  </select>
                </div>
              )}

              {/* Message Preview */}
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">Message Preview</label>
                {whatsAppTemplate === 'custom' && !whatsAppBroadcastMode ? (
                  <textarea
                    rows={4}
                    value={whatsAppCustomText}
                    onChange={(e) => setWhatsAppCustomText(e.target.value)}
                    placeholder="Type your WhatsApp message..."
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212] resize-none"
                  />
                ) : (
                  <div className="bg-green-50/50 border border-green-150 p-4 rounded-2xl text-xs text-green-950 font-bold whitespace-pre-line leading-relaxed">
                    {getInterpolatedWhatsAppText()}
                  </div>
                )}
              </div>

              {/* API Dispatch Progress & Console Simulator */}
              {(apiDispatching || apiLogs.length > 0) && (
                <div className="space-y-3 pt-4 border-t border-gray-100">
                  <div className="flex justify-between items-center text-xs font-black text-gray-900 uppercase">
                    <span>Sending Progress</span>
                    <span>{Math.round(apiProgress)}%</span>
                  </div>

                  {/* Progress Bar */}
                  <div className="w-full bg-gray-100 rounded-full h-2">
                    <div
                      className="bg-green-600 h-2 rounded-full transition-all duration-300"
                      style={{ width: `${apiProgress}%` }}
                    />
                  </div>

                  {/* Mock Terminal Console */}
                  <div className="bg-gray-900 text-green-400 p-4 rounded-xl font-mono text-[10px] h-32 overflow-y-auto space-y-1 scrollbar-hide shadow-inner border border-gray-850">
                    {apiLogs.map((log, idx) => (
                      <p key={idx} className="animate-fade-in">&gt; {log}</p>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Actions Panel */}
            <div className="p-6 border-t border-gray-100 flex gap-3 bg-gray-50/50">
              {!whatsAppBroadcastMode && (
                <button
                  type="button"
                  onClick={handleOpenWhatsAppWeb}
                  disabled={apiDispatching}
                  className="flex-1 bg-white border border-gray-200 text-gray-700 py-3 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-gray-100 transition-colors disabled:opacity-50"
                >
                  Open WhatsApp Web
                </button>
              )}
              <button
                type="button"
                onClick={startWhatsAppSimulation}
                disabled={apiDispatching}
                className="flex-1 bg-[#A11212] text-white py-3 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-[#800e0e] transition-colors disabled:opacity-50 flex justify-center items-center gap-2"
              >
                {apiDispatching ? (
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <span>Run API Broadcaster</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL 1: Mini-CRM Log Call & Interaction Modal ───────────── */}
      {isLogModalOpen && selectedLeadForLog && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in duration-200">
            <div className="flex justify-between items-center border-b border-gray-100 pb-3">
              <div>
                <h3 className="font-bold text-gray-800 text-base flex items-center gap-2">
                  <PhoneCall size={18} className="text-amber-600" />
                  {isAr ? 'تسجيل تفاعل / مكالمة' : 'Log Lead Interaction & Call'}
                </h3>
                <p className="text-xs text-gray-400 mt-0.5">{selectedLeadForLog.name} ({selectedLeadForLog.phone})</p>
              </div>
              <button onClick={() => setIsLogModalOpen(false)} className="p-1 hover:bg-gray-100 rounded-full">
                <X size={18} className="text-gray-400" />
              </button>
            </div>

            <form onSubmit={handleSaveLogSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">{isAr ? 'نوع التفاعل' : 'Interaction Type'}</label>
                  <select
                    value={logForm.type}
                    onChange={e => setLogForm(p => ({ ...p, type: e.target.value as any }))}
                    className="w-full p-2.5 border border-gray-200 rounded-xl bg-gray-50 outline-none font-bold"
                  >
                    <option value="call">📞 Phone Call</option>
                    <option value="whatsapp">💬 WhatsApp Message</option>
                    <option value="meeting">👥 In-person Meeting</option>
                    <option value="note">📝 General Note</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">{isAr ? 'حالة اهتمام العميل' : 'Update Lead Status'}</label>
                  <select
                    value={logForm.status}
                    onChange={e => setLogForm(p => ({ ...p, status: e.target.value as any }))}
                    className="w-full p-2.5 border border-gray-200 rounded-xl bg-gray-50 outline-none font-bold"
                  >
                    <option value="interested">🔵 Interested</option>
                    <option value="called">🟡 Called / Discussed</option>
                    <option value="whatsapp_connected">🟢 Connected on WhatsApp</option>
                    <option value="quoted">🟣 Quoted Sent</option>
                    <option value="not_interested">🔴 Not Interested</option>
                    <option value="converted">✅ Converted to Client</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1">{isAr ? 'تاريخ المتابعة القادمة' : 'Next Follow-up Date'}</label>
                <input
                  type="date"
                  value={logForm.followUpDate}
                  onChange={e => setLogForm(p => ({ ...p, followUpDate: e.target.value }))}
                  className="w-full p-2.5 border border-gray-200 rounded-xl bg-gray-50 outline-none font-bold"
                />
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1">{isAr ? 'تفاصيل الحديث / ملاحظات المكالمة' : 'Discussion Notes / What Was Said *'}</label>
                <textarea
                  rows={3}
                  required
                  placeholder={isAr ? 'مثال: تمت المكالمة وطلب العميل إرسال عرض سعر لخدمات ضريبة القيمة المضافة' : 'e.g. Discussed VAT filing requirements for 2 branches. Client requested quote.'}
                  value={logForm.notes}
                  onChange={e => setLogForm(p => ({ ...p, notes: e.target.value }))}
                  className="w-full p-2.5 border border-gray-200 rounded-xl bg-gray-50 outline-none font-medium"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsLogModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-gray-500 hover:bg-gray-100 rounded-xl"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-bold bg-amber-700 text-white rounded-xl hover:bg-amber-800"
                >
                  {isAr ? 'حفظ الملاحظة' : 'Save Log Entry'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL 2: Interactive Split-Screen Quotation Builder & Document Studio ── */}
      <QuotationStudioModal
        isAr={isAr} leads={leads} clients={clients} clientType={clientType}
        showQuotationModal={showQuotationModal} setShowQuotationModal={setShowQuotationModal}
        editingQuoteId={editingQuoteId} isSubmittingQuotation={isSubmittingQuotation}
        quoteForm={quoteForm} setQuoteForm={setQuoteForm}
        quoteLineItems={quoteLineItems} setQuoteLineItems={setQuoteLineItems}
        quoteDiscount={quoteDiscount} setQuoteDiscount={setQuoteDiscount}
        quoteDocsRequired={quoteDocsRequired} setQuoteDocsRequired={setQuoteDocsRequired}
        customDocInput={customDocInput} setCustomDocInput={setCustomDocInput}
        quotePaymentSchedule={quotePaymentSchedule} setQuotePaymentSchedule={setQuotePaymentSchedule}
        quoteImportantNotes={quoteImportantNotes} setQuoteImportantNotes={setQuoteImportantNotes}
        quoteShowQty={quoteShowQty} setQuoteShowQty={setQuoteShowQty}
        quotePresentationMode={quotePresentationMode} setQuotePresentationMode={setQuotePresentationMode}
        handleOpenCreateEngagementLetter={handleOpenCreateEngagementLetter}
        handleSaveQuotationSubmit={asDraft => handleSaveQuotationSubmit(!!asDraft)}
        canSaveDraft={!editingQuoteId || quotations.find(q => q.id === editingQuoteId)?.status === 'draft'}
      />

      {/* ── UNIFIED CLIENT ONBOARDING MODAL (Normal & Corporate / B2B) ───── */}
      {showClientModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in duration-200 border border-gray-100">
            
            {/* Header */}
            <div className="flex justify-between items-center border-b border-gray-100 pb-3">
              <div>
                <h3 className="font-black text-gray-900 text-lg flex items-center gap-2">
                  <UserPlus className="text-[#800000]" size={20} />
                  {clientCategory === 'partner' ? (isAr ? 'إضافة شريك B2B' : 'New B2B Partner') : (isAr ? 'إضافة وتسجيل عميل جديد' : 'New Client')}
                </h3>
                <p className="text-xs text-gray-400 mt-0.5">
                  {clientCategory === 'partner'
                    ? (isAr ? 'جهة ترسل لكم العمل وتدفع عنه' : 'A company or agent that sends you work and pays for it')
                    : (isAr ? 'اختر نوع العميل وأدخل البيانات الأساسية' : 'Select the type and fill core details')}
                </p>
              </div>
              <button 
                type="button"
                onClick={() => setShowClientModal(false)} 
                className="p-1 hover:bg-gray-100 rounded-full transition cursor-pointer text-gray-400 hover:text-gray-700"
              >
                <X size={18} />
              </button>
            </div>

            {/* Category Segmented Toggle: Normal vs Corporate/B2B */}
            <div className="flex bg-rose-50/70 p-1.5 rounded-2xl border border-rose-200/60 gap-1.5">
              <button
                type="button"
                onClick={() => setClientCategory('b2b')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
                  clientCategory === 'b2b'
                    ? 'bg-[#800000] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <Building2 size={15} />
                <span>{isAr ? 'شركة' : 'Company'}</span>
              </button>

              <button
                type="button"
                onClick={() => setClientCategory('normal')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
                  clientCategory === 'normal'
                    ? 'bg-[#800000] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <User size={15} />
                <span>{isAr ? 'عميل عادي / فردي' : 'Normal / Individual'}</span>
              </button>

              <button
                type="button"
                onClick={() => setClientCategory('partner')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
                  clientCategory === 'partner'
                    ? 'bg-[#800000] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <Briefcase size={15} />
                <span>{isAr ? 'شريك B2B' : 'B2B Partner'}</span>
              </button>
            </div>

            {clientCategory === 'partner' ? (
              <B2BPartnerForm
                isAr={isAr}
                existing={b2bPartnersList}
                onCancel={() => setShowClientModal(false)}
                onSaved={partner => {
                  setB2bPartnersList(prev => [partner, ...prev.filter(x => x.id !== partner.id)]);
                  setPartnersVersion(v => v + 1);
                  setShowClientModal(false);
                  setClientHubView('b2b_partners');
                  navigate('/crm/b2b');
                }}
              />
            ) : (
            <form onSubmit={handleClientSubmit} className="space-y-4 text-xs">
              
              <p className="text-[11px] font-black uppercase tracking-wider text-gray-500">{isAr ? 'بيانات العميل' : 'Client details'}</p>

              {/* Category-specific fields */}
              {clientCategory === 'normal' ? (
                /* ── FORM 1: Normal / Individual Client ── */
                <div className="space-y-3">
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">
                      {isAr ? 'اسم العميل الكامل *' : 'Client Full Name *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={clientForm.name}
                      onChange={e => setClientForm(p => ({ ...p, name: e.target.value }))}
                      placeholder={isAr ? 'مثال: أجهش أو اسم العميل' : 'e.g. Ajeesh or Full Name'}
                      className="w-full p-2.5 border border-gray-200 rounded-xl bg-gray-50 outline-none font-bold focus:border-[#800000]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">
                        {isAr ? 'رقم الهاتف / واتساب *' : 'Phone / WhatsApp *'}
                      </label>
                      <PhoneInputWithCode
                        required
                        value={clientForm.phone}
                        onChange={val => setClientForm(p => ({ ...p, phone: val }))}
                        selectClassName="px-2 py-2.5 border border-gray-200 rounded-xl bg-gray-50 text-xs font-bold outline-none focus:border-[#800000] shrink-0 cursor-pointer"
                        inputClassName="flex-1 min-w-0 p-2.5 border border-gray-200 rounded-xl bg-gray-50 outline-none focus:border-[#800000]"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">
                        {clientForm.sendPortalAccess ? (isAr ? 'البريد الإلكتروني *' : 'Email Address *') : (isAr ? 'البريد الإلكتروني (اختياري)' : 'Email Address (Optional)')}
                      </label>
                      <input
                        type="email"
                        required={clientForm.sendPortalAccess}
                        value={clientForm.email}
                        onChange={e => setClientForm(p => ({ ...p, email: e.target.value }))}
                        placeholder={isAr ? 'اختياري (client@example.com)' : 'Optional (client@example.com)'}
                        className="w-full p-2.5 border border-gray-200 rounded-xl bg-gray-50 outline-none focus:border-[#800000]"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                /* ── FORM 2: Corporate / B2B Client ── */
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block font-bold text-gray-700 mb-1">
                        {isAr ? 'اسم الشركة / المؤسسة *' : 'Company / Business Name *'}
                      </label>
                      <input
                        type="text"
                        required
                        value={clientForm.companyName}
                        onChange={e => setClientForm(p => ({ ...p, companyName: e.target.value }))}
                        placeholder={isAr ? 'مثال: شركة مسقط الدولية' : 'e.g. Muscat International LLC'}
                        className="w-full p-2.5 border border-gray-200 rounded-xl bg-gray-50 outline-none font-bold focus:border-[#800000]"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">
                        {isAr ? 'السجل التجاري (CR) (اختياري)' : 'CR Number (Optional)'}
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={7}
                        value={clientForm.registrationNumber}
                        onChange={e => setClientForm(p => ({ ...p, registrationNumber: e.target.value.replace(/\D/g, '').slice(0, 7) }))}
                        placeholder="e.g. 1088686"
                        className="w-full p-2.5 border border-gray-200 rounded-xl bg-gray-50 outline-none font-bold focus:border-[#800000]"
                      />
                      {clientForm.registrationNumber.length > 0 && clientForm.registrationNumber.length < 7 && (
                        <p className="mt-1 text-[11px] font-bold text-amber-700">{isAr ? '7 أرقام' : '7 digits'} ({clientForm.registrationNumber.length}/7)</p>
                      )}
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">
                        {isAr ? 'اسم المفوض / الشخص المسؤول *' : 'Contact Person Name *'}
                      </label>
                      <input
                        type="text"
                        required
                        value={clientForm.name}
                        onChange={e => setClientForm(p => ({ ...p, name: e.target.value }))}
                        placeholder={isAr ? 'اسم المدير / المفوض' : 'Manager / Authorized Contact'}
                        className="w-full p-2.5 border border-gray-200 rounded-xl bg-gray-50 outline-none font-bold focus:border-[#800000]"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">
                        {isAr ? 'رقم الهاتف *' : 'Phone Number *'}
                      </label>
                      <PhoneInputWithCode
                        required
                        value={clientForm.phone}
                        onChange={val => setClientForm(p => ({ ...p, phone: val }))}
                        selectClassName="px-2 py-2.5 border border-gray-200 rounded-xl bg-gray-50 text-xs font-bold outline-none focus:border-[#800000] shrink-0 cursor-pointer"
                        inputClassName="flex-1 min-w-0 p-2.5 border border-gray-200 rounded-xl bg-gray-50 outline-none focus:border-[#800000]"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">
                        {clientForm.sendPortalAccess ? (isAr ? 'البريد الإلكتروني *' : 'Email Address *') : (isAr ? 'البريد الإلكتروني (اختياري)' : 'Email Address (Optional)')}
                      </label>
                      <input
                        type="email"
                        required={clientForm.sendPortalAccess}
                        value={clientForm.email}
                        onChange={e => setClientForm(p => ({ ...p, email: e.target.value }))}
                        placeholder="contact@company.om"
                        className="w-full p-2.5 border border-gray-200 rounded-xl bg-gray-50 outline-none focus:border-[#800000]"
                      />
                    </div>
                  </div>
                </div>
              )}

              <ClientSourceFields isAr={isAr} value={clientForm.source} onChange={source => setClientForm(p => ({ ...p, source }))} />

              <DuplicateList isAr={isAr} matches={duplicates.matches} unavailable={duplicates.unavailable} onOpen={openExistingClient} />

              <p className="border-t border-gray-100 pt-3 text-[11px] font-black uppercase tracking-wider text-gray-500">{isAr ? 'الخدمات' : 'Services'}</p>

              {/* Services Package Checkboxes */}
              <div>
                <label className="block font-bold text-gray-700 mb-1">
                  {isAr ? 'باقة الخدمات المطلوبة' : 'Services Package'}
                </label>
                <ServiceMultiSelect isAr={isAr} value={clientForm.services} onChange={services => setClientForm(p => ({ ...p, services }))} />
                {!clientForm.createTask && clientForm.services.some(srv => taxServiceKind(srv)) && (
                  <button
                    type="button"
                    onClick={() => setClientForm(p => ({ ...p, createTask: true }))}
                    className="mt-2 text-start text-xs font-bold text-[#800000] underline cursor-pointer"
                  >
                    {isAr ? 'اختر الفترة وكلّف موظفاً بهذا العمل' : 'Choose the period and assign this work to an employee'}
                  </button>
                )}
              </div>

              {/* Notes */}
              <div>
                <label className="block font-bold text-gray-700 mb-1">
                  {isAr ? 'ملاحظات وتفاصيل العمل (اختياري)' : 'Work Notes & Scope (Optional)'}
                </label>
                <textarea
                  rows={3}
                  value={clientForm.notes}
                  onChange={e => setClientForm(p => ({ ...p, notes: e.target.value }))}
                  placeholder={isAr ? 'ملاحظات عن متطلبات العميل...' : 'Notes about client requirements...'}
                  className="w-full p-2.5 border border-gray-200 rounded-xl bg-gray-50 outline-none focus:border-[#800000]"
                />
              </div>

              {/* Setup Options: Folder, Task & DSR */}
              <div className="p-3.5 bg-red-50/60 rounded-2xl border border-red-200/70 space-y-2.5">
                <p className="text-[11px] font-black uppercase tracking-wider text-gray-700">
                  {isAr ? 'الإعداد' : 'Setup'}
                </p>
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={clientForm.createFolder}
                    onChange={(e) => setClientForm(p => ({ ...p, createFolder: e.target.checked }))}
                    className="w-4 h-4 accent-[#800000] rounded cursor-pointer"
                  />
                  <span className="text-xs font-bold text-gray-800">
                    {isAr ? 'إنشاء مجلد مستندات للعميل' : clientCategory === 'b2b' ? 'Create Company Document Folder' : 'Create Client Document Folder'}
                  </span>
                </label>

                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={clientForm.createTask}
                    onChange={(e) => setClientForm(p => ({ ...p, createTask: e.target.checked }))}
                    className="w-4 h-4 accent-[#800000] rounded cursor-pointer"
                  />
                  <span className="text-xs font-bold text-gray-800">
                    {isAr ? 'إنشاء مهمة / عمل للخدمات المختارة' : 'Create Initial Task / Work'}
                  </span>
                </label>

                {clientForm.createTask && (
                  <div className="space-y-2 pt-2 border-t border-red-200/60">
                    {clientForm.services.length === 0 ? (
                      <p className="text-[11px] font-bold text-gray-500">
                        {isAr ? 'اختر الخدمات أعلاه ثم حدد الموظف لكل خدمة.' : 'Select services above, then choose the employee for each one.'}
                      </p>
                    ) : clientForm.services.map(srv => {
                      const dept = departmentOfService(srv) || 'bookkeeping';
                      const inDept = workStaff.filter(m => m.departments.some(d => serviceDepartment(d) === dept));
                      const options = inDept.length ? inDept : staffList;
                      const row = initialTaskRows[srv] || { employeeId: '', fee: '' };
                      const setRow = (patch: Partial<{ employeeId: string; fee: string }>) =>
                        setInitialTaskRows(p => ({ ...p, [srv]: { ...row, ...patch } }));
                      return (
                        <div key={srv} className="grid grid-cols-1 sm:grid-cols-[1.2fr_1.2fr_0.7fr] gap-2 items-end bg-white/70 p-2 rounded-xl border border-red-100">
                          <div className="text-xs font-black text-gray-800 pb-2">{srv}</div>
                          {taxServiceKind(srv) && (
                            <div className="sm:col-span-3 sm:order-last">
                              <PeriodGrid isAr={isAr} service={srv} value={clientPeriods[srv] || []} onChange={keys => setClientPeriods(p => ({ ...p, [srv]: keys }))} />
                            </div>
                          )}
                          <div>
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">
                              {isAr ? 'الموظف *' : 'Employee *'}
                            </label>
                            <select
                              value={row.employeeId}
                              onChange={e => setRow({ employeeId: e.target.value })}
                              className="w-full p-2 border border-gray-200 rounded-xl bg-white text-xs font-bold outline-none focus:border-[#800000]"
                            >
                              <option value="">{isAr ? '— اختر —' : '— Select —'}</option>
                              {options.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">
                              {isAr ? 'المبلغ الإجمالي (اختياري)' : 'Total amount (optional)'}
                            </label>
                            <input
                              type="number"
                              step="0.001"
                              min="0"
                              value={row.fee}
                              onChange={e => setRow({ fee: e.target.value })}
                              placeholder="0.000"
                              className="w-full p-2 border border-gray-200 rounded-xl bg-white text-xs font-bold outline-none focus:border-[#800000]"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Portal Access Toggle */}
              <div className="flex items-center gap-2.5 p-3 bg-emerald-50/70 rounded-2xl border border-emerald-200">
                <input
                  type="checkbox"
                  id="unifiedPortalAccessCheck"
                  checked={clientForm.sendPortalAccess}
                  onChange={(e) => setClientForm(p => ({ ...p, sendPortalAccess: e.target.checked }))}
                  className="w-4 h-4 text-emerald-600 accent-emerald-600 rounded cursor-pointer"
                />
                <label htmlFor="unifiedPortalAccessCheck" className="text-xs font-black text-emerald-950 cursor-pointer select-none">
                  {isAr ? '🔑 إنشاء حساب بوابة العميل وإرسال بيانات الدخول الآن' : '🔑 Create Client Portal Access & Send Credentials Now'}
                </label>
              </div>

              {/* Action Buttons */}
              <div className="sticky -bottom-6 -mx-6 -mb-6 bg-white px-6 py-3 border-t border-gray-100 flex flex-wrap items-center justify-end gap-2">
                {clientFormError && <p role="alert" className="w-full text-xs font-bold text-red-700">{clientFormError}</p>}
                {!clientFormError && duplicates.matches.length > 0 && (
                  <button
                    type="button"
                    onClick={e => e.currentTarget.closest('form')?.querySelector('[role=alert]')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                    className={`w-full text-start text-xs font-bold underline cursor-pointer ${duplicates.matches.some(d => d.sameCr) ? 'text-red-700' : 'text-amber-700'}`}
                  >
                    {duplicates.matches.some(d => d.sameCr)
                      ? (isAr ? 'السجل التجاري مسجل لعميل موجود. اضغط للعرض.' : 'This CR number already belongs to a client. Tap to see.')
                      : (isAr ? 'قد يكون العميل مسجلاً بالفعل. اضغط للعرض.' : 'This may already be a client. Tap to see.')}
                  </button>
                )}
                <button
                  type="button"
                  disabled={isSubmittingClient}
                  onClick={() => setShowClientModal(false)}
                  className="px-4 py-2 text-xs font-bold text-gray-500 hover:bg-gray-100 rounded-xl cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingClient || duplicates.matches.some(d => d.sameCr)}
                  className="px-5 py-2.5 text-xs font-black bg-[#800000] hover:bg-[#660000] text-white rounded-xl shadow-md transition-all active:scale-95 disabled:opacity-50 flex items-center gap-2 cursor-pointer"
                >
                  {isSubmittingClient && <Loader2 size={13} className="animate-spin" />}
                  <span>
                    {isSubmittingClient
                      ? (isAr ? 'جاري حفظ العميل...' : 'Saving Client...')
                      : duplicates.matches.length > 0 && !duplicates.matches.some(d => d.sameCr)
                        ? (isAr ? 'حفظ على أي حال' : 'Save anyway')
                        : (isAr ? 'حفظ العميل' : 'Save Client')}
                  </span>
                </button>
              </div>

            </form>
            )}
          </div>
        </div>
      )}

      {clientNotice && (
        <div role="status" className="fixed bottom-24 sm:bottom-6 left-1/2 -translate-x-1/2 z-[60] max-w-[calc(100vw-2rem)] text-center rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white shadow-lg">
          {clientNotice}
        </div>
      )}

      {/* ── DOCUMENT STUDIO MODALS ── */}
      <EngagementLetterModal
        isOpen={engagementModalOpen}
        onClose={() => {
          setEngagementModalOpen(false);
          setEditingLetterId(null);
          setActiveDocumentClient(null);
          if (location.pathname === '/crm/engagement-letter' || location.search.includes('create=engagement')) {
            navigate('/crm/quotations', { replace: true });
          }
        }}
        clientData={activeDocumentClient}
        canSaveDraft={!editingLetterId || quotations.find(q => q.id === editingLetterId)?.status === 'draft'}
        onSave={async (letterData, asDraft) => {
          try {
            const fee = Number(letterData.totalFeeOMR) || 0;
            const row = {
              client_id: clientIdForQuoteName(letterData.clientName || '', allClients.map(c => ({ id: c.id, company_name: c.companyName || c.name, cr_number: c.registrationNumber }))),
              client_name: letterData.clientName || 'Client',
              client_type: 'B2B',
              subtotal: fee,
              vat_amount: 0,
              total_amount: fee,
              services: ['Statutory Audit & Assurance'],
              service_details: `Annual Statutory Audit Engagement for ${letterData.yearsCovered}. Total: OMR ${fee}`,
              notes: encodeLetterNotes(`Audit Engagement Letter for ${letterData.clientName} (CR: ${letterData.clientCr}). Covers ${letterData.yearsCovered}.`, letterData),
            };
            if (editingLetterId) {
              const { data, error } = await supabase.from('quotations').update(row).eq('id', editingLetterId).select('id');
              if (error) throw error;
              if (!data?.length) throw new Error('You do not have permission to change this letter.');
              if (asDraft) await supabase.from('quotations').update({ status: 'draft' }).eq('id', editingLetterId);
              else await sendDraft(editingLetterId, 'pending', `EL-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`);
            } else {
              const { data: auth } = await supabase.auth.getUser();
              // The lead it was made from ("Engagement letter" on a lead), or the open lead it matches
              let letterLeadId: string | null = activeDocumentClient?.leadId || null;
              if (!asDraft && !letterLeadId) {
                letterLeadId = await askLinkOpenLead({ company: letterData.clientName, phone: activeDocumentClient?.phone });
              }
              const { error } = await supabase.from('quotations').insert({
                ...row,
                ...(letterLeadId ? { lead_id: letterLeadId } : {}),
                quote_number: asDraft ? draftNumber('EL') : (activeDocumentClient?.quoteNumber || `EL-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`),
                status: asDraft ? 'draft' : 'pending',
                created_by: auth.user?.id || null,
              });
              if (error) throw error;
              if (!asDraft && letterLeadId) await markLeadQuotedById(letterLeadId, fee);
            }
            fetchAll(false);
            setEngagementModalOpen(false);
            if (location.pathname === '/crm/engagement-letter' || location.search.includes('create=engagement')) {
              navigate('/crm/quotations', { replace: true });
            }
          } catch (err: any) {
            console.error('Save EL error:', err);
            alert('Failed to save Engagement Letter: ' + err.message);
          }
        }}
      />

      <BookkeepingProposalModal
        isOpen={bookkeepingProposalModalOpen}
        onClose={() => setBookkeepingProposalModalOpen(false)}
        clientData={activeDocumentClient}
      />

      <TaxInvoiceModal
        isOpen={taxInvoiceModalOpen}
        onClose={() => setTaxInvoiceModalOpen(false)}
        clientData={activeDocumentClient}
      />

      {showDsrWorksImport && (
        <ImportWorksFromDSRModal
          isAr={isAr}
          clients={clients.map(c => ({ id: c.id, company_name: c.companyName || c.name, cr_number: c.registrationNumber }))}
          onClose={() => setShowDsrWorksImport(false)}
          onCreated={() => fetchAll(false)}
        />
      )}

      <PaymentReceiptModal
        isOpen={paymentReceiptModalOpen}
        onClose={() => setPaymentReceiptModalOpen(false)}
        clientData={activeDocumentClient}
      />

      {/* ── PORTAL ACCESS & CREDENTIAL HANDOVER MODAL ── */}
      <PortalAccessCredentialModal
        isOpen={isPortalModalOpen}
        onClose={() => {
          setIsPortalModalOpen(false);
          setPortalTarget(null);
        }}
        target={portalTarget}
        onSuccess={({ targetId }) => {
          setClients(prev => prev.map(c => c.id === targetId ? { ...c, portal_access_sent: true } : c));
          fetchAll();
        }}
      />

    </div>
  );
}

// --- Inner Sub Component: Lead Card ---
function LeadCard({
  lead,
  onMove,
  onViewDossier,
  onLogCall,
  onCreateQuote,
  onWhatsApp,
  onConvert,
}: {
  lead: Lead;
  onMove: (step: Lead['pipelineStep']) => void;
  onViewDossier: () => void;
  onLogCall: () => void;
  onCreateQuote: () => void;
  onWhatsApp: () => void;
  onConvert: () => void;
}) {
  const stepMap: Record<Lead['pipelineStep'], Lead['pipelineStep'][]> = {
    follow_up: ['add_data'],
    add_data: ['follow_up', 'connect'],
    connect: ['add_data', 'update'],
    update: ['connect', 'sort'],
    sort: ['update']
  };

  const nextSteps = stepMap[lead.pipelineStep];

  const statusBadgeMap: Record<string, { label: string; cls: string }> = {
    interested: { label: 'Interested', cls: 'bg-blue-100 text-blue-700 border-blue-200' },
    called: { label: 'Called', cls: 'bg-yellow-100 text-yellow-800 border-yellow-200' },
    whatsapp_connected: { label: 'WhatsApp', cls: 'bg-green-100 text-green-700 border-green-200' },
    quoted: { label: 'Quoted', cls: 'bg-purple-100 text-purple-700 border-purple-200' },
    not_interested: { label: 'Declined', cls: 'bg-red-100 text-red-700 border-red-200' },
    converted: { label: 'Converted', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  };
  const badge = statusBadgeMap[lead.status] || { label: lead.status, cls: 'bg-gray-100 text-gray-700 border-gray-200' };

  return (
    <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-xs space-y-3 hover:border-gray-400 transition-all">
      <div className="flex justify-between items-start">
        <div className="flex items-center gap-1.5">
          <span className="text-[9px] bg-gray-100 border text-gray-500 font-black px-1.5 py-0.5 rounded">
            {lead.id}
          </span>
          <span className={`text-[9px] font-black border px-1.5 py-0.5 rounded-full ${badge.cls}`}>
            {badge.label}
          </span>
        </div>
        <span className={`w-2.5 h-2.5 rounded-full border ${lead.qualificationColor === 'green' ? 'bg-green-500 border-green-200' :
          lead.qualificationColor === 'yellow' ? 'bg-yellow-500 border-yellow-200' : 'bg-red-500 border-red-200'
          }`}></span>
      </div>

      <div>
        <h5 className="font-black text-xs text-gray-900">{lead.name}</h5>
        {lead.companyName && (
          <p className="text-[10px] text-gray-500 font-bold">{lead.companyName}</p>
        )}
        <p className="text-[10px] text-gray-400">{lead.phone} · {lead.email}</p>
      </div>

      {lead.notes && (
        <p className="text-[10px] text-gray-500 leading-normal bg-gray-50 p-2 rounded-lg font-medium border border-gray-150 truncate">
          {lead.notes}
        </p>
      )}

      {/* Mini-CRM Quick Actions */}
      <div className="grid grid-cols-2 gap-1.5 pt-1">
        <button
          onClick={onLogCall}
          className="flex items-center justify-center gap-1 bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 py-1 rounded-xl text-[9px] font-bold"
        >
          <PhoneCall size={10} /> Log Call
        </button>
        <button
          onClick={onCreateQuote}
          className="flex items-center justify-center gap-1 bg-purple-50 text-purple-700 border border-purple-200 hover:bg-purple-100 py-1 rounded-xl text-[9px] font-bold"
        >
          <DollarSign size={10} /> Create Quote
        </button>
        <button
          onClick={onWhatsApp}
          className="flex items-center justify-center gap-1 bg-green-50 text-green-700 border border-green-200 hover:bg-green-100 py-1 rounded-xl text-[9px] font-bold"
        >
          <MessageSquare size={10} /> WhatsApp
        </button>
        <button
          onClick={onConvert}
          className="flex items-center justify-center gap-1 bg-brand-dark text-white hover:bg-brand-dark/90 py-1 rounded-xl text-[9px] font-bold"
        >
          <UserPlus size={10} /> Convert
        </button>
      </div>

      {/* Move Actions */}
      <div className="flex items-center justify-between border-t border-gray-100 pt-2 text-[9px] font-black uppercase text-gray-400">
        <span>Stage</span>
        <div className="flex gap-1">
          {nextSteps.map(step => (
            <button
              key={step}
              onClick={() => onMove(step)}
              className="bg-gray-150 hover:bg-[#A11212] hover:text-white px-2 py-1 rounded transition-colors text-gray-700"
            >
              {step.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      {/* Dossier Link */}
      <div className="pt-1">
        <button
          onClick={onViewDossier}
          className="w-full bg-gray-50 border border-gray-200 hover:bg-gray-100 text-gray-700 py-1 rounded-xl text-[9px] font-black uppercase tracking-wider transition-colors text-center"
        >
          View Lead History
        </button>
      </div>
    </div>
  );
}

// Helper icons
function CheckCheckIcon(props: React.SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={props.className}
      style={{ width: props.size, height: props.size }}
    >
      <path d="M18 6 7 17l-5-5" />
      <path d="m22 10-7.5 7.5L13 16" />
    </svg>
  );
}
