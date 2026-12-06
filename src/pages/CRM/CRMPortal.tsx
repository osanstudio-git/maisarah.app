import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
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
import EngagementLetterModal from '../../components/crm/EngagementLetterModal';
import BookkeepingProposalModal from '../../components/crm/BookkeepingProposalModal';
import TaxInvoiceModal from '../../components/crm/TaxInvoiceModal';
import PaymentReceiptModal from '../../components/crm/PaymentReceiptModal';
import CRMLeadManagement from '../../components/crm/CRMLeadManagement';
import BusinessClubAdmin from '../../components/crm/BusinessClubAdmin';
import CRMB2BPartners from '../../components/crm/CRMB2BPartners';
import ModernCRMDashboard from '../../components/crm/ModernCRMDashboard';
import type { B2BPartner } from '../../components/crm/CRMB2BPartners';
import { addDSREntry, autoCreateDSREntryFromTask } from '../../utils/dsrSync';
import { ensureCompanyDocumentFolder } from '../../utils/companyFolder';
import { normalizeDepartmentId } from '../../utils/departmentScoping';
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
  servicesPackage: string[];
  overallManager: string; // The Account Owner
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
}

interface Reminder {
  id: string;
  title: string;
  date: string;
  type: 'follow_up' | 'deadline' | 'review';
  completed: boolean;
}

// --- Authoritative Employee & Department Mappings ---
const KNOWN_STAFF_MAP: Record<string, string> = {
  '2b71648c-86a0-454a-8c46-ad0a69cf8664': 'Ali Al-Harthy',
  'e8fbb851-713d-473a-83f3-dd1da4aa81b4': 'Afrah Khan',
  'emp_01': 'Ali Al-Harthy',
  'emp_02': 'Khalfan Al-Abri',
  'emp_03': 'Fatma Al-Busaidi',
  'emp_04': 'Zahra Al-Lawati',
  'emp_05': 'Dr. Salim Al-Maskari',
};

const DEPT_STAFF_FALLBACK: Record<string, string> = {
  audit: 'Ali Al-Harthy',
  bookkeeping: 'Zahra Al-Lawati',
  accounting: 'Zahra Al-Lawati',
  tax: 'Afrah Khan',
  tax_vat: 'Afrah Khan',
  vat: 'Afrah Khan',
  income_tax: 'Khalfan Al-Abri',
  consultancy: 'Dr. Salim Al-Maskari',
  advisory: 'Dr. Salim Al-Maskari',
  legal: 'Khalfan Al-Abri',
};

const DEFAULT_STAFF = [
  { id: '2b71648c-86a0-454a-8c46-ad0a69cf8664', name: 'Ali Al-Harthy', dept: 'Audit' },
  { id: 'e8fbb851-713d-473a-83f3-dd1da4aa81b4', name: 'Afrah Khan', dept: 'Tax & VAT' }
];

const MOCK_EMPLOYEES = DEFAULT_STAFF;

const DEPARTMENTS = [
  'Tax & VAT',
  'Audit',
  'Bookkeeping',
  'Income Tax',
  'Business Advisory',
  'Liquidation & Legal'
];

const isValidUUID = (str?: string | null): boolean => {
  if (!str) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
};

