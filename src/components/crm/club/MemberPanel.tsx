import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, MessageCircle } from 'lucide-react';
import { supabase } from '../../../lib/supabaseClient';
import { PointsHistory } from '../../club/PointsHistory';
import {
  Badge, Modal, formatDate, input, plainButton, primaryButton, whatsAppButton, whatsAppLink,
  type Booking, type ClubEvent, type ClubMember,
} from './shared';

interface Props {
  member: ClubMember;
  bookings: Booking[];
  events: ClubEvent[];
  /** All members, to name who invited this one and whom they invited */
  members?: ClubMember[];
  isAr: boolean;
  onClose: () => void;
  onChanged: (message: string) => void;
}

/** Everything about one member, in a side panel */
export function MemberPanel({ member, bookings, events, members = [], isAr, onClose, onChanged }: Props) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const navigate = useNavigate();
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const [historyKey, setHistoryKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const invited = members.filter(m => m.referred_by === member.id);
  const mine = bookings.filter(b => b.member_id === member.id && b.status !== 'cancelled');
  const attended = mine.filter(b => b.status === 'attended').length;
  const link = whatsAppLink(member.phone, L(
    `Hello ${member.full_name}, this is Maisarah Business Club.`,
    `مرحباً ${member.full_name}، معك نادي ميسرة للأعمال.`,
  ));

  const update = async (changes: Partial<ClubMember>, message: string) => {
    setBusy(true);
    setError('');
    const { error: saveError } = await supabase.from('business_club_members').update(changes).eq('id', member.id);
    setBusy(false);
    if (saveError) setError(saveError.message);
    else onChanged(message);
  };

  const remove = async () => {
    if (!window.confirm(L(
      `Delete ${member.full_name} from the Business Club? Their event bookings will be removed too. The client account and login are not deleted.`,
      `حذف ${member.full_name} من نادي الأعمال؟ سيتم حذف حجوزاته أيضاً. لن يتم حذف حساب العميل أو تسجيل دخوله.`,
    ))) return;
    setBusy(true);
    setError('');
    const { data, error: deleteError } = await supabase.from('business_club_members').delete().eq('id', member.id).select('id');
    setBusy(false);
    if (deleteError) setError(deleteError.message);
    else if (!data?.length) setError(L('Not deleted. You may not have permission.', 'لم يتم الحذف. قد لا تملك الصلاحية.'));
    else onChanged(L('Member deleted', 'تم حذف العضو'));
  };

  // With a reason, written into the points history (club_points_history.sql)
  const changePoints = async (sign: 1 | -1) => {
    const amount = Math.abs(Math.round(Number(points)));
    if (!amount) return;
    if (!reason.trim()) { setError(L('Write why the points change.', 'اكتب سبب تغيير النقاط.')); return; }
    setBusy(true);
    setError('');
    const { error: rpcError } = await supabase.rpc('club_adjust_points', { p_member_id: member.id, p_change: sign * amount, p_reason: reason.trim() });
    setBusy(false);
    if (rpcError && /club_adjust_points|function/i.test(rpcError.message)) {
      // the SQL is not run yet: change the total as before
      await update({ loyalty_points: Math.max(0, (member.loyalty_points || 0) + sign * amount) }, L('Points updated', 'تم تحديث النقاط'));
    } else if (rpcError) {
      setError(rpcError.message);
      return;
    } else {
      onChanged(L('Points updated', 'تم تحديث النقاط'));
    }
    setPoints('');
    setReason('');
    setHistoryKey(k => k + 1);
  };

  const rows: [string, React.ReactNode][] = [
    [L('Membership number', 'رقم العضوية'), <span className="font-mono">{member.membership_number}</span>],
    [L('Company', 'الشركة'), member.company_name || '—'],
    [L('Email', 'البريد'), <a href={`mailto:${member.email}`} className="hover:underline">{member.email}</a>],
    [L('WhatsApp', 'الواتساب'), <span dir="ltr">{member.phone || '—'}</span>],
    [L('Interested in', 'مهتم بـ'), member.interest || '—'],
    [L('Joined', 'تاريخ الانضمام'), formatDate(member.joined_date || member.created_at)],
    [L('Invited by', 'بدعوة من'), members.find(m => m.id === member.referred_by)?.full_name || '—'],
    [L('Friends invited', 'أصدقاء دعاهم'), invited.length ? invited.map(m => m.full_name).join(', ') : '0'],
  ];

  return (
    <Modal title={member.full_name} subtitle={member.company_name || member.email} onClose={onClose} isAr={isAr} side>
      <div className="space-y-6">
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={member.status === 'active' ? 'green' : 'red'}>
            {member.status === 'active' ? L('Active', 'نشط') : member.status === 'suspended' ? L('Suspended', 'موقوف') : L('Cancelled', 'ملغى')}
          </Badge>
          <Badge tone={member.client_id ? 'blue' : 'gray'}>{member.client_id ? L('Client', 'عميل') : L('Not a client yet', 'ليس عميلاً بعد')}</Badge>
        </div>

        <div className="flex flex-wrap gap-2">
          {link && (
            <a href={link} target="_blank" rel="noreferrer" className={whatsAppButton}>
              <MessageCircle size={15} /> WhatsApp
            </a>
          )}
          {member.client_id && (
            <button type="button" onClick={() => navigate(`/crm/clients/${member.client_id}`)} className={plainButton}>
              <ExternalLink size={14} /> {L('Open client', 'فتح العميل')}
            </button>
          )}
          {!member.client_id && member.lead_id && (
            <button type="button" onClick={() => navigate('/crm/leads')} className={plainButton}>
              <ExternalLink size={14} /> {L('Open Lead Pipeline', 'فتح العملاء المحتملين')}
            </button>
          )}
        </div>

        <dl className="divide-y divide-gray-100 rounded-lg border border-gray-200">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 px-3 py-2 text-sm">
              <dt className="text-gray-500">{k}</dt>
              <dd className="break-all text-end font-medium text-gray-900">{v}</dd>
            </div>
          ))}
        </dl>

        <section>
          <h4 className="mb-2 text-sm font-semibold text-gray-900">
            {L('Points', 'النقاط')}: {(member.loyalty_points || 0).toLocaleString()}
          </h4>
          <div className="flex gap-2">
            <input type="number" min={1} value={points} onChange={e => setPoints(e.target.value)} placeholder={L('How many?', 'كم؟')} className={`${input} w-28 shrink-0`} />
            <input value={reason} onChange={e => setReason(e.target.value)} maxLength={200} placeholder={L('Why? e.g. Attended workshop', 'السبب؟ مثال: حضر ورشة')} className={input} />
          </div>
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={busy || !points} onClick={() => changePoints(1)} className={primaryButton}>{L('Add', 'إضافة')}</button>
            <button type="button" disabled={busy || !points} onClick={() => changePoints(-1)} className={plainButton}>{L('Remove', 'خصم')}</button>
          </div>
          <h5 className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-gray-500">{L('Points history', 'سجل النقاط')}</h5>
          <PointsHistory memberId={member.id} isAr={isAr} reloadKey={`${historyKey}-${member.loyalty_points}`} />
        </section>

        <section>
          <h4 className="mb-2 text-sm font-semibold text-gray-900">
            {L('Events', 'الفعاليات')}: {mine.length} {L('booked', 'محجوزة')}, {attended} {L('attended', 'حضرها')}
          </h4>
          {mine.length === 0 ? (
            <p className="text-sm text-gray-500">{L('No bookings yet.', 'لا توجد حجوزات بعد.')}</p>
          ) : (
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
              {mine.map(b => {
                const event = events.find(e => e.id === b.event_id);
                return (
                  <li key={b.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-gray-900">{event?.title || '—'}</span>
                      <span className="text-xs text-gray-500">{formatDate(event?.event_date)}</span>
                    </span>
                    <Badge tone={b.status === 'attended' ? 'green' : 'gray'}>{b.status === 'attended' ? L('Attended', 'حضر') : L('Booked', 'محجوز')}</Badge>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 pt-4">
          {member.status === 'active' ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (window.confirm(L(`Suspend ${member.full_name}? They will not be able to book events.`, `إيقاف ${member.full_name}؟ لن يتمكن من حجز الفعاليات.`))) {
                  void update({ status: 'suspended' }, L('Member suspended', 'تم إيقاف العضو'));
                }
              }}
              className="text-sm font-medium text-red-600 hover:underline cursor-pointer"
            >
              {L('Suspend membership', 'إيقاف العضوية')}
            </button>
          ) : (
            <button type="button" disabled={busy} onClick={() => update({ status: 'active' }, L('Member activated', 'تم تفعيل العضو'))} className={plainButton}>
              {L('Activate membership', 'تفعيل العضوية')}
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => void remove()} className="text-sm font-medium text-red-600 hover:underline cursor-pointer">
            {L('Delete member', 'حذف العضو')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
