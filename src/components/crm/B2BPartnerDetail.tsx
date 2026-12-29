import { waLink } from '../../utils/whatsapp';
import { useMemo, useState } from 'react';
import { ArrowLeft, Building2, ChevronRight, Link2, MessageCircle, Pencil, Phone, Trash2, UserPlus, X } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { getLocalTodayDate, type DSREntry } from '../../utils/dsrSync';
import { getPartnerData, samePartner, type PartnerClient, type PartnerClientRow } from '../../utils/partnerData';
import { formatDateDMY } from '../common/DateDMYInput';
import { PartnerRoleChoice, type PartnerRole } from '../dsr/PartnerRoleChoice';
import { B2BPartnerForm } from './B2BPartnerForm';
import { B2BQuickClient } from './B2BQuickClient';
import type { B2BPartner } from './CRMB2BPartners';

interface Props {
  isAr: boolean;
  partner: B2BPartner;
  partners: B2BPartner[];
  clients: PartnerClient[];
  entries: DSREntry[];
  entriesLoaded: boolean;
  typeLabel: string;
  onBack: () => void;
  onOpenClient: (clientId: string) => void;
  onAddClient: () => void;
  onRefreshClients?: () => void;
  onPartnerSaved: (partner: B2BPartner) => void;
  onPartnerDeleted: (id: string) => void;
}

type Tab = 'clients' | 'works' | 'referrals' | 'details';
type Period = 'all' | 'month' | 'last';

const th = 'px-4 py-2 font-medium text-start whitespace-nowrap';
const td = 'px-4 py-2.5';
const dash = <span className="text-gray-300">—</span>;
const date = (d?: string) => (d ? formatDateDMY(d) : '—');

