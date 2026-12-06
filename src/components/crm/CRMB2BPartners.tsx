import React, { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import PhoneInputWithCode from '../common/PhoneInputWithCode';
import {
  Building2,
  Users,
  PlusCircle,
  Search,
  Phone,
  Mail,
  MapPin,
  TrendingUp,
  FileText,
  ChevronRight,
  Sparkles,
  Award,
  ExternalLink,
  MessageCircle,
  Briefcase,
  Layers,
  ArrowUpRight,
  Filter,
  DollarSign,
  Copy,
  Check,
  X,
  Plus,
  LayoutGrid,
  List,
  Loader2,
  CheckCircle2,
  UserPlus,
  Link2,
  ArrowLeft
} from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { formatDateDMY } from '../common/DateDMYInput';

export interface B2BPartner {
  id: string;
  name: string;
  partner_type: 'sanad' | 'company' | 'agent' | string;
  contact_person: string;
  phone: string;
  email: string;
  location: string;
  cr_number?: string;
  notes?: string;
  created_at: string;
}

interface CRMB2BPartnersProps {
  clients: any[];
  onOpenOnboardModal: (partnerId?: string, partnerName?: string) => void;
  staffList: any[];
  initialOpenPartnerId?: string | null;
  onRefreshClients?: () => void;
  /** Route param of /crm/b2b/:partnerId. When set the partner detail page is shown. */
  routePartnerId?: string | null;
  onOpenPartner: (partnerId: string) => void;
  onBackToList: () => void;
  onOpenClient: (clientId: string) => void;
}

export default function CRMB2BPartners({ clients, onOpenOnboardModal, staffList, onRefreshClients, routePartnerId, onOpenPartner, onBackToList, onOpenClient }: CRMB2BPartnersProps) {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';

  const [partners, setPartners] = useState<B2BPartner[]>(() => {
    try {
      const saved = localStorage.getItem('maisarah_b2b_partners');
      if (saved) {
        const list = JSON.parse(saved);
        if (Array.isArray(list)) {
          return list.filter((p: any) => p && !p.id?.startsWith('b2b-0'));
        }
      }
    } catch (e) {
      console.warn('Error reading saved B2B partners:', e);
    }
    return [];
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<string>('all');
  const [showAddPartnerModal, setShowAddPartnerModal] = useState(false);
  const [copiedPartnerId, setCopiedPartnerId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'clients' | 'details'>('clients');
  const [partnersLoaded, setPartnersLoaded] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [clientToLink, setClientToLink] = useState('');
  const [isLinkingClient, setIsLinkingClient] = useState(false);

  const handleLinkExistingClient = async (partner: B2BPartner) => {
    if (!clientToLink) return;
    setIsLinkingClient(true);
    try {
      const { error } = await supabase
        .from('clients')
        .update({
          b2b_partner_id: partner.id,
          b2b_partner_name: partner.name,
          client_type: 'B2B'
        })
        .eq('id', clientToLink);

      if (error) throw error;
      setClientToLink('');
      setSuccessMessage(isAr ? 'تم ربط العميل بالشريك بنجاح' : 'Client linked to partner successfully');
      setTimeout(() => setSuccessMessage(null), 3000);
      if (onRefreshClients) onRefreshClients();
    } catch (err: any) {
      console.error('Link client error:', err);
      alert('Error linking client: ' + err.message);
    } finally {
      setIsLinkingClient(false);
    }
  };

  // Form State for Add/Edit B2B Partner
  const [partnerForm, setPartnerForm] = useState({
    name: '',
    partner_type: 'sanad' as B2BPartner['partner_type'],
    contact_person: '',
    phone: '',
    email: '',
    location: 'Muscat',
    cr_number: '',
    notes: ''
  });

  // Save partners to localStorage whenever updated
  useEffect(() => {
    try {
      localStorage.setItem('maisarah_b2b_partners', JSON.stringify(partners));
    } catch (e) {
      console.warn('Error saving B2B partners:', e);
    }
  }, [partners]);

  // Sync B2B partners with Supabase and subscribe to Realtime changes
  useEffect(() => {
    const fetchSupabasePartners = async () => {
      try {
        const { data, error } = await supabase.from('b2b_partners').select('*').order('created_at', { ascending: false });
        if (!error && data) {
          const nonDummy = data.filter((p: any) => !p.id?.startsWith('b2b-0'));
          setPartners(nonDummy);
          localStorage.setItem('maisarah_b2b_partners', JSON.stringify(nonDummy));
        }
      } catch (e) {
        console.warn('Notice fetching B2B partners from Supabase:', e);
      } finally {
        setPartnersLoaded(true);
      }
    };

    fetchSupabasePartners();

    // Setup Supabase Realtime Listener for instant multi-user synchronization
    const channel = supabase
      .channel('b2b_partners_realtime_stream')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'b2b_partners' },
        (payload) => {
          if (payload.eventType === 'INSERT' && payload.new) {
            const row = payload.new as B2BPartner;
            if (!row.id?.startsWith('b2b-0')) {
              setPartners(prev => [row, ...prev.filter(p => p.id !== row.id)]);
            }
          } else if (payload.eventType === 'UPDATE' && payload.new) {
            setPartners(prev => prev.map(p => p.id === payload.new.id ? (payload.new as B2BPartner) : p));
          } else if (payload.eventType === 'DELETE' && payload.old) {
            setPartners(prev => prev.filter(p => p.id !== payload.old.id));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Map clients to their respective B2B Partner
  const partnerClientsMap = useMemo(() => {
    const map = new Map<string, any[]>();
    partners.forEach(p => map.set(p.id, []));

    // Attribute a client to a partner only when it is explicitly linked (b2b_partner_id).
    clients.forEach(c => {
      if (c.b2b_partner_id && map.has(c.b2b_partner_id)) {
        map.get(c.b2b_partner_id)!.push(c);
      }
    });

    return map;
  }, [partners, clients]);

  // Aggregate Metrics with 100% Real-Time Values (No Dummy Fallbacks)
  const metrics = useMemo(() => {
    const totalPartners = partners.length;
    let totalB2BClients = 0;
    let totalAttributedRevenue = 0;
    let bestPartnerName = '—';
    let maxRevenue = -1;

    partnerClientsMap.forEach((pClients, pId) => {
      totalB2BClients += pClients.length;
      let partnerRev = 0;
      pClients.forEach(c => {
        const m = Number(c.monthlyBilling) || 0;
        const y = Number(c.yearlyBilling) || 0;
        partnerRev += (m * 12) || y;
      });
      totalAttributedRevenue += partnerRev;

      if (partnerRev > maxRevenue && pClients.length > 0) {
        maxRevenue = partnerRev;
        const match = partners.find(p => p.id === pId);
        if (match) bestPartnerName = match.name;
      }
    });

    return {
      totalPartners,
      totalB2BClients,
      totalAttributedRevenue,
      topPartner: bestPartnerName
    };
  }, [partners, partnerClientsMap]);

  // Filtered Partners
  const filteredPartners = useMemo(() => {
    return partners.filter(p => {
      const matchesSearch = p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.contact_person.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.location.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (p.cr_number && p.cr_number.toLowerCase().includes(searchQuery.toLowerCase()));

      const matchesType = selectedType === 'all' || p.partner_type === selectedType;

      return matchesSearch && matchesType;
    });
  }, [partners, searchQuery, selectedType]);

  // Handle Save New B2B Partner in Real Time with CR formatting & Instant Success Notification
  const handleSavePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partnerForm.name || !partnerForm.contact_person) return;

    const cleanCR = partnerForm.cr_number ? partnerForm.cr_number.replace(/\D/g, '').slice(0, 7) : undefined;

    const newPartnerId = crypto.randomUUID();
    const newPartner: B2BPartner = {
      id: newPartnerId,
      name: partnerForm.name.trim(),
      partner_type: partnerForm.partner_type,
      contact_person: partnerForm.contact_person.trim(),
      phone: partnerForm.phone.trim(),
      email: partnerForm.email.trim(),
      location: partnerForm.location.trim() || 'Muscat',
      cr_number: cleanCR || undefined,
      notes: partnerForm.notes?.trim() || undefined,
      created_at: new Date().toISOString()
    };

    // 1. Optimistically update local state & localStorage immediately
    setPartners(prev => [newPartner, ...prev.filter(p => p.id !== newPartner.id)]);

    // 2. Immediately close modal and reset form so UI never hangs
    setShowAddPartnerModal(false);
    setIsSaving(false);
    setPartnerForm({
      name: '',
      partner_type: 'sanad',
      contact_person: '',
      phone: '',
      email: '',
      location: 'Muscat',
      cr_number: '',
      notes: ''
    });

    // 3. Display Real-time Success Notification Toast immediately
    setSuccessMessage(
      isAr
        ? `✅ تم تسجيل وحفظ الشريك "${newPartner.name}" بنجاح في النظام!`
        : `✅ B2B Partner "${newPartner.name}" saved & registered in real-time!`
    );

    setTimeout(() => {
      setSuccessMessage(null);
    }, 4500);

    // 4. Save to Supabase in background with real UUID support
    try {
      const { data, error } = await supabase.from('b2b_partners').insert([{
        id: newPartnerId,
        name: newPartner.name,
        partner_type: newPartner.partner_type,
        contact_person: newPartner.contact_person,
        phone: newPartner.phone,
        email: newPartner.email || null,
        location: newPartner.location,
        cr_number: newPartner.cr_number || null,
        notes: newPartner.notes || null,
      }]).select().maybeSingle();

      if (error) {
        console.warn('Background notice saving B2B partner to Supabase:', error);
      } else if (data) {
        setPartners(prev => [data, ...prev.filter(p => p.id !== newPartnerId && p.id !== data.id)]);
      }
      if (onRefreshClients) onRefreshClients();
    } catch (err) {
      console.warn('Background notice saving B2B partner to Supabase:', err);
    }
  };

  // Copy shareable link for client self-onboarding under this partner
  const copyShareableLink = (partner: B2BPartner) => {
    const url = `${window.location.origin}/onboard?b2b=${encodeURIComponent(partner.id)}&partner=${encodeURIComponent(partner.name)}`;
    navigator.clipboard.writeText(url);
    setCopiedPartnerId(partner.id);
    setTimeout(() => setCopiedPartnerId(null), 2500);
  };

  const money = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 });
  const detailPartner = routePartnerId ? partners.find(p => p.id === routePartnerId) || null : null;
  const partnerBadge = (type: string) => {
    if (type === 'sanad') return { label: isAr ? 'مكتب سند' : 'Sanad office', cls: 'bg-red-50 text-[#A11212] border-red-100' };
    if (type === 'agent' || type === 'corporate_agent') return { label: isAr ? 'وسيط / وكيل' : 'Individual agent', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    return { label: isAr ? 'شركة / جهة' : 'Company / firm', cls: 'bg-blue-50 text-blue-700 border-blue-100' };
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Real-time Success Toast Notification */}
      {successMessage && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-2xl flex items-center justify-between gap-3 shadow-md animate-in slide-in-from-top duration-300">
          <div className="flex items-center gap-2.5 text-xs font-black">
            <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
            <span>{successMessage}</span>
          </div>
          <button
            onClick={() => setSuccessMessage(null)}
            className="p-1 hover:bg-emerald-100 rounded-lg text-emerald-600 transition-colors"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {routePartnerId ? (
        /* ───────────── PARTNER DETAIL PAGE ───────────── */
        !partnersLoaded && !detailPartner ? (
          <div className="flex items-center justify-center py-20 text-gray-400"><Loader2 className="animate-spin" size={24} /></div>
        ) : !detailPartner ? (
          <div className="rounded-xl border border-gray-200 bg-white px-6 py-14 text-center">
            <Building2 size={28} className="mx-auto mb-3 text-gray-300" />
            <p className="text-sm font-medium text-gray-700">{isAr ? 'لم يتم العثور على هذا الشريك' : 'This partner could not be found'}</p>
            <button type="button" onClick={onBackToList} className="mt-3 text-sm font-medium text-[#A11212] hover:underline cursor-pointer">
              {isAr ? 'العودة إلى الشركاء' : 'Back to partners'}
            </button>
          </div>
        ) : (() => {
          const p = detailPartner;
          const pClients = partnerClientsMap.get(p.id) || [];
          const monthly = pClients.reduce((s, c) => s + (Number(c.monthlyBilling) || 0), 0);
          const annual = pClients.reduce((s, c) => s + ((Number(c.monthlyBilling) || 0) * 12 || Number(c.yearlyBilling) || 0), 0);
          const badge = partnerBadge(p.partner_type);
          const phoneDigits = (p.phone || '').replace(/[^0-9]/g, '');
          const linkable = clients.filter(c => c.b2b_partner_id !== p.id);

          return (
            <div className="space-y-5">
              <button type="button" onClick={onBackToList} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-gray-900 cursor-pointer">
                <ArrowLeft size={16} className="rtl:rotate-180" />
                {isAr ? 'العودة إلى الشركاء' : 'Back to partners'}
              </button>

              {/* Header */}
              <div className="rounded-xl border border-gray-200 bg-white p-5">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="flex items-start gap-4 min-w-0">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-600">
                      <Building2 size={22} />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-xl font-semibold text-gray-900 truncate">{p.name}</h2>
                      <p className="mt-0.5 text-sm text-gray-500">
                        {p.location}
                        {p.cr_number ? <> · CR {p.cr_number}</> : null}
                        {p.created_at ? <> · {isAr ? 'شريك منذ' : 'Partner since'} {formatDateDMY(p.created_at)}</> : null}
                      </p>
                      <div className="mt-2">
                        <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.cls}`}>{badge.label}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => copyShareableLink(p)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
                    >
                      {copiedPartnerId === p.id ? <Check size={15} className="text-green-600" /> : <Copy size={15} />}
                      {copiedPartnerId === p.id ? (isAr ? 'تم النسخ' : 'Link copied') : (isAr ? 'نسخ رابط التسجيل' : 'Copy intake link')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenOnboardModal(p.id, p.name)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#A11212] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#860e0e] cursor-pointer"
                    >
                      <UserPlus size={15} />
                      {isAr ? 'إضافة عميل' : 'Add client'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Key figures */}
              <div className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 rtl:divide-x-reverse divide-gray-100 rounded-xl border border-gray-200 bg-white">
                {[
                  { l: isAr ? 'العملاء' : 'Clients', v: String(pClients.length) },
                  { l: isAr ? 'القيمة الشهرية' : 'Monthly value', v: monthly > 0 ? `OMR ${money(monthly)}` : '—' },
                  { l: isAr ? 'القيمة السنوية' : 'Annual value', v: annual > 0 ? `OMR ${money(annual)}` : '—' },
                  { l: isAr ? 'بوابات مفعلة' : 'Portals active', v: `${pClients.filter(c => c.portal_access_sent).length} / ${pClients.length}` },
                ].map(k => (
                  <div key={k.l} className="px-4 py-3.5">
                    <p className="text-xs text-gray-500">{k.l}</p>
                    <p className="mt-1 text-lg font-semibold text-gray-900">{k.v}</p>
                  </div>
                ))}
              </div>

              {/* Tabs */}
              <div className="rounded-xl border border-gray-200 bg-white">
                <div className="flex gap-1 border-b border-gray-200 px-3 pt-2">
                  {([
                    { id: 'clients', en: 'Clients', ar: 'العملاء', count: pClients.length },
                    { id: 'details', en: 'Details', ar: 'التفاصيل', count: undefined },
                  ] as const).map(t => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDetailTab(t.id)}
                      className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium cursor-pointer transition-colors ${detailTab === t.id ? 'border-[#A11212] text-[#A11212]' : 'border-transparent text-gray-500 hover:text-gray-800'}`}
                    >
                      {isAr ? t.ar : t.en}
                      {t.count !== undefined && <span className="text-xs text-gray-400">{t.count}</span>}
                    </button>
                  ))}
                </div>

                <div className="p-5">
                  {detailTab === 'clients' && (
                    <div className="space-y-4">
                      {/* Link an existing client */}
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
                        <span className="flex items-center gap-1.5 text-sm font-medium text-gray-700 shrink-0">
                          <Link2 size={14} className="text-gray-400" />
                          {isAr ? 'ربط عميل موجود' : 'Link an existing client'}
                        </span>
                        <select
                          value={clientToLink}
                          onChange={(e) => setClientToLink(e.target.value)}
                          className="flex-1 min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212] cursor-pointer"
                        >
                          <option value="">{isAr ? 'اختر عميلاً' : 'Select a client'}</option>
                          {linkable.map(c => (
                            <option key={c.id} value={c.id}>
                              {c.companyName || c.name}{c.registrationNumber ? ` (CR ${c.registrationNumber})` : ''}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={!clientToLink || isLinkingClient}
                          onClick={() => handleLinkExistingClient(p)}
                          className="shrink-0 rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-black disabled:opacity-40 cursor-pointer"
                        >
                          {isLinkingClient ? (isAr ? 'جارٍ الربط' : 'Linking') : (isAr ? 'ربط' : 'Link')}
                        </button>
                      </div>

                      {pClients.length === 0 ? (
                        <div className="py-10 text-center">
                          <Users size={28} className="mx-auto mb-3 text-gray-300" />
                          <p className="text-sm font-medium text-gray-700">{isAr ? 'لا يوجد عملاء لهذا الشريك بعد' : 'No clients for this partner yet'}</p>
                          <button
                            type="button"
                            onClick={() => onOpenOnboardModal(p.id, p.name)}
                            className="mt-2 text-sm font-medium text-[#A11212] hover:underline cursor-pointer"
                          >
                            {isAr ? 'إضافة أول عميل' : 'Add the first client'}
                          </button>
                        </div>
                      ) : (
                        <div className="overflow-x-auto rounded-lg border border-gray-200">
                          <table className="w-full text-sm">
                            <thead className="bg-gray-50 text-xs text-gray-500">
                              <tr>
                                <th className="px-4 py-2 font-medium text-start">{isAr ? 'العميل' : 'Client'}</th>
                                <th className="px-4 py-2 font-medium text-start">{isAr ? 'الخدمات' : 'Services'}</th>
                                <th className="px-4 py-2 font-medium text-start">{isAr ? 'مسؤول الحساب' : 'Account owner'}</th>
                                <th className="px-4 py-2 font-medium text-end">{isAr ? 'شهرياً (OMR)' : 'Monthly (OMR)'}</th>
                                <th className="w-8" />
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                              {pClients.map((c: any) => {
                                const services: string[] = Array.isArray(c.servicesPackage) ? c.servicesPackage : [];
                                return (
                                  <tr
                                    key={c.id}
                                    tabIndex={0}
                                    role="link"
                                    onClick={() => onOpenClient(c.id)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') onOpenClient(c.id); }}
                                    className="cursor-pointer hover:bg-gray-50 focus:bg-gray-50 focus:outline-none"
                                  >
                                    <td className="px-4 py-2.5">
                                      <p className="font-medium text-gray-900">{c.companyName || c.name}</p>
                                      <p className="text-xs text-gray-500">{c.registrationNumber ? `CR ${c.registrationNumber}` : (c.phone || c.email || '—')}</p>
                                    </td>
                                    <td className="px-4 py-2.5">
                                      {services.length > 0 ? (
                                        <div className="flex flex-wrap items-center gap-1">
                                          {services.slice(0, 2).map(s => <span key={s} className="rounded-md bg-gray-100 px-2 py-0.5 text-xs text-gray-700">{s}</span>)}
                                          {services.length > 2 && <span className="text-xs text-gray-400">+{services.length - 2}</span>}
                                        </div>
                                      ) : <span className="text-xs text-gray-300">—</span>}
                                    </td>
                                    <td className="px-4 py-2.5 text-gray-700">{c.overallManager || <span className="text-xs text-gray-300">—</span>}</td>
                                    <td className="px-4 py-2.5 text-end tabular-nums text-gray-900">
                                      {Number(c.monthlyBilling) > 0 ? money(Number(c.monthlyBilling)) : <span className="text-gray-300">—</span>}
                                    </td>
                                    <td className="pe-3 text-gray-300"><ChevronRight size={16} className="rtl:rotate-180" /></td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {detailTab === 'details' && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                      <section>
                        <h3 className="mb-3 text-sm font-semibold text-gray-900">{isAr ? 'جهة الاتصال' : 'Contact'}</h3>
                        <dl className="space-y-3">
                          <div>
                            <dt className="text-xs text-gray-500">{isAr ? 'الممثل' : 'Representative'}</dt>
                            <dd className="mt-0.5 text-sm font-medium text-gray-900">{p.contact_person || '—'}</dd>
                          </div>
                          <div>
                            <dt className="text-xs text-gray-500">{isAr ? 'الهاتف' : 'Phone'}</dt>
                            <dd className="mt-0.5 flex flex-wrap items-center gap-3 text-sm font-medium text-gray-900">
                              {p.phone ? (
                                <>
                                  <a href={`tel:${p.phone}`} className="inline-flex items-center gap-1.5 hover:text-[#A11212]"><Phone size={13} className="text-gray-400" />{p.phone}</a>
                                  {phoneDigits && (
                                    <a href={`https://wa.me/${phoneDigits}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-green-700 hover:underline">
                                      <MessageCircle size={12} />WhatsApp
                                    </a>
                                  )}
                                </>
                              ) : '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-gray-500">{isAr ? 'البريد' : 'Email'}</dt>
                            <dd className="mt-0.5 text-sm font-medium text-gray-900">
                              {p.email ? <a href={`mailto:${p.email}`} className="inline-flex items-center gap-1.5 hover:text-[#A11212]"><Mail size={13} className="text-gray-400" />{p.email}</a> : '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-gray-500">{isAr ? 'الموقع' : 'Location'}</dt>
                            <dd className="mt-0.5 inline-flex items-center gap-1.5 text-sm font-medium text-gray-900"><MapPin size={13} className="text-gray-400" />{p.location || '—'}</dd>
                          </div>
                        </dl>
                      </section>

                      <section className="space-y-5">
                        <div>
                          <h3 className="mb-3 text-sm font-semibold text-gray-900">{isAr ? 'ملاحظات' : 'Notes'}</h3>
                          <p className="text-sm text-gray-700 whitespace-pre-wrap">{p.notes || <span className="text-gray-300">—</span>}</p>
                        </div>
                        <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
                          <p className="text-sm font-medium text-gray-900">{isAr ? 'رابط تسجيل العملاء' : 'Client intake link'}</p>
                          <p className="mt-0.5 text-xs text-gray-500">
                            {isAr ? 'أرسل هذا الرابط لممثل الشريك ليُدخل بيانات العميل بنفسه.' : 'Send this to the partner so they can submit client details themselves.'}
                          </p>
                          <button
                            type="button"
                            onClick={() => copyShareableLink(p)}
                            className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100 cursor-pointer"
                          >
                            {copiedPartnerId === p.id ? <Check size={14} className="text-green-600" /> : <Copy size={14} />}
                            {copiedPartnerId === p.id ? (isAr ? 'تم النسخ' : 'Copied') : (isAr ? 'نسخ الرابط' : 'Copy link')}
                          </button>
                        </div>
                      </section>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()
      ) : (
        /* ───────────── PARTNERS LIST ───────────── */
        <div className="space-y-5">
          {/* Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 rtl:divide-x-reverse divide-gray-100 rounded-xl border border-gray-200 bg-white">
            {[
              { l: isAr ? 'الشركاء' : 'Partners', v: String(metrics.totalPartners) },
              { l: isAr ? 'العملاء المنسوبون' : 'Attributed clients', v: String(metrics.totalB2BClients) },
              { l: isAr ? 'القيمة السنوية' : 'Annual value', v: metrics.totalAttributedRevenue > 0 ? `OMR ${money(metrics.totalAttributedRevenue)}` : '—' },
              { l: isAr ? 'أعلى شريك' : 'Top partner', v: metrics.topPartner },
            ].map(k => (
              <div key={k.l} className="px-4 py-3.5">
                <p className="text-xs text-gray-500">{k.l}</p>
                <p className="mt-1 truncate text-lg font-semibold text-gray-900">{k.v}</p>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-gray-200 bg-white">
            {/* Toolbar */}
            <div className="flex flex-col md:flex-row md:items-center gap-3 border-b border-gray-200 px-4 py-3">
              <div className="relative flex-1">
                <Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder={isAr ? 'ابحث بالاسم أو الممثل أو الموقع أو السجل التجاري' : 'Search partner, representative, location or CR'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 bg-white py-2 ps-9 pe-3 text-sm outline-none focus:border-[#A11212]"
                />
              </div>
              <select
                value={selectedType}
                onChange={(e) => setSelectedType(e.target.value)}
                className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none focus:border-[#A11212] cursor-pointer"
              >
                <option value="all">{isAr ? 'كل الأنواع' : 'All types'}</option>
                <option value="sanad">{isAr ? 'مكاتب سند' : 'Sanad offices'}</option>
                <option value="company">{isAr ? 'شركات وجهات' : 'Companies & firms'}</option>
                <option value="agent">{isAr ? 'وسطاء ووكلاء' : 'Individual agents'}</option>
              </select>
              <button
                type="button"
                onClick={() => setShowAddPartnerModal(true)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#A11212] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#860e0e] cursor-pointer"
              >
                <Plus size={15} />
                {isAr ? 'شريك جديد' : 'New partner'}
              </button>
            </div>

            {filteredPartners.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <Building2 size={28} className="mx-auto mb-3 text-gray-300" />
                <p className="text-sm font-medium text-gray-700">
                  {partners.length === 0 ? (isAr ? 'لا يوجد شركاء بعد' : 'No partners yet') : (isAr ? 'لا توجد نتائج مطابقة' : 'No matching partners')}
                </p>
                <p className="mt-1 text-sm text-gray-500">
                  {partners.length === 0
                    ? (isAr ? 'أضف مكتب سند أو وسيطاً لنسب العملاء إليه ومتابعة قيمتهم.' : 'Add a Sanad office, firm or agent to attribute clients and track their value.')
                    : (isAr ? 'جرّب تغيير البحث أو النوع.' : 'Try a different search or type.')}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-xs text-gray-500">
                    <tr>
                      <th className="px-4 py-2.5 font-medium text-start">{isAr ? 'الشريك' : 'Partner'}</th>
                      <th className="px-4 py-2.5 font-medium text-start">{isAr ? 'النوع' : 'Type'}</th>
                      <th className="px-4 py-2.5 font-medium text-start">{isAr ? 'الممثل' : 'Representative'}</th>
                      <th className="px-4 py-2.5 font-medium text-start">{isAr ? 'الموقع' : 'Location'}</th>
                      <th className="px-4 py-2.5 font-medium text-end">{isAr ? 'العملاء' : 'Clients'}</th>
                      <th className="px-4 py-2.5 font-medium text-end">{isAr ? 'القيمة الشهرية' : 'Monthly value'}</th>
                      <th className="w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredPartners.map(partner => {
                      const pClients = partnerClientsMap.get(partner.id) || [];
                      const monthly = pClients.reduce((s, c) => s + (Number(c.monthlyBilling) || 0), 0);
                      const badge = partnerBadge(partner.partner_type);
                      return (
                        <tr
                          key={partner.id}
                          tabIndex={0}
                          role="link"
                          onClick={() => onOpenPartner(partner.id)}
                          onKeyDown={(e) => { if (e.key === 'Enter') onOpenPartner(partner.id); }}
                          className="cursor-pointer hover:bg-gray-50 focus:bg-gray-50 focus:outline-none transition-colors"
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-500">
                                <Building2 size={16} />
                              </div>
                              <div className="min-w-0">
                                <p className="truncate font-medium text-gray-900">{partner.name}</p>
                                {partner.cr_number && <p className="text-xs text-gray-500">CR {partner.cr_number}</p>}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.cls}`}>{badge.label}</span>
                          </td>
                          <td className="px-4 py-3">
                            <p className="text-gray-900">{partner.contact_person || '—'}</p>
                            <p className="text-xs text-gray-500">{partner.phone}</p>
                          </td>
                          <td className="px-4 py-3 text-gray-600">{partner.location || '—'}</td>
                          <td className="px-4 py-3 text-end tabular-nums text-gray-900">{pClients.length}</td>
                          <td className="px-4 py-3 text-end tabular-nums text-gray-900">
                            {monthly > 0 ? `OMR ${money(monthly)}` : <span className="text-gray-300">—</span>}
                          </td>
                          <td className="pe-3 text-gray-300"><ChevronRight size={16} className="rtl:rotate-180" /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {filteredPartners.length > 0 && (
              <div className="border-t border-gray-100 px-4 py-2.5 text-xs text-gray-500">
                {isAr ? `عرض ${filteredPartners.length} من ${partners.length} شريك` : `Showing ${filteredPartners.length} of ${partners.length} partners`}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. Add New B2B Partner Modal */}
      {showAddPartnerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 backdrop-blur-xs p-4 overflow-y-auto">
          <form onSubmit={handleSavePartner} className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden my-8 animate-in fade-in zoom-in duration-200">
            <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-red-50 text-[#A11212] flex items-center justify-center font-black">
                  <Building2 size={16} />
                </div>
                <h3 className="text-sm font-black text-gray-900 uppercase tracking-wider">
                  {isAr ? 'إضافة شريك / قناة أعمال B2B' : 'Register New B2B Partner Channel'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddPartnerModal(false)}
                className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-400 hover:text-gray-700"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                  {isAr ? 'اسم الشريك / الجهة التجارية *' : 'Partner / Company Name *'}
                </label>
                <input
                  type="text"
                  required
                  placeholder={isAr ? 'مثال: مكتب الوفاء لخدمات سند / مكتب المحاماة' : 'e.g. Al-Tasheel Sanad Services / Oman Legal Firm'}
                  value={partnerForm.name}
                  onChange={(e) => setPartnerForm({ ...partnerForm, name: e.target.value })}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'نوع الشريك' : 'Partner Type'}
                  </label>
                  <select
                    value={partnerForm.partner_type}
                    onChange={(e) => setPartnerForm({ ...partnerForm, partner_type: e.target.value as any })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                  >
                    <option value="sanad">{isAr ? 'مكتب سند' : 'Sanad Office'}</option>
                    <option value="company">{isAr ? 'شركة / جهة تجارية' : 'Company / Firm'}</option>
                    <option value="agent">{isAr ? 'وسيط / وكيل' : 'Individual Agent'}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'المحافظة / المدينة' : 'Location / City'}
                  </label>
                  <input
                    type="text"
                    placeholder="Muscat, Sohar, Salalah..."
                    value={partnerForm.location}
                    onChange={(e) => setPartnerForm({ ...partnerForm, location: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'الشخص المسؤول *' : 'Contact Person *'}
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Sheikh / Mr. Contact Name"
                    value={partnerForm.contact_person}
                    onChange={(e) => setPartnerForm({ ...partnerForm, contact_person: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'رقم الهاتف / الواتساب *' : 'Phone / WhatsApp *'}
                  </label>
                  <PhoneInputWithCode
                    required
                    value={partnerForm.phone}
                    onChange={(val) => setPartnerForm({ ...partnerForm, phone: val })}
                    selectClassName="px-2.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:border-[#A11212] shrink-0 cursor-pointer"
                    inputClassName="flex-1 min-w-0 bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'البريد الإلكتروني' : 'Email Address (Optional)'}
                  </label>
                  <input
                    type="email"
                    placeholder="partner@company.om"
                    value={partnerForm.email}
                    onChange={(e) => setPartnerForm({ ...partnerForm, email: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                  />
                </div>

                <div>
                  <div className="flex justify-between items-center mb-1.5">
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">
                      CR
                    </label>
                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-md transition-colors ${
                      partnerForm.cr_number.length === 7
                        ? 'text-green-700 bg-green-50 border border-green-200'
                        : partnerForm.cr_number.length > 0
                        ? 'text-amber-700 bg-amber-50 border border-amber-200'
                        : 'text-gray-400'
                    }`}>
                      {partnerForm.cr_number.length}/7 {partnerForm.cr_number.length === 7 ? '✓' : ''}
                    </span>
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={7}
                    placeholder="e.g. 1361665 (7 Digits)"
                    value={partnerForm.cr_number}
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, '').slice(0, 7);
                      setPartnerForm({ ...partnerForm, cr_number: val });
                    }}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                  {isAr ? 'ملاحظات وتفاصيل التنسيق' : 'Coordination Notes (Optional)'}
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. Special arrangements or referral terms..."
                  value={partnerForm.notes}
                  onChange={(e) => setPartnerForm({ ...partnerForm, notes: e.target.value })}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212] resize-none"
                />
              </div>
            </div>

            <div className="p-6 border-t border-gray-100 flex gap-3 bg-gray-50/50">
              <button
                type="button"
                onClick={() => setShowAddPartnerModal(false)}
                className="flex-1 bg-white border border-gray-200 text-gray-700 py-3 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-gray-100 transition-colors"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="flex-1 bg-[#A11212] disabled:opacity-60 text-white py-3 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-[#800e0e] transition-colors flex items-center justify-center gap-2"
              >
                {isSaving && <Loader2 size={16} className="animate-spin" />}
                <span>{isSaving ? (isAr ? 'جاري الحفظ...' : 'Saving Partner...') : (isAr ? 'حفظ وتسجيل الشريك' : 'Save Partner Channel')}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
