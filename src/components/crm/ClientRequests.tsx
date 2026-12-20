import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, MessageCircle, Phone } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabaseClient';
import { callTimeText, type ClientRequest } from '../../utils/clientRequests';
import { hrConfirm } from '../common/confirm';
import { MessageBar, StatusBadge } from '../common/uiParts';
import { plainButton, whatsAppLink } from './club/shared';

/** Service and call requests sent from the client portal, newest first. Shown only when there are some. */
export default function ClientRequests({ isAr }: { isAr: boolean }) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { user } = useAuth();
  const [rows, setRows] = useState<ClientRequest[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: problem } = await supabase.from('client_requests').select('*').eq('status', 'new').order('created_at', { ascending: false });
    if (!problem) return setRows((data || []) as ClientRequest[]);
    // The table comes with client_portal_requests.sql; until then there is nothing to show
    if (problem.code !== 'PGRST205' && problem.code !== '42P01') setError(problem.message);
  }, []);

  useEffect(() => {
    void load();
    const channel = supabase.channel('crm-client-requests')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'client_requests' }, () => void load())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [load]);

  /** Returns true when saved. Someone else may have handled it a moment ago. */
  const finish = async (r: ClientRequest) => {
    const { data, error: problem } = await supabase.from('client_requests')
      .update({ status: 'done', handled_by: user?.id, handled_at: new Date().toISOString() }).eq('id', r.id).eq('status', 'new').select('id');
    if (problem) { setError(problem.message); return false; }
    setRows(all => all.filter(x => x.id !== r.id));
    return !!data?.length;
  };

  const done = async (r: ClientRequest) => {
    if (!(await hrConfirm({
      title: L('Request handled?', 'تمت معالجة الطلب؟'),
      message: L(`${nameOf(r)} will no longer see it as waiting, and it leaves this list.`, `لن يظهر كطلب معلق لدى ${nameOf(r)}، وسيُزال من هذه القائمة.`),
      confirmText: L('Yes, handled', 'نعم، تمت'),
    }))) return;
    setBusy(r.id);
    setError('');
    await finish(r);
    setBusy('');
  };

  /** A Business Club member who is not a client yet. Marked first, so two people cannot add the same lead. */
  const addLead = async (r: ClientRequest) => {
    setBusy(r.id);
    setError('');
    if (await finish(r)) {
      const { error: problem } = await supabase.from('crm_leads').insert({
        contact_name: r.contact_name || r.company_name || r.phone || 'Client portal', company_name: r.company_name, phone: r.phone,
        source: 'Client Portal', interested_service: r.service_name || 'Call request', status: 'new', priority: 'medium',
        notes: r.details || 'Asked from the client portal',
      });
      if (problem) {
        setError(`${L('The lead was not added', 'لم تُضف الفرصة')}: ${problem.message}`);
        await supabase.from('client_requests').update({ status: 'new', handled_by: null, handled_at: null }).eq('id', r.id);
        void load();
      }
    }
    setBusy('');
  };

  const nameOf = (r: ClientRequest) => r.company_name || r.contact_name || L('Client', 'عميل');

  if (!rows.length && !error) return null;
  return (
    <section className="rounded-lg border border-gray-200 bg-white">
      <div className="border-b border-gray-200 px-4 py-3">
        <h3 className="text-sm font-semibold text-gray-900">{L('Requests from clients', 'طلبات العملاء')} ({rows.length})</h3>
        <p className="mt-0.5 text-xs text-gray-500">{L('Sent from the client portal. Press Handled when it is done.', 'أُرسلت من بوابة العملاء. اضغط «تمت» عند الانتهاء.')}</p>
      </div>
      {error && <div className="p-3"><MessageBar tone="error" onClose={() => setError('')} closeLabel={L('Close', 'إغلاق')}>{error}</MessageBar></div>}
      <ul className="divide-y divide-gray-100">
        {rows.map(r => {
          const chat = whatsAppLink(r.phone, isAr ? 'مرحباً، معك فريق ميسرة بخصوص طلبك.' : 'Hello, this is the Maisarah team about your request.');
          return (
            <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1 basis-60">
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-gray-900">
                  {r.client_id ? <Link to={`/crm/clients/${r.client_id}`} className="hover:underline">{nameOf(r)}</Link> : nameOf(r)}
                  <StatusBadge tone={r.kind === 'call' ? 'amber' : 'blue'}>{r.kind === 'call' ? L('Call', 'اتصال') : r.kind === 'change' ? L('New company details', 'بيانات شركة جديدة') : L('Service', 'خدمة')}</StatusBadge>
                  {!r.client_id && <StatusBadge tone="grey">{L('Club member', 'عضو النادي')}</StatusBadge>}
                </p>
                <p className="mt-0.5 break-words text-sm text-gray-700">
                  {[r.service_name, r.kind === 'call' ? callTimeText(r.call_time, isAr) : '', r.details].filter(Boolean).join(' · ')}
                </p>
                <p className="mt-0.5 text-xs text-gray-500">
                  {r.company_name && r.contact_name ? `${r.contact_name} · ` : ''}{new Date(r.created_at).toLocaleString(isAr ? 'ar-OM-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {r.phone && <a href={`tel:${r.phone.replace(/[^\d+]/g, '')}`} className={plainButton}><Phone size={15} /><bdi dir="ltr">{r.phone}</bdi></a>}
                {chat && <a href={chat} target="_blank" rel="noreferrer" className={plainButton} aria-label={`WhatsApp ${nameOf(r)}`}><MessageCircle size={15} className="text-emerald-600" />WhatsApp</a>}
                {!r.client_id && <button type="button" disabled={busy === r.id} onClick={() => void addLead(r)} className={plainButton}>{L('Add to leads', 'إضافة إلى الفرص')}</button>}
                <button type="button" disabled={busy === r.id} onClick={() => void done(r)} className={plainButton}><Check size={15} />{L('Handled', 'تمت')}</button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
