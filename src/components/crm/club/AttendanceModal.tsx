import { useState } from 'react';
import { Check, MessageCircle } from 'lucide-react';
import { supabase } from '../../../lib/supabaseClient';
import {
  Modal, formatDate, input, plainButton, whatsAppButton, whatsAppLink,
  type Booking, type ClubEvent, type ClubMember,
} from './shared';

interface Props {
  event: ClubEvent;
  bookings: Booking[];
  members: ClubMember[];
  isAr: boolean;
  onClose: () => void;
  onChanged: () => void;
}

/** Who booked an event, and who actually came */
export function AttendanceModal({ event, bookings, members, isAr, onClose, onChanged }: Props) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [busyId, setBusyId] = useState('');
  const [walkIn, setWalkIn] = useState('');
  const [error, setError] = useState('');

  const list = bookings.filter(b => b.event_id === event.id && b.status !== 'cancelled');
  const came = list.filter(b => b.status === 'attended').length;
  const booked = new Set(list.map(b => b.member_id));
  const others = members.filter(m => m.status === 'active' && !booked.has(m.id));

  const toggle = async (b: Booking) => {
    setBusyId(b.id);
    setError('');
    const { error: saveError } = await supabase
      .from('club_event_registrations')
      .update({ status: b.status === 'attended' ? 'registered' : 'attended' })
      .eq('id', b.id);
    setBusyId('');
    if (saveError) setError(saveError.message);
    else onChanged();
  };

  const addWalkIn = async () => {
    if (!walkIn) return;
    setError('');
    const { error: saveError } = await supabase
      .from('club_event_registrations')
      .upsert({ event_id: event.id, member_id: walkIn, status: 'attended' }, { onConflict: 'event_id,member_id' });
    if (saveError) {
      setError(saveError.message);
      return;
    }
    setWalkIn('');
    onChanged();
  };

  const details = (name: string) => [
    L(`Hello ${name}, here are the details for "${event.title}":`, `مرحباً ${name}، تفاصيل فعالية "${event.title_ar || event.title}":`),
    formatDate(event.event_date, true),
    event.location || '',
    event.meeting_url || '',
  ].filter(Boolean).join('\n');

  return (
    <Modal title={event.title} subtitle={`${formatDate(event.event_date, true)} · ${list.length} ${L('booked', 'حجز')} · ${came} ${L('attended', 'حضروا')}`} onClose={onClose} isAr={isAr} wide>
      <div className="space-y-4">
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        {list.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500">{L('No one has booked yet.', 'لم يحجز أحد بعد.')}</p>
        ) : (
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
            {list.map(b => {
              const member = members.find(m => m.id === b.member_id);
              const link = member ? whatsAppLink(member.phone, details(member.full_name)) : '';
              const isHere = b.status === 'attended';
              return (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-gray-900">{member?.full_name || L('Unknown member', 'عضو غير معروف')}</p>
                    <p className="truncate text-xs text-gray-500">{member?.company_name || member?.email}</p>
                  </div>
                  <div className="flex gap-2">
                    {link && (
                      <a href={link} target="_blank" rel="noreferrer" className={whatsAppButton} title={L('Send event details', 'إرسال تفاصيل الفعالية')}>
                        <MessageCircle size={14} /> {L('Send details', 'إرسال التفاصيل')}
                      </a>
                    )}
                    <button
                      type="button"
                      disabled={busyId === b.id}
                      onClick={() => toggle(b)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium cursor-pointer disabled:opacity-50 ${isHere ? 'border-green-600 bg-green-600 text-white' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'}`}
                    >
                      <Check size={14} /> {isHere ? L('Attended', 'حضر') : L('Mark attended', 'تسجيل الحضور')}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {others.length > 0 && (
          <div className="border-t border-gray-200 pt-4">
            <p className="mb-1.5 text-xs font-medium text-gray-600">{L('A member came without booking?', 'حضر عضو بدون حجز؟')}</p>
            <div className="flex gap-2">
              <select value={walkIn} onChange={e => setWalkIn(e.target.value)} className={input}>
                <option value="">{L('Choose a member', 'اختر عضواً')}</option>
                {others.map(m => <option key={m.id} value={m.id}>{m.full_name} ({m.membership_number})</option>)}
              </select>
              <button type="button" disabled={!walkIn} onClick={addWalkIn} className={plainButton}>{L('Add', 'إضافة')}</button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
