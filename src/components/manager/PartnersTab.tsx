import { useState } from 'react';
import { Building2, ChevronRight, Search } from 'lucide-react';
import { B2BPartnerDetail } from '../crm/B2BPartnerDetail';
import type { B2BPartner } from '../crm/CRMB2BPartners';
import { dsrCollectedAmount, type DSREntry } from '../../utils/dsrSync';
import type { getPartnerData, PartnerClient } from '../../utils/partnerData';

interface Props {
  isAr: boolean;
  partners: B2BPartner[];
  /** getPartnerData() for each partner, so the figures match the CRM partner screens */
  data: Map<string, ReturnType<typeof getPartnerData>>;
  clients: PartnerClient[];
  entries: DSREntry[];
  /** Works not finished yet, per client id */
  openWorks: Map<string, number>;
  balanceOf: (entry: DSREntry) => number;
  openId: string;
  onOpen: (partnerId: string) => void;
  onOpenClient: (clientId: string) => void;
  onAddClient: (partner: B2BPartner) => void;
  onRefresh: () => void;
  onPartnerSaved: (partner: B2BPartner) => void;
  onPartnerDeleted: (partnerId: string) => void;
}

const omr = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

export default function PartnersTab({
  isAr, partners, data, clients, entries, openWorks, balanceOf,
  openId, onOpen, onOpenClient, onAddClient, onRefresh, onPartnerSaved, onPartnerDeleted,
}: Props) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [search, setSearch] = useState('');

  const typeName = (type: string) =>
    type === 'sanad' ? L('Sanad office', 'مكتب سند')
      : type === 'agent' || type === 'corporate_agent' ? L('Individual agent', 'وسيط / وكيل')
      : L('Company / firm', 'شركة / جهة');

  const opened = partners.find(p => p.id === openId);
  if (opened) {
    return (
      <B2BPartnerDetail
        key={opened.id}
        isAr={isAr}
        partner={opened}
        partners={partners}
        clients={clients}
        entries={entries}
        entriesLoaded
        typeLabel={typeName(opened.partner_type)}
        onBack={() => onOpen('')}
        onOpenClient={onOpenClient}
        onAddClient={() => onAddClient(opened)}
        onRefreshClients={onRefresh}
        onPartnerSaved={onPartnerSaved}
        onPartnerDeleted={onPartnerDeleted}
      />
    );
  }

  const q = search.trim().toLowerCase();
  const rows = partners
    .filter(p => !q || [p.name, p.contact_person, p.phone, p.cr_number].some(v => (v || '').toLowerCase().includes(q)))
    .map(partner => {
      const d = data.get(partner.id)!;
      return {
        partner,
        clients: d.clientRows.length,
        referrals: d.referrals.length,
        open: d.clientRows.reduce((n, r) => n + (r.id ? openWorks.get(r.id) || 0 : 0), 0),
        received: d.works.reduce((n, w) => n + dsrCollectedAmount(w), 0),
        balance: d.works.reduce((n, w) => n + balanceOf(w), 0),
      };
    })
    .sort((a, b) => b.balance - a.balance || b.clients - a.clients || a.partner.name.localeCompare(b.partner.name));

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder={L('Search partner, contact, phone or CR', 'ابحث بالشريك أو الممثل أو الهاتف أو السجل')} className="w-full rounded-lg border border-gray-200 py-2 pe-3 ps-9 text-sm outline-none focus:border-[#A11212]" />
        </div>
        <span className="text-sm text-gray-500">{L(`Partners: ${rows.length}`, `الشركاء: ${rows.length}`)}</span>
      </div>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-xs text-gray-500">
            <tr>
              <th className="rounded-s-lg px-3 py-2.5 text-start font-medium">{L('Partner', 'الشريك')}</th>
              <th className="hidden px-3 py-2.5 text-start font-medium lg:table-cell">{L('Type', 'النوع')}</th>
              <th className="px-3 py-2.5 text-center font-medium">{L('Clients', 'العملاء')}</th>
              <th className="hidden px-3 py-2.5 text-center font-medium sm:table-cell">{L('Open works', 'أعمال مفتوحة')}</th>
              <th className="hidden px-3 py-2.5 text-end font-medium md:table-cell">{L('Received', 'المستلم')}</th>
              <th className="px-3 py-2.5 text-end font-medium">{L('Balance', 'المتبقي')}</th>
              <th className="rounded-e-lg px-2 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map(r => (
              <tr key={r.partner.id} onClick={() => onOpen(r.partner.id)} className="cursor-pointer hover:bg-gray-50">
                <td className="px-3 py-3">
                  <div className="flex items-center gap-3">
                    <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-500 sm:flex"><Building2 size={16} /></span>
                    <div className="min-w-0">
                      <button type="button" className="cursor-pointer text-start font-medium text-gray-900">{r.partner.name}</button>
                      <span className="block text-xs text-gray-500">
                        <bdi>{[r.partner.contact_person, r.partner.phone].filter(Boolean).join(' · ')}</bdi>
                      </span>
                    </div>
                  </div>
                </td>
                <td className="hidden px-3 py-3 text-gray-600 lg:table-cell">{typeName(r.partner.partner_type)}</td>
                <td className="px-3 py-3 text-center text-gray-900">
                  {r.clients}
                  {r.referrals > 0 && <span className="block whitespace-nowrap text-xs text-gray-500">{L(`+${r.referrals} referred`, `+${r.referrals} إحالة`)}</span>}
                </td>
                <td className="hidden px-3 py-3 text-center text-gray-900 sm:table-cell">{r.open}</td>
                <td className="hidden whitespace-nowrap px-3 py-3 text-end text-gray-900 md:table-cell">{omr(r.received)}</td>
                <td className={`whitespace-nowrap px-3 py-3 text-end ${r.balance ? 'font-semibold text-red-600' : 'text-gray-400'}`}>{omr(r.balance)}</td>
                <td className="px-2 py-3 text-end"><ChevronRight size={15} className="inline text-gray-300 rtl:rotate-180" /></td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-10 text-center text-gray-500">{partners.length ? L('No partners match.', 'لا يوجد شركاء مطابقون.') : L('No partners yet.', 'لا يوجد شركاء بعد.')}</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {rows.length > 0 && <p className="mt-2 px-1 text-xs text-gray-500">{L('Clients, works and money do not include referred clients. Open a partner to see referrals.', 'لا تشمل أرقام العملاء والأعمال والمبالغ العملاء المحالين. افتح الشريك لعرض الإحالات.')}</p>}
    </section>
  );
}
