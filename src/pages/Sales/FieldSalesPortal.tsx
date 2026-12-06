import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../hooks/useAuth';
import {
  Users, Plus, Search, Phone, MessageCircle, Building2, MapPin,
  TrendingUp, Award, Calendar, CheckCircle2, Clock, DollarSign,
  ChevronRight, ArrowLeft, RefreshCw, Send, Sparkles, Filter,
  FileSpreadsheet, Target, ShieldCheck, Compass, Navigation,
  HelpCircle, ExternalLink, Bookmark, Check, X, AlertCircle,
  UserCheck, UserPlus, FileText, CheckCircle
} from 'lucide-react';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import { parseLeadNotes, encodeLeadNotes } from '../../utils/salesCrmSync';
import { ensureCompanyDocumentFolder } from '../../utils/companyFolder';
import PhoneInputWithCode from '../../components/common/PhoneInputWithCode';

interface SalesLead {
  id: string;
  contact_name: string;
  company_name?: string | null;
  phone?: string | null;
  email?: string | null;
  source: string;
  interested_service: string;
  department_id: string;
  estimated_value: number;
  status: 'new' | 'contacted' | 'consultation' | 'proposal_sent' | 'quoted' | 'negotiation' | 'accepted' | 'won' | 'rejected' | 'lost';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  assigned_to?: string | null;
  notes?: string | null;
  created_at: string;
  converted_client_id?: string | null;
  converted_at?: string | null;
}

interface QuotationSummary {
  id: string;
  quotation_number?: string;
  lead_id?: string;
  total_amount?: number;
  status?: string;
}

interface VisitRecord {
  id: string;
  rep_id?: string | null;
  rep_name?: string | null;
  lead_id?: string | null;
  client_name: string;
  location: string;
  purpose: string;
  outcome: string;
  follow_up_date: string;
  notes?: string | null;
  created_at: string;
}

const SERVICE_RATE_CARD = [
  {
    id: 'vat_return',
    nameEn: 'VAT Quarterly Filing & Audit Review',
    nameAr: 'إقرار وضريبة القيمة المضافة الربعي',
    dept: 'tax_vat',
    priceOMR: '50 - 150',
    turnaround: '2-3 Days',
    docs: 'Tax invoices, sales/purchase ledger, bank statements'
  },
  {
    id: 'audit',
    nameEn: 'Annual Financial Audit',
    nameAr: 'تدقيق الحسابات السنوي المعتمد',
    dept: 'audit',
    priceOMR: '300 - 900',
    turnaround: '7-14 Days',
    docs: 'Trial balance, general ledger, previous audit report'
  },
  {
    id: 'cr_formation',
    nameEn: 'New Commercial Registration (CR)',
    nameAr: 'تأسيس سجل تجاري جديد وشركة',
    dept: 'business_advisory',
    priceOMR: '100 - 250',
    turnaround: '3-5 Days',
    docs: 'Passport copies, partner names, proposed business activities'
  },
  {
    id: 'bookkeeping_monthly',
    nameEn: 'Monthly Retainer Bookkeeping',
    nameAr: 'مسك الدفاتر والمحاسبة الشهرية',
    dept: 'bookkeeping',
    priceOMR: '80 - 200 /mo',
    turnaround: 'Ongoing',
    docs: 'Monthly receipts, bank statements, petty cash sheets'
  },
  {
    id: 'corporate_tax',
    nameEn: 'Corporate Income Tax Assessment',
    nameAr: 'الإقرار الضريبي السنوي لضريبة الدخل',
    dept: 'tax_vat',
    priceOMR: '150 - 400',
    turnaround: '4-7 Days',
    docs: 'Audited financials, tax portal login credentials'
  },
  {
    id: 'pro_visa',
    nameEn: 'PRO & Investor Visa Processing',
    nameAr: 'معاملات سند وتأشيرات المستثمرين',
    dept: 'business_advisory',
    priceOMR: '40 - 100',
    turnaround: '1-3 Days',
    docs: 'CR copy, Chamber certificate, applicant passport'
  }
];