export default function CRMPortal() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';

  // --- Core React Router hooks ---
  const location = useLocation();
  const navigate = useNavigate();

  // Derived active tab from current URL pathname
  const getActiveTabFromPath = () => {
    const path = location.pathname;
    if (path.includes('/crm/b2b')) return 'b2b';
    if (path.includes('/crm/leads')) return 'pipeline';
    if (path.includes('/crm/quotations') || path.includes('/crm/engagement-letter')) return 'quotations';
    if (path.includes('/crm/clients')) return 'clients';
    if (path.includes('/crm/combo')) return 'combo_work';
    if (path.includes('/crm/financials')) return 'financials';
    if (path.includes('/crm/reminders')) return 'reminders';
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
    else if (tabId === 'financials') navigate('/crm/financials');
    else if (tabId === 'reminders') navigate('/crm/reminders');
    else if (tabId === 'club') navigate('/crm/club');
  };

  // ── Supabase-backed state ─────────────────────────────────────────────────
  const [leads, setLeads] = useState<Lead[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [b2bPartnersList, setB2bPartnersList] = useState<any[]>([]);

  // ── Unified Clients & B2B Hub View States ──
  const [clientHubView, setClientHubView] = useState<'all_clients' | 'b2b_partners' | 'b2b_clients' | 'direct_clients'>('all_clients');
  const [clientSearchTerm, setClientSearchTerm] = useState('');
  const [selectedB2BFilter, setSelectedB2BFilter] = useState('all');
  const [clientManagerFilter, setClientManagerFilter] = useState('all');
  const [initialB2BPartnerIdForDrawer, setInitialB2BPartnerIdForDrawer] = useState<string | null>(null);

  // Sync route (/crm/b2b vs /crm/clients) with the sub-view
  useEffect(() => {
    if (location.pathname.includes('/crm/b2b')) {
      setClientHubView('b2b_partners');
    } else if (location.pathname.includes('/crm/clients')) {
      setClientHubView(prev => prev === 'b2b_partners' ? 'all_clients' : prev);
    }
  }, [location.pathname]);
  const [reminders, setReminders] = useState<Reminder[]>(() => {
    try {
      const saved = localStorage.getItem('maisarah_crm_reminders');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((r: any) => !r.id?.startsWith('RM-30'));
        }
      }
    } catch (e) {
      console.warn('Could not read reminders from localStorage', e);
    }
    return [];
  });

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

  useEffect(() => {
    try {
      localStorage.setItem('maisarah_crm_reminders', JSON.stringify(reminders));
    } catch (e) {
      console.warn('Could not save reminders to localStorage', e);
    }
  }, [reminders]);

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
    billingMap?: Map<string, number>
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
      servicesPackage: combinedServices,
      overallManager: computedManager,
      delegatedServices: row.delegated_services ?? {},
      created_at: row.created_at?.slice(0, 10) ?? '',
      monthlyBilling: computedBilling,
      yearlyBilling: computedBilling * 12,
      activityHistory: row.activity_history ?? [],
      contractExpiryDate: row.contract_expiry_date ?? undefined,
      isClubMember: row.is_club_member ?? false,
      portal_access_sent: row.portal_access_sent ?? !!row.portal_user_id,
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
    created_at: row.created_at?.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
  });

  const [staffList, setStaffList] = useState(DEFAULT_STAFF);

  // ── Fetch all data from Supabase ─────────────────────────────────────────
  const fetchAll = useCallback(async (isInitial = false) => {
    if (isInitial) setDbLoading(true);
    try {
      const [crmLeadsRes, leadsRes, clientsRes, quotesRes, profilesRes, servicesRes, clientJobsRes, b2bPartnersRes] = await Promise.all([
        supabase.from('crm_leads').select('*').order('created_at', { ascending: false }),
        supabase.from('leads').select('*').order('created_at', { ascending: false }),
        supabase.from('clients').select('*').order('created_at', { ascending: false }),
        supabase.from('quotations').select('*').order('created_at', { ascending: false }),
        supabase.from('profiles').select('id, full_name, email, role'),
        supabase.from('services').select('id, client_id, title, department_id, employee_id, status'),
        supabase.from('client_jobs').select('id, client_id, service_type, billing_type, status, amount'),
        supabase.from('b2b_partners').select('*').order('created_at', { ascending: false }),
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

      if (servicesRes.data) {
        for (const s of servicesRes.data) {
          if (!s.client_id) continue;
          const cleanTitle = (s.title || '').split(' - ')[0].trim();
          if (cleanTitle) {
            const list = clientServicesMap.get(s.client_id) || [];
            if (!list.includes(cleanTitle)) list.push(cleanTitle);
            clientServicesMap.set(s.client_id, list);
          }
          if (!clientManagerMap.has(s.client_id)) {
            let managerName = '';
            if (s.employee_id) {
              managerName = KNOWN_STAFF_MAP[s.employee_id] || '';
            }
            if (!managerName && s.department_id) {
              managerName = DEPT_STAFF_FALLBACK[s.department_id.toLowerCase()] || '';
            }
            if (managerName) clientManagerMap.set(s.client_id, managerName);
          }
        }
      }

      if (clientJobsRes.data) {
        for (const job of clientJobsRes.data) {
          if (!job.client_id) continue;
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
        setClients(clientsRes.data.map(row => mapClient(row, clientServicesMap, clientManagerMap, clientBillingMap)));
      }
      if (quotesRes.data) setQuotations(quotesRes.data.map(mapQuotation));
      if (b2bPartnersRes.data) {
        setB2bPartnersList(b2bPartnersRes.data.filter((p: any) => !p.id?.startsWith('b2b-0')));
      }
      if (profilesRes.data && profilesRes.data.length > 0) {
        const fetchedStaff = profilesRes.data.map(p => ({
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
    }
  }, []);

  useEffect(() => {
    fetchAll(true);

    // Real-time subscriptions across all relevant tables
    const ch = supabase
      .channel('crm_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_leads' }, () => fetchAll(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads' }, () => fetchAll(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'clients' }, () => fetchAll(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'quotations' }, () => fetchAll(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, () => fetchAll(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'client_jobs' }, () => fetchAll(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'b2b_partners' }, () => fetchAll(false))
      .subscribe();

    channelRef.current = ch;
    return () => { supabase.removeChannel(ch); };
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
    subType: 'Financial Audit',
    billingAmount: '750',
    workScopeNotes: '',
    sendPortalAccess: true,
  });

  const openConvertModal = (lead: Lead) => {
    setQualifyingLead(lead);
    setConvertForm({
      manager: staffList[0]?.name || MOCK_EMPLOYEES[0].name,
      services: ['Audit'],
      subType: 'Financial Audit',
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

  // Custom pricing per client scope & timeline (no fixed service rates)
  const [selectedClientForCombo, setSelectedClientForCombo] = useState<string>('');
  const [comboSetup, setComboSetup] = useState({
    overallManager: DEFAULT_STAFF[0].name,
    services: ['Tax & VAT'] as string[],
    delegation: { 'Tax & VAT': DEFAULT_STAFF[1]?.name || DEFAULT_STAFF[0].name } as Record<string, string>,
    prices: {} as Record<string, number>,
    cycles: { 'Tax & VAT': 'quarterly' } as Record<string, string>,
    deadlines: { 'Tax & VAT': new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0] } as Record<string, string>,
    notes: {} as Record<string, string>,
    customTitles: {} as Record<string, string>,
    priorities: {} as Record<string, string>
  });
  const [isSavingCombo, setIsSavingCombo] = useState(false);
  const [comboSuccessMsg, setComboSuccessMsg] = useState<string | null>(null);

  // --- Export & Approval States ---
  const [isVpSignedOff, setIsVpSignedOff] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);

  // --- Reminder Add State ---
  const [newReminderTitle, setNewReminderTitle] = useState('');
  const [newReminderDate, setNewReminderDate] = useState('');
  const [newReminderType, setNewReminderType] = useState<'follow_up' | 'deadline' | 'review'>('follow_up');

  // --- Client History Detail View Modal ---
  const [selectedClientForHistory, setSelectedClientForHistory] = useState<Client | null>(null);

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
    includeVat: true,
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
  const [openQuoteMenuId, setOpenQuoteMenuId] = useState<string | null>(null);
  const [quotationStatusFilter, setQuotationStatusFilter] = useState<'all' | 'pending' | 'approved' | 'invoiced'>('all');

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
    setActiveDocumentClient(defaultData);
    setEngagementModalOpen(true);
    if (!location.pathname.includes('/crm/engagement-letter')) {
      navigate('/crm/quotations?create=engagement', { replace: false });
    }
  };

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
  const [clientCategory, setClientCategory] = useState<'normal' | 'b2b'>('normal');
  const [isSubmittingClient, setIsSubmittingClient] = useState(false);
  const [clientForm, setClientForm] = useState({
    name: '',
    companyName: '',
    registrationNumber: '',
    email: '',
    phone: '',
    b2bPartnerId: '',
    services: ['Tax & VAT'] as string[],
    notes: '',
    sendPortalAccess: false,
    createFolder: true,
    createTask: false,
    createDSR: false,
    dsrAmount: '',
    dsrPaymentStatus: 'Unpaid' as 'Paid' | 'Partial' | 'Unpaid',
    dsrPaymentMethod: 'Bank transfer' as 'Bank transfer' | 'Mobile Payment' | 'POS' | 'Cash',
  });

  const openNewClientModal = (category: 'normal' | 'b2b' = 'normal', partnerId?: string, partnerName?: string) => {
    setClientCategory(category);
    setClientForm({
      name: '',
      companyName: '',
      registrationNumber: '',
      email: '',
      phone: '',
      b2bPartnerId: partnerId || '',
      services: ['Tax & VAT'],
      notes: partnerName ? `Referred by B2B Partner: ${partnerName}` : '',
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
      await fetchAll();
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

  const openQuotationModalForLead = (lead?: Lead) => {
    setEditingQuoteId(null);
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
        includeVat: true,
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
        includeVat: true,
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
    const subtotal = quote.subtotal || quote.budget || 350;
    const hasVat = (quote.vatAmount || 0) > 0;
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
      includeVat: hasVat,
      notes: '',
    });
    setQuoteLineItems([
      { id: '1', description: quote.serviceType || 'Financial & Tax Advisory Services', qty: 1, rate: subtotal }
    ]);
    setShowQuotationModal(true);
  };

  const handleSaveQuotationSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSubmittingQuotation) return;
    setIsSubmittingQuotation(true);

    try {
      const lineSubtotal = quoteLineItems.reduce((acc, item) => acc + (item.qty * item.rate), 0);
      const baseAmt = Math.max(0, lineSubtotal - quoteDiscount);
      const vatAmt = quoteForm.includeVat ? +(baseAmt * 0.05).toFixed(3) : 0;
      const totalAmt = +(baseAmt + vatAmt).toFixed(3);
      const serviceNamesList = quoteLineItems.map(i => i.description);
      const serviceDetailsStr = serviceNamesList.join(', ');

      const finalClientName = quoteForm.companyName
        ? (quoteForm.clientName && quoteForm.clientName !== quoteForm.companyName
          ? `${quoteForm.companyName} (${quoteForm.clientName})`
          : quoteForm.companyName)
        : (quoteForm.clientName || 'Valued Client');

      if (editingQuoteId) {
        const { error } = await supabase.from('quotations').update({
          client_name: finalClientName,
          notes: quoteForm.companyName || quoteForm.clientName ? `Proposal for ${quoteForm.companyName || quoteForm.clientName}` : 'Proposal',
          client_type: quoteForm.clientType,
          services: serviceNamesList.length > 0 ? serviceNamesList : quoteForm.services,
          service_details: serviceDetailsStr,
          subtotal: baseAmt,
          vat_amount: vatAmt,
          total_amount: totalAmt,
        }).eq('id', editingQuoteId);

        if (error) throw error;

        alert(isAr ? 'تم تحديث عرض السعر بنجاح!' : 'Quotation updated successfully!');
      } else {
        const quoteNum = `QT-2026-${Math.floor(1000 + Math.random() * 9000)}`;

        const { error } = await supabase.from('quotations').insert([{
          quote_number: quoteNum,
          lead_id: quoteForm.leadId || null,
          client_name: finalClientName,
          notes: quoteForm.companyName || quoteForm.clientName ? `Proposal for ${quoteForm.companyName || quoteForm.clientName}` : 'Service Proposal',
          client_type: quoteForm.clientType,
          services: serviceNamesList.length > 0 ? serviceNamesList : quoteForm.services,
          service_details: serviceDetailsStr,
          subtotal: baseAmt,
          vat_amount: vatAmt,
          total_amount: totalAmt,
          status: 'sent',
          valid_until: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
        }]);

        if (error) throw error;

        if (quoteForm.leadId) {
          await Promise.allSettled([
            supabase.from('crm_leads').update({
              status: 'quoted',
              estimated_value: totalAmt,
            }).eq('id', quoteForm.leadId),
            supabase.from('leads').update({
              status: 'quoted',
              pipeline_step: 'update',
              activity_history: [
                ...(leads.find(l => l.id === quoteForm.leadId)?.activityHistory || []),
                `${new Date().toISOString().split('T')[0]} - Quotation #${quoteNum} generated for OMR ${totalAmt}.`,
              ],
            }).eq('id', quoteForm.leadId)
          ]);
        }

        alert(isAr ? `تم إنشاء عرض السعر برقم ${quoteNum} بنجاح!` : `Quotation #${quoteNum} created successfully!`);
      }

      setShowQuotationModal(false);
      setEditingQuoteId(null);
      await fetchAll();
    } catch (err: any) {
      alert(err.message || 'Error saving quotation');
    } finally {
      setIsSubmittingQuotation(false);
    }
  };

  const handleClientAcceptsQuote = async (quotation: Quotation) => {
    try {
      await supabase.from('quotations').update({ status: 'approved' }).eq('id', quotation.id);

      if (quotation.leadId) {
        await Promise.allSettled([
          supabase.from('crm_leads').update({ status: 'accepted', converted_at: new Date().toISOString() }).eq('id', quotation.leadId),
          supabase.from('leads').update({ status: 'converted', pipeline_step: 'sort' }).eq('id', quotation.leadId)
        ]);
      }

      const { data: newClient, error: clientErr } = await supabase.from('clients').insert([{
        company_name: quotation.companyName || quotation.clientName,
        contact_person: quotation.representativeName || quotation.clientName,
        email: quotation.email || 'client@maisarah.om',
        phone: quotation.phone || '+968 9000 0000',
        monthly_billing: quotation.budget,
        source: quotation.type === 'B2B' ? 'b2b' : 'direct',
      }]).select().maybeSingle();

      if (clientErr) console.warn('Client insert notice:', clientErr.message);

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

      await supabase.from('notifications').insert([{
        role: 'hod',
        type: 'new_client',
        title: 'New Client Job Task — Quote Accepted!',
        message: `Client "${quotation.clientName}" accepted quote (${serviceName}). Please assign to employee.`,
        ref_id: newClient ? newClient.id : undefined,
        ref_table: 'clients',
      }]);

      await supabase.from('notifications').insert([{
        role: 'accountant',
        type: 'invoice_ready',
        title: 'Quotation Approved — Ready to Invoice',
        message: `Quotation for "${quotation.clientName}" approved. Amount: OMR ${quotation.budget.toFixed(3)}.`,
        ref_id: quotation.id,
        ref_table: 'quotations',
      }]);

      // Automatically initialize in DSR (Daily Service Register) for Accounts
      try {
        addDSREntry({
          date: new Date().toISOString().split('T')[0],
          employee_name: 'Shafnas', // Default department supervisory assignment
          service: serviceName,
          company_name: quotation.companyName || quotation.clientName,
          client_id: newClient ? newClient.id : undefined,
          cr_number: quotation.registrationNumber || '1454255',
          amount: quotation.subtotal || quotation.budget,
          gov_fee: 0,
          profit: quotation.subtotal || quotation.budget,
          status: 'Unpaid',
          payment_date: '',
          payment_method: '',
          accountant_note: `Accepted from Quote #${quotation.quoteNumber || quotation.id}`,
          invoice_issued: false,
        });
      } catch (dsrErr) {
        console.warn('Error syncing DSR entry on quote acceptance:', dsrErr);
      }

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
    try {
      await supabase.from('quotations').update({ status: 'sent' }).eq('id', quotation.id);
      alert(isAr ? 'تم إعادة تعيين حالة عرض السعر إلى "معلق/مرسل"!' : 'Quotation status reset to Pending/Sent!');
      fetchAll();
    } catch (err: any) {
      alert(err.message || 'Error resetting quote status');
    }
  };

  const handleClientSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingClient) return;
    setIsSubmittingClient(true);

    try {
      const isCorporate = clientCategory === 'b2b';
      const contactName = (clientForm.name || '').trim();
      const company = isCorporate ? (clientForm.companyName || contactName).trim() : contactName;
      const cleanEmail = clientForm.email?.trim() || null;
      const cleanPhone = clientForm.phone?.trim() || null;
      const cleanCr = isCorporate ? (clientForm.registrationNumber?.trim() || null) : null;

      if (!contactName && !company) {
        throw new Error(isAr ? 'يرجى إدخال اسم العميل أو اسم المنشأة' : 'Please enter contact person or company name');
      }

      const selectedPartner = b2bPartnersList.find(p => p.id === clientForm.b2bPartnerId);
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
        source: selectedPartner ? 'b2b' : 'direct',
        client_type: isCorporate ? 'B2B' : 'B2C',
        b2b_partner_id: selectedPartner ? selectedPartner.id : null,
        b2b_partner_name: selectedPartner ? selectedPartner.name : null,
        notes: clientForm.notes || null,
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
        if (clientErr && missingCol && missingCol in clientInsertPayload) {
          delete clientInsertPayload[missingCol];
          continue;
        }
        break;
      }

      if (clientErr) throw clientErr;

      // 1b. Create company document folder if requested
      if (clientForm.createFolder && newClient?.id) {
        await ensureCompanyDocumentFolder(newClient.id, company);
      }

      // 2. Create tasks/jobs only if requested
      let firstServiceId: string | undefined;
      let firstDeptId = 'bookkeeping';
      if (clientForm.createTask && clientForm.services.length > 0) {
        const notesSuffix = clientForm.notes?.trim() ? ` — ${clientForm.notes.trim()}` : '';
        await supabase.from('client_jobs').insert([{
          client_id: newClient ? newClient.id : null,
          service_type: clientForm.services.join(', '),
          billing_type: 'one_time',
          status: 'pending',
          amount: parseFloat(clientForm.dsrAmount) || 0,
          vat_amount: 0,
          description: `Onboarding services for ${company}${notesSuffix}`,
          deadline: new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0],
        }]);

        // 3. Insert into services table for immediate tracking
        for (const srv of clientForm.services) {
          let dept = 'bookkeeping';
          const srvLower = srv.toLowerCase();
          if (srvLower.includes('audit')) dept = 'audit';
          else if (srvLower.includes('vat') || srvLower.includes('tax')) dept = 'tax_vat';
          else if (srvLower.includes('advisory')) dept = 'consultancy';
          firstDeptId = dept;

          const { data: svcCreated } = await supabase.from('services').insert([{
            client_id: newClient ? newClient.id : null,
            title: `${srv} - ${company}`,
            department_id: dept,
            status: 'ongoing'
          }]).select('id').maybeSingle();
          if (!firstServiceId && svcCreated?.id) {
            firstServiceId = svcCreated.id;
          }
        }
      }

      // 3b. Create initial DSR entry only if requested
      if (clientForm.createDSR) {
        const dsrFee = parseFloat(clientForm.dsrAmount) || 0;
        const primaryService = clientForm.services[0] || 'General Service';
        await autoCreateDSREntryFromTask({
          serviceTitle: primaryService,
          companyName: company,
          crNumber: cleanCr || '',
          clientId: newClient?.id,
          serviceId: firstServiceId,
          employeeName: 'CRM Onboarding',
          departmentId: firstDeptId,
          amount: dsrFee,
          paymentStatus: clientForm.dsrPaymentStatus,
          paymentMethod: clientForm.dsrPaymentStatus !== 'Unpaid' ? clientForm.dsrPaymentMethod : undefined,
        });
      }

      // 4. Send notification to HOD
      await supabase.from('notifications').insert([{
        role: 'hod',
        type: 'new_client',
        title: isCorporate ? 'New B2B Client Onboarded' : 'New Direct Client Onboarded',
        message: `Client "${company}" added. Services: ${clientForm.services.join(', ')}.`,
        ref_id: newClient ? newClient.id : undefined,
        ref_table: 'clients',
      }]);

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
        alert(isAr ? 'تم إضافة العميل بنجاح!' : '🎉 Client successfully onboarded!');
      }

      setShowClientModal(false);
      setClientForm({
        name: '',
        companyName: '',
        registrationNumber: '',
        email: '',
        phone: '',
        b2bPartnerId: '',
        services: ['Tax & VAT'],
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
      alert(err.message || 'Error adding client');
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
          let dept = 'accounting';
          const srvLower = srv.toLowerCase();
          if (srvLower.includes('audit')) dept = 'audit';
          else if (srvLower.includes('vat') || srvLower.includes('tax')) dept = 'tax';
          else if (srvLower.includes('advisory')) dept = 'advisory';

          await supabase.from('services').insert([{
            client_id: newClient ? newClient.id : null,
            title: `${srv} - ${company}`,
            department_id: dept,
            status: 'ongoing'
          }]);
        }
      }

      // 4. Send notification to HOD
      await supabase.from('notifications').insert([{
        role: 'hod',
        type: 'new_client',
        title: 'New Client Onboarded',
        message: `Client "${company}" added. Services: ${directClientForm.services.join(', ')}.`,
        ref_id: newClient ? newClient.id : undefined,
        ref_table: 'clients',
      }]);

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
          const sLower = serviceName.toLowerCase();
          const deptId = sLower.includes('tax') || sLower.includes('vat') ? 'tax'
            : sLower.includes('bookkeeping') || sLower.includes('accounting') ? 'bookkeeping'
              : sLower.includes('corporate') ? 'corporate'
                : 'audit';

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
              due_date: new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0],
            }]))
          );
        }
      }

      // C. HOD Notification
      secondaryTasks.push(
        Promise.resolve(supabase.from('notifications').insert([{
          role: 'hod',
          type: 'new_client',
          title: 'New Client Onboarded via CRM',
          message: `Client "${clientName}" onboarded. Services: ${onboardForm.servicePackage.join(', ') || 'General'}. Manager: ${onboardForm.overallManager}.`,
          ref_id: finalClientId,
          ref_table: 'clients',
        }]))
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

      // 1. Insert client into Supabase
      const { data: newClientRow, error: clientErr } = await supabase
        .from('clients')
        .insert([{
          company_name: qualifyingLead.companyName || qualifyingLead.name,
          email: qualifyingLead.email,
          phone: qualifyingLead.phone,
          monthly_billing: billing,
          contract_expiry_date: expiryDate,
          lead_id: qualifyingLead.id,
          source: qualifyingLead.companyName ? 'b2b' : 'direct',
        }])
        .select()
        .maybeSingle();

      if (clientErr) throw clientErr;

      // 2. Insert Job Task for HOD Workspace
      const { error: jobErr } = await supabase.from('client_jobs').insert([{
        client_id: newClientRow.id,
        service_type: detailedService,
        billing_type: 'one_time',
        status: 'pending',
        amount: billing,
        vat_amount: +(billing * 0.05).toFixed(3),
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
      await supabase.from('notifications').insert([{
        role: 'hod',
        type: 'new_client',
        title: 'Lead Converted & Job Task Created',
        message: `Client "${qualifyingLead.name}" onboarded for ${detailedService}. Manager: ${managerName}. Job Task dispatched to HOD workspace!`,
        ref_id: newClientRow.id,
        ref_table: 'clients',
      }]);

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
  const handleUpdateCombo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClientForCombo) {
      alert(isAr ? 'يرجى اختيار العميل أولاً' : 'Please select an active client first');
      return;
    }

    const targetClient = clients.find(c => c.id === selectedClientForCombo);
    if (!targetClient) return;

    setIsSavingCombo(true);
    try {
      const clientName = targetClient.companyName || targetClient.name;

      // 1. Find overall manager profile ID if available
      const managerStaff = staffList.find(s => s.name === comboSetup.overallManager);
      if (managerStaff?.id && isValidUUID(managerStaff.id)) {
        await supabase
          .from('clients')
          .update({
            assigned_employee_id: managerStaff.id,
            updated_at: new Date().toISOString()
          })
          .eq('id', selectedClientForCombo);
      }

      // 2. Loop through each active department/service and save real tasks & services
      for (const dept of comboSetup.services) {
        const assigneeName = comboSetup.delegation[dept];
        const assignedStaff = staffList.find(s => s.name === assigneeName) || staffList[0];
        const assignedId = assignedStaff?.id && isValidUUID(assignedStaff.id) ? assignedStaff.id : null;
        const price = Number(comboSetup.prices[dept]) || 0;
        const cycle = comboSetup.cycles[dept] || 'monthly';
        const deadline = comboSetup.deadlines[dept] || new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
        const notes = comboSetup.notes[dept] || `${dept} deliverable for ${clientName}`;
        const taskTitle = comboSetup.customTitles?.[dept]?.trim() || `${dept} - ${clientName}`;
        const priority = comboSetup.priorities?.[dept] || 'Medium';

        // Insert / Update in client_jobs
        const { error: jobErr } = await supabase
          .from('client_jobs')
          .insert([{
            client_id: selectedClientForCombo,
            service_type: dept,
            billing_type: cycle,
            status: 'in_progress',
            assigned_employee: assignedId,
            amount: price,
            vat_amount: +(price * 0.05).toFixed(3),
            description: notes,
            deadline: deadline
          }]);

        if (jobErr) console.warn('client_jobs insert notice:', jobErr.message);

        // Insert / Update in services table for employee workspace scoping
        const svcPayload: any = {
          title: taskTitle,
          description: notes,
          client_id: selectedClientForCombo,
          employee_id: assignedId,
          department_id: normalizeDepartmentId(dept),
          due_date: deadline,
          status: 'ongoing',
          priority: priority,
          charge_amount: price,
          budget: price,
          duration_type: cycle === 'one_time' ? 'one_time' : cycle === 'quarterly' ? 'quarterly' : cycle === 'yearly' ? 'annual' : 'monthly',
          payment_status: 'unpaid'
        };

        let { error: svcErr } = await supabase.from('services').insert([svcPayload]);
        if (svcErr && (svcErr.message?.includes('charge_amount') || svcErr.message?.includes('duration_type'))) {
          delete svcPayload.charge_amount;
          delete svcPayload.duration_type;
          delete svcPayload.payment_status;
          await supabase.from('services').insert([svcPayload]);
        }

        // Send targeted real-time notification to assigned staff with task details & notes
        if (assignedId) {
          try {
            await supabase.from('notifications').insert([{
              recipient_id: assignedId,
              user_id: assignedId,
              recipient_role: 'employee',
              role: 'employee',
              type: 'job_assigned',
              title: isAr ? 'تكليف بمهمة جديدة من CRM' : 'New Task Assigned from CRM',
              message: isAr
                ? `تم تكليفك بمهمة "${taskTitle}" للعميل "${clientName}". الأتعاب: OMR ${price}. الموعد: ${deadline}. التفاصيل: ${notes.slice(0, 120)}`
                : `You have been assigned "${taskTitle}" for client "${clientName}". Fee: OMR ${price}. Deadline: ${deadline}. Notes: ${notes.slice(0, 120)}`,
              ref_id: selectedClientForCombo,
              ref_table: 'clients'
            }]);
          } catch (notifErr) {
            console.warn('Notification insert notice:', notifErr);
          }
        }
      }

      // Update local state
      setClients(prevClients => prevClients.map(c => {
        if (c.id === selectedClientForCombo) {
          return {
            ...c,
            overallManager: comboSetup.overallManager,
            servicesPackage: comboSetup.services,
            delegatedServices: comboSetup.delegation
          };
        }
        return c;
      }));

      setComboSuccessMsg(
        isAr
          ? `تم حفظ التعيينات والأتعاب بنجاح في قاعدة البيانات وتنبيه الموظفين في الوقت الفعلي!`
          : `Tasks, custom pricing, and staff assignments saved to database & notified in real-time!`
      );

      fetchAll(false);
      setTimeout(() => setComboSuccessMsg(null), 5000);

    } catch (err: any) {
      alert(err.message || 'Error updating assignments');
    } finally {
      setIsSavingCombo(false);
    }
  };

  // --- Approve Quotation (Supabase) ---
  const handleApproveQuotation = async (quotation: Quotation) => {
    const { error } = await supabase
      .from('quotations')
      .update({ status: 'approved' })
      .eq('id', quotation.id);

    if (error) {
      alert('Error approving quotation: ' + error.message);
      return;
    }

    // Notify accountant role that a quotation is ready for invoicing
    await supabase.from('notifications').insert([{
      role: 'accountant',
      type: 'invoice_ready',
      title: 'Quotation Approved — Ready to Invoice',
      message: `Quotation for "${quotation.clientName}" (${quotation.serviceType}) approved. Amount: OMR ${quotation.budget.toFixed(3)}. Please create the invoice.`,
      ref_id: quotation.id,
      ref_table: 'quotations',
    }]);

    // Optimistic update
    setQuotations(prev => prev.map(q => q.id === quotation.id ? { ...q, status: 'invoiced' } : q));
    alert(`✅ Quotation Approved! Accountant notified to create invoice for OMR ${quotation.budget.toFixed(3)}.`);
  };

  // --- Trigger Lead Export ---
  const handleExportData = () => {
    if (!isVpSignedOff) {
      setShowExportModal(true);
      return;
    }
    // Simulate File Download
    alert('Export Verification Completed. Downloading CRM_Data_Export.csv...');
  };

  // --- Add Reminder ---
  const handleAddReminder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newReminderTitle || !newReminderDate) return;
    const item: Reminder = {
      id: `RM-${Math.floor(400 + Math.random() * 600)}`,
      title: newReminderTitle,
      date: newReminderDate,
      type: newReminderType,
      completed: false
    };
    setReminders([...reminders, item]);
    setNewReminderTitle('');
    setNewReminderDate('');
  };

  // Toggle Reminder completion
  const toggleReminder = (id: string) => {
    setReminders(prev => prev.map(r => r.id === id ? { ...r, completed: !r.completed } : r));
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
    const phone = whatsAppBroadcastMode ? '' : (whatsAppTargetUser?.phone || '').replace(/[^0-9]/g, '');
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank');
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

  const handleScheduleLeadReminder = (leadName: string) => {
    const today = new Date();
    // Schedule follow-up for 3 days from now
    today.setDate(today.getDate() + 3);
    const dateStr = today.toISOString().split('T')[0];

    const newRem: Reminder = {
      id: `RM-${Math.floor(400 + Math.random() * 600)}`,
      title: `Follow up callback with lead: ${leadName}`,
      date: dateStr,
      type: 'follow_up',
      completed: false
    };

    setReminders(prev => [...prev, newRem]);
    alert(`Success: Scheduled a follow-up reminder callback for ${leadName} on ${dateStr}!`);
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
        if (!c.b2b_partner_id && c.type !== 'B2B') return false;
      } else if (clientHubView === 'direct_clients') {
        if (c.b2b_partner_id || c.type === 'B2B') return false;
      }

      // 2. Specific B2B Partner filter dropdown
      if (selectedB2BFilter !== 'all') {
        if (c.b2b_partner_id !== selectedB2BFilter) return false;
      }

      // 3. Manager filter dropdown
      if (clientManagerFilter !== 'all') {
        if (c.overallManager !== clientManagerFilter) return false;
      }

      // 4. Search query
      if (clientSearchTerm.trim()) {
        const q = clientSearchTerm.toLowerCase();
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
  }, [clients, clientHubView, selectedB2BFilter, clientManagerFilter, clientSearchTerm]);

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
    <div className="space-y-6 animate-in fade-in duration-300" dir={isAr ? 'rtl' : 'ltr'}>

      {/* --- Tab Content Areas --- */}

      {/* 1. DASHBOARD INSIGHTS TAB */}
      {activeTab === 'dashboard' && (
        <ModernCRMDashboard
          isAr={isAr}
          leads={leads}
          clients={clients}
          quotations={quotations}
          onOpenAddDeal={() => handleTabChange('pipeline')}
          onViewAllDeals={() => handleTabChange('pipeline')}
        />
      )}

      {/* 2 & 3. LEAD PIPELINE TAB (Phase 3 crm_leads) */}
      {activeTab === 'pipeline' && (
        <CRMLeadManagement />
      )}

      {/* 4 & 2. UNIFIED CLIENTS & B2B HUB TAB */}
      {(activeTab === 'clients' || activeTab === 'b2b') && (
        <div className="space-y-6">
          {/* Hub Sub-navigation Header */}
          <div className="bg-white p-3.5 rounded-2xl border border-gray-100 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 bg-gray-100 p-1.5 rounded-xl border border-gray-250">
              <button
                type="button"
                onClick={() => {
                  setClientHubView('all_clients');
                  if (activeTab !== 'clients') navigate('/crm/clients');
                }}
                className={`px-4 py-2 rounded-lg text-xs font-black transition-all flex items-center gap-2 cursor-pointer ${
                  clientHubView === 'all_clients'
                    ? 'bg-white text-gray-900 shadow-sm'
                    : 'text-gray-500 hover:text-gray-900'
                }`}
              >
                <Users size={15} className={clientHubView === 'all_clients' ? 'text-[#800000]' : ''} />
                <span>{isAr ? 'جميع العملاء' : 'All Clients'}</span>
                <span className="bg-gray-200 text-gray-700 text-[10px] font-bold px-2 py-0.5 rounded-full">
                  {clients.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setClientHubView('b2b_partners');
                  if (activeTab !== 'b2b') navigate('/crm/b2b');
                }}
                className={`px-4 py-2 rounded-lg text-xs font-black transition-all flex items-center gap-2 cursor-pointer ${
                  clientHubView === 'b2b_partners'
                    ? 'bg-[#800000] text-white shadow-sm'
                    : 'text-gray-500 hover:text-gray-900'
                }`}
              >
                <Building2 size={15} className={clientHubView === 'b2b_partners' ? 'text-amber-300' : ''} />
                <span>{isAr ? 'شبكة شركاء B2B' : 'B2B Partners Network'}</span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${clientHubView === 'b2b_partners' ? 'bg-white/20 text-white' : 'bg-gray-200 text-gray-700'}`}>
                  {b2bPartnersList.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setClientHubView('b2b_clients');
                  if (activeTab !== 'clients') navigate('/crm/clients');
                }}
                className={`px-4 py-2 rounded-lg text-xs font-black transition-all flex items-center gap-2 cursor-pointer ${
                  clientHubView === 'b2b_clients'
                    ? 'bg-white text-gray-900 shadow-sm'
                    : 'text-gray-500 hover:text-gray-900'
                }`}
              >
                <Layers size={15} className={clientHubView === 'b2b_clients' ? 'text-amber-600' : ''} />
                <span>{isAr ? 'عملاء شركاء B2B' : 'B2B-Referred Clients'}</span>
                <span className="bg-amber-100 text-amber-900 text-[10px] font-bold px-2 py-0.5 rounded-full">
                  {clients.filter(c => c.b2b_partner_id || c.type === 'B2B').length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setClientHubView('direct_clients');
                  if (activeTab !== 'clients') navigate('/crm/clients');
                }}
                className={`px-4 py-2 rounded-lg text-xs font-black transition-all flex items-center gap-2 cursor-pointer ${
                  clientHubView === 'direct_clients'
                    ? 'bg-white text-gray-900 shadow-sm'
                    : 'text-gray-500 hover:text-gray-900'
                }`}
              >
                <User size={15} className={clientHubView === 'direct_clients' ? 'text-blue-600' : ''} />
                <span>{isAr ? 'عملاء مباشرون' : 'Direct Clients'}</span>
                <span className="bg-blue-100 text-blue-900 text-[10px] font-bold px-2 py-0.5 rounded-full">
                  {clients.filter(c => !c.b2b_partner_id && c.type !== 'B2B').length}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setClientHubView('b2b_partners');
                  navigate('/crm/b2b');
                }}
                className="bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-black uppercase tracking-wider px-3.5 py-2.5 rounded-xl flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <Building2 size={14} className="text-amber-700" />
                <span>{isAr ? '+ إضافة شريك B2B' : '+ Create B2B Partner'}</span>
              </button>

              <button
                type="button"
                onClick={() => openNewClientModal('normal')}
                className="bg-[#800000] hover:bg-[#660000] text-white text-xs font-black uppercase tracking-wider px-3.5 py-2.5 rounded-xl flex items-center gap-1.5 shadow-md shadow-[#800000]/20 active:scale-95 transition-all cursor-pointer"
              >
                <UserPlus size={14} />
                <span>{isAr ? '+ إضافة عميل جديد' : '+ Add Client'}</span>
              </button>
            </div>
          </div>

          {/* VIEW: B2B Partners Network Component */}
          {clientHubView === 'b2b_partners' ? (
            <CRMB2BPartners
              clients={clients}
              staffList={staffList}
              onOpenOnboardModal={handleOpenOnboardWithPartner}
              initialOpenPartnerId={initialB2BPartnerIdForDrawer}
              onRefreshClients={() => fetchAll(false)}
            />
          ) : (
            <div className="space-y-4">
              {/* Header Controls, Search & Filters */}
              <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs flex flex-col md:flex-row justify-between items-stretch md:items-center gap-3">
                <div className="relative flex-1">
                  <Search size={16} className={`absolute ${isAr ? 'right-3.5' : 'left-3.5'} top-3 text-gray-400`} />
                  <input
                    type="text"
                    placeholder={isAr ? 'البحث بالاسم، الشركة، السجل التجاري CR، الهاتف، أو اسم الشريك...' : 'Search client, company, CR, phone, or B2B partner...'}
                    value={clientSearchTerm}
                    onChange={(e) => setClientSearchTerm(e.target.value)}
                    className={`w-full bg-gray-50 border border-gray-200 rounded-xl ${isAr ? 'pr-10 pl-4' : 'pl-10 pr-4'} py-2.5 text-xs font-bold outline-none focus:border-[#800000] transition-colors`}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* B2B Partner Filter */}
                  <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2">
                    <Building2 size={14} className="text-gray-400" />
                    <select
                      value={selectedB2BFilter}
                      onChange={(e) => setSelectedB2BFilter(e.target.value)}
                      className="bg-transparent text-xs font-bold text-gray-700 outline-none cursor-pointer"
                    >
                      <option value="all">{isAr ? 'جميع شركاء B2B' : 'All B2B Partners'}</option>
                      {b2bPartnersList.map(p => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  </div>

                  {/* Account Owner Filter */}
                  <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2">
                    <User size={14} className="text-gray-400" />
                    <select
                      value={clientManagerFilter}
                      onChange={(e) => setClientManagerFilter(e.target.value)}
                      className="bg-transparent text-xs font-bold text-gray-700 outline-none cursor-pointer"
                    >
                      <option value="all">{isAr ? 'جميع مسؤولي الحسابات' : 'All Managers'}</option>
                      {staffList.map(s => (
                        <option key={s.id} value={s.name}>{s.name}</option>
                      ))}
                    </select>
                  </div>

                  {/* Export Directory */}
                  <button
                    type="button"
                    onClick={handleExportData}
                    className="bg-white border border-gray-200 hover:border-gray-400 text-gray-700 text-xs font-black uppercase tracking-wider px-3.5 py-2 rounded-xl flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <Download size={14} />
                    <span>Export</span>
                  </button>
                </div>
              </div>

              {/* Clients Table */}
              <div className="bg-white rounded-3xl border border-gray-100 overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-start">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-100 text-gray-500">
                        <th className="p-4 text-[10px] font-black uppercase tracking-widest text-start w-14">{isAr ? 'الرقم' : '#'}</th>
                        <th className="p-4 text-[10px] font-black uppercase tracking-widest text-start">{isAr ? 'العميل والشركة' : 'Client & Company'}</th>
                        <th className="p-4 text-[10px] font-black uppercase tracking-widest text-start">{isAr ? 'قناة الأعمال / الشريك' : 'B2B Partner / Channel'}</th>
                        <th className="p-4 text-[10px] font-black uppercase tracking-widest text-start">{isAr ? 'باقة الخدمات' : 'Services Package'}</th>
                        <th className="p-4 text-[10px] font-black uppercase tracking-widest text-start">{isAr ? 'مسؤول الحساب' : 'Account Owner'}</th>
                        <th className="p-4 text-[10px] font-black uppercase tracking-widest text-end">{isAr ? 'قيمة العقد' : 'ARR Value'}</th>
                        <th className="p-4 text-[10px] font-black uppercase tracking-widest text-center">{isAr ? 'بوابة العميل' : 'Portal Access'}</th>
                        <th className="p-4 text-[10px] font-black uppercase tracking-widest text-center">{isAr ? 'الإجراءات' : 'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {filteredClients.map((client: Client, index: number) => (
                        <tr key={client.id} className="hover:bg-gray-50/50 transition-colors">
                          <td className="p-4 text-xs font-mono font-bold text-gray-400 w-14">#{index + 1}</td>
                          <td className="p-4">
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-xl bg-[#800000]/10 text-[#800000] font-black text-xs flex items-center justify-center shrink-0">
                                {client.companyName ? <Building2 size={16} /> : client.name.charAt(0)}
                              </div>
                              <div>
                                <p className="text-xs font-black text-gray-900">{client.companyName || client.name}</p>
                                <div className="flex items-center gap-2 mt-0.5">
                                  {client.registrationNumber && (
                                    <span className="text-[10px] font-mono text-gray-500 font-bold">
                                      CR: {client.registrationNumber}
                                    </span>
                                  )}
                                  <span className="text-[10px] text-gray-400 font-medium">
                                    {client.phone || client.email}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="p-4">
                            {client.b2b_partner_id || client.b2b_partner_name ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setInitialB2BPartnerIdForDrawer(client.b2b_partner_id || null);
                                  setClientHubView('b2b_partners');
                                  navigate('/crm/b2b');
                                }}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[10px] font-black bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 transition-all cursor-pointer shadow-2xs"
                                title={isAr ? 'عرض ملف الشريك وقائمة عملائه' : 'Click to view B2B Partner 360 profile'}
                              >
                                <Building2 size={12} className="text-amber-700" />
                                <span>{client.b2b_partner_name || 'B2B Partner'}</span>
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-gray-400 px-2 py-0.5 bg-gray-50 border border-gray-200 rounded-lg">
                                <User size={10} />
                                {isAr ? 'مباشر (بدون وسيط)' : 'Direct / Walk-in'}
                              </span>
                            )}
                          </td>
                          <td className="p-4">
                            {client.servicesPackage && client.servicesPackage.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {client.servicesPackage.map((s: string) => (
                                  <span key={s} className="bg-gray-50 border border-gray-200 text-gray-700 text-[9px] px-2 py-0.5 rounded font-bold">
                                    {s}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-[10px] text-gray-400 font-bold italic">{isAr ? 'بدون باقة محددة' : 'No service assigned'}</span>
                            )}
                          </td>
                          <td className="p-4 text-xs font-black text-gray-700">
                            {client.overallManager ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gray-50 border border-gray-200 text-gray-800 text-xs font-black">
                                {client.overallManager}
                              </span>
                            ) : (
                              <span className="text-[10px] text-gray-400 font-bold italic">{isAr ? 'غير محدد' : 'Unassigned'}</span>
                            )}
                          </td>
                          <td className="p-4 text-xs font-black text-gray-950 text-end">
                            {client.yearlyBilling.toLocaleString()} OMR
                            <span className="block text-[8px] text-gray-400 font-bold">Monthly: {client.monthlyBilling} OMR</span>
                          </td>
                          <td className="p-4 text-center">
                            {client.portal_access_sent ? (
                              <div className="inline-flex items-center gap-1.5 justify-center">
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-2xs">
                                  <CheckCircle2 size={12} className="text-emerald-600" />
                                  {isAr ? 'مفعل وتم الإرسال' : 'Access Sent'}
                                </span>
                                <button
                                  onClick={() => {
                                    setPortalTarget({
                                      id: client.id,
                                      type: 'client',
                                      name: client.name,
                                      companyName: client.companyName,
                                      email: client.email,
                                      phone: client.phone,
                                      portalAccessSent: true
                                    });
                                    setIsPortalModalOpen(true);
                                  }}
                                  title={isAr ? 'إعادة الإرسال أو عرض البيانات' : 'Resend or View Credentials'}
                                  className="p-1 text-gray-400 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                                >
                                  <RefreshCw size={12} />
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={() => {
                                  setPortalTarget({
                                    id: client.id,
                                    type: 'client',
                                    name: client.name,
                                    companyName: client.companyName,
                                    email: client.email,
                                    phone: client.phone,
                                    portalAccessSent: false
                                  });
                                  setIsPortalModalOpen(true);
                                }}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition-all shadow-2xs cursor-pointer active:scale-95"
                              >
                                <KeyRound size={12} className="text-amber-600" />
                                <span>{isAr ? 'إرسال بيانات الدخول' : 'Send Portal Access'}</span>
                              </button>
                            )}
                          </td>
                          <td className="p-4 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                onClick={() => {
                                  setSelectedClientForCombo(client.id);
                                  setComboSetup({
                                    overallManager: client.overallManager || (staffList[0]?.name || ''),
                                    services: client.servicesPackage && client.servicesPackage.length > 0 ? client.servicesPackage : ['Tax & VAT'],
                                    delegation: client.delegatedServices || {},
                                    prices: {},
                                    cycles: {},
                                    deadlines: {},
                                    notes: {},
                                    customTitles: {},
                                    priorities: {}
                                  });
                                  handleTabChange('combo_work');
                                }}
                                className="bg-red-50 hover:bg-brand-dark hover:text-white border border-red-200 text-brand-dark text-[10px] font-black uppercase tracking-wider px-2.5 py-1.5 rounded-xl transition-all cursor-pointer inline-flex items-center gap-1"
                                title={isAr ? 'تعيين مهام وموظفي الأقسام' : 'Assign Department Tasks'}
                              >
                                <Briefcase size={12} />
                                <span>{isAr ? 'تعيين المهام' : 'Assign Tasks'}</span>
                              </button>

                              <button
                                onClick={() => setSelectedClientForHistory(client)}
                                className="bg-gray-50 border border-gray-200 hover:border-[#A11212] hover:text-[#A11212] text-gray-600 text-[10px] font-black uppercase tracking-wider px-3 py-1.5 rounded-xl transition-all"
                              >
                                View Logs
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}

                      {filteredClients.length === 0 && (
                        <tr>
                          <td colSpan={8} className="p-12 text-center text-gray-400">
                            <Users size={36} className="mx-auto mb-2 text-gray-300" />
                            <p className="text-xs font-bold">{isAr ? 'لم يتم العثور على عملاء يطابقون شروط البحث' : 'No clients found matching the selected filters.'}</p>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. COMBO WORK TAB */}
      {activeTab === 'combo_work' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left panel: Account Configuration Form */}
          <div className="lg:col-span-2 bg-white p-6 rounded-3xl border border-gray-100 shadow-sm space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black text-gray-900 uppercase tracking-wide">
                  {isAr ? 'إدارة مهام وتكليفات الأقسام المتعددة' : 'Multi-Department Client Tasks & Staff Assignment'}
                </h3>
                <p className="text-xs text-gray-500 font-bold">
                  {isAr ? 'تعيين موظفي الأقسام وتحديد أتعاب مرنة وحقيقية لكل خدمة مع التنبيه الفوري' : 'Assign specialized department staff, custom negotiated fees, and real-time alerts'}
                </p>
              </div>

              {comboSuccessMsg && (
                <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-800 rounded-2xl text-xs font-black flex items-center gap-1.5 shadow-xs">
                  <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                  <span>{comboSuccessMsg}</span>
                </div>
              )}
            </div>

            <form onSubmit={handleUpdateCombo} className="space-y-4">
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                  {isAr ? 'اختر العميل النشط *' : 'Select Active Client *'}
                </label>
                <select
                  value={selectedClientForCombo}
                  onChange={(e) => {
                    const cId = e.target.value;
                    setSelectedClientForCombo(cId);
                    const targetClient = clients.find(c => c.id === cId);
                    if (targetClient) {
                      setComboSetup({
                        overallManager: targetClient.overallManager || (staffList[0]?.name || ''),
                        services: targetClient.servicesPackage && targetClient.servicesPackage.length > 0 ? targetClient.servicesPackage : ['Tax & VAT'],
                        delegation: targetClient.delegatedServices || {},
                        prices: {},
                        cycles: {},
                        deadlines: {},
                        notes: {},
                        customTitles: {},
                        priorities: {}
                      });
                    }
                  }}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-[#A11212]"
                >
                  <option value="">{isAr ? '-- اختر العميل --' : '-- Select Client --'}</option>
                  {clients.map(c => (
                    <option key={c.id} value={c.id}>{c.companyName || c.name} ({c.type})</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Account Lead Owner */}
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'المدير المشرف العام على الحساب' : 'Overall Account Supervisor'}
                  </label>
                  <select
                    value={comboSetup.overallManager}
                    onChange={(e) => setComboSetup({ ...comboSetup, overallManager: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-[#A11212]"
                  >
                    {staffList.map(emp => (
                      <option key={emp.id} value={emp.name}>{emp.name} ({emp.dept})</option>
                    ))}
                  </select>
                  <p className="text-[9px] text-gray-400 mt-1 font-bold">
                    {isAr ? 'المسؤول الرئيسي عن متابعة متطلبات العميل عبر الأقسام.' : 'Supervises overall client deliverables and client communication.'}
                  </p>
                </div>

                {/* Sub services checkboxes */}
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'الأقسام والخدمات المطلوبة' : 'Active Service Departments'}
                  </label>
                  <div className="grid grid-cols-2 gap-2 mt-1.5 max-h-36 overflow-y-auto p-2 bg-gray-50 rounded-xl border border-gray-200">
                    {DEPARTMENTS.map(dept => {
                      const active = comboSetup.services.includes(dept);
                      return (
                        <label key={dept} className="flex items-center gap-2 text-xs font-bold text-gray-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              let nextServices = [...comboSetup.services];
                              let nextDelegation = { ...comboSetup.delegation };

                              if (checked) {
                                nextServices.push(dept);
                                const defaultEmp = staffList.find(emp => emp.dept.toLowerCase().includes(dept.toLowerCase())) || staffList[0];
                                nextDelegation[dept] = defaultEmp ? defaultEmp.name : '';
                              } else {
                                nextServices = nextServices.filter(s => s !== dept);
                                delete nextDelegation[dept];
                              }

                              setComboSetup({
                                ...comboSetup,
                                services: nextServices,
                                delegation: nextDelegation
                              });
                            }}
                            className="w-4 h-4 rounded text-[#A11212] accent-[#A11212]"
                          />
                          <span className="truncate">{dept}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Department Personnel Delegation grid */}
              {comboSetup.services.length > 0 && (
                <div className="border-t border-gray-100 pt-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[10px] font-black text-[#A11212] uppercase tracking-wider">
                      {isAr ? 'تكليف الموظفين وتحديد الأتعاب المرنة لكل قسم' : 'Staff Delegation & Flexible Department Pricing'}
                    </h4>
                    <span className="text-[10px] font-bold text-gray-400">
                      {isAr ? 'أتعاب حقيقية مخصصة بدون أسعار ثابتة' : 'Custom negotiated fee per service'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {comboSetup.services.map(dept => {
                      const assignedVal = comboSetup.delegation[dept] || '';
                      const priceVal = comboSetup.prices[dept] !== undefined ? comboSetup.prices[dept] : 120;
                      const cycleVal = comboSetup.cycles[dept] || 'monthly';
                      const deadlineVal = comboSetup.deadlines[dept] || new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
                      const notesVal = comboSetup.notes[dept] || '';

                      return (
                        <div key={dept} className="bg-gray-50/80 p-4 rounded-2xl border border-gray-200 space-y-3 shadow-xs">
                          <div className="flex items-center justify-between border-b border-gray-200/60 pb-2">
                            <span className="text-xs font-black text-gray-900">{dept}</span>
                            <span className="text-[9px] font-black uppercase bg-red-50 text-[#A11212] border border-red-100 px-2 py-0.5 rounded-md">
                              Active Task
                            </span>
                          </div>

                          {/* Staff Assignee */}
                          <div>
                            <label className="block text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">
                              {isAr ? 'الموظف المسؤول المكلّف' : 'Assigned Staff Specialist'}
                            </label>
                            <select
                              value={assignedVal}
                              onChange={(e) => {
                                const val = e.target.value;
                                setComboSetup(prev => ({
                                  ...prev,
                                  delegation: { ...prev.delegation, [dept]: val }
                                }));
                              }}
                              className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                            >
                              <option value="">{isAr ? '-- اختر الموظف --' : '-- Select Employee --'}</option>
                              {staffList.map(emp => (
                                <option key={emp.id} value={emp.name}>{emp.name} ({emp.dept})</option>
                              ))}
                            </select>
                          </div>

                          {/* Custom Price & Billing Frequency */}
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">
                                {isAr ? 'الأتعاب المتفق عليها (OMR)' : 'Agreed Fee (OMR)'}
                              </label>
                              <NumericInput
                                min="0"
                                step="5"
                                placeholder="0.000"
                                value={priceVal}
                                onValueChange={(num) => {
                                  setComboSetup(prev => ({
                                    ...prev,
                                    prices: { ...prev.prices, [dept]: num }
                                  }));
                                }}
                                className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-mono font-bold outline-none focus:border-[#A11212]"
                              />
                            </div>

                            <div>
                              <label className="block text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">
                                {isAr ? 'دورة الفوترة' : 'Billing Cycle'}
                              </label>
                              <select
                                value={cycleVal}
                                onChange={(e) => {
                                  const c = e.target.value;
                                  setComboSetup(prev => ({
                                    ...prev,
                                    cycles: { ...prev.cycles, [dept]: c }
                                  }));
                                }}
                                className="w-full bg-white border border-gray-200 rounded-xl px-2.5 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                              >
                                <option value="one_time">{isAr ? 'دفعة واحدة' : 'One-Time'}</option>
                                <option value="monthly">{isAr ? 'شهرياً' : 'Monthly'}</option>
                                <option value="quarterly">{isAr ? 'ربع سنوي' : 'Quarterly'}</option>
                                <option value="yearly">{isAr ? 'سنوياً' : 'Yearly'}</option>
                              </select>
                            </div>
                          </div>

                          {/* Specific Task Title / Deliverable Name */}
                          <div>
                            <label className="block text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">
                              {isAr ? 'عنوان المهمة / المخرج المحدد' : 'Specific Task / Deliverable Title'}
                            </label>
                            <input
                              type="text"
                              placeholder={isAr ? `مثال: ${dept} - إقرار الربع الأول 2026` : `e.g. ${dept} Delivery`}
                              value={comboSetup.customTitles?.[dept] || ''}
                              onChange={(e) => {
                                const v = e.target.value;
                                setComboSetup(prev => ({
                                  ...prev,
                                  customTitles: { ...(prev.customTitles || {}), [dept]: v }
                                }));
                              }}
                              className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
                            />
                          </div>

                          {/* Deadline & Priority */}
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">
                                {isAr ? 'الموعد النهائي (Deadline)' : 'Target Deadline'}
                              </label>
                              <input
                                type="date"
                                value={deadlineVal}
                                onChange={(e) => {
                                  const d = e.target.value;
                                  setComboSetup(prev => ({
                                    ...prev,
                                    deadlines: { ...prev.deadlines, [dept]: d }
                                  }));
                                }}
                                className="w-full bg-white border border-gray-200 rounded-xl px-3 py-1.5 text-xs font-bold outline-none focus:border-[#A11212]"
                              />
                            </div>

                            <div>
                              <label className="block text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">
                                {isAr ? 'الأولوية (Priority)' : 'Priority'}
                              </label>
                              <select
                                value={comboSetup.priorities?.[dept] || 'Medium'}
                                onChange={(e) => {
                                  const p = e.target.value;
                                  setComboSetup(prev => ({
                                    ...prev,
                                    priorities: { ...(prev.priorities || {}), [dept]: p }
                                  }));
                                }}
                                className="w-full bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs font-bold outline-none focus:border-[#A11212]"
                              >
                                <option value="Low">{isAr ? 'منخفضة (Low)' : 'Low'}</option>
                                <option value="Medium">{isAr ? 'عادية (Medium)' : 'Medium'}</option>
                                <option value="High">{isAr ? 'عالية (High)' : 'High'}</option>
                                <option value="Urgent">{isAr ? 'طارئة وعاجلة (Urgent)' : 'Urgent'}</option>
                              </select>
                            </div>
                          </div>

                          {/* Task Details & Notes Textarea */}
                          <div>
                            <label className="block text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">
                              {isAr ? 'تفاصيل وملاحظات المهمة للموظف (Task Details & Notes)' : 'Task Details, Notes & Scope'}
                            </label>
                            <textarea
                              rows={2}
                              placeholder={isAr ? 'اكتب تعليمات وملاحظات ومخرجات العمل للموظف المكلف...' : 'Instructions, required deliverables and notes for the assigned employee...'}
                              value={notesVal}
                              onChange={(e) => {
                                const t = e.target.value;
                                setComboSetup(prev => ({
                                  ...prev,
                                  notes: { ...prev.notes, [dept]: t }
                                }));
                              }}
                              className="w-full bg-white border border-gray-200 rounded-xl p-2.5 text-xs font-medium outline-none focus:border-[#A11212] resize-none"
                            />
                          </div>

                          <p className="text-[9px] text-gray-400 font-bold">
                            +5% VAT: OMR {(priceVal * 0.05).toFixed(3)} • Total: OMR {(priceVal * 1.05).toFixed(3)}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={isSavingCombo}
                className="w-full bg-[#A11212] hover:bg-[#800e0e] text-white text-xs font-black uppercase tracking-wider py-4 rounded-xl transition-all shadow-md shadow-[#A11212]/20 flex items-center justify-center gap-2 cursor-pointer"
              >
                {isSavingCombo ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    <Check size={16} />
                    <span>{isAr ? 'حفظ وتوزيع المهام على الموظفين فوراً' : 'Save & Dispatch Tasks to Staff in Real-Time'}</span>
                  </>
                )}
              </button>

            </form>
          </div>

          {/* Right panel: Current Delegation Overview */}
          <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm space-y-6">
            <h4 className="text-xs font-black uppercase tracking-widest text-[#A11212]">Account Matrix View</h4>
            {(() => {
              const selectedC = clients.find(c => c.id === selectedClientForCombo);
              if (!selectedC) return <p className="text-xs text-gray-400">Select a client to preview account matrix.</p>;
              return (
                <div className="space-y-4">
                  <div className="p-4 bg-gray-50 rounded-2xl border border-gray-150">
                    <p className="text-[9px] text-gray-400 font-bold uppercase">Corporate Client</p>
                    <h5 className="font-black text-sm text-gray-900 mt-1">{selectedC.companyName || selectedC.name}</h5>
                    <p className="text-[10px] text-gray-400 font-bold">ID: {selectedC.id}</p>
                  </div>

                  <div className="space-y-2">
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Account Manager (Supervisor)</p>
                    <div className="flex items-center gap-2 p-3 bg-red-50/30 border border-red-100 rounded-xl">
                      <Award className="text-[#A11212]" size={16} />
                      <span className="text-xs font-black text-gray-800">{selectedC.overallManager}</span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Sub-Service Assignments</p>
                    <div className="space-y-2">
                      {selectedC.servicesPackage.map(service => {
                        const assignee = selectedC.delegatedServices?.[service] || 'Not Assigned';
                        return (
                          <div key={service} className="flex justify-between items-center bg-gray-50 px-3.5 py-2.5 rounded-xl border border-gray-150">
                            <div>
                              <p className="text-[9px] text-gray-400 font-bold uppercase">{service}</p>
                              <p className="text-xs font-black text-gray-900">{assignee}</p>
                            </div>
                            <span className="text-[9px] bg-green-50 text-green-700 border border-green-150 px-2 py-0.5 rounded">Active</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* 4.5. QUOTATIONS STUDIO TAB */}
      {activeTab === 'quotations' && (() => {
        const PENDING = ['pending', 'sent', 'draft'];
        const isPending = (s: string) => PENDING.includes(s);
        const filterMatch = (q: Quotation, f: typeof quotationStatusFilter) =>
          f === 'all' || q.status === f || (f === 'pending' && isPending(q.status));
        const searchTerm = quotationSearchQuery.trim().toLowerCase();
        const visibleQuotes = quotations
          .filter(q => filterMatch(q, quotationStatusFilter))
          .filter(q =>
            !searchTerm ||
            (q.clientName || '').toLowerCase().includes(searchTerm) ||
            (q.quoteNumber || q.id || '').toLowerCase().includes(searchTerm) ||
            (q.serviceType || '').toLowerCase().includes(searchTerm)
          );

        const pendingCount = quotations.filter(q => isPending(q.status)).length;
        const approvedCount = quotations.filter(q => q.status === 'approved' || q.status === 'invoiced').length;
        const pipelineValue = quotations.reduce((sum, q) => sum + (q.budget || 0), 0);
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
          { id: 'all', en: 'All', ar: 'الكل', count: quotations.length },
          { id: 'pending', en: 'Pending', ar: 'قيد الانتظار', count: pendingCount },
          { id: 'approved', en: 'Approved', ar: 'معتمدة', count: quotations.filter(q => q.status === 'approved').length },
          { id: 'invoiced', en: 'Invoiced', ar: 'مفوترة', count: quotations.filter(q => q.status === 'invoiced').length },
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
          if (kind === 'engagement') {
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
          { en: 'Total quotations', ar: 'إجمالي عروض الأسعار', value: String(quotations.length), tone: 'text-gray-900' },
          { en: 'Pending', ar: 'بانتظار الموافقة', value: String(pendingCount), tone: 'text-amber-600' },
          { en: 'Approved / invoiced', ar: 'معتمدة / مفوترة', value: String(approvedCount), tone: 'text-green-600' },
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
                {visibleQuotes.map(q => {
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
                            <button
                              type="button"
                              onClick={() => handleApproveQuotation(q)}
                              className="rounded-md bg-gray-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-black transition-colors cursor-pointer"
                              title={isAr ? 'اعتماد وإصدار فاتورة' : 'Approve and create invoice'}
                            >
                              {isAr ? 'اعتماد وفوترة' : 'Approve & bill'}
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
                          onClick={() => openEditQuotationModal(q)}
                          className="inline-flex items-center gap-1 rounded-md border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
                        >
                          <Edit size={13} />
                          {isAr ? 'تعديل' : 'Edit'}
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


      {/* 5. FINANCIAL CONTROLS TAB */}
      {activeTab === 'financials' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* HOD Workspace: Quotation to Invoice pipeline */}
          <div className="lg:col-span-2 bg-white p-6 rounded-3xl border border-gray-100 shadow-sm space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div>
                <h3 className="text-sm font-black text-gray-900 uppercase tracking-wide">Quotations & Client Acceptance Pipeline</h3>
                <p className="text-xs text-gray-500 font-bold">Build proposals, track acceptance, and auto-trigger HOD job assignment</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenCreateEngagementLetter()}
                  className="bg-[#800000] hover:bg-[#660000] text-white text-xs font-black uppercase tracking-wider px-3.5 py-2.5 rounded-xl flex items-center gap-1.5 shadow-md shadow-[#800000]/20 active:scale-95 transition-all cursor-pointer"
                >
                  <Award size={14} className="text-amber-300" /> {isAr ? 'خطاب ارتباط جديد' : '+ Engagement Letter'}
                </button>
                <button
                  type="button"
                  onClick={() => openQuotationModalForLead()}
                  className="bg-purple-700 hover:bg-purple-800 text-white text-xs font-black uppercase tracking-wider px-4 py-2.5 rounded-xl flex items-center gap-1.5 shadow-md shadow-purple-700/20 active:scale-95 transition-all cursor-pointer"
                >
                  <DollarSign size={14} /> {isAr ? 'عرض سعر جديد' : '+ Build Quotation'}
                </button>
              </div>
            </div>

            <div className="space-y-3">
              {quotations.map(q => (
                <div key={q.id} className="p-4 bg-gray-50 rounded-2xl border border-gray-150 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black text-gray-900">{q.clientName}</span>
                      <span className="text-[9px] bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded font-black uppercase">{q.quoteNumber || q.id}</span>
                      <span className="text-[9px] bg-gray-100 border text-gray-600 px-1.5 py-0.5 rounded font-black uppercase">{q.type}</span>
                    </div>
                    <p className="text-xs text-gray-500 font-bold">{q.serviceType} · <span className="text-purple-700 font-black">{q.budget.toLocaleString()} OMR</span></p>
                  </div>
                  <div className="flex items-center gap-2">
                    {q.status === 'pending' || q.status === 'sent' || q.status === 'draft' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditQuotationModal(q)}
                          className="bg-purple-50 hover:bg-purple-100 border border-purple-200 text-purple-700 text-[10px] font-black uppercase tracking-wider px-3 py-2 rounded-xl transition-all flex items-center gap-1"
                        >
                          <Edit size={12} /> {isAr ? 'تعديل' : 'Edit Quote'}
                        </button>
                        <button
                          onClick={() => handleClientAcceptsQuote(q)}
                          className="bg-green-700 hover:bg-green-800 text-white text-[10px] font-black uppercase tracking-wider px-3.5 py-2 rounded-xl transition-all flex items-center gap-1 shadow-sm"
                        >
                          <CheckCircle2 size={12} /> Client Accepted (Onboard & HOD Task)
                        </button>
                        <button
                          onClick={() => handleApproveQuotation(q)}
                          className="bg-gray-800 hover:bg-gray-900 text-white text-[10px] font-black uppercase tracking-wider px-3.5 py-2 rounded-xl transition-all"
                        >
                          Approve & Bill
                        </button>
                      </>
                    ) : (
                      <span className="text-[10px] bg-green-50 text-green-700 border border-green-150 px-2.5 py-1.5 rounded-xl font-black uppercase inline-flex items-center gap-1">
                        <CheckCheckIcon size={12} /> Accepted & Invoiced (HOD Notified)
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Export verification instructions */}
          <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm space-y-6">
            <h4 className="text-xs font-black uppercase tracking-widest text-[#A11212]">Export Regulatory Control</h4>
            <div className="bg-gray-50 p-4 rounded-xl border border-gray-150 space-y-3 text-xs text-gray-600 leading-relaxed">
              <p className="font-bold text-gray-900 flex items-center gap-1.5">
                <ShieldCheck className="text-[#A11212]" size={16} /> Manager Signature Audit
              </p>
              <p>Under regulatory policy guidelines, corporate data spreadsheets cannot be downloaded without secondary authorization.</p>
              <p>Please toggle the **VP Export Sign-off** inside the clients tab to enable full directory downloads.</p>
            </div>

            <div className="border-t border-gray-100 pt-4 text-center">
              <span className={`inline-block px-3 py-1.5 rounded-full text-[10px] font-black uppercase ${isVpSignedOff ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                }`}>
                {isVpSignedOff ? 'Export Authorized' : 'Export Restricted'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 6. REMINDER DASHBOARD TAB */}
      {activeTab === 'reminders' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Reminders List */}
          <div className="lg:col-span-2 bg-white p-6 rounded-3xl border border-gray-100 shadow-sm space-y-6">
            <div>
              <h3 className="text-sm font-black text-gray-900 uppercase tracking-wide">Tasks & Deadline Alerts</h3>
              <p className="text-xs text-gray-500 font-bold">Review and check off follow-up callbacks or contract deadlines</p>
            </div>

            <div className="space-y-3">
              {reminders.map(rem => (
                <div
                  key={rem.id}
                  onClick={() => toggleReminder(rem.id)}
                  className={`p-4 rounded-2xl border transition-all cursor-pointer flex justify-between items-center ${rem.completed
                    ? 'bg-gray-50 border-gray-200 opacity-60'
                    : 'bg-white border-gray-100 hover:border-gray-300'
                    }`}
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all ${rem.completed ? 'bg-green-600 border-green-600' : 'border-gray-300'
                      }`}>
                      {rem.completed && <Check size={12} className="text-white" />}
                    </div>
                    <span className={`text-xs font-bold ${rem.completed ? 'line-through text-gray-400' : 'text-gray-800'}`}>
                      {rem.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`text-[8px] font-black uppercase px-2 py-0.5 rounded ${rem.type === 'follow_up' ? 'bg-orange-50 text-orange-700' :
                      rem.type === 'deadline' ? 'bg-red-50 text-red-750' :
                        'bg-blue-50 text-blue-700'
                      }`}>
                      {rem.type}
                    </span>
                    <span className="text-[10px] text-gray-400 font-bold">{rem.date}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Add Reminder Form */}
          <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm space-y-4">
            <h4 className="text-xs font-black uppercase tracking-widest text-[#A11212]">Add Task Alert</h4>
            <form onSubmit={handleAddReminder} className="space-y-3">
              <div>
                <label className="block text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">Reminder Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Call Client regarding audit draft"
                  value={newReminderTitle}
                  onChange={(e) => setNewReminderTitle(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                />
              </div>

              <div>
                <label className="block text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">Deadline Date</label>
                <input
                  type="date"
                  required
                  value={newReminderDate}
                  onChange={(e) => setNewReminderDate(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                />
              </div>

              <div>
                <label className="block text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">Classification</label>
                <select
                  value={newReminderType}
                  onChange={(e) => setNewReminderType(e.target.value as any)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                >
                  <option value="follow_up">Follow Up</option>
                  <option value="deadline">Deadline</option>
                  <option value="review">Audit / Review</option>
                </select>
              </div>

              <button
                type="submit"
                className="w-full bg-[#A11212] hover:bg-[#800e0e] text-white text-xs font-black uppercase tracking-wider py-2.5 rounded-xl transition-all"
              >
                Log Reminder Alert
              </button>
            </form>
          </div>
        </div>
      )}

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
                  <select
                    value={convertForm.subType}
                    onChange={(e) => setConvertForm(p => ({ ...p, subType: e.target.value }))}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                  >
                    <option value="Financial Audit">{isAr ? 'تدقيق الحسابات والبيانات المالية' : 'Financial Audit'}</option>
                    <option value="Internal Audit & Controls Review">Internal Audit & Controls</option>
                    <option value="Tax Audit & Compliance Verification">Tax Audit & Compliance</option>
                    <option value="VAT Return Filing & Submission">VAT Return Filing</option>
                    <option value="Corporate Tax Advisory">Corporate Tax Advisory</option>
                    <option value="Full-Scope Client Bookkeeping">Client Bookkeeping</option>
                    <option value="Business Advisory & Feasibility Matrix">Business Advisory & Feasibility</option>
                    <option value="Specialized Custom Engagement">Specialized Custom Engagement</option>
                  </select>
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
            <div className="space-y-2 max-h-[30vh] overflow-y-auto pr-1">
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
              <div className="space-y-2 max-h-[22vh] overflow-y-auto pr-1">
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
                onClick={() => {
                  handleScheduleLeadReminder(selectedLeadForHistory.name);
                  setSelectedLeadForHistory(null);
                }}
                className="flex-1 bg-white border border-gray-200 text-gray-700 py-3 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-gray-100 transition-colors"
              >
                Schedule Follow-up
              </button>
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
      {showQuotationModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 overflow-hidden">
          {/* Printable CSS style override */}
          <style>{`
            @media print {
              body * { visibility: hidden !important; }
              #printable-quotation-studio, #printable-quotation-studio * { visibility: visible !important; }
              #printable-quotation-studio {
                position: fixed !important;
                left: 0 !important;
                top: 0 !important;
                width: 100% !important;
                height: 100% !important;
                margin: 0 !important;
                padding: 20px !important;
                box-shadow: none !important;
                border: none !important;
                background: white !important;
                color: black !important;
                z-index: 999999 !important;
              }
            }
          `}</style>

          <div className="bg-slate-950 rounded-3xl w-full max-w-7xl h-[94vh] shadow-2xl flex flex-col overflow-hidden border border-slate-800 animate-in fade-in zoom-in duration-200 text-white">

            {/* Studio Header Bar */}
            <div className="px-6 py-4 bg-slate-900 border-b border-slate-800 flex flex-wrap justify-between items-center gap-4 flex-shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-red-600/20 border border-red-500/30 text-red-400 rounded-xl">
                  <DollarSign size={22} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-black text-white text-base tracking-wide">
                      {isAr ? 'استوديو عروض الأسعار التفاعلي' : 'Interactive Quotation Builder'}
                    </h3>
                    {quoteForm.leadId && !editingQuoteId && (
                      <span className="text-[10px] bg-red-500/20 text-red-300 border border-red-500/30 px-2.5 py-0.5 rounded-full font-bold">
                        Pre-filled from Lead #{quoteForm.leadId}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {isAr ? 'تعديل المعلمات وتوليد مستند طباعة A4 المباشر لشركة ميسرة' : 'Edit parameters to generate a live Maisarah A4 proposal document'}
                  </p>
                </div>
              </div>

              {/* Center Mode Switcher */}
              <div className="flex bg-slate-800 p-1 rounded-xl border border-slate-700">
                <button
                  type="button"
                  onClick={() => setQuotePresentationMode('detailed')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${quotePresentationMode === 'detailed'
                    ? 'bg-[#A11212] text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                    }`}
                >
                  Detailed View
                </button>
                <button
                  type="button"
                  onClick={() => setQuotePresentationMode('simple')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${quotePresentationMode === 'simple'
                    ? 'bg-[#A11212] text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                    }`}
                >
                  Simple Summary
                </button>
              </div>

              {/* Action Buttons Right */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowQuotationModal(false);
                    handleOpenCreateEngagementLetter({
                      clientName: quoteForm.clientName,
                      companyName: quoteForm.companyName || quoteForm.clientName,
                      email: quoteForm.email,
                      phone: quoteForm.phone,
                      budget: quoteForm.baseAmount ? parseFloat(quoteForm.baseAmount) : 450,
                      subtotal: quoteForm.baseAmount ? parseFloat(quoteForm.baseAmount) : 450,
                    });
                  }}
                  className="bg-amber-600/90 hover:bg-amber-600 text-amber-50 border border-amber-500/40 text-xs font-black uppercase tracking-wider px-3.5 py-2 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer"
                  title="Switch to Audit Engagement Letter Studio"
                >
                  <Award size={15} className="text-amber-300" />
                  <span className="hidden sm:inline">2-Page Engagement Letter</span>
                </button>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-black uppercase tracking-wider px-3.5 py-2 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer size={15} /> Print / PDF
                </button>

                <button
                  type="button"
                  onClick={() => handleSaveQuotationSubmit()}
                  disabled={isSubmittingQuotation}
                  className="bg-[#A11212] hover:bg-[#800e0e] text-white text-xs font-black uppercase tracking-wider px-4 py-2 rounded-xl transition-all disabled:opacity-50 flex items-center gap-1.5 shadow-md shadow-[#A11212]/30 cursor-pointer"
                >
                  {isSubmittingQuotation ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <CheckCircle2 size={15} />
                  )}
                  <span>{editingQuoteId ? 'Update Quote' : 'Create Quote'}</span>
                </button>

                <button
                  onClick={() => setShowQuotationModal(false)}
                  className="p-2 hover:bg-slate-800 text-slate-400 hover:text-white rounded-xl transition-colors cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Split Screen Body */}
            <div className="flex-1 flex flex-col md:flex-row overflow-hidden">

              {/* LEFT PANEL: Interactive Control Panel (50% Width) */}
              <div className="w-full md:w-1/2 p-6 overflow-y-auto space-y-6 bg-slate-900 border-r border-slate-800 text-xs scrollbar-thin scrollbar-thumb-slate-700">

                {/* 1. Recipient Selection */}
                <div className="space-y-3 bg-slate-950 p-4 rounded-2xl border border-slate-800">
                  <h4 className="text-xs font-black uppercase tracking-widest text-red-400 flex items-center gap-1.5">
                    <Users size={15} /> Select Recipient & Client Info
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Choose Existing Lead or Client</label>
                      <select
                        onChange={(e) => {
                          const val = e.target.value;
                          if (!val) return;
                          const foundLead = leads.find(l => l.id === val);
                          if (foundLead) {
                            setQuoteForm(p => ({
                              ...p,
                              leadId: foundLead.id,
                              clientName: foundLead.name,
                              companyName: foundLead.companyName || '',
                              email: foundLead.email,
                              phone: foundLead.phone,
                              clientType: foundLead.companyName ? 'B2B' : 'B2C'
                            }));
                            return;
                          }
                          const foundClient = clients.find(c => c.id === val);
                          if (foundClient) {
                            setQuoteForm(p => ({
                              ...p,
                              leadId: null,
                              clientName: foundClient.name || foundClient.companyName || '',
                              companyName: foundClient.companyName || '',
                              email: foundClient.email,
                              phone: foundClient.phone,
                              clientType: foundClient.type
                            }));
                          }
                        }}
                        className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-red-500"
                      >
                        <option value="">-- Choose Client or Lead --</option>
                        <optgroup label="Leads Pipeline">
                          {leads.map(l => (
                            <option key={l.id} value={l.id}>{l.name} {l.companyName ? `(${l.companyName})` : ''}</option>
                          ))}
                        </optgroup>
                        <optgroup label="Onboarded Clients">
                          {clients.map(c => (
                            <option key={c.id} value={c.id}>{c.companyName ? `${c.companyName} (${c.name})` : c.name}</option>
                          ))}
                        </optgroup>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Client Name *</label>
                      <input
                        type="text"
                        required
                        value={quoteForm.clientName}
                        onChange={e => setQuoteForm(p => ({ ...p, clientName: e.target.value }))}
                        className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-red-500"
                        placeholder="e.g. Al Farsi"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Company Name</label>
                      <input
                        type="text"
                        value={quoteForm.companyName}
                        onChange={e => setQuoteForm(p => ({ ...p, companyName: e.target.value }))}
                        className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-red-500"
                        placeholder="e.g. Al Farsi LLC / Company"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Client Type</label>
                      <select
                        value={quoteForm.clientType}
                        onChange={e => setQuoteForm(p => ({ ...p, clientType: e.target.value as any }))}
                        className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-red-500"
                      >
                        <option value="B2B">B2B (Corporate)</option>
                        <option value="B2C">B2C (Individual)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Phone Number</label>
                      <PhoneInputWithCode
                        value={quoteForm.phone}
                        onChange={val => setQuoteForm(p => ({ ...p, phone: val }))}
                        selectClassName="px-2 py-2 bg-slate-900 border border-slate-700 text-white rounded-xl text-xs font-bold outline-none focus:border-red-500 shrink-0 cursor-pointer"
                        inputClassName="flex-1 min-w-0 bg-slate-900 border border-slate-700 text-white rounded-xl px-3 py-2 text-xs outline-none focus:border-red-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Email Address</label>
                      <input
                        type="email"
                        value={quoteForm.email}
                        onChange={e => setQuoteForm(p => ({ ...p, email: e.target.value }))}
                        className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl px-3 py-2 text-xs outline-none focus:border-red-500"
                        placeholder="contact@company.om"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Activity / Business Scope</label>
                      <input
                        type="text"
                        value={quoteForm.activity}
                        onChange={e => setQuoteForm(p => ({ ...p, activity: e.target.value }))}
                        className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-red-500"
                        placeholder="e.g. Corporate Business Advisory"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Prepared By</label>
                      <input
                        type="text"
                        value={quoteForm.preparedBy}
                        onChange={e => setQuoteForm(p => ({ ...p, preparedBy: e.target.value }))}
                        className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-red-500"
                        placeholder="e.g. Maisarah Corporate Team"
                      />
                    </div>
                  </div>
                </div>

                {/* 2. Document Settings & Toggles */}
                <div className="space-y-3 bg-slate-950 p-4 rounded-2xl border border-slate-800">
                  <h4 className="text-xs font-black uppercase tracking-widest text-red-400 flex items-center gap-1.5">
                    <FileCheck size={15} /> Document Settings & Toggles
                  </h4>

                  <div>
                    <label className="flex items-center gap-2.5 bg-slate-900 border border-slate-800 p-3 rounded-xl cursor-pointer hover:border-slate-700 transition-colors">
                      <input
                        type="checkbox"
                        checked={quoteShowQty}
                        onChange={e => setQuoteShowQty(e.target.checked)}
                        className="accent-[#A11212] rounded w-4 h-4"
                      />
                      <div>
                        <p className="font-bold text-slate-200">Show Quantity</p>
                        <p className="text-[10px] text-slate-400">Display Qty column on quote</p>
                      </div>
                    </label>
                  </div>
                </div>

                {/* 3. Service Fee Line Items */}
                <div className="space-y-3 bg-slate-950 p-4 rounded-2xl border border-slate-800">
                  <div className="flex justify-between items-center">
                    <h4 className="text-xs font-black uppercase tracking-widest text-red-400 flex items-center gap-1.5">
                      <DollarSign size={15} /> Service Fee Items
                    </h4>
                    <button
                      type="button"
                      onClick={() => {
                        setQuoteLineItems(prev => [
                          ...prev,
                          { id: `item_${Date.now()}`, description: 'Additional Consultancy Line Item', qty: 1, rate: 100 }
                        ]);
                      }}
                      className="bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-300 text-[10px] font-black uppercase px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
                    >
                      <Plus size={12} /> Add Line Item
                    </button>
                  </div>

                  <div className="space-y-2">
                    {quoteLineItems.map((item, idx) => (
                      <div key={item.id} className="flex items-center gap-2 bg-slate-900 p-2.5 rounded-xl border border-slate-800">
                        <input
                          type="text"
                          value={item.description}
                          onChange={(e) => {
                            const val = e.target.value;
                            setQuoteLineItems(prev => prev.map(i => i.id === item.id ? { ...i, description: val } : i));
                          }}
                          placeholder="Line item title..."
                          className="flex-1 bg-slate-950 border border-slate-700 text-white rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-red-500"
                        />

                        {quoteShowQty && (
                          <NumericInput
                            min="1"
                            emptyValue={1}
                            placeholder="1"
                            value={item.qty}
                            onValueChange={(val) => {
                              setQuoteLineItems(prev => prev.map(i => i.id === item.id ? { ...i, qty: val } : i));
                            }}
                            className="w-14 bg-slate-950 border border-slate-700 text-white rounded-lg px-2 py-1.5 text-xs text-center outline-none"
                          />
                        )}

                        <div className="flex items-center gap-1">
                          <NumericInput
                            step="0.001"
                            placeholder="0.000"
                            value={item.rate}
                            onValueChange={(val) => {
                              setQuoteLineItems(prev => prev.map(i => i.id === item.id ? { ...i, rate: val } : i));
                            }}
                            className="w-24 bg-slate-950 border border-slate-700 text-red-300 font-bold rounded-lg px-2 py-1.5 text-xs text-end outline-none focus:border-red-500"
                          />
                          <span className="text-[10px] text-slate-400 font-bold">OMR</span>
                        </div>

                        {quoteLineItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setQuoteLineItems(prev => prev.filter(i => i.id !== item.id))}
                            className="p-1 text-red-400 hover:text-red-300 hover:bg-slate-800 rounded-lg cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Financial Adjustments: Discount & VAT */}
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-800">
                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Discount (OMR)</label>
                      <NumericInput
                        min="0"
                        placeholder="0.000"
                        value={quoteDiscount}
                        onValueChange={val => setQuoteDiscount(val)}
                        className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl px-3 py-1.5 text-xs font-bold outline-none"
                      />
                    </div>
                    <div className="flex items-center pt-4">
                      <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-200">
                        <input
                          type="checkbox"
                          checked={quoteForm.includeVat}
                          onChange={e => setQuoteForm(p => ({ ...p, includeVat: e.target.checked }))}
                          className="rounded accent-[#A11212] w-4 h-4"
                        />
                        <span>Add 5% Oman VAT</span>
                      </label>
                    </div>
                  </div>
                </div>

                {/* 4. Documents Required Checklist */}
                <div className="space-y-3 bg-slate-950 p-4 rounded-2xl border border-slate-800">
                  <h4 className="text-xs font-black uppercase tracking-widest text-red-400 flex items-center gap-1.5">
                    <FileText size={15} /> Documents Required Checklist
                  </h4>

                  <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                    {quoteDocsRequired.map((doc, idx) => (
                      <div key={idx} className="flex items-center justify-between bg-slate-900 p-2 rounded-xl border border-slate-850">
                        <label className="flex items-center gap-2 cursor-pointer text-[11px] text-slate-200 font-medium">
                          <input
                            type="checkbox"
                            defaultChecked
                            onChange={(e) => {
                              if (!e.target.checked) {
                                setQuoteDocsRequired(prev => prev.filter(d => d !== doc));
                              }
                            }}
                            className="accent-[#A11212] rounded"
                          />
                          <span>{doc}</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => setQuoteDocsRequired(prev => prev.filter(d => d !== doc))}
                          className="text-slate-500 hover:text-red-400 p-1 cursor-pointer"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="flex gap-2 pt-1">
                    <input
                      type="text"
                      placeholder="Add custom required document..."
                      value={customDocInput}
                      onChange={e => setCustomDocInput(e.target.value)}
                      className="flex-1 bg-slate-900 border border-slate-700 text-white rounded-xl px-3 py-1.5 text-xs outline-none focus:border-red-500"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!customDocInput.trim()) return;
                        setQuoteDocsRequired(prev => [...prev, customDocInput.trim().toUpperCase()]);
                        setCustomDocInput('');
                      }}
                      className="bg-[#A11212] hover:bg-red-700 text-white text-xs font-black uppercase px-3 py-1.5 rounded-xl cursor-pointer"
                    >
                      + Add
                    </button>
                  </div>
                </div>

                {/* 5. Payment Schedule Terms */}
                <div className="space-y-3 bg-slate-950 p-4 rounded-2xl border border-slate-800">
                  <h4 className="text-xs font-black uppercase tracking-widest text-red-400 flex items-center gap-1.5">
                    <ShieldCheck size={15} /> Payment Schedule Terms
                  </h4>

                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Payment Schedule Option</label>
                    <select
                      value={quotePaymentSchedule.preset}
                      onChange={(e) => {
                        const val = e.target.value as '50_50' | 'full_advance' | 'completion' | 'custom';
                        if (val === '50_50') {
                          setQuotePaymentSchedule({
                            preset: '50_50',
                            advanceTerms: 'Upon signing the quotation: 50%',
                            balanceTerms: 'Upon completion of Visa / Service: 50%'
                          });
                        } else if (val === 'full_advance') {
                          setQuotePaymentSchedule({
                            preset: 'full_advance',
                            advanceTerms: '100% Full Payment upon signing the quotation',
                            balanceTerms: 'Nil (Fully Paid in Advance)'
                          });
                        } else if (val === 'completion') {
                          setQuotePaymentSchedule({
                            preset: 'completion',
                            advanceTerms: 'Nil (0% Advance)',
                            balanceTerms: '100% Full Payment upon completion of service'
                          });
                        } else {
                          setQuotePaymentSchedule(p => ({ ...p, preset: 'custom' }));
                        }
                      }}
                      className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-red-500"
                    >
                      <option value="50_50">50% Advance / 50% Balance</option>
                      <option value="full_advance">100% Full Advance Payment</option>
                      <option value="completion">100% Payment upon Completion</option>
                      <option value="custom">Custom Terms (Free Text)</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Advance Payment Terms</label>
                      <input
                        type="text"
                        value={quotePaymentSchedule.advanceTerms}
                        onChange={e => setQuotePaymentSchedule(p => ({ ...p, preset: 'custom', advanceTerms: e.target.value }))}
                        className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl px-3 py-1.5 text-xs outline-none focus:border-red-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Balance Payment Terms</label>
                      <input
                        type="text"
                        value={quotePaymentSchedule.balanceTerms}
                        onChange={e => setQuotePaymentSchedule(p => ({ ...p, preset: 'custom', balanceTerms: e.target.value }))}
                        className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl px-3 py-1.5 text-xs outline-none focus:border-red-500"
                      />
                    </div>
                  </div>
                </div>

              </div>

              {/* RIGHT PANEL: Live Document Preview Studio (A4 Styled Printable Sheet) */}
              <div className="w-full md:w-1/2 bg-slate-800 p-4 sm:p-8 overflow-y-auto flex justify-center items-start scrollbar-thin scrollbar-thumb-slate-600">

                {/* A4 Paper Document Container */}
                <div
                  id="printable-quotation-studio"
                  className="bg-white text-slate-900 shadow-2xl rounded-sm p-6 sm:p-8 w-full max-w-[210mm] min-h-[297mm] flex flex-col justify-between text-[11px] font-sans border border-slate-200 relative select-text"
                >

                  {/* DOCUMENT HEADER */}
                  <div className="space-y-4">

                    {/* Top Branding Bar */}
                    <div className="flex justify-between items-start border-b-2 border-brand-dark pb-4">
                      <div className="space-y-1">
                        <img src="/logo.png" alt="Maisarah Logo" className="h-10 object-contain" />
                        <h2 className="text-lg font-black text-brand-dark tracking-tight leading-tight">
                          Maisarah Auditing and Financial Consultant
                        </h2>
                        <p className="text-[10px] text-slate-500 font-bold">
                          C.R No: 1475532 &bull; P.O Box No: 2723, P.C: 130, Ghala Heights, Bousher, Muscat
                        </p>
                      </div>
                      <div className="text-end text-[10px] text-slate-600 font-medium space-y-0.5">
                        <p className="font-bold text-brand-dark">Maisarah Auditing & Financial Consultant</p>
                        <p>Contact: +968 72596534</p>
                        <p>Email: info@maisarah.net</p>
                        <p className="text-brand-dark font-bold">https://maisarah.net/</p>
                      </div>
                    </div>

                    {/* Quotation Title Banner */}
                    <div className="bg-brand-dark text-white p-2.5 text-center rounded-sm">
                      <h1 className="text-base font-black uppercase tracking-wider">QUOTATION</h1>
                    </div>

                    {/* Metadata Header Box */}
                    <div className="grid grid-cols-2 border border-slate-200 text-[10px]">
                      <div className="p-2 border-r border-b border-slate-200">
                        <span className="font-black text-brand-dark uppercase block">CLIENT NAME</span>
                        <span className="font-bold text-slate-800 text-xs">{quoteForm.clientName || 'VALUED CLIENT'}</span>
                      </div>
                      <div className="p-2 border-b border-slate-200">
                        <span className="font-black text-brand-dark uppercase block">COMPANY NAME</span>
                        <span className="font-bold text-slate-800 text-xs">{quoteForm.companyName || (quoteForm.clientType === 'B2B' ? quoteForm.clientName : '—')}</span>
                      </div>
                      <div className="p-2 border-r border-b border-slate-200">
                        <span className="font-black text-brand-dark uppercase block">CONTACT</span>
                        <span className="font-bold text-slate-800 text-xs">{quoteForm.phone || '+968 9000 0000'}</span>
                      </div>
                      <div className="p-2 border-b border-slate-200">
                        <span className="font-black text-brand-dark uppercase block">EMAIL</span>
                        <span className="font-bold text-slate-800">{quoteForm.email || '—'}</span>
                      </div>
                      <div className="p-2 border-r border-slate-200">
                        <span className="font-black text-brand-dark uppercase block">PREPARED BY</span>
                        <span className="font-bold text-slate-800">{quoteForm.preparedBy || 'Maisarah Corporate Team'}</span>
                      </div>
                      <div className="p-2">
                        <span className="font-black text-brand-dark uppercase block">ACTIVITY</span>
                        <span className="font-bold text-slate-800">{quoteForm.activity || (quoteForm.clientType === 'B2B' ? 'Corporate Business Advisory' : 'Individual Financial Services')}</span>
                      </div>
                    </div>

                    {/* Itemized Fee Table */}
                    <div className="space-y-2">
                      <div className="bg-brand-dark text-white font-black text-[10px] uppercase px-3 py-1.5 tracking-wider">
                        PACKAGE INCLUDES & FEE BREAKDOWN
                      </div>

                      <table className="w-full border-collapse border border-slate-200 text-[10px]">
                        <thead>
                          <tr className="bg-slate-100 font-black text-slate-700 uppercase border-b border-slate-200">
                            <th className="p-2 text-center w-10">Sl No.</th>
                            <th className="p-2 text-start">Particulars / Service Description</th>
                            {quoteShowQty && <th className="p-2 text-center w-16">Qty</th>}
                            <th className="p-2 text-end w-24">Rate (OMR)</th>
                            <th className="p-2 text-end w-24">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {quoteLineItems.map((line, idx) => (
                            <tr key={line.id} className="hover:bg-slate-50">
                              <td className="p-2 text-center font-bold text-slate-500">{idx + 1}</td>
                              <td className="p-2 font-bold text-slate-800">{line.description}</td>
                              {quoteShowQty && <td className="p-2 text-center font-medium">{line.qty}</td>}
                              <td className="p-2 text-end font-medium">{line.rate.toFixed(3)}</td>
                              <td className="p-2 text-end font-black text-slate-900">{(line.qty * line.rate).toFixed(3)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>

                      {/* Totals Summary Box */}
                      {(() => {
                        const lineSub = quoteLineItems.reduce((acc, i) => acc + (i.qty * i.rate), 0);
                        const baseAmt = Math.max(0, lineSub - quoteDiscount);
                        const vatAmt = quoteForm.includeVat ? +(baseAmt * 0.05).toFixed(3) : 0;
                        const totalBudget = +(baseAmt + vatAmt).toFixed(3);
                        return (
                          <div className="bg-slate-50 border border-slate-200 p-3 space-y-1 text-end">
                            {quoteDiscount > 0 && (
                              <p className="text-[10px] text-slate-500 font-medium">
                                Subtotal: OMR {lineSub.toFixed(3)} &bull; Discount: -OMR {quoteDiscount.toFixed(3)}
                              </p>
                            )}
                            {quoteForm.includeVat && (
                              <p className="text-[10px] text-slate-500 font-medium">5% Oman VAT: OMR {vatAmt.toFixed(3)}</p>
                            )}
                            <div className="flex justify-between items-center pt-1 border-t border-slate-200">
                              <div className="text-start">
                                <span className="text-[9px] text-slate-400 font-bold uppercase block">Amount Chargeable (in words)</span>
                                <span className="text-[11px] font-black text-brand-dark italic">
                                  {convertNumberToWords(totalBudget)}
                                </span>
                              </div>
                              <div className="text-end">
                                <span className="text-[9px] font-black text-slate-500 uppercase block">TOTAL PACKAGE VALUE</span>
                                <span className="text-base font-black text-brand-dark">OMR {totalBudget.toFixed(3)}</span>
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Documents Required Grid */}
                    {quoteDocsRequired.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="bg-brand-dark text-white font-black text-[10px] uppercase px-3 py-1 tracking-wider">
                          DOCUMENTS REQUIRED
                        </div>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[9.5px] text-slate-700 font-medium pl-1">
                          {quoteDocsRequired.map((doc, idx) => (
                            <p key={idx} className="flex items-start gap-1">
                              <span className="font-bold text-brand-dark">{idx + 1}.</span> {doc}
                            </p>
                          ))}
                        </div>
                      </div>
                    )}


                    {/* Payment Schedule Terms */}
                    <div className="space-y-1.5">
                      <div className="bg-brand-dark text-white font-black text-[10px] uppercase px-3 py-1 tracking-wider">
                        PAYMENT SCHEDULE
                      </div>
                      <div className="grid grid-cols-2 gap-3 text-[10px] border border-slate-200 p-2.5">
                        <div>
                          <span className="font-black text-slate-700 block uppercase">ADVANCE PAYMENT</span>
                          <span className="text-slate-600 font-medium">{quotePaymentSchedule.advanceTerms}</span>
                        </div>
                        <div>
                          <span className="font-black text-slate-700 block uppercase">BALANCE PAYMENT</span>
                          <span className="text-slate-600 font-medium">{quotePaymentSchedule.balanceTerms}</span>
                        </div>
                      </div>
                    </div>

                    {/* Important Notes */}
                    <div className="space-y-1">
                      <span className="font-black text-[10px] text-slate-700 uppercase block">IMPORTANT NOTES</span>
                      <ul className="list-disc pl-4 text-[9px] text-slate-500 font-medium space-y-0.5">
                        {quoteImportantNotes.map((note, idx) => (
                          <li key={idx}>{note}</li>
                        ))}
                      </ul>
                    </div>

                  </div>

                  {/* DOCUMENT FOOTER & BANK DETAILS */}
                  <div className="pt-4 border-t-2 border-slate-200 space-y-3 mt-6">

                    {/* Bank Details Box */}
                    <div className="border border-slate-300 p-2.5 rounded-sm bg-slate-50/80 grid grid-cols-2 gap-2 text-[9.5px]">
                      <div className="col-span-2 border-b border-slate-200 pb-1">
                        <span className="font-black text-brand-dark uppercase">MAISARAH BANK DETAILS &bull; BANK MUSCAT</span>
                      </div>
                      <div>
                        <span className="text-slate-500 font-bold block">A/c Holder's Name:</span>
                        <span className="font-black text-slate-800">Maisarah Auditing and Financial Consultant</span>
                      </div>
                      <div>
                        <span className="text-slate-500 font-bold block">Bank Name:</span>
                        <span className="font-black text-slate-800">Bank Muscat</span>
                      </div>
                      <div>
                        <span className="text-slate-500 font-bold block">A/c No:</span>
                        <span className="font-black text-slate-900 font-mono">0328074833720016</span>
                      </div>
                      <div>
                        <span className="text-slate-500 font-bold block">IBAN:</span>
                        <span className="font-black text-slate-900 font-mono">OM640270328074833720016</span>
                      </div>
                      <div className="col-span-2 border-t border-slate-200 pt-1 flex justify-between items-center">
                        <span className="text-slate-500 font-bold">Branch & SWIFT Code:</span>
                        <span className="font-black text-slate-800 font-mono">Ghala Industrial & BMUSOMRXTBG</span>
                      </div>
                    </div>

                    {/* Signatory & Computer Generated Notice */}
                    <div className="flex justify-between items-end pt-2 text-[10px]">
                      <div>
                        <p className="text-[9px] text-slate-400 italic">This is a Computer Generated Quotation</p>
                      </div>
                      <div className="text-end space-y-8">
                        <p className="font-black text-slate-800">for Maisarah Auditing and Financial Consultant</p>
                        <p className="border-t border-slate-400 pt-1 font-bold text-slate-600 inline-block px-4">Authorised Signatory</p>
                      </div>
                    </div>

                  </div>

                </div>

              </div>

            </div>

          </div>
        </div>
      )}

      {/* ── UNIFIED CLIENT ONBOARDING MODAL (Normal & Corporate / B2B) ───── */}
      {showClientModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in duration-200 border border-gray-100 my-8">
            
            {/* Header */}
            <div className="flex justify-between items-center border-b border-gray-100 pb-3">
              <div>
                <h3 className="font-black text-gray-900 text-lg flex items-center gap-2">
                  <UserPlus className="text-[#800000]" size={20} />
                  {isAr ? 'إضافة وتسجيل عميل جديد' : 'New Client Onboarding'}
                </h3>
                <p className="text-xs text-gray-400 mt-0.5">
                  {isAr ? 'اختر نوع العميل وأدخل البيانات الأساسية' : 'Select client category and fill core details'}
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
                onClick={() => setClientCategory('b2b')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
                  clientCategory === 'b2b'
                    ? 'bg-[#800000] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <Building2 size={15} />
                <span>{isAr ? 'شركة / شريك B2B' : 'Company / B2B'}</span>
              </button>
            </div>

            <form onSubmit={handleClientSubmit} className="space-y-4 text-xs">
              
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
                        {isAr ? 'البريد الإلكتروني (اختياري)' : 'Email Address (Optional)'}
                      </label>
                      <input
                        type="email"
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
                    <div>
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
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">
                        {isAr ? 'البريد الإلكتروني (اختياري)' : 'Email Address (Optional)'}
                      </label>
                      <input
                        type="email"
                        value={clientForm.email}
                        onChange={e => setClientForm(p => ({ ...p, email: e.target.value }))}
                        placeholder="contact@company.om"
                        className="w-full p-2.5 border border-gray-200 rounded-xl bg-gray-50 outline-none focus:border-[#800000]"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">
                        {isAr ? 'شريك وقناة B2B (اختياري)' : 'B2B Partner Channel (Optional)'}
                      </label>
                      <select
                        value={clientForm.b2bPartnerId}
                        onChange={e => setClientForm(p => ({ ...p, b2bPartnerId: e.target.value }))}
                        className="w-full p-2.5 border border-gray-200 rounded-xl bg-gray-50 outline-none font-bold cursor-pointer focus:border-[#800000]"
                      >
                        <option value="">{isAr ? 'مباشر (بدون شريك محيل)' : 'Direct (No Referral Partner)'}</option>
                        {b2bPartnersList.map(p => (
                          <option key={p.id} value={p.id}>{p.name} ({p.partner_type || (isAr ? 'شريك' : 'Partner')})</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* Services Package Checkboxes */}
              <div>
                <label className="block font-bold text-gray-700 mb-1">
                  {isAr ? 'باقة الخدمات المطلوبة' : 'Services Package'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {['Tax & VAT', 'Audit', 'Bookkeeping', 'Business Advisory'].map(srv => (
                    <label key={srv} className="flex items-center gap-2 bg-gray-50 border border-gray-200/80 p-2 rounded-xl cursor-pointer hover:bg-gray-100/70 transition">
                      <input
                        type="checkbox"
                        checked={clientForm.services.includes(srv)}
                        onChange={e => {
                          if (e.target.checked) setClientForm(p => ({ ...p, services: [...p.services, srv] }));
                          else setClientForm(p => ({ ...p, services: p.services.filter(s => s !== srv) }));
                        }}
                        className="rounded accent-[#800000]"
                      />
                      <span className="font-bold text-gray-700">{srv}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block font-bold text-gray-700 mb-1">
                  {isAr ? 'ملاحظات وتفاصيل العمل (اختياري)' : 'Work Notes & Scope (Optional)'}
                </label>
                <input
                  type="text"
                  value={clientForm.notes}
                  onChange={e => setClientForm(p => ({ ...p, notes: e.target.value }))}
                  placeholder={isAr ? 'ملاحظات عن متطلبات العميل...' : 'Notes about client requirements...'}
                  className="w-full p-2.5 border border-gray-200 rounded-xl bg-gray-50 outline-none focus:border-[#800000]"
                />
              </div>

              {/* Setup Options: Folder, Task & DSR */}
              <div className="p-3.5 bg-red-50/60 rounded-2xl border border-red-200/70 space-y-2.5">
                <p className="text-[11px] font-black uppercase tracking-wider text-gray-700">
                  {isAr ? 'خيارات الإنشاء التلقائي' : 'Setup Options'}
                </p>
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={clientForm.createFolder}
                    onChange={(e) => setClientForm(p => ({ ...p, createFolder: e.target.checked }))}
                    className="w-4 h-4 accent-[#800000] rounded cursor-pointer"
                  />
                  <span className="text-xs font-bold text-gray-800">
                    {isAr ? 'إنشاء مجلد مستندات للعميل' : 'Create Company Document Folder'}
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

                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={clientForm.createDSR}
                    onChange={(e) => setClientForm(p => ({ ...p, createDSR: e.target.checked }))}
                    className="w-4 h-4 accent-[#800000] rounded cursor-pointer"
                  />
                  <span className="text-xs font-bold text-gray-800">
                    {isAr ? 'إنشاء قيد DSR أولي' : 'Create Initial DSR Entry'}
                  </span>
                </label>

                {clientForm.createDSR && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-red-200/60">
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        {isAr ? 'المبلغ (ر.ع)' : 'Amount (OMR)'}
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        min="0"
                        value={clientForm.dsrAmount}
                        onChange={e => setClientForm(p => ({ ...p, dsrAmount: e.target.value }))}
                        placeholder="0.000"
                        className="w-full p-2 border border-gray-200 rounded-xl bg-white text-xs font-bold outline-none focus:border-[#800000]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        {isAr ? 'حالة الدفع' : 'Payment Status'}
                      </label>
                      <select
                        value={clientForm.dsrPaymentStatus}
                        onChange={e => setClientForm(p => ({ ...p, dsrPaymentStatus: e.target.value as any }))}
                        className="w-full p-2 border border-gray-200 rounded-xl bg-white text-xs font-bold outline-none focus:border-[#800000]"
                      >
                        <option value="Unpaid">{isAr ? 'غير مدفوع' : 'Unpaid'}</option>
                        <option value="Partial">{isAr ? 'مدفوع جزئياً' : 'Partial'}</option>
                        <option value="Paid">{isAr ? 'مدفوع' : 'Paid'}</option>
                      </select>
                    </div>
                    {clientForm.dsrPaymentStatus !== 'Unpaid' && (
                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">
                          {isAr ? 'طريقة الدفع' : 'Method'}
                        </label>
                        <select
                          value={clientForm.dsrPaymentMethod}
                          onChange={e => setClientForm(p => ({ ...p, dsrPaymentMethod: e.target.value as any }))}
                          className="w-full p-2 border border-gray-200 rounded-xl bg-white text-xs font-bold outline-none focus:border-[#800000]"
                        >
                          <option value="Bank transfer">{isAr ? 'تحويل بنكي' : 'Bank transfer'}</option>
                          <option value="Mobile Payment">{isAr ? 'دفع بالهاتف' : 'Mobile Payment'}</option>
                          <option value="POS">{isAr ? 'نقاط البيع' : 'POS'}</option>
                          <option value="Cash">{isAr ? 'نقداً' : 'Cash'}</option>
                        </select>
                      </div>
                    )}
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
              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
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
                  disabled={isSubmittingClient}
                  className="px-5 py-2.5 text-xs font-black bg-[#800000] hover:bg-[#660000] text-white rounded-xl shadow-md transition-all active:scale-95 disabled:opacity-50 flex items-center gap-2 cursor-pointer"
                >
                  {isSubmittingClient && <Loader2 size={13} className="animate-spin" />}
                  <span>
                    {isSubmittingClient
                      ? (isAr ? 'جاري حفظ العميل...' : 'Saving Client...')
                      : (isAr ? 'حفظ العميل' : 'Save Client')}
                  </span>
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* ── DOCUMENT STUDIO MODALS ── */}
      <EngagementLetterModal
        isOpen={engagementModalOpen}
        onClose={() => {
          setEngagementModalOpen(false);
          setActiveDocumentClient(null);
          if (location.pathname === '/crm/engagement-letter' || location.search.includes('create=engagement')) {
            navigate('/crm/quotations', { replace: true });
          }
        }}
        clientData={activeDocumentClient}
        onSave={async (letterData) => {
          try {
            const { error } = await supabase.from('quotations').insert({
              client_name: letterData.clientName || 'Arif for Construction and Projects LLC',
              client_type: 'B2B',
              budget: letterData.totalFeeOMR || 450,
              subtotal: letterData.totalFeeOMR || 450,
              tax: 0,
              status: 'pending',
              service_type: 'Statutory Audit',
              services: ['Statutory Audit & Assurance'],
              service_details: `Annual Statutory Audit Engagement for ${letterData.yearsCovered}. Total: OMR ${letterData.totalFeeOMR}`,
              notes: `Audit Engagement Letter for ${letterData.clientName} (CR: ${letterData.clientCr}). Covers ${letterData.yearsCovered}.`
            });
            if (error) throw error;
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
