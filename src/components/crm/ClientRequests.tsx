import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Briefcase, Check, FileText, MessageCircle, Phone, PhoneCall } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabaseClient';
import { callTimeText, replyState, type ClientRequest } from '../../utils/clientRequests';
import { hrConfirm } from '../common/confirm';
import { MessageBar, StatusBadge } from '../common/uiParts';
import { Modal } from '../manager/ClientForm';
import ComboWork from './ComboWork';
import { plainButton, whatsAppLink } from './club/shared';

interface QuoteState { id: string; request_id: string; quote_number: string | null; version: number | null; status: string; client_decision: string | null; client_reason: string | null }

/**
 * Service and call requests sent from the client portal, newest first. Shown only when there are some.
 * Each request has to be answered within 2 working days; a quotation or a work can be made from it.
 */
export default function ClientRequests({ isAr }: { isAr: boolean }) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { user } = useAuth();
  const navigate = useNavigate();
  const [rows, setRows] = useState<ClientRequest[]>([]);
  const [quotes, setQuotes] = useState<QuoteState[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [working, setWorking] = useState<ClientRequest | null>(null);
  const [, setTick] = useState(0);

  const load = useCallback(async () => {
    const { data, error: problem } = await supabase.from('client_requests').select('*').eq('status', 'new').order('created_at', { ascending: false });
    if (problem) {
      // The table comes with client_portal_requests.sql; until then there is nothing to show
      if (problem.code !== 'PGRST205' && problem.code !== '42P01') setError(problem.message);
      return;
    }
    const list = (data || []) as ClientRequest[];
    setRows(list);
    const ids = list.filter(r => r.kind === 'service').map(r => r.id);
    if (!ids.length) return setQuotes([]);
    const q = await supabase.from('quotations').select('id, request_id, quote_number, version, status, client_decision, client_reason')
      .in('request_id', ids).order('created_at', { ascending: false });
    if (q.error) console.warn('Request quotations:', q.error.message);
    else setQuotes((q.data || []) as QuoteState[]);
  }, []);

  useEffect(() => {
    void load();
    // Reminders that are due go out now, in case the scheduled check is not on
    void supabase.rpc('remind_late_requests').then(({ error: problem }) => { if (problem) console.warn('Request reminders:', problem.message); });
    const channel = supabase.channel('crm-client-requests')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'client_requests' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'quotations' }, () => void load())
      .subscribe();
    // "Late" appears without a refresh
    const timer = setInterval(() => setTick(n => n + 1), 5 * 60000);
    return () => { clearInterval(timer); void supabase.removeChannel(channel); };
  }, [load]);

  const nameOf = (r: ClientRequest) => r.company_name || r.contact_name || L('Client', 'عميل');

  /** Saves a change; someone else may have handled the request a moment ago */
  const change = async (r: ClientRequest, values: Partial<ClientRequest>, onlyNew = true) => {
    let query = supabase.from('client_requests').update(values).eq('id', r.id);
    if (onlyNew) query = query.eq('status', 'new');
    const { data, error: problem } = await query.select('id');
    if (problem) { setError(problem.message); return false; }
    void load();
    return !!data?.length;
  };

  const run = async (r: ClientRequest, task: () => Promise<unknown>) => {
    setBusy(r.id);
    setError('');
    await task();
    setBusy('');
  };

  const done = async (r: ClientRequest) => {
    if (!(await hrConfirm({
      title: L('Request handled?', 'تمت معالجة الطلب؟'),
      message: L(`${nameOf(r)} will no longer see it as waiting, and it leaves this list.`, `لن يظهر كطلب معلق لدى ${nameOf(r)}، وسيُزال من هذه القائمة.`),
      confirmText: L('Yes, handled', 'نعم، تمت'),
    }))) return;
    void run(r, () => change(r, { status: 'done', handled_by: user?.id, handled_at: new Date().toISOString() } as Partial<ClientRequest>));
  };

  /** A Business Club member who is not a client yet. Marked first, so two people cannot add the same lead. */
  const addLead = (r: ClientRequest) => run(r, async () => {
    if (!(await change(r, { status: 'done', handled_by: user?.id, handled_at: new Date().toISOString() } as Partial<ClientRequest>))) return;
    const { error: problem } = await supabase.from('crm_leads').insert({
      contact_name: r.contact_name || r.company_name || r.phone || 'Client portal', company_name: r.company_name, phone: r.phone,
      source: 'Client Portal', interested_service: r.service_name || 'Call request', status: 'new', priority: 'medium',
      notes: [r.ref_no, r.financial_year && `FY ${r.financial_year}`, r.details || 'Asked from the client portal'].filter(Boolean).join(' · '),
    });
    if (problem) {
      setError(`${L('The lead was not added', 'لم تُضف الفرصة')}: ${problem.message}`);
      await change(r, { status: 'new', handled_by: null, handled_at: null } as unknown as Partial<ClientRequest>, false);
    }
  });

  /** The works CRM made for this request: the first one is linked and the request is closed */
  const linkWork = async (ids: string[]) => {
    const r = working;
    if (!r || !ids[0]) return;
    if (await change(r, { work_id: ids[0], owner_id: r.owner_id || user?.id } as Partial<ClientRequest>, false)) setWorking(null);
  };

  const quoteText = (q: QuoteState) => {
    const name = `${q.quote_number || L('Quotation', 'عرض سعر')}${(q.version || 1) > 1 ? ` v${q.version}` : ''}`;
    if (q.client_decision === 'accepted') return { tone: 'green' as const, text: `${name}: ${L('client accepted, create the work', 'قبله العميل، أنشئ العمل')}` };
    if (q.client_decision === 'rejected') return { tone: 'red' as const, text: `${name}: ${L('client declined', 'رفضه العميل')}${q.client_reason ? ` · ${q.client_reason}` : ''}` };
    if (q.status === 'draft') return { tone: 'grey' as const, text: `${name}: ${L('draft, not sent', 'مسودة، لم يُرسل')}` };
    return { tone: 'amber' as const, text: `${name}: ${L('waiting for the client', 'بانتظار العميل')}` };
  };

  if (!rows.length && !error) return null;
  const late = rows.filter(r => replyState(r) === 'late').length;
  return (
    <section className="rounded-lg border border-gray-200 bg-white">
      <div className="border-b border-gray-200 px-4 py-3">
        <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-gray-900">
          {L('Requests from clients', 'طلبات العملاء')} ({rows.length})
          {late > 0 && <StatusBadge tone="red">{L(`${late} late`, `${late} متأخر`)}</StatusBadge>}
        </h3>
        <p className="mt-0.5 text-xs text-gray-500">{L('Reply within 2 working days. A quotation, a call or a work counts as a reply.', 'يجب الرد خلال يومي عمل. يُحتسب عرض السعر أو الاتصال أو إنشاء العمل رداً.')}</p>
      </div>
      {error && <div className="p-3"><MessageBar tone="error" onClose={() => setError('')} closeLabel={L('Close', 'إغلاق')}>{error}</MessageBar></div>}
      <ul className="divide-y divide-gray-100">
        {rows.map(r => {
          const chat = whatsAppLink(r.phone, isAr ? 'مرحباً، معك فريق ميسرة بخصوص طلبك.' : 'Hello, this is the Maisarah team about your request.');
          const state = replyState(r);
          const mine = quotes.filter(q => q.request_id === r.id);
          return (
            <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1 basis-60">
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-gray-900">
                  {r.client_id ? <Link to={`/crm/clients/${r.client_id}`} className="hover:underline">{nameOf(r)}</Link> : nameOf(r)}
                  <StatusBadge tone={r.kind === 'call' ? 'amber' : 'blue'}>{r.kind === 'call' ? L('Call', 'اتصال') : r.kind === 'change' ? L('New company details', 'بيانات شركة جديدة') : L('Service', 'خدمة')}</StatusBadge>
                  {!r.client_id && <StatusBadge tone="grey">{L('Club member', 'عضو النادي')}</StatusBadge>}
                  {state === 'late' && <StatusBadge tone="red">{L('Late: reply now', 'متأخر: رُدّ الآن')}</StatusBadge>}
                  {state === 'today' && <StatusBadge tone="amber">{L('Reply today', 'رُدّ اليوم')}</StatusBadge>}
                  {state === 'answered' && <StatusBadge tone="green">{L('Replied', 'تم الرد')}</StatusBadge>}
                </p>
                <p className="mt-0.5 break-words text-sm text-gray-700">
                  {[r.service_name, r.financial_year && `${L('Financial year', 'السنة المالية')} ${r.financial_year}`, r.kind === 'call' ? callTimeText(r.call_time, isAr) : '', r.details].filter(Boolean).join(' · ')}
                </p>
                <p className="mt-0.5 text-xs text-gray-500">
                  {r.ref_no && <><bdi dir="ltr">{r.ref_no}</bdi> · </>}
                  {r.company_name && r.contact_name ? `${r.contact_name} · ` : ''}{new Date(r.created_at).toLocaleString(isAr ? 'ar-OM-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                </p>
                {mine.map(q => {
                  const s = quoteText(q);
                  return <p key={q.id} className="mt-1"><StatusBadge tone={s.tone}>{s.text}</StatusBadge></p>;
                })}
              </div>
              <div className="flex flex-wrap gap-2">
                {r.phone && <a href={`tel:${r.phone.replace(/[^\d+]/g, '')}`} className={plainButton}><Phone size={15} /><bdi dir="ltr">{r.phone}</bdi></a>}
                {chat && <a href={chat} target="_blank" rel="noreferrer" className={plainButton} aria-label={`WhatsApp ${nameOf(r)}`}><MessageCircle size={15} className="text-emerald-600" />WhatsApp</a>}
                {state !== 'answered' && (
                  <button type="button" disabled={busy === r.id} onClick={() => void run(r, () => change(r, { replied_at: new Date().toISOString(), owner_id: r.owner_id || user?.id } as Partial<ClientRequest>))} className={plainButton} title={L('You called or wrote to the client', 'اتصلت بالعميل أو راسلته')}>
                    <PhoneCall size={15} />{L('Contacted', 'تم التواصل')}
                  </button>
                )}
                {r.kind === 'service' && (
                  <button type="button" onClick={() => navigate(`/crm/quotations?request=${r.id}`)} className={plainButton}><FileText size={15} />{L('New quotation', 'عرض سعر جديد')}</button>
                )}
                {r.kind === 'service' && r.client_id && (
                  <button type="button" disabled={busy === r.id} onClick={() => setWorking(r)} className={plainButton}><Briefcase size={15} />{L('Create work', 'إنشاء عمل')}</button>
                )}
                {!r.client_id && <button type="button" disabled={busy === r.id} onClick={() => void addLead(r)} className={plainButton}>{L('Add to leads', 'إضافة إلى الفرص')}</button>}
                <button type="button" disabled={busy === r.id} onClick={() => void done(r)} className={plainButton}><Check size={15} />{L('Handled', 'تمت')}</button>
              </div>
            </li>
          );
        })}
      </ul>

      {working && working.client_id && (
        <Modal title={`${L('Create work', 'إنشاء عمل')} · ${working.ref_no || ''}`} isAr={isAr} wide onClose={() => setWorking(null)}>
          <p className="mb-3 text-xs text-gray-600">{L('The first work you save is linked to this request. The client then follows it in the portal.', 'أول عمل تحفظه يُربط بهذا الطلب، ويتابعه العميل في البوابة.')}</p>
          <ComboWork
            embedded
            isAr={isAr}
            clients={[{ id: working.client_id, name: nameOf(working), companyName: working.company_name || undefined }]}
            clientId={working.client_id}
            onClientChange={() => undefined}
            onChanged={() => void load()}
            startService={working.service_name || undefined}
            onAssigned={ids => void linkWork(ids)}
          />
        </Modal>
      )}
    </section>
  );
}