export default function FieldSalesPortal() {
  const { i18n } = useTranslation();
  const { user } = useAuth();
  const isAr = i18n.language === 'ar';

  // Navigation State
  const [activeTab, setActiveTab] = useState<'leads' | 'capture' | 'visits' | 'rates' | 'targets'>('leads');

  // Data State
  const [leads, setLeads] = useState<SalesLead[]>([]);
  const [visits, setVisits] = useState<VisitRecord[]>([]);
  const [quotationsMap, setQuotationsMap] = useState<Record<string, QuotationSummary>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [scopeFilter, setScopeFilter] = useState<'my' | 'all'>('my');
  const [repTargetOMR, setRepTargetOMR] = useState<number>(3000);
  const [repCommissionRate, setRepCommissionRate] = useState<number>(8);

  // Fast Lead Form State
  const [leadForm, setLeadForm] = useState({
    contact_name: '',
    company_name: '',
    cr_number: '',
    phone: '',
    email: '',
    source: 'Field Sales',
    interested_service: SERVICE_RATE_CARD[0].nameEn,
    department_id: SERVICE_RATE_CARD[0].dept,
    estimated_value: '150',
    priority: 'high' as 'low' | 'medium' | 'high' | 'urgent',
    meeting_location: '',
    notes: ''
  });
  const [isCapturing, setIsCapturing] = useState(false);
  const [captureSuccess, setCaptureSuccess] = useState(false);

  // Lead Detail Drawer State
  const [selectedLead, setSelectedLead] = useState<SalesLead | null>(null);
  const [detailNoteInput, setDetailNoteInput] = useState('');
  const [isSavingDetail, setIsSavingDetail] = useState(false);
  const [detailFeedback, setDetailFeedback] = useState<string | null>(null);

  // Client Conversion & Direct Client Registration States
  const [showConvertModal, setShowConvertModal] = useState(false);
  const [convertModalLead, setConvertModalLead] = useState<SalesLead | null>(null);
  const [isDirectClientMode, setIsDirectClientMode] = useState(false);
  const [convertForm, setConvertForm] = useState({
    company_name: '',
    contact_person: '',
    cr_number: '',
    phone: '',
    email: '',
    activity: SERVICE_RATE_CARD[0].nameEn,
    monthly_billing: '150'
  });
  const [isConverting, setIsConverting] = useState(false);
  const [convertSuccess, setConvertSuccess] = useState<string | null>(null);
  const [crCheckMessage, setCrCheckMessage] = useState<string | null>(null);

  // Visit Form State
  const [visitForm, setVisitForm] = useState({
    lead_id: '',
    client_name: '',
    location: '',
    purpose: 'New Service Pitch',
    outcome: 'Interested - Requesting Quotation',
    follow_up_date: new Date(Date.now() + 3 * 86400000).toISOString().split('T')[0],
    notes: ''
  });
  const [isAddingVisit, setIsAddingVisit] = useState(false);
  const [showVisitModal, setShowVisitModal] = useState(false);

  // Rate Card Search
  const [rateSearch, setRateSearch] = useState('');

  // Rep Display Info
  const repName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || (isAr ? 'مندوب المبيعات' : 'Sales Representative');

  // Debounced CR Check for Client Registration
  useEffect(() => {
    const cr = convertForm.cr_number.trim();
    if (cr.length !== 7) {
      setCrCheckMessage(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const { data } = await supabase
          .from('clients')
          .select('id, company_name')
          .eq('cr_number', cr)
          .maybeSingle();
        if (data) {
          setCrCheckMessage(
            isAr
              ? `⚠️ تنبيه: السجل التجاري مسجل بالفعل لـ "${data.company_name}"`
              : `⚠️ Warning: CR is already registered for "${data.company_name}"`
          );
        } else {
          setCrCheckMessage(
            isAr ? '✓ السجل التجاري متاح وجديد' : '✓ CR Number is valid & unique'
          );
        }
      } catch {
        setCrCheckMessage(null);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [convertForm.cr_number, isAr]);

  // Broadcast notifications to both CRM & Manager
  const notifyCrmAndManager = useCallback(async (title: string, message: string) => {
    try {
      await supabase.from('notifications').insert([
        {
          sender_id: user?.id || null,
          recipient_role: 'manager',
          title,
          message,
          type: 'general'
        },
        {
          sender_id: user?.id || null,
          recipient_role: 'crm',
          title,
          message,
          type: 'general'
        }
      ]);
    } catch (err) {
      console.warn('Notification notice:', err);
    }
  }, [user?.id]);

  // Fetch Leads & Quotations for this rep
  const fetchSalesData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setLoadError(null);
    try {
      const [leadsRes, quotesRes, visitsRes, profileRes] = await Promise.all([
        supabase
          .from('crm_leads')
          .select('*')
          .order('created_at', { ascending: false }),
        supabase
          .from('quotations')
          .select('id, quotation_number, lead_id, total_amount, status')
          .order('created_at', { ascending: false }),
        supabase
          .from('sales_visits')
          .select('*')
          .order('created_at', { ascending: false }),
        user?.id
          ? supabase
              .from('profiles')
              .select('sales_target_omr, commission_rate')
              .eq('id', user.id)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null })
      ]);

      if (leadsRes.error) {
        setLoadError(leadsRes.error.message || 'Unable to load leads from database.');
      } else if (leadsRes.data) {
        setLeads(leadsRes.data as SalesLead[]);
      }

      if (quotesRes.data) {
        const qMap: Record<string, QuotationSummary> = {};
        quotesRes.data.forEach((q: any) => {
          if (q.lead_id) {
            qMap[q.lead_id] = q;
          }
        });
        setQuotationsMap(qMap);
      }

      if (!visitsRes.error && visitsRes.data) {
        setVisits(visitsRes.data as VisitRecord[]);
      }

      if (profileRes?.data) {
        if (Number(profileRes.data.sales_target_omr) > 0) {
          setRepTargetOMR(Number(profileRes.data.sales_target_omr));
        }
        if (Number(profileRes.data.commission_rate) >= 0 && profileRes.data.commission_rate !== null) {
          setRepCommissionRate(Number(profileRes.data.commission_rate));
        }
      }
    } catch (err: any) {
      console.warn('Field Sales fetch notice:', err.message);
      setLoadError(err.message || 'Failed to sync sales data.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    fetchSalesData();

    // Subscribe to real-time changes on crm_leads, quotations, and clients
    const channel = supabase
      .channel('field_sales_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_leads' }, () => {
        fetchSalesData(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'quotations' }, () => {
        fetchSalesData(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'clients' }, () => {
        fetchSalesData(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sales_visits' }, () => {
        fetchSalesData(true);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchSalesData]);

  // Handle GPS Auto Location
  const handleDetectLocation = () => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const locString = `GPS: ${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)} (Muscat)`;
          setLeadForm(prev => ({ ...prev, meeting_location: locString }));
          setVisitForm(prev => ({ ...prev, location: locString }));
        },
        () => {
          setLeadForm(prev => ({ ...prev, meeting_location: 'Muscat, Oman' }));
        }
      );
    } else {
      setLeadForm(prev => ({ ...prev, meeting_location: 'Muscat, Oman' }));
    }
  };

  // Submit Fast Lead Capture (10-second capture)
  const handleCaptureSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadForm.contact_name.trim()) return;

    setIsCapturing(true);
    try {
      const fullNotes = [
        leadForm.cr_number ? `CR Number: ${leadForm.cr_number}` : '',
        leadForm.meeting_location ? `Location: ${leadForm.meeting_location}` : '',
        leadForm.notes ? `Field Note: ${leadForm.notes}` : ''
      ].filter(Boolean).join(' | ');

      const { data, error } = await supabase
        .from('crm_leads')
        .insert([{
          contact_name: leadForm.contact_name.trim(),
          company_name: leadForm.company_name.trim() || null,
          phone: leadForm.phone.trim() || null,
          email: leadForm.email.trim().toLowerCase() || null,
          source: leadForm.source || 'Field Sales',
          interested_service: leadForm.interested_service,
          department_id: leadForm.department_id,
          estimated_value: Number(leadForm.estimated_value) || 0,
          status: 'new',
          priority: leadForm.priority,
          assigned_to: user?.id || null,
          notes: fullNotes || 'Captured via Mobile Field Sales Portal'
        }])
        .select()
        .single();

      if (error) throw error;

      // Broadcast notification to CRM & Manager
      // Lead is already saved; the notification must not delay the success state (e.g. on weak mobile data).
      void notifyCrmAndManager(
        isAr ? 'فرصة بيع ميدانية جديدة' : 'New Field Sales Lead Captured',
        isAr
          ? `سجّل ${repName} فرصة جديدة: "${leadForm.contact_name}" (${leadForm.company_name || 'شركة'}). القيمة المتوقعة: OMR ${leadForm.estimated_value}.`
          : `${repName} captured a new field lead: "${leadForm.contact_name}" (${leadForm.company_name || 'Client'}). Est: OMR ${leadForm.estimated_value}.`
      );

      setCaptureSuccess(true);
      setLeadForm({
        contact_name: '',
        company_name: '',
        cr_number: '',
        phone: '',
        email: '',
        source: 'Field Sales',
        interested_service: SERVICE_RATE_CARD[0].nameEn,
        department_id: SERVICE_RATE_CARD[0].dept,
        estimated_value: '150',
        priority: 'high',
        meeting_location: '',
        notes: ''
      });

      fetchSalesData(true);
      setTimeout(() => {
        setCaptureSuccess(false);
        setActiveTab('leads');
      }, 1500);

    } catch (err: any) {
      alert(err.message || 'Error saving lead');
    } finally {
      setIsCapturing(false);
    }
  };

  // Quick Status Change directly from card
  const handleQuickStatusChange = async (lead: SalesLead, newStatus: SalesLead['status']) => {
    try {
      const { error } = await supabase
        .from('crm_leads')
        .update({ status: newStatus, updated_at: new Date().toISOString() })
        .eq('id', lead.id);

      if (error) throw error;

      setLeads(prev => prev.map(l => l.id === lead.id ? { ...l, status: newStatus } : l));

      // Broadcast update to CRM & Manager
      await notifyCrmAndManager(
        isAr ? 'تحديث مرحلة الفرصة البيعية' : 'Lead Stage Updated',
        isAr
          ? `قام ${repName} بتحديث حالة العميل "${lead.contact_name}" إلى (${newStatus}).`
          : `${repName} updated status of "${lead.contact_name}" to (${newStatus}).`
      );

      if ((newStatus === 'accepted' || newStatus === 'won') && !lead.converted_client_id) {
        handleOpenConvert(lead);
      }
    } catch (err: any) {
      alert(err.message || 'Error updating status');
    }
  };

  // Open Convert Modal from an existing lead
  const handleOpenConvert = (lead: SalesLead) => {
    setIsDirectClientMode(false);
    setConvertModalLead(lead);

    const crMatch = lead.notes?.match(/CR Number:\s*(\d+)/i);
    const detectedCr = crMatch ? crMatch[1] : '';

    setConvertForm({
      company_name: lead.company_name || lead.contact_name,
      contact_person: lead.contact_name,
      cr_number: detectedCr,
      phone: lead.phone || '',
      email: lead.email || '',
      activity: lead.interested_service || SERVICE_RATE_CARD[0].nameEn,
      monthly_billing: String(lead.estimated_value || '150')
    });
    setCrCheckMessage(null);
    setShowConvertModal(true);
  };

  // Open Direct Client Registration (no prior lead)
  const handleOpenDirectRegister = () => {
    setIsDirectClientMode(true);
    setConvertModalLead(null);
    setConvertForm({
      company_name: '',
      contact_person: '',
      cr_number: '',
      phone: '',
      email: '',
      activity: SERVICE_RATE_CARD[0].nameEn,
      monthly_billing: '150'
    });
    setCrCheckMessage(null);
    setShowConvertModal(true);
  };

  // Submit Client Conversion or Direct Registration
  const handleConvertSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const company = convertForm.company_name.trim();
    const contact = convertForm.contact_person.trim();
    if (!company && !contact) return;

    setIsConverting(true);
    try {
      const billingNum = Number(convertForm.monthly_billing) || 0;
      const cleanCr = convertForm.cr_number.trim() || null;

      // 1. Insert into clients table
      const { data: newClient, error: clientErr } = await supabase
        .from('clients')
        .insert([{
          company_name: company || contact,
          contact_person: contact || company,
          cr_number: cleanCr,
          phone: convertForm.phone.trim() || null,
          email: convertForm.email.trim() || null,
          activity: convertForm.activity.trim() || null,
          monthly_billing: billingNum,
          source: 'sales',
          lead_id: convertModalLead?.id || null,
          assigned_employee_id: user?.id || null,
          compliance_status: 'compliant'
        }])
        .select()
        .single();

      if (clientErr) throw clientErr;
      await ensureCompanyDocumentFolder(newClient.id, company || contact);

      // 2. If converting an existing lead, mark status=accepted and link client ID
      if (convertModalLead) {
        await supabase
          .from('crm_leads')
          .update({
            status: 'accepted',
            converted_client_id: newClient.id,
            converted_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          })
          .eq('id', convertModalLead.id);
      }

      // 3. Insert onboarding task into client_jobs AND services (Operations)
      const serviceName = convertModalLead?.interested_service || convertForm.activity || 'Sales Client Onboarding';
      const serviceDept = convertModalLead?.department_id ||
        SERVICE_RATE_CARD.find(s => s.nameEn === serviceName)?.dept ||
        'audit';
      const onboardingDeadline = new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0];

      await Promise.allSettled([
        supabase.from('client_jobs').insert([{
          client_id: newClient.id,
          service_type: serviceName,
          billing_type: 'one_time',
          status: 'pending',
          amount: billingNum,
          vat_amount: +(billingNum * 0.05).toFixed(3),
          description: `New Client Onboarding task from Sales Rep ${repName}`,
          deadline: onboardingDeadline
        }]),
        supabase.from('services').insert([{
          client_id: newClient.id,
          title: serviceName,
          department_id: serviceDept,
          charge_amount: billingNum,
          budget: billingNum,
          duration_type: 'one_time',
          status: 'pending',
          notes: `Registered by Field Sales (${repName})`
        }])
      ]);

      // 4. Send notification to CRM & Managers
      await notifyCrmAndManager(
        isAr ? '🎉 عميل رسمي جديد من المبيعات' : '🎉 New Official Client from Field Sales',
        isAr
          ? `قام مندوب المبيعات ${repName} بتسجيل وتأكيد العميل "${newClient.company_name}" رسمياً في النظام!`
          : `Sales Rep ${repName} confirmed & registered client "${newClient.company_name}" into the system!`
      );

      setConvertSuccess(
        isAr
          ? `تم تسجيل العميل "${newClient.company_name}" بنجاح في قاعدة البيانات ومزامنته مع CRM!`
          : `Client "${newClient.company_name}" successfully registered & synced with CRM!`
      );

      setShowConvertModal(false);
      fetchSalesData(true);
      setTimeout(() => setConvertSuccess(null), 5000);

    } catch (err: any) {
      alert(err.message || 'Error converting client');
    } finally {
      setIsConverting(false);
    }
  };

  // Log Visit to Supabase `sales_visits` with Real-Time Notification & CRM Timeline Update
  const handleSaveVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!visitForm.client_name.trim()) return;

    setIsAddingVisit(true);
    try {
      const cleanName = visitForm.client_name.trim();
      const matchedLead = visitForm.lead_id
        ? leads.find(l => l.id === visitForm.lead_id)
        : leads.find(l =>
            (l.contact_name && l.contact_name.toLowerCase().includes(cleanName.toLowerCase())) ||
            (l.company_name && l.company_name.toLowerCase().includes(cleanName.toLowerCase()))
          );

      // 1. Insert real visit record into `sales_visits`
      const { data: savedVisit, error: visitErr } = await supabase
        .from('sales_visits')
        .insert([{
          rep_id: user?.id || null,
          rep_name: repName,
          lead_id: matchedLead?.id || null,
          client_name: cleanName,
          location: visitForm.location.trim() || 'Client Office',
          purpose: visitForm.purpose,
          outcome: visitForm.outcome,
          follow_up_date: visitForm.follow_up_date || null,
          notes: visitForm.notes.trim() || null
        }])
        .select()
        .single();

      if (visitErr) throw visitErr;

      // 2. Send live visit notification to CRM & Managers
      await notifyCrmAndManager(
        isAr ? '📍 زيارة ميدانية جديدة' : '📍 Field Visit Check-In',
        isAr
          ? `قام ${repName} بزيارة "${savedVisit.client_name}" (${savedVisit.purpose}) في (${savedVisit.location}). النتيجة: "${savedVisit.outcome}".`
          : `${repName} checked in at "${savedVisit.client_name}" (${savedVisit.purpose}) at ${savedVisit.location}. Outcome: "${savedVisit.outcome}".`
      );

      // 3. If linked or matching lead exists, append to lead's activity log in crm_leads
      if (matchedLead) {
        const { userNotes, meta } = parseLeadNotes(matchedLead.notes);
        const updatedLog = meta.activity_log || [];
        updatedLog.unshift({
          id: `act-${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: `Field Visit (${visitForm.purpose})`,
          details: `${savedVisit.outcome} at ${savedVisit.location}. Follow-up: ${savedVisit.follow_up_date || 'N/A'}`,
          author: repName
        });
        const newNotes = encodeLeadNotes(userNotes, { ...meta, activity_log: updatedLog });
        await supabase
          .from('crm_leads')
          .update({ notes: newNotes, updated_at: new Date().toISOString() })
          .eq('id', matchedLead.id);
      }

      setVisits(prev => [savedVisit as VisitRecord, ...prev]);
      setVisitForm({
        lead_id: '',
        client_name: '',
        location: '',
        purpose: 'New Service Pitch',
        outcome: 'Interested - Requesting Quotation',
        follow_up_date: new Date(Date.now() + 3 * 86400000).toISOString().split('T')[0],
        notes: ''
      });
      setShowVisitModal(false);
    } catch (err: any) {
      alert(err.message || 'Error saving field visit');
    } finally {
      setIsAddingVisit(false);
    }
  };

  // Open WhatsApp directly
  const handleOpenWhatsApp = (phoneStr?: string | null, clientName?: string) => {
    if (!phoneStr) return;
    const cleanPhone = phoneStr.replace(/[^0-9]/g, '');
    const msg = encodeURIComponent(
      isAr
        ? `مرحباً ${clientName || 'عزيزي العميل'}، تحياتنا من شركة ميسرة لخدمات تدقيق الحسابات والضرائب. يسعدنا متابعة طلبكم.`
        : `Hello ${clientName || 'Client'}, greetings from Maisarah Audit & Tax. We are following up regarding your requested services.`
    );
    window.open(`https://wa.me/${cleanPhone}?text=${msg}`, '_blank');
  };

  // Duplicate Phone / CR warning in Quick Lead Capture
  const duplicateLeadNotice = useMemo(() => {
    const cleanPhone = leadForm.phone.replace(/[^0-9]/g, '');
    const cleanCr = leadForm.cr_number.trim();
    if (cleanPhone.length < 6 && cleanCr.length < 7) return null;

    const match = leads.find(l => {
      const lp = (l.phone || '').replace(/[^0-9]/g, '');
      const phoneMatch = cleanPhone.length >= 6 && lp.length >= 6 && (lp.endsWith(cleanPhone.slice(-8)) || cleanPhone.endsWith(lp.slice(-8)));
      const crMatch = cleanCr.length === 7 && (l.notes || '').includes(cleanCr);
      return phoneMatch || crMatch;
    });
    if (!match) return null;
    return isAr
      ? `⚠️ تنبيه: توجد فرصة مسجلة مسبقاً لـ "${match.contact_name}" (${match.company_name || match.phone})`
      : `⚠️ Possible duplicate lead: "${match.contact_name}" (${match.company_name || match.phone}) is already in pipeline.`;
  }, [leads, leadForm.phone, leadForm.cr_number, isAr]);

  // 1-Click Request Quotation from CRM inside Lead Detail Drawer
  const handleRequestQuotation = async (lead: SalesLead) => {
    setIsSavingDetail(true);
    setDetailFeedback(null);
    try {
      const { userNotes, meta } = parseLeadNotes(lead.notes);
      const updatedLog = meta.activity_log || [];
      updatedLog.unshift({
        id: `act-${Date.now()}`,
        timestamp: new Date().toISOString(),
        action: 'Quotation Requested from CRM',
        details: `${repName} requested an official quotation for ${lead.interested_service} (Est. OMR ${lead.estimated_value}).`,
        author: repName
      });
      const newNotes = encodeLeadNotes(userNotes, { ...meta, activity_log: updatedLog });
      const nextStatus = (lead.status === 'new' || lead.status === 'contacted') ? 'consultation' : lead.status;

      const { error } = await supabase
        .from('crm_leads')
        .update({ status: nextStatus, notes: newNotes, updated_at: new Date().toISOString() })
        .eq('id', lead.id);
      if (error) throw error;

      await notifyCrmAndManager(
        isAr ? '📄 طلب عرض سعر من المبيعات' : '📄 Quotation Requested by Field Sales',
        isAr
          ? `طلب ${repName} إعداد عرض سعر للعميل "${lead.contact_name}" (${lead.company_name || 'شركة'}) لخدمة: ${lead.interested_service}.`
          : `${repName} requested a CRM quotation for "${lead.contact_name}" (${lead.company_name || 'Lead'}) — ${lead.interested_service}.`
      );

      const updatedLead = { ...lead, status: nextStatus as SalesLead['status'], notes: newNotes };
      setSelectedLead(updatedLead);
      setLeads(prev => prev.map(l => l.id === lead.id ? updatedLead : l));
      setDetailFeedback(isAr ? '✓ تم إرسال طلب عرض السعر إلى فريق CRM بنجاح!' : '✓ Quotation request sent to CRM team!');
    } catch (err: any) {
      alert(err.message || 'Failed to request quotation');
    } finally {
      setIsSavingDetail(false);
    }
  };

  // Append Field Note to Lead Timeline
  const handleAddLeadNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLead || !detailNoteInput.trim()) return;
    setIsSavingDetail(true);
    setDetailFeedback(null);
    try {
      const { userNotes, meta } = parseLeadNotes(selectedLead.notes);
      const updatedLog = meta.activity_log || [];
      updatedLog.unshift({
        id: `act-${Date.now()}`,
        timestamp: new Date().toISOString(),
        action: 'Field Sales Note',
        details: detailNoteInput.trim(),
        author: repName
      });
      const newNotes = encodeLeadNotes(userNotes, { ...meta, activity_log: updatedLog });
      const { error } = await supabase
        .from('crm_leads')
        .update({ notes: newNotes, updated_at: new Date().toISOString() })
        .eq('id', selectedLead.id);
      if (error) throw error;

      const updatedLead = { ...selectedLead, notes: newNotes };
      setSelectedLead(updatedLead);
      setLeads(prev => prev.map(l => l.id === selectedLead.id ? updatedLead : l));
      setDetailNoteInput('');
      setDetailFeedback(isAr ? '✓ تم حفظ الملاحظة' : '✓ Note added to timeline');
    } catch (err: any) {
      alert(err.message || 'Failed to add note');
    } finally {
      setIsSavingDetail(false);
    }
  };

  // My Leads vs Team Leads
  const myLeads = useMemo(() => {
    if (!user?.id) return leads;
    return leads.filter(l => l.assigned_to === user.id);
  }, [leads, user?.id]);

  // Filtered Leads
  const filteredLeads = useMemo(() => {
    const sourceList = scopeFilter === 'my' ? myLeads : leads;
    return sourceList.filter(l => {
      const matchSearch =
        l.contact_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        l.company_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        l.phone?.includes(searchQuery);
      const normalizedFilter = statusFilter === 'proposal_sent' ? ['proposal_sent', 'quoted'] :
        statusFilter === 'accepted' ? ['accepted', 'won'] : [statusFilter];
      const matchStatus = statusFilter === 'all' || normalizedFilter.includes(l.status);
      return matchSearch && matchStatus;
    });
  }, [leads, myLeads, scopeFilter, searchQuery, statusFilter]);

  // Target Metrics Calculations (scoped to rep's own leads)
  const metrics = useMemo(() => {
    const totalLeadsCount = myLeads.length;
    const wonLeads = myLeads.filter(l => l.status === 'accepted' || l.status === 'won');
    const pipelineValue = myLeads.reduce((acc, curr) => acc + (Number(curr.estimated_value) || 0), 0);
    const wonValue = wonLeads.reduce((acc, curr) => acc + (Number(curr.estimated_value) || 0), 0);
    const monthlyTargetOMR = repTargetOMR || 3000;
    const targetProgress = Math.min(100, Math.round((wonValue / monthlyTargetOMR) * 100));
    const estimatedCommission = Number((wonValue * ((repCommissionRate || 8) / 100)).toFixed(3));

    return {
      totalLeadsCount,
      wonCount: wonLeads.length,
      pipelineValue,
      wonValue,
      monthlyTargetOMR,
      targetProgress,
      estimatedCommission
    };
  }, [myLeads, repTargetOMR, repCommissionRate]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-24" dir={isAr ? 'rtl' : 'ltr'}>

      {/* ── Sales Specialist Header Banner ─────────────────────────────────── */}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-3 pb-1">
        <div className="bg-white border border-gray-200/80 rounded-2xl px-4 py-3 shadow-xs flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-brand-dark to-red-600 flex items-center justify-center text-white font-black text-sm shadow-md shadow-brand-dark/20">
              {repName.charAt(0).toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="text-sm font-black text-gray-900 leading-tight">{repName}</h1>
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              </div>
              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                {isAr ? 'المبيعات الميدانية • ميسرة' : 'Field Sales Specialist'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => fetchSalesData()}
              className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 rounded-xl text-gray-700 transition-all active:scale-95 flex items-center gap-1.5 text-xs font-bold"
              title={isAr ? 'تحديث البيانات' : 'Refresh'}
            >
              <RefreshCw size={14} className={loading ? 'animate-spin text-brand-dark' : 'text-gray-600'} />
              <span className="text-[11px] font-semibold">{isAr ? 'تحديث' : 'Refresh'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* ── Main Responsive Container ───────────────────────────────────────── */}
      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-2 pb-12 space-y-4">

        {/* ── Quick Stat Card ──────────────────────────────────────────────── */}
        <div className="bg-gradient-to-br from-slate-900 via-slate-800 to-brand-dark rounded-3xl p-5 text-white shadow-xl relative overflow-hidden">
          <div className="relative z-10 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-black uppercase text-amber-400 tracking-wider">
                {isAr ? 'الهدف الشهري المحقق' : 'Monthly Closed Won'}
              </span>
              <div className="text-2xl font-black mt-0.5 tracking-tight flex items-baseline gap-1">
                <span>OMR {metrics.wonValue.toFixed(3)}</span>
                <span className="text-[11px] text-slate-400 font-medium">/ {metrics.monthlyTargetOMR}</span>
              </div>
              <p className="text-[11px] text-slate-300 font-medium mt-1">
                {isAr ? `العمولة المتوقعة: OMR ${metrics.estimatedCommission}` : `Est. Commission: OMR ${metrics.estimatedCommission}`}
              </p>
            </div>

            {/* Circular Progress Indicator */}
            <div className="relative w-14 h-14 flex items-center justify-center bg-white/10 rounded-full border-2 border-emerald-400 shrink-0">
              <span className="text-xs font-black text-emerald-300">{metrics.targetProgress}%</span>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="w-full bg-white/10 rounded-full h-2 mt-4 overflow-hidden">
            <div
              className="bg-gradient-to-r from-amber-400 to-emerald-400 h-full rounded-full transition-all duration-500"
              style={{ width: `${metrics.targetProgress}%` }}
            />
          </div>
        </div>

        {/* ── Desktop Tab Navigation (Visible on Desktop / Hidden on Mobile) ── */}
        <div className="hidden lg:flex items-center gap-1.5 p-1.5 bg-white border border-gray-200/80 rounded-2xl shadow-xs">
          <button
            onClick={() => setActiveTab('leads')}
            className={`flex-1 py-2.5 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-2 transition-all cursor-pointer ${
              activeTab === 'leads'
                ? 'bg-brand-dark text-white shadow-md shadow-brand-dark/20'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
            }`}
          >
            <Users size={15} />
            <span>{isAr ? 'قائمة الفرص' : 'Leads'}</span>
            <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
              activeTab === 'leads' ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-700'
            }`}>
              {leads.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('capture')}
            className={`flex-1 py-2.5 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-2 transition-all cursor-pointer ${
              activeTab === 'capture'
                ? 'bg-brand-dark text-white shadow-md shadow-brand-dark/20'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
            }`}
          >
            <Plus size={15} />
            <span>{isAr ? 'إضافة سريعة (10 ثوانٍ)' : 'Quick Capture (10s)'}</span>
          </button>

          <button
            onClick={() => setActiveTab('visits')}
            className={`flex-1 py-2.5 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-2 transition-all cursor-pointer ${
              activeTab === 'visits'
                ? 'bg-brand-dark text-white shadow-md shadow-brand-dark/20'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
            }`}
          >
            <MapPin size={15} />
            <span>{isAr ? 'الزيارات الميدانية' : 'Field Visits'}</span>
            {visits.length > 0 && (
              <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                activeTab === 'visits' ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-700'
              }`}>
                {visits.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('rates')}
            className={`flex-1 py-2.5 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-2 transition-all cursor-pointer ${
              activeTab === 'rates'
                ? 'bg-brand-dark text-white shadow-md shadow-brand-dark/20'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
            }`}
          >
            <Bookmark size={15} />
            <span>{isAr ? 'قائمة الأسعار والخدمات' : 'Service Rates'}</span>
          </button>

          <button
            onClick={() => setActiveTab('targets')}
            className={`flex-1 py-2.5 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-2 transition-all cursor-pointer ${
              activeTab === 'targets'
                ? 'bg-brand-dark text-white shadow-md shadow-brand-dark/20'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
            }`}
          >
            <Target size={15} />
            <span>{isAr ? 'الأهداف والعمولة' : 'Targets & Commission'}</span>
          </button>
        </div>

        {/* ── TAB 1: LEADS LIST ────────────────────────────────────────────── */}
        {activeTab === 'leads' && (
          <div className="space-y-3">

            {/* Database / Permission Error Banner */}
            {loadError && (
              <div className="p-3.5 bg-rose-50 border border-rose-300 text-rose-900 rounded-2xl text-xs font-bold flex items-center justify-between gap-2 shadow-xs">
                <div className="flex items-center gap-2">
                  <AlertCircle size={18} className="text-rose-600 shrink-0" />
                  <span>{loadError}</span>
                </div>
                <button onClick={() => fetchSalesData()} className="px-2.5 py-1 bg-rose-100 hover:bg-rose-200 rounded-lg text-[10px] font-black uppercase">
                  {isAr ? 'إعادة المحاولة' : 'Retry'}
                </button>
              </div>
            )}

            {/* Convert / Sync Success Banner */}
            {convertSuccess && (
              <div className="p-3.5 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-2xl text-xs font-black flex items-center justify-between gap-2 shadow-xs">
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                  <span>{convertSuccess}</span>
                </div>
                <button onClick={() => setConvertSuccess(null)} className="text-emerald-700 hover:text-emerald-900"><X size={15} /></button>
              </div>
            )}

            {/* My Leads vs All Leads Scope Toggle */}
            <div className="flex items-center justify-between gap-2 bg-white border border-gray-200 rounded-2xl p-1 shadow-xs">
              <button
                type="button"
                onClick={() => setScopeFilter('my')}
                className={`flex-1 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  scopeFilter === 'my' ? 'bg-brand-dark text-white shadow-xs' : 'text-gray-600 hover:bg-gray-50'
                }`}
              >
                {isAr ? `فرصي (${myLeads.length})` : `My Leads (${myLeads.length})`}
              </button>
              <button
                type="button"
                onClick={() => setScopeFilter('all')}
                className={`flex-1 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  scopeFilter === 'all' ? 'bg-brand-dark text-white shadow-xs' : 'text-gray-600 hover:bg-gray-50'
                }`}
              >
                {isAr ? `كل فرص الفريق (${leads.length})` : `All Team Leads (${leads.length})`}
              </button>
            </div>

            {/* Search & Filter Bar */}
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search size={15} className={`absolute top-3 text-gray-400 ${isAr ? 'right-3' : 'left-3'}`} />
                <input
                  type="text"
                  placeholder={isAr ? 'بحث بالاسم، الشركة، الهاتف...' : 'Search leads, company, phone...'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className={`w-full py-2.5 bg-white border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark transition-all shadow-xs ${isAr ? 'pr-9 pl-3' : 'pl-9 pr-3'
                    }`}
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="bg-white border border-gray-200 rounded-2xl px-3 py-2.5 text-xs font-bold text-gray-700 outline-none focus:border-brand-dark shadow-xs"
              >
                <option value="all">{isAr ? 'الكل' : 'All'}</option>
                <option value="new">{isAr ? 'جديدة' : 'New'}</option>
                <option value="contacted">{isAr ? 'تم التواصل' : 'Contacted'}</option>
                <option value="consultation">{isAr ? 'استشارة' : 'Consultation'}</option>
                <option value="proposal_sent">{isAr ? 'تم تقديم عرض' : 'Proposal Sent'}</option>
                <option value="negotiation">{isAr ? 'تفاوض' : 'Negotiation'}</option>
                <option value="accepted">{isAr ? 'مقبولة (Won)' : 'Won / Accepted'}</option>
                <option value="lost">{isAr ? 'ملغاة' : 'Lost'}</option>
              </select>
            </div>

            {/* Quick Hero Dual Action Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                onClick={() => setActiveTab('capture')}
                className="py-3 bg-brand-dark hover:bg-red-800 text-white rounded-2xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-brand-dark/20 active:scale-98 transition-all cursor-pointer"
              >
                <Plus size={16} />
                <span>{isAr ? '+ إضافة فرصة سريعة (10 ثوانٍ)' : '+ Quick Add Lead (10s)'}</span>
              </button>

              <button
                onClick={handleOpenDirectRegister}
                className="py-3 bg-emerald-700 hover:bg-emerald-800 text-white rounded-2xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-emerald-700/20 active:scale-98 transition-all cursor-pointer"
              >
                <UserPlus size={16} />
                <span>{isAr ? '+ تسجيل عميل رسمي مباشر' : '+ Direct Register Client'}</span>
              </button>
            </div>

            {/* Leads Cards Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {loading ? (
                <div className="py-12 flex justify-center"><div className="w-8 h-8 rounded-full border-2 border-brand-dark border-t-transparent animate-spin" /></div>
              ) : filteredLeads.length === 0 ? (
                <div className="bg-white rounded-3xl p-8 text-center border border-gray-200 text-gray-400">
                  <Users size={32} className="mx-auto mb-2 opacity-30" />
                  <p className="text-xs font-bold">{isAr ? 'لا توجد فرص مطابقة' : 'No matching leads found'}</p>
                </div>
              ) : (
                filteredLeads.map((lead) => {
                  const isWon = lead.status === 'accepted' || lead.status === 'won';
                  const quote = quotationsMap[lead.id];
                  return (
                    <div
                      key={lead.id}
                      className="bg-white border border-gray-200/90 hover:border-brand-dark/40 rounded-3xl p-4 shadow-xs hover:shadow-md transition-all space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 mb-0.5">
                            <h3 className="font-black text-xs text-gray-900 truncate">{lead.contact_name}</h3>
                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider ${
                              isWon ? 'bg-emerald-100 text-emerald-700' :
                              lead.status === 'quoted' || lead.status === 'proposal_sent' ? 'bg-amber-100 text-amber-700' :
                              lead.status === 'negotiation' ? 'bg-purple-100 text-purple-700' :
                              lead.status === 'lost' || lead.status === 'rejected' ? 'bg-rose-100 text-rose-700' :
                              'bg-blue-100 text-blue-700'
                            }`}>
                              {lead.status}
                            </span>
                          </div>
                          {lead.company_name && (
                            <p className="text-[11px] font-bold text-gray-500 flex items-center gap-1">
                              <Building2 size={12} className="text-gray-400 shrink-0" />
                              <span className="truncate">{lead.company_name}</span>
                            </p>
                          )}
                        </div>

                        <div className="text-end shrink-0">
                          <span className="text-xs font-black text-brand-dark">OMR {Number(lead.estimated_value || 0).toFixed(0)}</span>
                          <p className="text-[9px] text-gray-400 font-bold">{new Date(lead.created_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}</p>
                        </div>
                      </div>

                      {/* Official Registered Client Indicator */}
                      {lead.converted_client_id && (
                        <div className="flex items-center gap-1.5 text-[10px] font-black bg-emerald-50 text-emerald-800 border border-emerald-200/90 px-3 py-1.5 rounded-xl">
                          <CheckCircle size={13} className="text-emerald-600 shrink-0" />
                          <span>{isAr ? '✓ عميل رسمي مسجل في النظام ومزامن مع CRM' : '✓ Official Registered Client in CRM'}</span>
                        </div>
                      )}

                      {/* Linked Quotation Summary Badge (if CRM generated quote) */}
                      {quote && (
                        <div className="flex items-center justify-between text-[10px] font-bold bg-amber-50/80 border border-amber-200 text-amber-900 px-3 py-1.5 rounded-xl">
                          <div className="flex items-center gap-1.5 truncate">
                            <FileText size={12} className="text-amber-600 shrink-0" />
                            <span className="font-mono font-black">{quote.quotation_number || 'Quotation'}</span>
                            <span>•</span>
                            <span>OMR {Number(quote.total_amount || 0).toFixed(0)}</span>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider ${
                            quote.status === 'approved' || quote.status === 'accepted'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}>
                            {quote.status}
                          </span>
                        </div>
                      )}

                      {/* Service Tag */}
                      <div className="flex items-center gap-1.5 text-[10px] font-bold bg-gray-50 text-gray-600 px-3 py-1.5 rounded-xl">
                        <Sparkles size={11} className="text-amber-500 shrink-0" />
                        <span className="truncate">{lead.interested_service}</span>
                      </div>

                      {/* Stage Quick Switcher */}
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-gray-100">
                        <span className="text-[10px] font-black text-gray-400 uppercase tracking-wider">
                          {isAr ? 'المرحلة:' : 'Stage:'}
                        </span>
                        <select
                          value={lead.status === 'quoted' ? 'proposal_sent' : lead.status === 'won' ? 'accepted' : lead.status}
                          onChange={(e) => handleQuickStatusChange(lead, e.target.value as any)}
                          className={`text-[10px] font-black py-1 px-2.5 rounded-xl border outline-none cursor-pointer transition-all ${
                            isWon ? 'bg-emerald-50 border-emerald-300 text-emerald-800' :
                            lead.status === 'quoted' || lead.status === 'proposal_sent' ? 'bg-amber-50 border-amber-300 text-amber-800' :
                            lead.status === 'negotiation' ? 'bg-purple-50 border-purple-300 text-purple-800' :
                            lead.status === 'contacted' || lead.status === 'consultation' ? 'bg-blue-50 border-blue-300 text-blue-800' :
                            lead.status === 'rejected' || lead.status === 'lost' ? 'bg-rose-50 border-rose-300 text-rose-800' :
                            'bg-gray-50 border-gray-200 text-gray-700'
                          }`}
                        >
                          <option value="new">{isAr ? 'جديدة (New)' : 'New'}</option>
                          <option value="contacted">{isAr ? 'تم التواصل (Contacted)' : 'Contacted'}</option>
                          <option value="consultation">{isAr ? 'استشارة (Consultation)' : 'Consultation'}</option>
                          <option value="proposal_sent">{isAr ? 'تم تقديم عرض (Proposal Sent)' : 'Proposal Sent'}</option>
                          <option value="negotiation">{isAr ? 'تفاوض (Negotiation)' : 'Negotiation'}</option>
                          <option value="accepted">{isAr ? 'صفقة رابحة (Won)' : 'Won / Accepted'}</option>
                          <option value="lost">{isAr ? 'ملغاة (Lost)' : 'Lost'}</option>
                        </select>
                      </div>

                      {/* 1-Click Convert to Client Button (if not already converted) */}
                      {!lead.converted_client_id && (
                        <button
                          onClick={() => handleOpenConvert(lead)}
                          className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-black flex items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer"
                        >
                          <UserCheck size={13} />
                          <span>{isAr ? 'تحويل إلى عميل رسمي وتسجيل' : 'Convert & Register Client'}</span>
                        </button>
                      )}

                      {/* Action Bar (1-Click Call, WhatsApp & Details) */}
                      <div className="flex items-center gap-2 pt-1">
                        {lead.phone ? (
                          <>
                            <a
                              href={`tel:${lead.phone}`}
                              className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-[11px] font-black flex items-center justify-center gap-1.5 transition-all"
                            >
                              <Phone size={13} className="text-slate-600" />
                              <span>{isAr ? 'اتصال' : 'Call'}</span>
                            </a>

                            <button
                              onClick={() => handleOpenWhatsApp(lead.phone, lead.contact_name)}
                              className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-black flex items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer"
                            >
                              <MessageCircle size={13} />
                              <span>WhatsApp</span>
                            </button>
                          </>
                        ) : (
                          <span className="flex-1 text-[10px] text-gray-400 font-medium py-1">
                            {isAr ? 'لا يوجد رقم هاتف مسجل' : 'No phone number'}
                          </span>
                        )}

                        <button
                          onClick={() => {
                            setSelectedLead(lead);
                            setDetailNoteInput('');
                            setDetailFeedback(null);
                          }}
                          className="px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-xl text-[11px] font-black flex items-center justify-center gap-1 transition-all cursor-pointer"
                          title={isAr ? 'التفاصيل وطلب عرض سعر' : 'Details & Quote Request'}
                        >
                          <FileText size={13} className="text-brand-dark" />
                          <span>{isAr ? 'التفاصيل' : 'Details'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* ── TAB 2: FAST LEAD CAPTURE (10-SECOND FORM) ────────────────────── */}
        {activeTab === 'capture' && (
          <div className="max-w-2xl mx-auto bg-white border border-gray-200 rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-red-50 text-brand-dark rounded-xl font-black">
                  <Plus size={18} />
                </div>
                <div>
                  <h2 className="font-black text-sm text-gray-900">{isAr ? 'تسجيل فرصة عميل جديدة' : 'Quick Lead Capture'}</h2>
                  <p className="text-[10px] text-gray-400 font-bold">{isAr ? 'مزامنة فورية مع CRM والمدير' : 'Instant CRM & Manager Sync'}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleDetectLocation}
                className="px-2.5 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-[10px] font-black flex items-center gap-1 transition-all"
                title={isAr ? 'تحديد الموقع الحالي' : 'Auto GPS Location'}
              >
                <Navigation size={12} className="text-brand-dark" />
                <span>GPS</span>
              </button>
            </div>

            {captureSuccess && (
              <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs font-black flex items-center gap-2 animate-fade-in">
                <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                <span>{isAr ? 'تم حفظ الفرصة بنجاح وإرسال التنبيه للمدير!' : 'Lead captured & synced to CRM successfully!'}</span>
              </div>
            )}

            <form onSubmit={handleCaptureSubmit} className="space-y-3.5">

              {/* Contact Name */}
              <div>
                <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">
                  {isAr ? 'اسم العميل / المسؤول *' : 'Contact Person Name *'}
                </label>
                <input
                  required
                  type="text"
                  placeholder={isAr ? 'مثال: سالم العامري' : 'e.g., Salim Al-Amri'}
                  value={leadForm.contact_name}
                  onChange={(e) => setLeadForm(prev => ({ ...prev, contact_name: e.target.value }))}
                  className="w-full p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark focus:bg-white transition-all"
                />
              </div>

              {/* Company & 7-Digit CR */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">
                    {isAr ? 'اسم الشركة / المؤسسة' : 'Company Name'}
                  </label>
                  <input
                    type="text"
                    placeholder={isAr ? 'مؤسسة مسقط للحلول' : 'Company LLC'}
                    value={leadForm.company_name}
                    onChange={(e) => setLeadForm(prev => ({ ...prev, company_name: e.target.value }))}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark focus:bg-white transition-all"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">
                    {isAr ? 'السجل التجاري (7 أرقام)' : 'CR Number (7-Digits)'}
                  </label>
                  <input
                    type="text"
                    maxLength={7}
                    placeholder="1234567"
                    value={leadForm.cr_number}
                    onChange={(e) => setLeadForm(prev => ({ ...prev, cr_number: e.target.value.replace(/[^0-9]/g, '') }))}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-mono font-bold outline-none focus:border-brand-dark focus:bg-white transition-all"
                  />
                </div>
              </div>

              {/* Phone & Email */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">
                    {isAr ? 'رقم الهاتف / الواتساب *' : 'Phone / WhatsApp *'}
                  </label>
                  <PhoneInputWithCode
                    required
                    value={leadForm.phone}
                    onChange={(val) => setLeadForm(prev => ({ ...prev, phone: val }))}
                    selectClassName="px-2.5 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark focus:bg-white shrink-0 cursor-pointer"
                    inputClassName="flex-1 min-w-0 p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-mono font-bold outline-none focus:border-brand-dark focus:bg-white transition-all"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">
                    {isAr ? 'البريد الإلكتروني (اختياري)' : 'Email (Optional)'}
                  </label>
                  <input
                    type="email"
                    placeholder="contact@company.om"
                    value={leadForm.email}
                    onChange={(e) => setLeadForm(prev => ({ ...prev, email: e.target.value }))}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark focus:bg-white transition-all"
                  />
                </div>
              </div>

              {/* Live Duplicate Phone / CR Notice */}
              {duplicateLeadNotice && (
                <div className="p-2.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl text-[11px] font-bold flex items-center gap-2">
                  <AlertCircle size={15} className="text-amber-600 shrink-0" />
                  <span>{duplicateLeadNotice}</span>
                </div>
              )}

              {/* Source & Priority */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">
                    {isAr ? 'مصدر الفرصة' : 'Lead Source'}
                  </label>
                  <select
                    value={leadForm.source}
                    onChange={(e) => setLeadForm(prev => ({ ...prev, source: e.target.value }))}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark focus:bg-white transition-all"
                  >
                    <option value="Field Sales">{isAr ? 'زيارة ميدانية' : 'Field Visit'}</option>
                    <option value="Walk-in">{isAr ? 'حضور مباشر' : 'Walk-in'}</option>
                    <option value="Referral">{isAr ? 'توصية / إحالة' : 'Referral'}</option>
                    <option value="Cold Call">{isAr ? 'اتصال مباشر' : 'Cold Call'}</option>
                    <option value="Networking">{isAr ? 'فعاليات وشبكات' : 'Networking / Event'}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">
                    {isAr ? 'الأولوية' : 'Priority'}
                  </label>
                  <select
                    value={leadForm.priority}
                    onChange={(e) => setLeadForm(prev => ({ ...prev, priority: e.target.value as any }))}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark focus:bg-white transition-all"
                  >
                    <option value="low">{isAr ? 'منخفضة' : 'Low'}</option>
                    <option value="medium">{isAr ? 'متوسطة' : 'Medium'}</option>
                    <option value="high">{isAr ? 'عالية' : 'High'}</option>
                    <option value="urgent">{isAr ? 'عاجلة' : 'Urgent'}</option>
                  </select>
                </div>
              </div>

              {/* Service & Budget */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">
                    {isAr ? 'الخدمة المطلوبة' : 'Interested Service'}
                  </label>
                  <select
                    value={leadForm.interested_service}
                    onChange={(e) => {
                      const selected = SERVICE_RATE_CARD.find(s => s.nameEn === e.target.value);
                      setLeadForm(prev => ({
                        ...prev,
                        interested_service: e.target.value,
                        department_id: selected?.dept || 'audit'
                      }));
                    }}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark focus:bg-white transition-all"
                  >
                    {SERVICE_RATE_CARD.map(s => (
                      <option key={s.id} value={s.nameEn}>
                        {isAr ? s.nameAr : s.nameEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">
                    {isAr ? 'القيمة المتوقعة (OMR)' : 'Estimated Value (OMR)'}
                  </label>
                  <input
                    type="number"
                    value={leadForm.estimated_value}
                    onChange={(e) => setLeadForm(prev => ({ ...prev, estimated_value: e.target.value }))}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark focus:bg-white transition-all"
                  />
                </div>
              </div>

              {/* Location & Quick Notes */}
              <div>
                <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">
                  {isAr ? 'ملاحظة المقابلة / الموقع' : 'Meeting Location & Quick Notes'}
                </label>
                <textarea
                  rows={2}
                  placeholder={isAr ? 'العميل مهتم بالتوقيع الأسبوع القادم، تم اللقاء في مجمع السيب...' : 'Client needs quick audit report before month end...'}
                  value={leadForm.notes}
                  onChange={(e) => setLeadForm(prev => ({ ...prev, notes: e.target.value }))}
                  className="w-full p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-medium outline-none focus:border-brand-dark focus:bg-white resize-none transition-all"
                />
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isCapturing}
                className="w-full py-4 bg-brand-dark hover:bg-red-800 text-white rounded-2xl font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 shadow-xl shadow-brand-dark/20 transition-all cursor-pointer"
              >
                {isCapturing ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    <Send size={15} />
                    <span>{isAr ? 'حفظ وإرسال إلى CRM فوراً' : 'Save & Sync to CRM Now'}</span>
                  </>
                )}
              </button>
            </form>
          </div>
        )}

        {/* ── TAB 3: VISITS & SITE CHECK-INS ──────────────────────────────── */}
        {activeTab === 'visits' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-black text-sm text-gray-900">{isAr ? 'سجل الزيارات الميدانية' : 'Client Visits Log'}</h2>
                <p className="text-[10px] text-gray-400 font-bold">{isAr ? 'توثيق نتائج المقابلات' : 'Field check-ins & outcomes'}</p>
              </div>

              <button
                onClick={() => setShowVisitModal(true)}
                className="px-3 py-2 bg-brand-dark text-white rounded-xl text-xs font-black flex items-center gap-1 shadow-xs cursor-pointer"
              >
                <Plus size={14} />
                <span>{isAr ? 'تسجيل زيارة' : 'Log Visit'}</span>
              </button>
            </div>

            {/* Visit Modal */}
            {showVisitModal && (
              <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
                <div className="bg-white rounded-3xl p-5 max-w-md w-full space-y-3 shadow-2xl animate-scale-up max-h-[90vh] overflow-y-auto">
                  <div className="flex items-center justify-between pb-2 border-b border-gray-100">
                    <h3 className="font-black text-xs text-gray-900">{isAr ? 'تسجيل زيارة عميل جديدة' : 'Record Client Visit'}</h3>
                    <button onClick={() => setShowVisitModal(false)} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>
                  </div>

                  <form onSubmit={handleSaveVisit} className="space-y-3">
                    <div>
                      <label className="block text-[10px] font-bold text-gray-400 mb-1">{isAr ? 'ربط بفرصة موجودة (اختياري)' : 'Link Existing Lead (Optional)'}</label>
                      <select
                        value={visitForm.lead_id}
                        onChange={(e) => {
                          const selectedId = e.target.value;
                          const found = leads.find(l => l.id === selectedId);
                          setVisitForm(prev => ({
                            ...prev,
                            lead_id: selectedId,
                            client_name: found ? (found.company_name || found.contact_name) : prev.client_name
                          }));
                        }}
                        className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none"
                      >
                        <option value="">{isAr ? '-- عميل / فرصة غير مرتبطة --' : '-- Walk-in / Unlinked Client --'}</option>
                        {leads.map(l => (
                          <option key={l.id} value={l.id}>
                            {l.company_name ? `${l.company_name} (${l.contact_name})` : l.contact_name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-gray-400 mb-1">{isAr ? 'اسم العميل / الشركة *' : 'Client / Company *'}</label>
                      <input
                        required
                        type="text"
                        value={visitForm.client_name}
                        onChange={(e) => setVisitForm(prev => ({ ...prev, client_name: e.target.value }))}
                        className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-[10px] font-bold text-gray-400">{isAr ? 'الموقع' : 'Location'}</label>
                        <button
                          type="button"
                          onClick={handleDetectLocation}
                          className="text-[10px] font-black text-brand-dark hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <Navigation size={10} /> GPS
                        </button>
                      </div>
                      <input
                        type="text"
                        placeholder="Muscat, Al Khuwair..."
                        value={visitForm.location}
                        onChange={(e) => setVisitForm(prev => ({ ...prev, location: e.target.value }))}
                        className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-gray-400 mb-1">{isAr ? 'غرض الزيارة' : 'Visit Purpose'}</label>
                        <select
                          value={visitForm.purpose}
                          onChange={(e) => setVisitForm(prev => ({ ...prev, purpose: e.target.value }))}
                          className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none"
                        >
                          <option value="New Service Pitch">{isAr ? 'عرض خدمات جديدة' : 'New Service Pitch'}</option>
                          <option value="Quotation Follow-up">{isAr ? 'متابعة عرض سعر' : 'Quotation Follow-up'}</option>
                          <option value="Document Collection">{isAr ? 'استلام مستندات' : 'Document Collection'}</option>
                          <option value="Contract Signing">{isAr ? 'توقيع عقد' : 'Contract Signing'}</option>
                          <option value="Account Review">{isAr ? 'مراجعة حساب' : 'Account Review'}</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-gray-400 mb-1">{isAr ? 'تاريخ المتابعة القادم' : 'Follow-up Date'}</label>
                        <input
                          type="date"
                          value={visitForm.follow_up_date}
                          onChange={(e) => setVisitForm(prev => ({ ...prev, follow_up_date: e.target.value }))}
                          className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-gray-400 mb-1">{isAr ? 'نتيجة المقابلة' : 'Meeting Outcome'}</label>
                      <select
                        value={visitForm.outcome}
                        onChange={(e) => setVisitForm(prev => ({ ...prev, outcome: e.target.value }))}
                        className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none"
                      >
                        <option value="Interested - Requesting Quotation">{isAr ? 'مهتم - بانتظار عرض سعر' : 'Interested - Needs Quote'}</option>
                        <option value="Follow-up Meeting Scheduled">{isAr ? 'تحديد موعد متابعة قادم' : 'Follow-up Scheduled'}</option>
                        <option value="Deal Closed Won">{isAr ? 'تم إغلاق الصفقة بنجاح' : 'Deal Closed Won'}</option>
                        <option value="Not Interested Currently">{isAr ? 'غير مهتم حالياً' : 'Not Interested'}</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-gray-400 mb-1">{isAr ? 'ملاحظات الزيارة' : 'Visit Notes'}</label>
                      <textarea
                        rows={2}
                        placeholder={isAr ? 'تفاصيل إضافية...' : 'Summary of client discussion...'}
                        value={visitForm.notes}
                        onChange={(e) => setVisitForm(prev => ({ ...prev, notes: e.target.value }))}
                        className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium outline-none resize-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isAddingVisit}
                      className="w-full py-3 bg-brand-dark text-white rounded-xl font-black text-xs uppercase flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {isAddingVisit ? (
                        <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      ) : (
                        <span>{isAr ? 'حفظ الزيارة' : 'Save Visit'}</span>
                      )}
                    </button>
                  </form>
                </div>
              </div>
            )}

            {/* Visits List */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {visits.length === 0 ? (
                <div className="bg-white rounded-3xl p-8 text-center border border-gray-200 text-gray-400 text-xs font-bold">
                  {isAr ? 'لا توجد زيارات مسجلة حتى الآن' : 'No visits recorded yet'}
                </div>
              ) : (
                visits.map(v => (
                  <div key={v.id} className="bg-white border border-gray-200 rounded-2xl p-3.5 shadow-xs space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="font-black text-xs text-gray-900 truncate">{v.client_name}</h4>
                      <span className="text-[10px] font-bold text-gray-400 shrink-0">
                        {new Date(v.created_at).toLocaleDateString([], { month: 'short', day: 'numeric' })} • {new Date(v.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-gray-500">
                      <span className="flex items-center gap-1">
                        <MapPin size={11} className="text-brand-dark shrink-0" />
                        {v.location}
                      </span>
                      {v.purpose && (
                        <span className="px-2 py-0.5 bg-blue-50 text-blue-700 rounded-md">{v.purpose}</span>
                      )}
                      {v.follow_up_date && (
                        <span className="px-2 py-0.5 bg-amber-50 text-amber-800 rounded-md flex items-center gap-1">
                          <Calendar size={10} /> {v.follow_up_date}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-black bg-slate-50 text-slate-700 px-2.5 py-1 rounded-lg">
                      {v.outcome}
                    </div>
                    {v.notes && (
                      <p className="text-[11px] text-gray-500 font-medium">{v.notes}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* ── TAB 4: RATE CARD / SERVICE CATALOG ──────────────────────────── */}
        {activeTab === 'rates' && (
          <div className="space-y-3">
            <div className="relative">
              <Search size={15} className={`absolute top-3 text-gray-400 ${isAr ? 'right-3' : 'left-3'}`} />
              <input
                type="text"
                placeholder={isAr ? 'بحث في دليل الخدمات والأسعار...' : 'Search services rate card...'}
                value={rateSearch}
                onChange={(e) => setRateSearch(e.target.value)}
                className={`w-full py-2.5 bg-white border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark shadow-xs ${isAr ? 'pr-9 pl-3' : 'pl-9 pr-3'
                  }`}
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {SERVICE_RATE_CARD
                .filter(s => s.nameEn.toLowerCase().includes(rateSearch.toLowerCase()) || s.nameAr.includes(rateSearch))
                .map(srv => (
                  <div key={srv.id} className="bg-white border border-gray-200 rounded-3xl p-4 shadow-xs space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-black text-xs text-gray-900">{isAr ? srv.nameAr : srv.nameEn}</h3>
                        <span className="text-[9px] font-black uppercase text-brand-dark tracking-wider">{srv.dept} Department</span>
                      </div>
                      <div className="bg-emerald-50 text-emerald-800 border border-emerald-200 px-2.5 py-1 rounded-xl text-xs font-black">
                        OMR {srv.priceOMR}
                      </div>
                    </div>

                    <div className="text-[11px] text-gray-500 font-medium space-y-0.5 pt-1 border-t border-gray-100">
                      <p>⏱️ <span className="font-bold">{isAr ? 'المدة التقديرية:' : 'Turnaround:'}</span> {srv.turnaround}</p>
                      <p>📋 <span className="font-bold">{isAr ? 'المستندات المطلوبة:' : 'Req. Docs:'}</span> {srv.docs}</p>
                    </div>

                    <div className="pt-2">
                      <button
                        onClick={() => {
                          setLeadForm(prev => ({
                            ...prev,
                            interested_service: srv.nameEn,
                            department_id: srv.dept
                          }));
                          setActiveTab('capture');
                        }}
                        className="w-full py-2 bg-slate-50 hover:bg-brand-dark hover:text-white text-slate-700 rounded-xl text-[11px] font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <Plus size={13} />
                        <span>{isAr ? 'تسجيل فرصة بهذه الخدمة' : 'Capture Lead for this Service'}</span>
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* ── TAB 5: MY TARGETS & COMMISSIONS ──────────────────────────────── */}
        {activeTab === 'targets' && (
          <div className="space-y-3">
            <div className="bg-white border border-gray-200 rounded-3xl p-5 shadow-xs space-y-4">
              <h2 className="font-black text-sm text-gray-900 flex items-center gap-2">
                <Target className="text-brand-dark" size={18} />
                <span>{isAr ? 'أداء المبيعات والعمولات' : 'Sales Target & Commission'}</span>
              </h2>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3 bg-slate-50 rounded-2xl text-center">
                  <p className="text-[10px] font-bold text-gray-400 uppercase">{isAr ? 'إجمالي الفرص' : 'Total Leads'}</p>
                  <p className="text-xl font-black text-gray-900 mt-1">{metrics.totalLeadsCount}</p>
                </div>

                <div className="p-3 bg-emerald-50 rounded-2xl text-center">
                  <p className="text-[10px] font-bold text-emerald-600 uppercase">{isAr ? 'الصفقات المغلقة' : 'Won Deals'}</p>
                  <p className="text-xl font-black text-emerald-700 mt-1">{metrics.wonCount}</p>
                </div>

                <div className="p-3 bg-blue-50 rounded-2xl text-center">
                  <p className="text-[10px] font-bold text-blue-600 uppercase">{isAr ? 'قيمة الأنبوب' : 'Pipeline OMR'}</p>
                  <p className="text-base font-black text-blue-800 mt-1">{metrics.pipelineValue.toFixed(0)}</p>
                </div>

                <div className="p-3 bg-amber-50 rounded-2xl text-center">
                  <p className="text-[10px] font-bold text-amber-600 uppercase">{isAr ? 'العمولة المتوقعة' : 'Commission OMR'}</p>
                  <p className="text-base font-black text-amber-800 mt-1">{metrics.estimatedCommission.toFixed(3)}</p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── CONVERT LEAD TO CLIENT / DIRECT REGISTER MODAL ────────────────── */}
        {showConvertModal && (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-xs">
            <div className="bg-white rounded-3xl p-6 max-w-md w-full space-y-4 shadow-2xl animate-scale-up border border-gray-100 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                <div className="flex items-center gap-2">
                  <div className="p-2 bg-emerald-50 text-emerald-700 rounded-xl font-black">
                    <UserCheck size={20} />
                  </div>
                  <div>
                    <h3 className="font-black text-sm text-gray-900">
                      {isDirectClientMode
                        ? (isAr ? 'تسجيل عميل رسمي جديد' : 'Direct Client Registration')
                        : (isAr ? 'تحويل الفرصة إلى عميل رسمي' : 'Convert Lead to Official Client')}
                    </h3>
                    <p className="text-[10px] text-gray-400 font-bold">
                      {isAr ? 'مزامنة فورية مع قاعدة بيانات CRM والعمليات' : 'Instant Sync with CRM & Operations'}
                    </p>
                  </div>
                </div>
                <button onClick={() => setShowConvertModal(false)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
              </div>

              <form onSubmit={handleConvertSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">
                    {isAr ? 'اسم الشركة / المنشأة *' : 'Company Name *'}
                  </label>
                  <input
                    required
                    type="text"
                    placeholder={isAr ? 'شركة مسقط للحلول ش.م.م' : 'Company Name LLC'}
                    value={convertForm.company_name}
                    onChange={(e) => setConvertForm(prev => ({ ...prev, company_name: e.target.value }))}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark focus:bg-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">
                      {isAr ? 'السجل التجاري (7 أرقام)' : 'CR Number (7-Digits)'}
                    </label>
                    <input
                      type="text"
                      maxLength={7}
                      placeholder="1234567"
                      value={convertForm.cr_number}
                      onChange={(e) => setConvertForm(prev => ({ ...prev, cr_number: e.target.value.replace(/[^0-9]/g, '') }))}
                      className="w-full p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-mono font-bold outline-none focus:border-brand-dark focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">
                      {isAr ? 'الشخص المسؤول *' : 'Contact Person *'}
                    </label>
                    <input
                      required
                      type="text"
                      placeholder={isAr ? 'سالم العامري' : 'Salim Al-Amri'}
                      value={convertForm.contact_person}
                      onChange={(e) => setConvertForm(prev => ({ ...prev, contact_person: e.target.value }))}
                      className="w-full p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark focus:bg-white"
                    />
                  </div>
                </div>

                {/* Live Duplicate / Valid CR Status */}
                {crCheckMessage && (
                  <div className={`p-2.5 rounded-xl text-[11px] font-black flex items-center gap-1.5 ${
                    crCheckMessage.includes('⚠️') ? 'bg-amber-50 text-amber-800 border border-amber-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  }`}>
                    <span>{crCheckMessage}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">
                      {isAr ? 'رقم الهاتف / الواتساب' : 'Phone / WhatsApp'}
                    </label>
                    <PhoneInputWithCode
                      value={convertForm.phone}
                      onChange={(val) => setConvertForm(prev => ({ ...prev, phone: val }))}
                      selectClassName="px-2 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark focus:bg-white shrink-0 cursor-pointer"
                      inputClassName="flex-1 min-w-0 p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-mono font-bold outline-none focus:border-brand-dark focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">
                      {isAr ? 'البريد الإلكتروني' : 'Email Address'}
                    </label>
                    <input
                      type="email"
                      placeholder="client@company.om"
                      value={convertForm.email}
                      onChange={(e) => setConvertForm(prev => ({ ...prev, email: e.target.value }))}
                      className="w-full p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark focus:bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">
                      {isAr ? 'الخدمة / النشاط' : 'Service / Activity'}
                    </label>
                    <select
                      value={convertForm.activity}
                      onChange={(e) => setConvertForm(prev => ({ ...prev, activity: e.target.value }))}
                      className="w-full p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark focus:bg-white"
                    >
                      {SERVICE_RATE_CARD.map(s => (
                        <option key={s.id} value={s.nameEn}>{isAr ? s.nameAr : s.nameEn}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">
                      {isAr ? 'قيمة العقد / الفاتورة (OMR)' : 'Contract Value (OMR)'}
                    </label>
                    <input
                      type="number"
                      value={convertForm.monthly_billing}
                      onChange={(e) => setConvertForm(prev => ({ ...prev, monthly_billing: e.target.value }))}
                      className="w-full p-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none focus:border-brand-dark focus:bg-white"
                    />
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={isConverting}
                    className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/25 transition-all cursor-pointer"
                  >
                    {isConverting ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <>
                        <Check size={16} />
                        <span>{isAr ? 'تأكيد التسجيل والمزامنة مع CRM فوراً' : 'Confirm Registration & Sync to CRM'}</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ── LEAD DETAIL & QUOTE REQUEST DRAWER ───────────────────────────── */}
        {selectedLead && (() => {
          const { userNotes, meta } = parseLeadNotes(selectedLead.notes);
          const activityLog = meta.activity_log || [];
          const quote = quotationsMap[selectedLead.id];
          return (
            <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-xs">
              <div className="bg-white rounded-3xl p-5 sm:p-6 max-w-lg w-full space-y-4 shadow-2xl animate-scale-up border border-gray-100 max-h-[90vh] overflow-y-auto">
                <div className="flex items-start justify-between gap-2 pb-3 border-b border-gray-100">
                  <div>
                    <h3 className="font-black text-sm text-gray-900">{selectedLead.contact_name}</h3>
                    <p className="text-[11px] font-bold text-gray-500">
                      {selectedLead.company_name || (isAr ? 'عميل فردي / بدون شركة' : 'Individual / Prospect')} • {selectedLead.source}
                    </p>
                  </div>
                  <button onClick={() => setSelectedLead(null)} className="text-gray-400 hover:text-gray-600 cursor-pointer"><X size={18} /></button>
                </div>

                {detailFeedback && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs font-black">
                    {detailFeedback}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 bg-slate-50 p-3.5 rounded-2xl text-xs">
                  <div>
                    <span className="text-[10px] font-bold text-gray-400 block">{isAr ? 'الهاتف' : 'Phone'}</span>
                    <span className="font-mono font-black text-gray-800">{selectedLead.phone || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-gray-400 block">{isAr ? 'البريد الإلكتروني' : 'Email'}</span>
                    <span className="font-bold text-gray-800 truncate block">{selectedLead.email || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-gray-400 block">{isAr ? 'الخدمة المطلوبة' : 'Service'}</span>
                    <span className="font-bold text-gray-800">{selectedLead.interested_service}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-gray-400 block">{isAr ? 'القيمة المتوقعة' : 'Est. Value'}</span>
                    <span className="font-black text-brand-dark">OMR {Number(selectedLead.estimated_value || 0).toFixed(0)}</span>
                  </div>
                </div>

                {userNotes && (
                  <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl p-3 text-xs text-amber-950 font-medium">
                    <span className="text-[10px] font-black uppercase text-amber-700 block mb-0.5">{isAr ? 'ملاحظات أولية' : 'Initial Notes'}</span>
                    {userNotes}
                  </div>
                )}

                {quote ? (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between text-xs font-black text-emerald-900">
                    <span>{quote.quotation_number || 'Quotation'} • OMR {Number(quote.total_amount || 0).toFixed(0)}</span>
                    <span className="uppercase text-[10px] px-2 py-0.5 bg-white rounded-full border border-emerald-200">{quote.status}</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isSavingDetail}
                    onClick={() => handleRequestQuotation(selectedLead)}
                    className="w-full py-2.5 bg-amber-500 hover:bg-amber-600 text-white rounded-2xl text-xs font-black flex items-center justify-center gap-2 shadow-xs transition-all cursor-pointer"
                  >
                    <FileText size={14} />
                    <span>{isAr ? 'طلب عرض سعر رسمي من فريق CRM' : 'Request Official Quotation from CRM'}</span>
                  </button>
                )}

                {/* Add Note Form */}
                <form onSubmit={handleAddLeadNote} className="flex gap-2">
                  <input
                    type="text"
                    placeholder={isAr ? 'أضف ملاحظة متابعة...' : 'Add follow-up note to timeline...'}
                    value={detailNoteInput}
                    onChange={(e) => setDetailNoteInput(e.target.value)}
                    className="flex-1 px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium outline-none focus:border-brand-dark"
                  />
                  <button
                    type="submit"
                    disabled={isSavingDetail || !detailNoteInput.trim()}
                    className="px-3.5 py-2 bg-brand-dark text-white rounded-xl text-xs font-black disabled:opacity-50 cursor-pointer"
                  >
                    {isAr ? 'حفظ' : 'Add'}
                  </button>
                </form>

                {/* Activity Timeline */}
                <div className="space-y-2">
                  <h4 className="text-[10px] font-black uppercase text-gray-400 tracking-wider">
                    {isAr ? 'سجل النشاط والمتابعة' : 'Activity Timeline'} ({activityLog.length})
                  </h4>
                  {activityLog.length === 0 ? (
                    <p className="text-[11px] text-gray-400 italic">{isAr ? 'لا توجد أنشطة مسجلة بعد.' : 'No activity entries yet.'}</p>
                  ) : (
                    <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                      {activityLog.map((act: any) => (
                        <div key={act.id} className="p-2.5 bg-gray-50 rounded-xl border border-gray-100 text-[11px]">
                          <div className="flex items-center justify-between font-black text-gray-800">
                            <span>{act.action}</span>
                            <span className="text-[9px] text-gray-400">{new Date(act.timestamp).toLocaleDateString()}</span>
                          </div>
                          {act.details && <p className="text-gray-600 mt-0.5">{act.details}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

      </main>

      {/* ── Mobile Bottom Navigation Bar (App Experience) ─────────────────── */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-lg border-t border-gray-200 px-3 py-2 shadow-lg">
        <div className="max-w-lg mx-auto grid grid-cols-5 gap-1">

          <button
            onClick={() => setActiveTab('leads')}
            className={`flex flex-col items-center justify-center py-1 rounded-xl transition-all cursor-pointer ${activeTab === 'leads' ? 'text-brand-dark font-black scale-105' : 'text-gray-400 hover:text-gray-600'
              }`}
          >
            <Users size={18} />
            <span className="text-[9px] mt-1">{isAr ? 'الفرص' : 'Leads'}</span>
          </button>

          <button
            onClick={() => setActiveTab('capture')}
            className={`flex flex-col items-center justify-center py-1 rounded-xl transition-all cursor-pointer ${activeTab === 'capture' ? 'text-brand-dark font-black scale-105' : 'text-gray-400 hover:text-gray-600'
              }`}
          >
            <div className="p-1 bg-brand-dark text-white rounded-lg shadow-sm">
              <Plus size={16} />
            </div>
            <span className="text-[9px] mt-0.5">{isAr ? 'إضافة' : 'Capture'}</span>
          </button>

          <button
            onClick={() => setActiveTab('visits')}
            className={`flex flex-col items-center justify-center py-1 rounded-xl transition-all cursor-pointer ${activeTab === 'visits' ? 'text-brand-dark font-black scale-105' : 'text-gray-400 hover:text-gray-600'
              }`}
          >
            <MapPin size={18} />
            <span className="text-[9px] mt-1">{isAr ? 'الزيارات' : 'Visits'}</span>
          </button>

          <button
            onClick={() => setActiveTab('rates')}
            className={`flex flex-col items-center justify-center py-1 rounded-xl transition-all cursor-pointer ${activeTab === 'rates' ? 'text-brand-dark font-black scale-105' : 'text-gray-400 hover:text-gray-600'
              }`}
          >
            <Bookmark size={18} />
            <span className="text-[9px] mt-1">{isAr ? 'الأسعار' : 'Rates'}</span>
          </button>

          <button
            onClick={() => setActiveTab('targets')}
            className={`flex flex-col items-center justify-center py-1 rounded-xl transition-all cursor-pointer ${activeTab === 'targets' ? 'text-brand-dark font-black scale-105' : 'text-gray-400 hover:text-gray-600'
              }`}
          >
            <Target size={18} />
            <span className="text-[9px] mt-1">{isAr ? 'الهدف' : 'Target'}</span>
          </button>

        </div>
      </nav>

    </div>
  );
}