export function B2BPartnerDetail({
  isAr, partner, partners, clients, entries, entriesLoaded, typeLabel,
  onBack, onOpenClient, onAddClient, onRefreshClients, onPartnerSaved, onPartnerDeleted,
}: Props) {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const [tab, setTab] = useState<Tab>('clients');
  const [period, setPeriod] = useState<Period>('all');
  const [onlyClient, setOnlyClient] = useState<PartnerClientRow | null>(null);
  const [editing, setEditing] = useState(false);
  const [quickAdd, setQuickAdd] = useState(false);
  const [linkId, setLinkId] = useState('');
  const [linkRole, setLinkRole] = useState<PartnerRole>('b2b');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const data = useMemo(() => getPartnerData(partner, clients, entries), [partner, clients, entries]);

  const shownWorks = useMemo(() => {
    const [y, m] = getLocalTodayDate().split('-').map(Number);
    const month = period === 'month' ? `${y}-${String(m).padStart(2, '0')}`
      : period === 'last' ? (m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`)
      : '';
    const source = onlyClient ? data.clientRows.find(r => r.key === onlyClient.key)?.works || [] : data.works;
    return source.filter(w => !month || (w.date || '').startsWith(month));
  }, [data, period, onlyClient]);

  const updateClient = async (clientId: string, patch: Record<string, string | null>) => {
    setBusy(true);
    setError('');
    const { error: dbError } = await supabase.from('clients').update(patch).eq('id', clientId);
    setBusy(false);
    if (dbError) {
      setError(t('Not saved: ', 'لم يتم الحفظ: ') + dbError.message);
      return false;
    }
    onRefreshClients?.();
    return true;
  };

  const attach = (clientId: string, role: PartnerRole) =>
    updateClient(clientId, { b2b_partner_id: partner.id, b2b_partner_name: partner.name, partner_role: role, source: 'b2b' });

  const detach = (clientId: string, name: string) => {
    if (!window.confirm(t(`Remove "${name}" from ${partner.name}? The client is not deleted.`, `إزالة "${name}" من الشريك؟`))) return;
    updateClient(clientId, { b2b_partner_id: null, b2b_partner_name: null, partner_role: null, source: 'direct' });
  };

  const inUse = data.linked.length > 0 || data.works.length > 0;

  const remove = async () => {
    if (!window.confirm(t(`Delete partner "${partner.name}"?`, `حذف الشريك "${partner.name}"؟`))) return;
    setBusy(true);
    const { data: gone, error: dbError } = await supabase.from('b2b_partners').delete().eq('id', partner.id).select('id');
    setBusy(false);
    if (dbError || !gone?.length) {
      setError(t('Not deleted: ', 'لم يتم الحذف: ') + (dbError?.message || t('no permission', 'لا توجد صلاحية')));
      return;
    }
    onPartnerDeleted(partner.id);
  };

  const partnerChat = waLink(partner.phone);
  const button = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer';
  const rowAction = 'text-xs font-medium text-gray-500 hover:text-[#A11212] whitespace-nowrap cursor-pointer disabled:opacity-40';

  const empty = (text: string) => <p className="py-10 text-center text-sm text-gray-500">{text}</p>;
  const table = (head: React.ReactNode, body: React.ReactNode) => (
    <div className="overflow-x-auto rounded-lg border border-gray-200">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-gray-50 text-xs text-gray-500"><tr>{head}</tr></thead>
        <tbody className="divide-y divide-gray-100">{body}</tbody>
      </table>
    </div>
  );

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'clients', label: t('Clients', 'العملاء'), count: data.clientRows.length },
    { id: 'works', label: t('Works', 'الأعمال'), count: data.works.length },
    { id: 'referrals', label: t('Referrals', 'الإحالات'), count: data.referrals.length },
    { id: 'details', label: t('Details', 'التفاصيل') },
  ];

  const linkable = clients.filter(c => !samePartner(c, partner));

  return (
    <div className="space-y-5">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-gray-900 cursor-pointer">
        <ArrowLeft size={16} className="rtl:rotate-180" />
        {t('Back to partners', 'العودة إلى الشركاء')}
      </button>

      <div className="flex flex-col gap-4 rounded-xl border border-gray-200 bg-white p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-600">
            <Building2 size={22} />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-xl font-semibold text-gray-900">{partner.name}</h2>
            <p className="mt-0.5 text-sm text-gray-500">
              {[typeLabel, partner.contact_person, partner.cr_number && `CR ${partner.cr_number}`].filter(Boolean).join(' · ')}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {partnerChat && (
            <a href={partnerChat} target="_blank" rel="noreferrer" className={button}>
              <MessageCircle size={15} className="text-green-600" /> WhatsApp
            </a>
          )}
          <button type="button" onClick={() => setEditing(true)} className={button}>
            <Pencil size={15} /> {t('Edit', 'تعديل')}
          </button>
          <button type="button" onClick={() => setQuickAdd(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#A11212] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#860e0e] cursor-pointer">
            <UserPlus size={15} /> {t('Add client', 'إضافة عميل')}
          </button>
        </div>
      </div>

      {error && <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700">{error}</p>}

      <div className="rounded-xl border border-gray-200 bg-white">
        <div className="flex gap-1 overflow-x-auto border-b border-gray-200 px-3 pt-2">
          {tabs.map(x => (
            <button
              key={x.id}
              type="button"
              onClick={() => { setTab(x.id); setOnlyClient(null); }}
              className={`-mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium cursor-pointer ${tab === x.id ? 'border-[#A11212] text-[#A11212]' : 'border-transparent text-gray-500 hover:text-gray-800'}`}
            >
              {x.label}
              {x.count !== undefined && <span className="text-xs text-gray-400">{x.count}</span>}
            </button>
          ))}
        </div>

        <div className="space-y-4 p-5">
          {!entriesLoaded && tab !== 'details' && <p className="text-xs text-gray-400">{t('Loading works…', 'جارٍ تحميل الأعمال…')}</p>}

          {(tab === 'clients' || tab === 'referrals') && (
            <div className="flex flex-col gap-2 rounded-lg border border-gray-200 bg-gray-50 p-3 sm:flex-row sm:items-center">
              <span className="flex shrink-0 items-center gap-1.5 text-sm font-medium text-gray-700">
                <Link2 size={14} className="text-gray-400" /> {t('Add an existing client', 'إضافة عميل موجود')}
              </span>
              <select
                value={linkId}
                onChange={e => { setLinkId(e.target.value); setLinkRole(tab === 'referrals' ? 'referral' : 'b2b'); }}
                className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212] cursor-pointer"
              >
                <option value="">{t('Select a client', 'اختر عميلاً')}</option>
                {linkable.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.companyName || c.name}{c.registrationNumber ? ` (CR ${c.registrationNumber})` : ''}
                  </option>
                ))}
              </select>
              {linkId && <div className="sm:w-80"><PartnerRoleChoice isAr={isAr} value={linkRole} onChange={setLinkRole} /></div>}
              <button
                type="button"
                disabled={!linkId || busy}
                onClick={async () => { if (await attach(linkId, linkRole)) setLinkId(''); }}
                className="shrink-0 rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-black disabled:opacity-40 cursor-pointer"
              >
                {t('Add', 'إضافة')}
              </button>
            </div>
          )}

          {tab === 'clients' && (data.clientRows.length === 0 ? empty(t('No clients from this partner yet', 'لا يوجد عملاء بعد')) : table(
            <>
              <th className={th}>{t('Client', 'العميل')}</th>
              <th className={th}>{t('Contact', 'التواصل')}</th>
              <th className={`${th} !text-end`}>{t('Works', 'الأعمال')}</th>
              <th className={th}>{t('Last work', 'آخر عمل')}</th>
              <th className={th} />
            </>,
            data.clientRows.map(row => (
              <tr key={row.key} className="hover:bg-gray-50">
                <td className={td}>
                  {row.id ? (
                    <button type="button" onClick={() => onOpenClient(row.id!)} className="text-start font-medium text-gray-900 hover:text-[#A11212] cursor-pointer">{row.name}</button>
                  ) : <span className="font-medium text-gray-900">{row.name}</span>}
                  <p className="text-xs text-gray-500">{row.cr ? `CR ${row.cr}` : ''}{!row.id && ` · ${t('not in client list', 'غير مسجل')}`}</p>
                </td>
                <td className={`${td} text-gray-700`}>{row.phone || dash}</td>
                <td className={`${td} text-end tabular-nums`}>
                  {row.works.length ? (
                    <button type="button" onClick={() => { setOnlyClient(row); setPeriod('all'); setTab('works'); }} className="inline-flex items-center font-medium text-[#A11212] hover:underline cursor-pointer">
                      {row.works.length}<ChevronRight size={14} className="rtl:rotate-180" />
                    </button>
                  ) : <span className="text-gray-300">0</span>}
                </td>
                <td className={`${td} whitespace-nowrap text-gray-700`}>{row.works[0] ? date(row.works[0].date) : dash}</td>
                <td className={`${td} space-x-3 text-end rtl:space-x-reverse`}>
                  {row.linked && row.id && (
                    <>
                      <button type="button" disabled={busy} onClick={() => attach(row.id!, 'referral')} className={rowAction}>{t('Move to referrals', 'نقل إلى الإحالات')}</button>
                      <button type="button" disabled={busy} onClick={() => detach(row.id!, row.name)} className={rowAction}>{t('Remove', 'إزالة')}</button>
                    </>
                  )}
                </td>
              </tr>
            )),
          ))}

          {tab === 'works' && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <select value={period} onChange={e => setPeriod(e.target.value as Period)} className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm cursor-pointer">
                  <option value="all">{t('All time', 'كل الفترات')}</option>
                  <option value="month">{t('This month', 'هذا الشهر')}</option>
                  <option value="last">{t('Last month', 'الشهر الماضي')}</option>
                </select>
                {onlyClient && (
                  <button type="button" onClick={() => setOnlyClient(null)} className="inline-flex items-center gap-1 rounded-full bg-red-50 px-3 py-1 text-xs font-medium text-[#A11212] cursor-pointer">
                    {onlyClient.name} <X size={12} />
                  </button>
                )}
                <span className="ms-auto text-sm text-gray-500">{shownWorks.length} {t('works', 'عمل')}</span>
              </div>
              {shownWorks.length === 0 ? empty(t('No works in this period', 'لا توجد أعمال في هذه الفترة')) : table(
                <>
                  <th className={th}>{t('Date', 'التاريخ')}</th>
                  <th className={th}>{t('Client', 'العميل')}</th>
                  <th className={th}>{t('Service', 'الخدمة')}</th>
                  <th className={th}>{t('Given by', 'من')}</th>
                  <th className={th}>{t('Staff', 'الموظف')}</th>
                  <th className={`${th} !text-end`}>{t('Amount (OMR)', 'المبلغ')}</th>
                  <th className={th}>{t('Status', 'الحالة')}</th>
                </>,
                shownWorks.map(w => (
                  <tr key={w.id}>
                    <td className={`${td} whitespace-nowrap text-gray-700`}>{date(w.date)}</td>
                    <td className={td}>
                      <p className="font-medium text-gray-900">{w.company_name}</p>
                      {w.cr_number && <p className="text-xs text-gray-500">CR {w.cr_number}</p>}
                    </td>
                    <td className={`${td} text-gray-700`}>{w.service}</td>
                    <td className={`${td} text-gray-700`}>{w.partner_contact || dash}</td>
                    <td className={`${td} text-gray-700`}>{w.employee_name || dash}</td>
                    <td className={`${td} text-end tabular-nums text-gray-900`}>{Number(w.amount || 0).toFixed(3)}</td>
                    <td className={td}>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${w.status === 'Paid' ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-800'}`}>{w.status}</span>
                    </td>
                  </tr>
                )),
              )}
            </>
          )}

          {tab === 'referrals' && (data.referrals.length === 0 ? empty(t('No referrals from this partner yet', 'لا توجد إحالات بعد')) : table(
            <>
              <th className={th}>{t('Client', 'العميل')}</th>
              <th className={th}>{t('Contact', 'التواصل')}</th>
              <th className={th}>{t('Added', 'أضيف')}</th>
              <th className={th}>{t('Services done', 'الخدمات المنجزة')}</th>
              <th className={th} />
            </>,
            data.referrals.map(({ client, works }) => {
              const name = client.companyName || client.name || '—';
              const services = Array.from(new Set(works.map(w => w.service).filter(Boolean)));
              return (
                <tr key={client.id} className="hover:bg-gray-50">
                  <td className={td}>
                    <button type="button" onClick={() => onOpenClient(client.id)} className="text-start font-medium text-gray-900 hover:text-[#A11212] cursor-pointer">{name}</button>
                    {client.registrationNumber && <p className="text-xs text-gray-500">CR {client.registrationNumber}</p>}
                  </td>
                  <td className={`${td} text-gray-700`}>{client.phone || client.email || dash}</td>
                  <td className={`${td} whitespace-nowrap text-gray-700`}>{date(client.created_at)}</td>
                  <td className={td}>
                    {works.length ? (
                      <>
                        <p className="text-gray-800">{services.join(', ')}</p>
                        <p className="text-xs text-gray-500">{works.length} {t('works, last', 'أعمال، آخرها')} {date(works[0].date)}</p>
                      </>
                    ) : <span className="text-xs text-gray-400">{t('No work yet', 'لا يوجد عمل بعد')}</span>}
                  </td>
                  <td className={`${td} space-x-3 text-end rtl:space-x-reverse`}>
                    <button type="button" disabled={busy} onClick={() => attach(client.id, 'b2b')} className={rowAction}>{t('Move to clients', 'نقل إلى العملاء')}</button>
                    <button type="button" disabled={busy} onClick={() => detach(client.id, name)} className={rowAction}>{t('Remove', 'إزالة')}</button>
                  </td>
                </tr>
              );
            }),
          ))}

          {tab === 'details' && (
            <div className="space-y-6">
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  [t('Contact person', 'الشخص المسؤول'), partner.contact_person],
                  [t('Phone', 'الهاتف'), partner.phone],
                  [t('Email', 'البريد'), partner.email],
                  [t('CR number', 'السجل التجاري'), partner.cr_number],
                  [t('Location', 'الموقع'), partner.location],
                  [t('Partner since', 'شريك منذ'), partner.created_at && date(partner.created_at)],
                  [t('Notes', 'ملاحظات'), partner.notes],
                ].map(([label, value]) => (
                  <div key={label as string}>
                    <dt className="text-xs text-gray-500">{label}</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap text-sm font-medium text-gray-900">{value || dash}</dd>
                  </div>
                ))}
              </dl>
              <div className="flex flex-wrap items-center gap-3 border-t border-gray-100 pt-4">
                {partner.phone && (
                  <a href={`tel:${partner.phone}`} className={button}><Phone size={14} /> {t('Call', 'اتصال')}</a>
                )}
                <button
                  type="button"
                  disabled={inUse || busy || !entriesLoaded}
                  onClick={remove}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3.5 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Trash2 size={14} /> {t('Delete partner', 'حذف الشريك')}
                </button>
                {inUse && <span className="text-xs text-gray-500">{t('Cannot delete: this partner has clients or works.', 'لا يمكن الحذف: للشريك عملاء أو أعمال.')}</span>}
              </div>
            </div>
          )}
        </div>
      </div>

      {quickAdd && (
        <B2BQuickClient
          isAr={isAr}
          partner={partner}
          onClose={() => setQuickAdd(false)}
          onSaved={() => onRefreshClients?.()}
          onFullForm={() => { setQuickAdd(false); onAddClient(); }}
        />
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5">
            <h3 className="mb-4 text-base font-semibold text-gray-900">{t('Edit partner', 'تعديل الشريك')}</h3>
            <B2BPartnerForm
              isAr={isAr}
              partner={partner}
              existing={partners.filter(p => p.id !== partner.id)}
              onCancel={() => setEditing(false)}
              onSaved={saved => {
                setEditing(false);
                onPartnerSaved(saved);
                if (saved.name !== partner.name) onRefreshClients?.();
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
