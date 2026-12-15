import React, { useState, useEffect, useMemo, useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { Building2, Search, ChevronRight, Loader2 } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { formatDateDMY } from '../common/DateDMYInput';
import { fetchCloudDSREntries, getDSREntries, type DSREntry } from '../../utils/dsrSync';
import { getPartnerData } from '../../utils/partnerData';
import { B2BPartnerDetail } from './B2BPartnerDetail';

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

export default function CRMB2BPartners({ clients, onOpenOnboardModal, onRefreshClients, routePartnerId, onOpenPartner, onBackToList, onOpenClient }: CRMB2BPartnersProps) {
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
  const deferredQuery = useDeferredValue(searchQuery);
  const [selectedType, setSelectedType] = useState<string>('all');
  const [partnersLoaded, setPartnersLoaded] = useState(false);
  const [entries, setEntries] = useState<DSREntry[]>(() => getDSREntries());
  const [entriesLoaded, setEntriesLoaded] = useState(false);

  useEffect(() => {
    let mounted = true;
    fetchCloudDSREntries()
      .then(list => { if (mounted) setEntries(list); })
      .finally(() => { if (mounted) setEntriesLoaded(true); });
    return () => { mounted = false; };
  }, []);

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

  const partnerStats = useMemo(
    () => new Map(partners.map(p => [p.id, getPartnerData(p, clients, entries)])),
    [partners, clients, entries]
  );

  const metrics = useMemo(() => {
    const all = Array.from(partnerStats.values());
    return {
      clients: all.reduce((n, d) => n + d.clientRows.length, 0),
      referrals: all.reduce((n, d) => n + d.referrals.length, 0),
      works: all.reduce((n, d) => n + d.works.length, 0),
    };
  }, [partnerStats]);

  // Filtered Partners
  const filteredPartners = useMemo(() => {
    return partners.filter(p => {
      const matchesSearch = p.name.toLowerCase().includes(deferredQuery.toLowerCase()) ||
        (p.contact_person || '').toLowerCase().includes(deferredQuery.toLowerCase()) ||
        (p.location || '').toLowerCase().includes(deferredQuery.toLowerCase()) ||
        (p.cr_number && p.cr_number.toLowerCase().includes(deferredQuery.toLowerCase()));

      const matchesType = selectedType === 'all' || p.partner_type === selectedType;

      return matchesSearch && matchesType;
    });
  }, [partners, deferredQuery, selectedType]);

  const detailPartner = routePartnerId ? partners.find(p => p.id === routePartnerId) || null : null;
  const partnerBadge = (type: string) => {
    if (type === 'sanad') return { label: isAr ? 'مكتب سند' : 'Sanad office', cls: 'bg-red-50 text-[#A11212] border-red-100' };
    if (type === 'agent' || type === 'corporate_agent') return { label: isAr ? 'وسيط / وكيل' : 'Individual agent', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    return { label: isAr ? 'شركة / جهة' : 'Company / firm', cls: 'bg-blue-50 text-blue-700 border-blue-100' };
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300" dir={isAr ? 'rtl' : 'ltr'}>
      {routePartnerId ? (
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
        ) : (
          <B2BPartnerDetail
            key={detailPartner.id}
            isAr={isAr}
            partner={detailPartner}
            partners={partners}
            clients={clients}
            entries={entries}
            entriesLoaded={entriesLoaded}
            typeLabel={partnerBadge(detailPartner.partner_type).label}
            onBack={onBackToList}
            onOpenClient={onOpenClient}
            onAddClient={() => onOpenOnboardModal(detailPartner.id, detailPartner.name)}
            onRefreshClients={onRefreshClients}
            onPartnerSaved={saved => setPartners(prev => prev.map(p => (p.id === saved.id ? saved : p)))}
            onPartnerDeleted={id => { setPartners(prev => prev.filter(p => p.id !== id)); onBackToList(); }}
          />
        )
      ) : (
        /* ───────────── PARTNERS LIST ───────────── */
        <div className="space-y-5">
          {/* Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 rtl:divide-x-reverse divide-gray-100 rounded-xl border border-gray-200 bg-white">
            {[
              { l: isAr ? 'الشركاء' : 'Partners', v: String(partners.length) },
              { l: isAr ? 'العملاء' : 'Clients', v: String(metrics.clients) },
              { l: isAr ? 'الإحالات' : 'Referrals', v: String(metrics.referrals) },
              { l: isAr ? 'الأعمال' : 'Works', v: String(metrics.works) },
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
            </div>

            {filteredPartners.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <Building2 size={28} className="mx-auto mb-3 text-gray-300" />
                <p className="text-sm font-medium text-gray-700">
                  {partners.length === 0 ? (isAr ? 'لا يوجد شركاء بعد' : 'No partners yet') : (isAr ? 'لا توجد نتائج مطابقة' : 'No matching partners')}
                </p>
                <p className="mt-1 text-sm text-gray-500">
                  {partners.length === 0
                    ? (isAr ? 'أضف شريكاً لمتابعة عملائه وأعماله وإحالاته.' : 'Add a partner to see their clients, works and referrals.')
                    : (isAr ? 'جرّب تغيير البحث أو النوع.' : 'Try a different search or type.')}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="bg-gray-50 text-xs text-gray-500">
                    <tr>
                      <th className="px-4 py-2.5 font-medium text-start">{isAr ? 'الشريك' : 'Partner'}</th>
                      <th className="px-4 py-2.5 font-medium text-start">{isAr ? 'النوع' : 'Type'}</th>
                      <th className="px-4 py-2.5 font-medium text-start">{isAr ? 'الممثل' : 'Representative'}</th>
                      <th className="px-4 py-2.5 font-medium text-start">{isAr ? 'آخر عمل' : 'Last work'}</th>
                      <th className="px-4 py-2.5 font-medium text-end">{isAr ? 'العملاء' : 'Clients'}</th>
                      <th className="px-4 py-2.5 font-medium text-end">{isAr ? 'الإحالات' : 'Referrals'}</th>
                      <th className="px-4 py-2.5 font-medium text-end">{isAr ? 'الأعمال' : 'Works'}</th>
                      <th className="w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredPartners.map(partner => {
                      const stats = partnerStats.get(partner.id)!;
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
                          <td className="px-4 py-3 whitespace-nowrap text-gray-600">{stats.works[0]?.date ? formatDateDMY(stats.works[0].date) : '—'}</td>
                          <td className="px-4 py-3 text-end tabular-nums text-gray-900">{stats.clientRows.length}</td>
                          <td className="px-4 py-3 text-end tabular-nums text-gray-900">{stats.referrals.length}</td>
                          <td className="px-4 py-3 text-end tabular-nums text-gray-900">{stats.works.length}</td>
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

    </div>
  );
}
