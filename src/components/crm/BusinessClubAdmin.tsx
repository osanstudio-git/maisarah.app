import { useCallback, useEffect, useState, useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import * as XLSX from 'xlsx';
import { Download, Edit3, Eye, EyeOff, Loader2, MessageCircle, Plus, QrCode, Search, Trash2, Users } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { waLink } from '../../utils/whatsapp';
import { clubUrl } from '../../utils/site';
import { EVENT_COLUMNS, loadMeetingLinks } from '../../utils/clubEvents';
import { EventForm, PostForm } from './club/Forms';
import { MemberPanel } from './club/MemberPanel';
import { AttendanceModal } from './club/AttendanceModal';
import { ShareClubModal } from './club/ShareClubModal';
import {
  Badge, CATEGORIES, EVENT_TYPES, Empty, formatDate, input, isPastEvent, labelOf, plainButton, primaryButton,
  whatsAppButton, whatsAppLink, type Booking, type ClubEvent, type ClubMember, type ClubPost,
} from './club/shared';

type Tab = 'overview' | 'members' | 'content' | 'events';
type MemberFilter = 'all' | 'client' | 'not_client' | 'new' | 'suspended';

const THIRTY_DAYS = 30 * 86400000;
const isNewMember = (m: ClubMember) => Date.now() - new Date(m.created_at).getTime() < THIRTY_DAYS;

export const BusinessClubAdmin = () => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);

  // A scanned member card opens this page with ?member=MBC-...
  const [scanned, setScanned] = useState(() => new URLSearchParams(window.location.search).get('member') || '');
  const [tab, setTab] = useState<Tab>(scanned ? 'members' : 'overview');
  const [search, setSearch] = useState(scanned);
  const deferredSearch = useDeferredValue(search);
  const [memberFilter, setMemberFilter] = useState<MemberFilter>('all');
  const [eventFilter, setEventFilter] = useState<'upcoming' | 'past'>('upcoming');

  const [members, setMembers] = useState<ClubMember[]>([]);
  const [posts, setPosts] = useState<ClubPost[]>([]);
  const [events, setEvents] = useState<ClubEvent[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');

  const [memberId, setMemberId] = useState('');
  const [attendanceId, setAttendanceId] = useState('');
  const [postForm, setPostForm] = useState<{ item: ClubPost | null } | null>(null);
  const [eventForm, setEventForm] = useState<{ item: ClubEvent | null } | null>(null);
  const [sharing, setSharing] = useState(false);

  const load = useCallback(async () => {
    const [m, p, e, b, links] = await Promise.all([
      supabase.from('business_club_members').select('*').order('created_at', { ascending: false }),
      supabase.from('club_announcements').select('*').order('published_at', { ascending: false }),
      supabase.from('club_events').select(EVENT_COLUMNS).order('event_date', { ascending: true }),
      supabase.from('club_event_registrations').select('id, event_id, member_id, status, registered_at'),
      loadMeetingLinks(),
    ]);
    setMembers((m.data as ClubMember[]) || []);
    setPosts((p.data as ClubPost[]) || []);
    setEvents(((e.data || []) as unknown as ClubEvent[]).map(event => (links ? { ...event, meeting_url: links.get(event.id) || null } : event)));
    setBookings((b.data as Booking[]) || []);
    setLoadError((m.error || p.error || e.error || b.error)?.message || '');
    setLoading(false);
  }, []);

  // Live: new sign-ups and bookings appear without a refresh
  useEffect(() => {
    void load();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 500);
    };
    const channel = supabase.channel('club-admin');
    ['business_club_members', 'club_announcements', 'club_events', 'club_event_registrations'].forEach(table =>
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh));
    channel.subscribe();
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [load]);

  // Open the scanned member straight away
  useEffect(() => {
    if (!scanned) return;
    const found = members.find(m => m.membership_number === scanned);
    if (found) {
      setMemberId(found.id);
      setScanned('');
    }
  }, [members, scanned]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  const done = (message: string) => {
    setPostForm(null);
    setEventForm(null);
    setNotice(message);
    void load();
  };

  const activeBookings = bookings.filter(b => b.status !== 'cancelled');
  const bookingsFor = (eventId: string) => activeBookings.filter(b => b.event_id === eventId);
  const upcoming = events.filter(e => e.status !== 'cancelled' && !isPastEvent(e));
  const past = events.filter(e => e.status === 'cancelled' || isPastEvent(e)).reverse();
  const newMembers = members.filter(isNewMember);
  // Invites: who brought whom
  const nameOf = (id?: string | null) => (id ? members.find(m => m.id === id)?.full_name || '' : '');
  const inviteCount = new Map<string, number>();
  members.forEach(m => { if (m.referred_by) inviteCount.set(m.referred_by, (inviteCount.get(m.referred_by) || 0) + 1); });
  const topInviters = members
    .filter(m => inviteCount.has(m.id))
    .sort((a, b) => (inviteCount.get(b.id) || 0) - (inviteCount.get(a.id) || 0))
    .slice(0, 5);

  const query = deferredSearch.trim().toLowerCase();
  const shownMembers = members.filter(m => {
    if (memberFilter === 'client' && !m.client_id) return false;
    if (memberFilter === 'not_client' && m.client_id) return false;
    if (memberFilter === 'new' && !isNewMember(m)) return false;
    if (memberFilter === 'suspended' && m.status === 'active') return false;
    return !query || [m.full_name, m.company_name, m.email, m.phone, m.membership_number]
      .some(v => (v || '').toLowerCase().includes(query));
  });

  const exportMembers = () => {
    const rows = shownMembers.map(m => ({
      'Membership number': m.membership_number,
      Name: m.full_name,
      Company: m.company_name || '',
      Email: m.email,
      WhatsApp: m.phone || '',
      'Interested in': m.interest || '',
      Client: m.client_id ? 'Yes' : 'No',
      Status: m.status,
      Points: m.loyalty_points || 0,
      'Invited by': nameOf(m.referred_by),
      'Friends invited': inviteCount.get(m.id) || 0,
      'Events booked': activeBookings.filter(b => b.member_id === m.id).length,
      'Events attended': activeBookings.filter(b => b.member_id === m.id && b.status === 'attended').length,
      Joined: formatDate(m.joined_date || m.created_at),
    }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), 'Members');
    XLSX.writeFile(book, `business-club-members-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const remove = async (table: 'club_announcements' | 'club_events', id: string, name: string) => {
    if (!window.confirm(L(`Delete "${name}"? This cannot be undone.`, `حذف "${name}"؟ لا يمكن التراجع.`))) return;
    const { error } = await supabase.from(table).delete().eq('id', id);
    if (error) alert(error.message);
    else done(L('Deleted', 'تم الحذف'));
  };

  const togglePost = async (post: ClubPost) => {
    const { error } = await supabase.from('club_announcements').update({ is_active: !post.is_active }).eq('id', post.id);
    if (error) alert(error.message);
    else done(post.is_active ? L('Post hidden', 'تم إخفاء المنشور') : L('Post published', 'تم النشر'));
  };

  const welcome = (m: ClubMember) => whatsAppLink(m.phone, L(
    `Hello ${m.full_name}, welcome to the Maisarah Business Club! How can we help your business?`,
    `مرحباً ${m.full_name}، أهلاً بك في نادي ميسرة للأعمال! كيف يمكننا مساعدة أعمالك؟`,
  ));

  const selectedMember = members.find(m => m.id === memberId);
  const attendanceEvent = events.find(e => e.id === attendanceId);

  const stats = [
    { label: L('Members', 'الأعضاء'), value: members.length, sub: `${members.filter(m => m.status === 'active').length} ${L('active', 'نشط')}`, go: () => { setMemberFilter('all'); setTab('members'); } },
    { label: L('New in 30 days', 'جدد خلال 30 يوماً'), value: newMembers.length, sub: L('Contact them', 'تواصل معهم'), go: () => { setMemberFilter('new'); setTab('members'); } },
    { label: L('Upcoming events', 'فعاليات قادمة'), value: upcoming.length, sub: `${past.length} ${L('past', 'سابقة')}`, go: () => { setEventFilter('upcoming'); setTab('events'); } },
    { label: L('Event bookings', 'الحجوزات'), value: activeBookings.length, sub: `${activeBookings.filter(b => b.status === 'attended').length} ${L('attended', 'حضروا')}`, go: () => setTab('events') },
  ];

  const tabs: [Tab, string][] = [
    ['overview', L('Overview', 'نظرة عامة')],
    ['members', `${L('Members', 'الأعضاء')} (${members.length})`],
    ['content', `${L('Content', 'المحتوى')} (${posts.length})`],
    ['events', `${L('Events', 'الفعاليات')} (${events.length})`],
  ];

  const eventRow = (e: ClubEvent) => {
    const count = bookingsFor(e.id).length;
    return (
      <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-gray-900">{isAr ? e.title_ar || e.title : e.title}</p>
          <p className="text-xs text-gray-500">
            {formatDate(e.event_date, true)} · {labelOf(EVENT_TYPES, e.event_type, isAr)}
            {e.location ? ` · ${e.location}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {e.status === 'cancelled' && <Badge tone="red">{L('Cancelled', 'ملغاة')}</Badge>}
          <button type="button" onClick={() => setAttendanceId(e.id)} className={plainButton}>
            <Users size={14} /> {count}{e.max_attendees ? ` / ${e.max_attendees}` : ''} · {L('Attendance', 'الحضور')}
          </button>
          <button type="button" onClick={() => setEventForm({ item: e })} title={L('Edit', 'تعديل')} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 cursor-pointer"><Edit3 size={15} /></button>
          <button type="button" onClick={() => remove('club_events', e.id, e.title)} title={L('Delete', 'حذف')} className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"><Trash2 size={15} /></button>
        </div>
      </li>
    );
  };

  if (loading) {
    return <div className="flex justify-center py-20 text-gray-400"><Loader2 className="animate-spin" size={26} /></div>;
  }

  return (
    <div className="space-y-5" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-gray-900">{L('Business Club', 'نادي الأعمال')}</h2>
          <p className="text-sm text-gray-500">{L('Manage members, news and events.', 'إدارة الأعضاء والأخبار والفعاليات.')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setSharing(true)} className={plainButton}><QrCode size={15} /> {L('Invite / QR', 'دعوة / رمز')}</button>
          <button type="button" onClick={() => setPostForm({ item: null })} className={plainButton}><Plus size={15} /> {L('New post', 'منشور جديد')}</button>
          <button type="button" onClick={() => setEventForm({ item: null })} className={primaryButton}><Plus size={15} /> {L('New event', 'فعالية جديدة')}</button>
        </div>
      </div>

      {loadError && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {L('Some club data could not be loaded: ', 'تعذر تحميل بعض البيانات: ')}{loadError}
        </p>
      )}
      {notice && <p role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-2.5 text-sm font-medium text-green-800">{notice}</p>}

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-gray-200 bg-gray-200 lg:grid-cols-4">
        {stats.map(s => (
          <button key={s.label} type="button" onClick={s.go} className="bg-white px-4 py-3.5 text-start hover:bg-gray-50 cursor-pointer">
            <span className="block text-xs text-gray-500">{s.label}</span>
            <span className="mt-1 block text-2xl font-semibold text-gray-900">{s.value}</span>
            <span className="block text-xs text-gray-400">{s.sub}</span>
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-gray-200 bg-white">
        <div className="flex gap-1 overflow-x-auto border-b border-gray-200 px-3 pt-2">
          {tabs.map(([id, text]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium cursor-pointer ${tab === id ? 'border-[#A11212] text-[#A11212]' : 'border-transparent text-gray-500 hover:text-gray-900'}`}
            >
              {text}
            </button>
          ))}
        </div>

        {tab === 'overview' && (
          <div className="grid grid-cols-1 gap-6 p-4 lg:grid-cols-2">
            <section>
              <h3 className="mb-2 text-sm font-semibold text-gray-900">{L('Newest members', 'أحدث الأعضاء')}</h3>
              {members.length === 0 ? (
                <div className="rounded-lg border border-gray-200">
                  <Empty
                    text={L('No members yet. Share the QR code to get your first ones.', 'لا يوجد أعضاء بعد. شارك الرمز للحصول على أول الأعضاء.')}
                    action={<button type="button" onClick={() => setSharing(true)} className={primaryButton}><QrCode size={15} /> {L('Invite', 'دعوة')}</button>}
                  />
                </div>
              ) : (
                <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                  {members.slice(0, 5).map(m => (
                    <li key={m.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                      <button type="button" onClick={() => setMemberId(m.id)} className="min-w-0 text-start cursor-pointer">
                        <span className="block truncate text-sm font-medium text-gray-900 hover:underline">{m.full_name}</span>
                        <span className="block truncate text-xs text-gray-500">{m.company_name || m.email} · {formatDate(m.created_at)}</span>
                      </button>
                      {welcome(m) && (
                        <a href={welcome(m)} target="_blank" rel="noreferrer" className={whatsAppButton}><MessageCircle size={14} /> {L('Welcome', 'ترحيب')}</a>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {topInviters.length > 0 && (
              <section className="lg:col-span-2">
                <h3 className="mb-2 text-sm font-semibold text-gray-900">{L('Top inviters', 'الأكثر دعوة')}</h3>
                <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                  {topInviters.map(m => (
                    <li key={m.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                      <button type="button" onClick={() => setMemberId(m.id)} className="min-w-0 text-start cursor-pointer">
                        <span className="block truncate text-sm font-medium text-gray-900 hover:underline">{m.full_name}</span>
                        <span className="block truncate text-xs text-gray-500">{m.company_name || m.email}</span>
                      </button>
                      <span className="shrink-0 text-sm text-gray-700">
                        <b>{inviteCount.get(m.id)}</b> {L('joined', 'انضموا')} · {(m.loyalty_points || 0).toLocaleString()} {L('points', 'نقطة')}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section>
              <h3 className="mb-2 text-sm font-semibold text-gray-900">{L('Next events', 'الفعاليات القادمة')}</h3>
              {upcoming.length === 0 ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50">
                  <Empty
                    text={L('No upcoming event. Members have nothing to book.', 'لا توجد فعالية قادمة ليحجزها الأعضاء.')}
                    action={<button type="button" onClick={() => setEventForm({ item: null })} className={primaryButton}><Plus size={15} /> {L('Create event', 'إنشاء فعالية')}</button>}
                  />
                </div>
              ) : (
                <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">{upcoming.slice(0, 3).map(eventRow)}</ul>
              )}
            </section>
          </div>
        )}

        {tab === 'members' && (
          <div>
            <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 p-3">
              <div className="relative min-w-[200px] flex-1">
                <Search size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input value={search} onChange={e => setSearch(e.target.value)} placeholder={L('Search name, company, phone or number', 'ابحث بالاسم أو الشركة أو الهاتف')} className={`${input} ps-9`} />
              </div>
              <select value={memberFilter} onChange={e => setMemberFilter(e.target.value as MemberFilter)} className={`${input} w-auto`}>
                <option value="all">{L('All members', 'كل الأعضاء')}</option>
                <option value="new">{L('New in 30 days', 'جدد')}</option>
                <option value="client">{L('Clients', 'عملاء')}</option>
                <option value="not_client">{L('Not clients yet', 'ليسوا عملاء')}</option>
                <option value="suspended">{L('Suspended or cancelled', 'موقوفون')}</option>
              </select>
              <button type="button" onClick={exportMembers} disabled={shownMembers.length === 0} className={plainButton}><Download size={15} /> Excel</button>
            </div>
            {shownMembers.length === 0 ? (
              <Empty text={members.length === 0 ? L('No members yet.', 'لا يوجد أعضاء بعد.') : L('No member matches your search.', 'لا توجد نتائج.')} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="bg-gray-50 text-xs text-gray-500">
                    <tr>
                      <th className="px-4 py-2.5 text-start font-medium">{L('Member', 'العضو')}</th>
                      <th className="hidden px-4 py-2.5 text-start font-medium md:table-cell">{L('Joined', 'انضم')}</th>
                      <th className="hidden px-4 py-2.5 text-start font-medium md:table-cell">{L('Type', 'النوع')}</th>
                      <th className="hidden px-4 py-2.5 text-start font-medium sm:table-cell">{L('Points', 'النقاط')}</th>
                      <th className="hidden px-4 py-2.5 text-start font-medium lg:table-cell">{L('Invites', 'الدعوات')}</th>
                      <th className="px-4 py-2.5" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {shownMembers.map(m => (
                      <tr key={m.id} onClick={() => setMemberId(m.id)} className="cursor-pointer hover:bg-gray-50">
                        <td className="px-4 py-3">
                          <p className="font-medium text-gray-900">
                            {m.full_name} {m.status !== 'active' && <Badge tone="red">{L('Suspended', 'موقوف')}</Badge>}
                          </p>
                          <p className="text-xs text-gray-500">{m.company_name || m.email}</p>
                          {m.referred_by && <p className="text-xs text-gray-400">{L('Invited by', 'بدعوة من')} {nameOf(m.referred_by) || '—'}</p>}
                        </td>
                        <td className="hidden px-4 py-3 text-gray-600 md:table-cell">{formatDate(m.joined_date || m.created_at)}</td>
                        <td className="hidden px-4 py-3 md:table-cell">
                          <Badge tone={m.client_id ? 'blue' : 'gray'}>{m.client_id ? L('Client', 'عميل') : L('Not a client yet', 'ليس عميلاً')}</Badge>
                        </td>
                        <td className="hidden px-4 py-3 text-gray-600 sm:table-cell">{(m.loyalty_points || 0).toLocaleString()}</td>
                        <td className="hidden px-4 py-3 text-gray-600 lg:table-cell">{inviteCount.get(m.id) || 0}</td>
                        <td className="px-4 py-3 text-end">
                          {welcome(m) && (
                            <a href={welcome(m)} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} className={whatsAppButton} title="WhatsApp">
                              <MessageCircle size={14} />
                            </a>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'content' && (
          posts.length === 0 ? (
            <Empty
              text={L('No posts yet. Share your first tax update.', 'لا توجد منشورات بعد.')}
              action={<button type="button" onClick={() => setPostForm({ item: null })} className={primaryButton}><Plus size={15} /> {L('New post', 'منشور جديد')}</button>}
            />
          ) : (
            <ul className="divide-y divide-gray-100">
              {posts.map(p => (
                <li key={p.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge>{labelOf(CATEGORIES, p.category, isAr)}</Badge>
                      {p.priority === 'urgent' && <Badge tone="red">{L('Urgent', 'عاجل')}</Badge>}
                      {p.priority === 'featured' && <Badge tone="amber">{L('Featured', 'مميز')}</Badge>}
                      {!p.is_active && <Badge>{L('Hidden', 'مخفي')}</Badge>}
                      <span className="text-xs text-gray-400">{formatDate(p.published_at)}</span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-gray-900">{isAr ? p.title_ar || p.title : p.title}</p>
                    <p className="line-clamp-2 text-sm text-gray-500">{isAr ? p.content_ar || p.content : p.content}</p>
                  </div>
                  <div className="flex gap-1">
                    <a
                      href={waLink(null, `${isAr ? p.title_ar || p.title : p.title}\n\n${clubUrl()}`)}
                      target="_blank"
                      rel="noreferrer"
                      title={L('Share on WhatsApp', 'مشاركة بالواتساب')}
                      className="rounded-lg p-2 text-emerald-600 hover:bg-emerald-50"
                    >
                      <MessageCircle size={15} />
                    </a>
                    <button type="button" onClick={() => togglePost(p)} title={p.is_active ? L('Hide', 'إخفاء') : L('Show', 'إظهار')} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 cursor-pointer">
                      {p.is_active ? <Eye size={15} /> : <EyeOff size={15} />}
                    </button>
                    <button type="button" onClick={() => setPostForm({ item: p })} title={L('Edit', 'تعديل')} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 cursor-pointer"><Edit3 size={15} /></button>
                    <button type="button" onClick={() => remove('club_announcements', p.id, p.title)} title={L('Delete', 'حذف')} className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"><Trash2 size={15} /></button>
                  </div>
                </li>
              ))}
            </ul>
          )
        )}

        {tab === 'events' && (
          <div>
            <div className="flex gap-1 border-b border-gray-100 p-3">
              {([['upcoming', L('Upcoming', 'القادمة'), upcoming.length], ['past', L('Past', 'السابقة'), past.length]] as const).map(([id, text, count]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setEventFilter(id)}
                  className={`rounded-full border px-3 py-1 text-sm font-medium cursor-pointer ${eventFilter === id ? 'border-[#A11212] bg-[#A11212] text-white' : 'border-gray-300 text-gray-600 hover:bg-gray-50'}`}
                >
                  {text} ({count})
                </button>
              ))}
            </div>
            {(eventFilter === 'upcoming' ? upcoming : past).length === 0 ? (
              <Empty
                text={eventFilter === 'upcoming' ? L('No upcoming events.', 'لا توجد فعاليات قادمة.') : L('No past events.', 'لا توجد فعاليات سابقة.')}
                action={eventFilter === 'upcoming' ? <button type="button" onClick={() => setEventForm({ item: null })} className={primaryButton}><Plus size={15} /> {L('New event', 'فعالية جديدة')}</button> : undefined}
              />
            ) : (
              <ul className="divide-y divide-gray-100">{(eventFilter === 'upcoming' ? upcoming : past).map(eventRow)}</ul>
            )}
          </div>
        )}
      </div>

      {selectedMember && (
        <MemberPanel member={selectedMember} bookings={bookings} events={events} members={members} isAr={isAr} onClose={() => setMemberId('')} onChanged={done} />
      )}
      {attendanceEvent && (
        <AttendanceModal event={attendanceEvent} bookings={bookings} members={members} isAr={isAr} onClose={() => setAttendanceId('')} onChanged={() => void load()} />
      )}
      {postForm && <PostForm item={postForm.item} isAr={isAr} onClose={() => setPostForm(null)} onSaved={done} />}
      {eventForm && <EventForm item={eventForm.item} isAr={isAr} onClose={() => setEventForm(null)} onSaved={done} />}
      {sharing && <ShareClubModal isAr={isAr} onClose={() => setSharing(false)} />}
    </div>
  );
};

export default BusinessClubAdmin;
