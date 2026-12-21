import React, { useState } from 'react';
import { supabase } from '../../../lib/supabaseClient';
import { fromMuscatInput, toMuscatInput } from '../../../utils/muscatTime';
import { CATEGORIES, EVENT_TYPES, Field, Modal, input, plainButton, primaryButton, type ClubEvent, type ClubPost } from './shared';

/** Event times are typed and shown in Muscat time, whatever the computer is set to */
const toLocalInput = toMuscatInput;

interface Props<T> {
  item: T | null;
  isAr: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}

const Actions = ({ busy, onClose, isAr, saveLabel }: { busy: boolean; onClose: () => void; isAr: boolean; saveLabel: string }) => (
  <div className="flex justify-end gap-2 sm:col-span-2">
    <button type="button" onClick={onClose} className={plainButton}>{isAr ? 'إلغاء' : 'Cancel'}</button>
    <button type="submit" disabled={busy} className={primaryButton}>{busy ? (isAr ? 'جارٍ الحفظ…' : 'Saving…') : saveLabel}</button>
  </div>
);

export function PostForm({ item, isAr, onClose, onSaved }: Props<ClubPost>) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [form, setForm] = useState({
    title: item?.title || '',
    title_ar: item?.title_ar || '',
    content: item?.content || '',
    content_ar: item?.content_ar || '',
    category: item?.category || 'vat_announcement',
    priority: item?.priority || 'normal',
    is_active: item?.is_active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm(prev => ({ ...prev, [key]: e.target.value }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error: saveError } = item
      ? await supabase.from('club_announcements').update(form).eq('id', item.id)
      : await supabase.from('club_announcements').insert([form]);
    setBusy(false);
    if (saveError) setError(saveError.message);
    else onSaved(form.is_active ? L('Post published', 'تم النشر') : L('Post saved as hidden', 'تم الحفظ كمنشور مخفي'));
  };

  return (
    <Modal title={item ? L('Edit post', 'تعديل المنشور') : L('New post', 'منشور جديد')} onClose={onClose} isAr={isAr} wide>
      <form onSubmit={save} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:col-span-2">{error}</p>}
        <Field label={L('Title (English) *', 'العنوان بالإنجليزية *')} wide>
          <input required value={form.title} onChange={set('title')} className={input} />
        </Field>
        <Field label={L('Text (English) *', 'النص بالإنجليزية *')} wide>
          <textarea required rows={4} value={form.content} onChange={set('content')} className={input} />
        </Field>
        <Field label={L('Title (Arabic)', 'العنوان بالعربية')} wide>
          <input dir="rtl" value={form.title_ar} onChange={set('title_ar')} className={input} />
        </Field>
        <Field label={L('Text (Arabic)', 'النص بالعربية')} wide>
          <textarea dir="rtl" rows={4} value={form.content_ar} onChange={set('content_ar')} className={input} />
        </Field>
        <Field label={L('Category', 'التصنيف')}>
          <select value={form.category} onChange={set('category')} className={input}>
            {CATEGORIES.map(([v, en, ar]) => <option key={v} value={v}>{L(en, ar)}</option>)}
          </select>
        </Field>
        <Field label={L('Importance', 'الأهمية')}>
          <select value={form.priority} onChange={set('priority')} className={input}>
            <option value="normal">{L('Normal', 'عادي')}</option>
            <option value="urgent">{L('Urgent', 'عاجل')}</option>
            <option value="featured">{L('Featured', 'مميز')}</option>
          </select>
        </Field>
        <label className="flex items-center gap-2 text-sm text-gray-700 sm:col-span-2 cursor-pointer">
          <input type="checkbox" checked={form.is_active} onChange={e => setForm(p => ({ ...p, is_active: e.target.checked }))} className="accent-[#A11212]" />
          {L('Visible to members', 'ظاهر للأعضاء')}
        </label>
        <Actions busy={busy} onClose={onClose} isAr={isAr} saveLabel={L('Save', 'حفظ')} />
      </form>
    </Modal>
  );
}

export function EventForm({ item, isAr, onClose, onSaved }: Props<ClubEvent>) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [form, setForm] = useState({
    title: item?.title || '',
    title_ar: item?.title_ar || '',
    description: item?.description || '',
    description_ar: item?.description_ar || '',
    event_type: item?.event_type || 'workshop',
    speaker_name: item?.speaker_name || '',
    event_date: toLocalInput(item?.event_date),
    registration_deadline: toLocalInput(item?.registration_deadline),
    location: item?.location || '',
    meeting_url: item?.meeting_url || '',
    max_attendees: String(item?.max_attendees ?? 50),
    status: item?.status || 'upcoming',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm(prev => ({ ...prev, [key]: e.target.value }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const payload = {
      ...form,
      event_date: fromMuscatInput(form.event_date),
      registration_deadline: fromMuscatInput(form.registration_deadline),
      max_attendees: Number(form.max_attendees) || null,
      // The saved link could not be read: leave it as it is unless a new one is typed
      ...(item && item.meeting_url === undefined && !form.meeting_url ? { meeting_url: undefined } : {}),
    };
    const { error: saveError } = item
      ? await supabase.from('club_events').update(payload).eq('id', item.id)
      : await supabase.from('club_events').insert([payload]);
    setBusy(false);
    if (saveError) setError(saveError.message);
    else onSaved(L('Event saved', 'تم حفظ الفعالية'));
  };

  return (
    <Modal title={item ? L('Edit event', 'تعديل الفعالية') : L('New event', 'فعالية جديدة')} onClose={onClose} isAr={isAr} wide>
      <form onSubmit={save} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:col-span-2">{error}</p>}
        <Field label={L('Event name (English) *', 'اسم الفعالية بالإنجليزية *')} wide>
          <input required value={form.title} onChange={set('title')} className={input} />
        </Field>
        <Field label={L('Event name (Arabic)', 'اسم الفعالية بالعربية')} wide>
          <input dir="rtl" value={form.title_ar} onChange={set('title_ar')} className={input} />
        </Field>
        <Field label={L('Date and time, Muscat time *', 'التاريخ والوقت بتوقيت مسقط *')}>
          <input required type="datetime-local" value={form.event_date} onChange={set('event_date')} className={input} />
        </Field>
        <Field label={L('Last date to book, Muscat time', 'آخر موعد للحجز بتوقيت مسقط')}>
          <input type="datetime-local" value={form.registration_deadline} onChange={set('registration_deadline')} className={input} />
        </Field>
        <Field label={L('Type', 'النوع')}>
          <select value={form.event_type} onChange={set('event_type')} className={input}>
            {EVENT_TYPES.map(([v, en, ar]) => <option key={v} value={v}>{L(en, ar)}</option>)}
          </select>
        </Field>
        <Field label={L('Number of seats', 'عدد المقاعد')}>
          <input type="number" min={1} value={form.max_attendees} onChange={set('max_attendees')} className={input} />
        </Field>
        <Field label={L('Speaker', 'المتحدث')}>
          <input value={form.speaker_name} onChange={set('speaker_name')} className={input} />
        </Field>
        <Field label={L('Place', 'المكان')}>
          <input value={form.location} onChange={set('location')} placeholder={L('Office, hotel or Online', 'المكتب أو عبر الإنترنت')} className={input} />
        </Field>
        <Field label={L('Online meeting link', 'رابط الاجتماع')} wide>
          <input type="url" value={form.meeting_url} onChange={set('meeting_url')} placeholder="https://" className={input} />
        </Field>
        <Field label={L('Description', 'الوصف')} wide>
          <textarea rows={3} value={form.description} onChange={set('description')} className={input} />
        </Field>
        <Field label={L('Description (Arabic)', 'الوصف بالعربية')} wide>
          <textarea dir="rtl" rows={3} value={form.description_ar} onChange={set('description_ar')} className={input} />
        </Field>
        {item && (
          <p className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-800 sm:col-span-2">
            {L('If you change the date, time or place, or cancel the event, everyone who booked it is told.', 'إذا غيّرت التاريخ أو الوقت أو المكان، أو ألغيت الفعالية، يُبلَّغ كل من حجزها.')}
          </p>
        )}
        {item && (
          <Field label={L('Status', 'الحالة')}>
            <select value={form.status} onChange={set('status')} className={input}>
              <option value="upcoming">{L('Upcoming', 'قادمة')}</option>
              <option value="ongoing">{L('Happening now', 'جارية')}</option>
              <option value="completed">{L('Done', 'منتهية')}</option>
              <option value="cancelled">{L('Cancelled', 'ملغاة')}</option>
            </select>
          </Field>
        )}
        <Actions busy={busy} onClose={onClose} isAr={isAr} saveLabel={L('Save', 'حفظ')} />
      </form>
    </Modal>
  );
}
