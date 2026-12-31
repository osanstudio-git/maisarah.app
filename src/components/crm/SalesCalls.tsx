import React, { useCallback, useEffect, useState, useDeferredValue } from 'react';
import { Download, FileSpreadsheet, Loader2, PhoneForwarded, Plus, Search, Upload, X } from 'lucide-react';
import { Modal } from '../manager/ClientForm';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabaseClient';
import { loadStaff, sendWorkNotices, type StaffMember } from '../../utils/assignWork';
import { callTime, lastCallNote, lastDigits, OUTCOMES, outcomeOf, parseContacts, parseSheet, readSheetRows, tidyPhone, validEmail, type CallInfo, type Contact, type ContactKind, type Outcome } from '../../utils/callList';
import { dayOf, readAll } from '../../utils/officeReport';
import { encodeLeadNotes, normalizeStage, parseLeadNotes } from '../../utils/salesCrmSync';
import { departmentOfService } from '../../utils/serviceCatalog';

/** CRM sends phone numbers to sales people here and watches what happens to each one. */

interface Row {
  id: string;
  name: string;
  owner: string;
  country: string;
  cr: string;
  kind: ContactKind;
  phone: string;
  email: string;
  service: string;
  personId: string;
  call: CallInfo;
  followUp: string;
  outcome: Outcome;
  history: any[];
  raw: any;
}

const emptyContact = (): Contact => ({ name: '', phone: '', email: '', company: '', country: '', cr: '', kind: 'company' });
const KINDS: [ContactKind, string, string][] = [['company', 'Company', 'شركة'], ['sanad', 'Sanad', 'سند'], ['b2b', 'B2B', 'شريك B2B']];
// A new row starts with the country of the row above, so a country alone is not a contact
const hasData = (c: Contact) => !!(c.name || c.phone || c.email || c.company || c.cr);
// An Excel file is read in the browser; bigger lists should be split
const MAX_ROWS = 2000;
const MAX_FILE_MB = 5;
// Rows are saved in groups, so a dropped connection loses at most one group
const SAVE_GROUP = 200;
type Check = { c: Contact; state: 'ready' | 'repeat' | 'bad'; crKnown: boolean };

const COMMON_COUNTRIES = ['Oman', 'Egypt', 'India', 'Pakistan', 'Bangladesh', 'Jordan', 'Syria', 'Yemen', 'Sudan', 'Lebanon', 'UAE', 'Saudi Arabia', 'Iran', 'China'];

/** "egypt" and "EGYPT" are both saved as "Egypt" */
const tidyCountry = (value = '') => {
  const text = value.trim().replace(/\s+/g, ' ');
  const common = COMMON_COUNTRIES.find(c => c.toLowerCase() === text.toLowerCase());
  if (common) return common;
  if (text.length <= 3) return text.toUpperCase();
  return text === text.toLowerCase() || text === text.toUpperCase()
    ? text.toLowerCase().replace(/(^|[\s-])\p{L}/gu, m => m.toUpperCase())
    : text;
};

const FIELD = 'min-h-10 sm:min-h-0 rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs font-medium text-gray-800 outline-none focus:border-[#A11212]';
const BUTTON = 'rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-gray-700 hover:border-[#A11212] cursor-pointer disabled:opacity-40';
const PRIMARY = 'min-h-10 sm:min-h-0 inline-flex items-center justify-center gap-1.5 rounded-md bg-[#A11212] px-4 py-2 text-xs font-bold text-white hover:bg-[#860e0e] cursor-pointer disabled:opacity-40';
const TH = 'px-3 py-2 text-start text-[10px] font-bold uppercase tracking-wide text-gray-500';
const TD = 'px-3 py-2.5 align-top';

export default function SalesCalls({ isAr = false, mineOnly = false }: { isAr?: boolean; mineOnly?: boolean }) {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const { user } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [known, setKnown] = useState<Set<string>>(new Set());
  const [knownCr, setKnownCr] = useState<Set<string>>(new Set());
  const [importName, setImportName] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [person, setPerson] = useState('');
  const [outcome, setOutcome] = useState<'all' | Outcome>('all');
  const [countryFilter, setCountryFilter] = useState('');
  const [todayOnly, setTodayOnly] = useState(false);
  const [kindFilter, setKindFilter] = useState<'all' | ContactKind>('all');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [openId, setOpenId] = useState('');
  const [adding, setAdding] = useState(false);
  const [entries, setEntries] = useState<Contact[]>([emptyContact()]);
  const [service, setService] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);

  const refresh = useCallback(async () => {
    const [leads, clients, people] = await Promise.all([
      readAll('crm_leads'),
      readAll('clients'),
      loadStaff().catch(() => [] as StaffMember[]),
    ]);
    if (leads.error) setMessage({ ok: false, text: `${t('Could not load:', 'تعذر التحميل:')} ${leads.error}` });
    setStaff(people);
    const all = [...leads.rows, ...clients.rows];
    setKnown(new Set([
      ...all.map(r => lastDigits(r.phone)).filter(d => d.length === 8),
      ...all.map(r => String(r.email || '').trim().toLowerCase()).filter(Boolean),
    ]));
    setKnownCr(new Set([
      ...leads.rows.map(r => String(parseLeadNotes(r.notes).meta.cr_number || '')),
      ...clients.rows.map(r => String(r.cr_number || '')),
    ].map(cr => cr.replace(/\D/g, '')).filter(Boolean)));
    setRows(leads.rows.flatMap(r => {
      const { meta } = parseLeadNotes(r.notes);
      if (!meta.call) return [];
      return [{
        id: r.id,
        name: r.company_name || r.contact_name || '',
        owner: r.company_name ? (r.contact_name || '') : '',
        country: tidyCountry(meta.country || ''),
        cr: meta.cr_number || '',
        kind: meta.contact_type || 'company',
        phone: r.phone || '',
        email: r.email || '',
        service: r.interested_service || '',
        personId: r.assigned_to || '',
        call: meta.call,
        followUp: dayOf(meta.next_followup),
        outcome: outcomeOf(meta.call, normalizeStage(r.status)),
        history: meta.activity_log || [],
        raw: r,
      }];
    }).sort((a, b) => String(b.raw.created_at).localeCompare(String(a.raw.created_at))));
    setLoading(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    refresh();
    let timer: ReturnType<typeof setTimeout>;
    const soon = () => { clearTimeout(timer); timer = setTimeout(refresh, 800); };
    const channel = supabase.channel('sales-calls')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_leads' }, soon)
      .subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(channel); };
  }, [refresh]);

  const salesPeople = staff.filter(s => s.roles.includes('sales') && !s.roles.includes('manager'));
  const myName = staff.find(s => s.id === user?.id)?.name || 'CRM';
  const nameOf = (id: string) => staff.find(s => s.id === id)?.name || t('Not assigned', 'غير مسند');

  // ── Sending numbers ──────────────────────────────────────────────────────
  // Countries already used, then the common ones
  const usedCountries = Array.from(new Set(rows.map(r => r.country).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  const countries = Array.from(new Set([...usedCountries, ...COMMON_COUNTRIES]));
  const filled = entries.filter(c => c.name.trim() || c.phone.trim() || c.email.trim() || (c.company || '').trim() || (c.cr || '').trim());
  const fresh: Contact[] = [];
  const skipped: string[] = [];
  const unusable: string[] = [];
  const checks: Check[] = [];
  const seen = new Set<string>();
  const seenCr = new Set<string>();
  for (const c of filled) {
    const phone = c.phone.replace(/\D/g, '').length >= 8 ? tidyPhone(c.phone) : '';
    const email = validEmail(c.email) ? c.email.trim().toLowerCase() : '';
    const cr = (c.cr || '').replace(/\D/g, '');
    // a company can have two numbers, so a known CR is only a warning
    const crKnown = !!cr && (knownCr.has(cr) || seenCr.has(cr));
    // every field is optional, but there must be a way to reach the person
    if ((!phone && !email) || (c.phone.trim() && !phone) || (c.email.trim() && !email)) {
      unusable.push([c.company, c.name, c.phone, c.email].filter(Boolean).join(' '));
      checks.push({ c, state: 'bad', crKnown });
      continue;
    }
    const keys = [phone && lastDigits(phone), email].filter(Boolean);
    if (keys.some(k => known.has(k) || seen.has(k))) {
      skipped.push(phone || email);
      checks.push({ c, state: 'repeat', crKnown });
      continue;
    }
    keys.forEach(k => seen.add(k));
    if (cr) seenCr.add(cr);
    checks.push({ c, state: 'ready', crKnown });
    fresh.push({
      name: c.name.trim() || (c.company || '').trim() || phone || email, phone, email,
      company: (c.company || '').trim(), country: tidyCountry(c.country), cr: (c.cr || '').replace(/\D/g, ''), kind: c.kind || 'company',
    });
  }

  const crWarnings = checks.filter(k => k.crKnown && k.state === 'ready').length;
  // the same turn-by-turn split that send() uses
  const shareOf = (k: number) => Math.ceil((fresh.length - k) / chosen.length);

  /** Reads the first sheet that has the heading row; the rows are checked before anything is sent */
  const importFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMessage(null);
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
      setMessage({ ok: false, text: t('Please choose an Excel file (.xlsx, .xls or .csv).', 'يرجى اختيار ملف إكسل (.xlsx أو .xls أو .csv).') });
      return;
    }
    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      setMessage({ ok: false, text: t(`This file is over ${MAX_FILE_MB} MB. Please split it into smaller files.`, `حجم الملف أكبر من ${MAX_FILE_MB} ميغابايت. يرجى تقسيمه إلى ملفات أصغر.`) });
      return;
    }
    setBusy(true);
    try {
      const XLSX = await import('xlsx');
      const book = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      let found: Contact[] | null = null;
      let sheetName = '';
      for (const name of book.SheetNames) {
        const table = XLSX.utils.sheet_to_json<string[]>(book.Sheets[name], { header: 1, raw: false, defval: '', blankrows: false });
        found = readSheetRows(table);
        if (found) { sheetName = name; break; }
      }
      if (!found) {
        setMessage({ ok: false, text: t('No heading row found. The sheet needs headings such as: Company name, Owner name, Contact, Country, CR. Download the sample sheet to see the layout.', 'لم يتم العثور على صف العناوين. يجب أن يحتوي الملف على عناوين مثل: Company name, Owner name, Contact, Country, CR. حمّل الملف النموذجي لرؤية الشكل.') });
      } else if (!found.length) {
        setMessage({ ok: false, text: t('The sheet has headings but no rows under them.', 'الملف يحتوي على العناوين فقط بدون صفوف.') });
      } else if (found.length > MAX_ROWS) {
        setMessage({ ok: false, text: t(`This sheet has ${found.length} rows. Please send at most ${MAX_ROWS} at a time.`, `يحتوي الملف على ${found.length} صفاً. يرجى إرسال ${MAX_ROWS} كحد أقصى في كل مرة.`) });
      } else {
        setEntries(found.map(c => ({ ...emptyContact(), ...c })));
        setImportName(book.SheetNames.length > 1 ? `${file.name} · ${sheetName}` : file.name);
      }
    } catch {
      setMessage({ ok: false, text: t('Could not open this file. It may be password-protected or damaged. Save it again in Excel and try once more.', 'تعذر فتح هذا الملف. قد يكون محمياً بكلمة مرور أو تالفاً. احفظه مرة أخرى في إكسل ثم حاول مجدداً.') });
    }
    setBusy(false);
  };

  const downloadSample = async () => {
    const XLSX = await import('xlsx');
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Sl.no', 'Company name', 'Owner name', 'Contact', 'Country', 'CR', 'Type'],
      [1, 'Example Trading LLC', 'Ahmed Ali', '91234567', 'Oman', '1234567', 'Company'],
    ]);
    sheet['!cols'] = [6, 30, 28, 14, 12, 12, 10].map(wch => ({ wch }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Numbers');
    XLSX.writeFile(book, 'sales-call-numbers.xlsx');
  };

  const clearImport = () => { setImportName(''); setEntries([emptyContact()]); setMessage(null); };

  const change = (index: number, field: keyof Contact, value: string) =>
    setEntries(list => list.map((c, i) => (i === index ? { ...c, [field]: value } : c)));

  /** Pasting several lines fills one row for each */
  const pasteList = (index: number, e: React.ClipboardEvent) => {
    const text = e.clipboardData.getData('text');
    if (!text.trim().includes('\n')) return;
    e.preventDefault();
    // a list with its heading row (Company, Owner, Contact, Country, CR) is read by its headings
    const pasted = (parseSheet(text) || parseContacts(text)).map(c => ({ ...emptyContact(), ...c, email: '' }));
    setEntries(list => {
      const before = list.slice(0, index).filter(hasData);
      const after = list.slice(index + 1).filter(hasData);
      return [...before, ...pasted, ...after];
    });
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fresh.length || !chosen.length) return;
    setBusy(true);
    setMessage(null);
    const now = new Date().toISOString();
    // several sales people share the list in turn
    const list = fresh.map((n, i) => ({ ...n, to: chosen[i % chosen.length] }));
    const toLead = (n: typeof list[number]) => ({
      contact_name: n.name,
      company_name: n.company || null,
      phone: n.phone || null,
      email: n.email || null,
      source: 'Call list',
      interested_service: service,
      department_id: departmentOfService(service) || null,
      estimated_value: 0,
      status: 'new',
      assigned_to: n.to,
      notes: encodeLeadNotes('', {
        owner: nameOf(n.to),
        ...(n.country ? { country: n.country } : {}),
        ...(n.cr ? { cr_number: n.cr } : {}),
        contact_type: n.kind || 'company',
        services: service ? [service] : [],
        call: { result: '', tries: 0, at: '', by: user?.id || '', sentAt: now },
        activity_log: [{ id: `act-${Date.now()}`, timestamp: now, action: 'Number sent to call', details: nameOf(n.to), author: myName }],
      }),
    });
    let saved = 0;
    let failure = '';
    for (let i = 0; i < list.length; i += SAVE_GROUP) {
      const { data, error } = await supabase.from('crm_leads').insert(list.slice(i, i + SAVE_GROUP).map(toLead)).select('id');
      if (error || !data?.length) {
        failure = error?.message || t('Not saved. You may not have permission.', 'لم يتم الحفظ. قد لا تملك الصلاحية.');
        break;
      }
      saved += data.length;
    }
    const sent = list.slice(0, saved);
    if (sent.length) {
      await sendWorkNotices(chosen.filter(id => sent.some(n => n.to === id)).map(id => ({
        recipientId: id,
        title: t('New numbers to call', 'أرقام جديدة للاتصال'),
        message: `${sent.filter(n => n.to === id).length} · ${t('from', 'من')} ${myName}`,
      })));
    }
    if (failure) {
      // the saved ones now show as "already in the system", so sending again sends only the rest
      setMessage({ ok: false, text: saved
        ? t(`${saved} of ${list.length} saved, then it stopped: ${failure}. Press Send again to send the rest; the saved ones are skipped.`, `تم حفظ ${saved} من ${list.length} ثم توقف: ${failure}. اضغط إرسال مرة أخرى لإرسال الباقي؛ سيتم تخطي المحفوظة.`)
        : failure });
      await refresh();
    } else {
      setImportName('');
      setMessage({ ok: true, text: t(`${list.length} contacts sent.`, `تم إرسال ${list.length} جهة اتصال.`) });
      setEntries([emptyContact()]);
      setService('');
      setChosen([]);
      setAdding(false);
      await refresh();
    }
    setBusy(false);
  };

  const move = async (row: Row, to: string) => {
    setBusy(true);
    const now = new Date().toISOString();
    const { userNotes, meta } = parseLeadNotes(row.raw.notes);
    meta.owner = nameOf(to);
    meta.activity_log = [{ id: `act-${Date.now()}`, timestamp: now, action: 'Moved to another sales person', details: `${nameOf(row.personId)} → ${nameOf(to)}`, author: myName }, ...(meta.activity_log || [])];
    const { data, error } = await supabase.from('crm_leads')
      .update({ assigned_to: to, notes: encodeLeadNotes(userNotes, meta), updated_at: now }).eq('id', row.id).select('id');
    if (error || !data?.length) {
      setMessage({ ok: false, text: error?.message || t('Not saved. You may not have permission.', 'لم يتم الحفظ. قد لا تملك الصلاحية.') });
    } else {
      await sendWorkNotices([{ recipientId: to, title: t('New numbers to call', 'أرقام جديدة للاتصال'), message: `${row.name} · ${t('from', 'من')} ${myName}` }]);
      setMessage({ ok: true, text: t(`${row.name} moved to ${nameOf(to)}.`, `تم نقل ${row.name} إلى ${nameOf(to)}.`) });
      await refresh();
    }
    setBusy(false);
  };

  /** Back to the sales person's "To call" list; the history and number of tries stay */
  const sendAgain = async (row: Row) => {
    setBusy(true);
    const now = new Date().toISOString();
    const { userNotes, meta } = parseLeadNotes(row.raw.notes);
    meta.call = { ...row.call, result: '', sentAt: now, by: user?.id || row.call.by };
    meta.next_followup = '';
    meta.closed_at = null;
    meta.activity_log = [{ id: `act-${Date.now()}`, timestamp: now, action: 'Number sent again', details: nameOf(row.personId), author: myName }, ...(meta.activity_log || [])];
    const { data, error } = await supabase.from('crm_leads')
      .update({ status: 'new', notes: encodeLeadNotes(userNotes, meta), updated_at: now }).eq('id', row.id).select('id');
    if (error || !data?.length) {
      setMessage({ ok: false, text: error?.message || t('Not saved. You may not have permission.', 'لم يتم الحفظ. قد لا تملك الصلاحية.') });
    } else {
      if (row.personId) await sendWorkNotices([{ recipientId: row.personId, title: t('Please call again', 'يرجى الاتصال مرة أخرى'), message: `${row.name} · ${t('from', 'من')} ${myName}` }]);
      setMessage({ ok: true, text: t(`${row.name} sent to ${nameOf(row.personId)} again.`, `أعيد إرسال ${row.name} إلى ${nameOf(row.personId)}.`) });
      await refresh();
    }
    setBusy(false);
  };

  /** Only for a number sent by mistake: nobody has called it */
  const remove = async (row: Row) => {
    if (!window.confirm(t(`Remove ${row.name} (${row.phone || row.email})?`, `حذف ${row.name} (${row.phone || row.email})؟`))) return;
    setBusy(true);
    const { data, error } = await supabase.from('crm_leads').delete().eq('id', row.id).select('id');
    setMessage(error || !data?.length
      ? { ok: false, text: error?.message || t('Not removed. You may not have permission.', 'لم يتم الحذف. قد لا تملك الصلاحية.') }
      : { ok: true, text: t('Number removed.', 'تم حذف الرقم.') });
    await refresh();
    setBusy(false);
  };

  // ── Watching them ────────────────────────────────────────────────────────
  const count = (list: Row[], id: Outcome) => list.filter(r => r.outcome === id).length;
  const people = Array.from(new Set(rows.map(r => r.personId)));
  const q = deferredSearch.trim().toLowerCase();
  const listed = rows.filter(r => (!mineOnly || r.personId === user?.id || r.call.by === user?.id)
    && (!person || r.personId === person)
    && (outcome === 'all' || r.outcome === outcome)
    && (!todayOnly || dayOf(r.call.at) === dayOf(new Date().toISOString()))
    && (kindFilter === 'all' || r.kind === kindFilter)
    && (!countryFilter || r.country === countryFilter)
    && (!q || `${r.name} ${r.owner} ${r.country} ${r.cr} ${r.kind} ${r.phone} ${r.email}`.toLowerCase().includes(q)));

  if (loading) return <div className="flex justify-center py-16"><Loader2 className="animate-spin text-[#A11212]" /></div>;

  return (
    <div className="space-y-4" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-gray-500">{t('Send phone numbers to sales people and follow each call.', 'أرسل أرقام الهواتف لمندوبي المبيعات وتابع كل مكالمة.')}</p>
        <button type="button" className={PRIMARY} onClick={() => { setMessage(null); setAdding(true); }}><PhoneForwarded size={14} />{t('Assign numbers', 'إسناد أرقام')}</button>
      </div>

      {message && !adding && (
        <p role="status" className={`rounded-lg border px-3 py-2.5 text-xs font-bold ${message.ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>{message.text}</p>
      )}

      {rows.length === 0 ? (
        <p className="rounded-lg border border-gray-200 bg-white px-4 py-10 text-center text-xs font-medium text-gray-400">{t('No numbers sent yet.', 'لم ترسل أي أرقام بعد.')}</p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
            <table className="w-full min-w-[640px] text-xs">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  <th className={TH}>{t('Sales person', 'مندوب المبيعات')}</th>
                  <th className={TH}>{t('Numbers', 'الأرقام')}</th>
                  {OUTCOMES.map(([id, en, ar]) => <th key={id} className={TH}>{t(en, ar)}</th>)}
                </tr>
              </thead>
              <tbody>
                {people.map(id => {
                  const list = rows.filter(r => r.personId === id);
                  return (
                    <tr key={id || 'none'} className={`border-b border-gray-100 ${person === id ? 'bg-red-50/50' : ''}`}>
                      <td className={TD}>
                        <button type="button" aria-pressed={person === id} onClick={() => setPerson(person === id ? '' : id)} className="font-bold text-gray-900 cursor-pointer hover:text-[#A11212]">{nameOf(id)}</button>
                      </td>
                      <td className={TD}>{list.length}</td>
                      {OUTCOMES.map(([o]) => <td key={o} className={`${TD} ${o === 'not_called' && count(list, o) ? 'font-bold text-[#A11212]' : ''}`}>{count(list, o)}</td>)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="rounded-lg border border-gray-200 bg-white">
            <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 px-3 py-3">
              <div className="relative min-w-[180px] flex-1">
                <Search size={13} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('Search name or number', 'ابحث بالاسم أو الرقم')} className={`${FIELD} w-full ps-8`} />
              </div>
              <select value={person} onChange={e => setPerson(e.target.value)} aria-label={t('Sales person', 'مندوب المبيعات')} className={FIELD}>
                <option value="">{t('All sales people', 'كل المندوبين')}</option>
                {people.filter(Boolean).map(id => <option key={id} value={id}>{nameOf(id)}</option>)}
              </select>
              <select value={kindFilter} onChange={e => setKindFilter(e.target.value as any)} aria-label={t('Type', 'النوع')} className={FIELD}>
                <option value="all">{t('All types', 'كل الأنواع')}</option>
                {KINDS.map(([id, en, ar]) => <option key={id} value={id}>{t(en, ar)}</option>)}
              </select>
              <select value={countryFilter} onChange={e => setCountryFilter(e.target.value)} aria-label={t('Country', 'الدولة')} className={FIELD}>
                <option value="">{t('All countries', 'كل الدول')}</option>
                {usedCountries.map(c => <option key={c} value={c}>{c} ({rows.filter(r => r.country === c).length})</option>)}
              </select>
              <select value={outcome} onChange={e => setOutcome(e.target.value as any)} aria-label={t('Result', 'النتيجة')} className={FIELD}>
                <option value="all">{t('All results', 'كل النتائج')}</option>
                {OUTCOMES.map(([id, en, ar]) => <option key={id} value={id}>{t(en, ar)} ({count(rows, id)})</option>)}
              </select>
              <label className="flex items-center gap-1.5 text-xs font-bold text-gray-700 cursor-pointer">
                <input type="checkbox" checked={todayOnly} onChange={e => setTodayOnly(e.target.checked)} className="accent-[#A11212]" />
                {t('Called today', 'اتصل اليوم')} ({rows.filter(r => dayOf(r.call.at) === dayOf(new Date().toISOString())).length})
              </label>
            </div>
            {listed.length === 0 && <p className="px-4 py-8 text-center text-xs font-medium text-gray-400">{t('No numbers match.', 'لا توجد أرقام مطابقة.')}</p>}
            {listed.slice(0, 200).map(r => {
              const [, en, ar, colour] = OUTCOMES.find(o => o[0] === r.outcome)!;
              const shown = openId === r.id;
              const lastNote = lastCallNote(r.history);
              return (
                <div key={r.id} data-number={r.id} className="border-b border-gray-100 px-3 py-2.5 text-xs last:border-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-[180px]">
                      <p className="font-bold text-gray-900">{r.name}{r.kind !== 'company' && <span className="ms-2 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">{t(KINDS.find(k => k[0] === r.kind)![1], KINDS.find(k => k[0] === r.kind)![2])}</span>}</p>
                      {(r.owner || r.country || r.cr) && <p className="text-gray-600">{[r.owner, r.country, r.cr && `CR ${r.cr}`].filter(Boolean).join(' · ')}</p>}
                      <p className="text-gray-500" dir="ltr">{[r.phone, r.email].filter(Boolean).join(' · ')}</p>
                      {lastNote && <p className="mt-1 rounded bg-gray-50 px-2 py-1 text-gray-700">{lastNote}</p>}
                    </div>
                    <p className="text-gray-500">
                      {r.call.tries ? `${t('Tries', 'المحاولات')} ${r.call.tries} · ${t('last', 'آخرها')} ${callTime(r.call.at)}` : `${t('Sent', 'أرسل')} ${dayOf(r.call.sentAt)}`}
                      {r.outcome === 'callback' && r.followUp ? ` · ${t('call back', 'معاودة')} ${r.followUp}` : ''}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${colour}`}>{t(en, ar)}</span>
                      <select value={r.personId} disabled={busy} onChange={e => e.target.value && move(r, e.target.value)} aria-label={t('Sales person', 'مندوب المبيعات')} className={FIELD}>
                        {!salesPeople.some(s => s.id === r.personId) && <option value={r.personId}>{nameOf(r.personId)}</option>}
                        {salesPeople.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                      <button type="button" className={BUTTON} aria-expanded={shown} onClick={() => setOpenId(shown ? '' : r.id)}>{t('History', 'السجل')}</button>
                      {(r.outcome === 'no_answer' || r.outcome === 'not_interested') && <button type="button" className={BUTTON} disabled={busy} onClick={() => sendAgain(r)}>{t('Send again', 'إرسال مجدداً')}</button>}
                      {r.outcome === 'not_called' && !r.call.tries && <button type="button" className={BUTTON} disabled={busy} onClick={() => remove(r)}>{t('Remove', 'حذف')}</button>}
                    </div>
                  </div>
                  {shown && (
                    <div className="mt-2 space-y-1.5 border-t border-gray-100 pt-2 text-gray-600">
                      {r.history.map((h: any) => (
                        <p key={h.id}><b>{h.action}</b> <span className="text-gray-400">{dayOf(h.timestamp)} · {h.author}</span>{h.details ? <span className="block">{h.details}</span> : null}</p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            {listed.length > 200 && <p className="px-3 py-2 text-[11px] font-medium text-gray-500">{t(`Showing 200 of ${listed.length}. Search or filter to see the rest.`, `عرض 200 من ${listed.length}. ابحث أو صفّ لرؤية الباقي.`)}</p>}
          </div>
        </>
      )}

      {adding && (
        <Modal wide title={t('Assign numbers', 'إسناد أرقام')} isAr={isAr} onClose={() => setAdding(false)}>
          <form onSubmit={send} className="space-y-3">
            {message && !message.ok && <p role="alert" className="rounded-lg bg-amber-50 p-2.5 text-xs font-bold text-amber-900">{message.text}</p>}
            <div>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <label className={`${BUTTON} inline-flex items-center gap-1.5 ${busy ? 'pointer-events-none opacity-40' : ''}`}>
                  {busy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}{t('Import Excel', 'استيراد من إكسل')}
                  <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" disabled={busy} onChange={importFile} />
                </label>
                <button type="button" className={`${BUTTON} inline-flex items-center gap-1.5`} onClick={downloadSample}><Download size={13} />{t('Download sample sheet', 'تحميل ملف نموذجي')}</button>
              </div>
              {importName ? (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-gray-700"><FileSpreadsheet size={14} className="text-emerald-700" />{importName} · {t(`${filled.length} rows`, `${filled.length} صف`)}</p>
                    <button type="button" className={BUTTON} onClick={clearImport}>{t('Clear file', 'إزالة الملف')}</button>
                  </div>
                  <div className="mt-1 max-h-[45vh] overflow-auto rounded-lg border border-gray-200">
                    <table className="w-full min-w-[680px] text-xs">
                      <thead className="sticky top-0 bg-gray-50">
                        <tr>
                          <th className={TH}>#</th>
                          <th className={TH}>{t('Company', 'الشركة')}</th>
                          <th className={TH}>{t('Owner', 'المالك')}</th>
                          <th className={TH}>{t('Contact', 'الهاتف')}</th>
                          <th className={TH}>{t('Country', 'الدولة')}</th>
                          <th className={TH}>CR</th>
                          <th className={TH}>{t('Status', 'الحالة')}</th>
                          <th className={TH}><span className="sr-only">{t('Remove', 'حذف')}</span></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 bg-white">
                        {checks.map((k, i) => (
                          <tr key={i} className={k.state === 'ready' ? '' : 'bg-gray-50/70 text-gray-400'}>
                            <td className="px-3 py-2 text-gray-400">{i + 1}</td>
                            <td className="px-3 py-2 font-bold text-gray-800">{k.c.company}</td>
                            <td className="px-3 py-2 text-gray-600">{k.c.name}</td>
                            <td className="px-3 py-2 text-gray-700" dir="ltr">{k.c.phone || k.c.email}</td>
                            <td className="px-3 py-2 text-gray-600">{tidyCountry(k.c.country)}</td>
                            <td className="px-3 py-2 text-gray-600" dir="ltr">{k.c.cr}</td>
                            <td className="px-3 py-2">
                              <span className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-bold ${k.state === 'ready' ? 'bg-green-50 text-green-800' : k.state === 'repeat' ? 'bg-amber-50 text-amber-800' : 'bg-red-50 text-red-700'}`}>
                                {k.state === 'ready' ? t('Ready', 'جاهز') : k.state === 'repeat' ? t('Already in the system or repeated', 'موجود أو مكرر') : t('Needs a full phone number', 'يحتاج رقم هاتف كاملاً')}
                              </span>
                              {k.crKnown && k.state === 'ready' && <span className="mt-0.5 block whitespace-nowrap text-[10px] font-bold text-amber-700">{t('CR already listed', 'السجل التجاري موجود')}</span>}
                            </td>
                            <td className="px-2 py-2">
                              <button type="button" className={BUTTON} aria-label={t(`Remove row ${i + 1}`, `حذف الصف ${i + 1}`)} onClick={() => setEntries(list => list.filter(x => x !== k.c))}><X size={12} /></button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (<>
              <p className="text-[11px] font-bold text-gray-500">{t('Contacts: a phone number for each. Everything else is optional.', 'جهات الاتصال: رقم هاتف لكل شخص. باقي الحقول اختيارية.')}</p>
              <div className="mt-1 max-h-[50vh] space-y-2 overflow-y-auto">
                {entries.map((c, i) => (
                  <div key={i} data-entry={i} className="relative rounded-lg border border-gray-200 bg-gray-50/50 p-2.5 pe-10">
                    <div role="radiogroup" aria-label={t('Type', 'النوع')} className="mb-2 inline-flex overflow-hidden rounded-md border border-gray-300 bg-white text-[11px] font-bold">
                      {KINDS.map(([id, en, ar]) => (
                        <button key={id} type="button" role="radio" aria-checked={(c.kind || 'company') === id} onClick={() => change(i, 'kind', id)} className={`min-h-9 px-3 cursor-pointer sm:min-h-0 sm:py-1.5 ${(c.kind || 'company') === id ? 'bg-[#A11212] text-white' : 'text-gray-700 hover:bg-gray-50'}`}>{t(en, ar)}</button>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                      <input value={c.company || ''} onChange={e => change(i, 'company', e.target.value)} onPaste={e => pasteList(i, e)} aria-label={t('Company name', 'اسم الشركة')} placeholder={t('Company name', 'اسم الشركة')} className={`${FIELD} min-w-0`} />
                      <input value={c.name || ''} onChange={e => change(i, 'name', e.target.value)} onPaste={e => pasteList(i, e)} aria-label={t('Owner name', 'اسم المالك')} placeholder={t('Owner name', 'اسم المالك')} className={`${FIELD} min-w-0`} />
                      <input type="tel" dir="ltr" value={c.phone || ''} onChange={e => change(i, 'phone', e.target.value)} onPaste={e => pasteList(i, e)} aria-label={t('Contact (phone)', 'الهاتف')} placeholder={t('Contact (phone)', 'الهاتف')} className={`${FIELD} min-w-0`} />
                      <input list="call-countries" autoComplete="off" onFocus={e => e.target.select()} value={c.country || ''} onChange={e => change(i, 'country', e.target.value)} onPaste={e => pasteList(i, e)} aria-label={t('Country', 'الدولة')} placeholder={t('Country', 'الدولة')} className={`${FIELD} min-w-0`} />
                      <input inputMode="numeric" dir="ltr" value={c.cr || ''} onChange={e => change(i, 'cr', e.target.value)} onPaste={e => pasteList(i, e)} aria-label={t('CR number', 'السجل التجاري')} placeholder={t('CR number', 'السجل التجاري')} className={`${FIELD} min-w-0`} />
                    </div>
                    <button type="button" className={`${BUTTON} absolute end-2 top-2`} aria-label={t('Remove contact', 'حذف جهة الاتصال')} disabled={entries.length === 1} onClick={() => setEntries(list => list.filter((_, x) => x !== i))}><X size={13} /></button>
                  </div>
                ))}
              </div>
              <button type="button" onClick={() => setEntries(list => [...list, { ...emptyContact(), country: list[list.length - 1]?.country || '' }])} className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-dashed border-gray-300 px-3 py-1.5 text-[11px] font-bold text-gray-700 hover:border-[#A11212] cursor-pointer">
                <Plus size={13} />{t('Add another', 'إضافة آخر')}
              </button>
              <datalist id="call-countries">
                {countries.map(c => <option key={c} value={c} />)}
              </datalist>
              <p className="mt-1 text-[11px] font-medium text-gray-400">{t('To add many at once, import the Excel file, or copy the rows from Excel (with the heading row: Company, Owner, Contact, Country, CR) and paste into any box.', 'لإضافة عدد كبير، استورد ملف إكسل، أو انسخ الصفوف من إكسل (مع صف العناوين: Company, Owner, Contact, Country, CR) والصقها في أي خانة.')}</p>
              </>)}
            </div>
            {importName && filled.length > 0 && (
              <p className="text-xs font-bold text-gray-700">
                <span className="text-green-800">{t(`${fresh.length} ready`, `${fresh.length} جاهزة`)}</span>
                {skipped.length > 0 && <span className="text-amber-800"> · {t(`${skipped.length} skipped (already in the system or repeated)`, `${skipped.length} تم تخطيها (موجودة أو مكررة)`)}</span>}
                {unusable.length > 0 && <span className="text-red-700"> · {t(`${unusable.length} need a full phone number`, `${unusable.length} تحتاج رقم هاتف كاملاً`)}</span>}
                {crWarnings > 0 && <span className="block font-medium text-amber-800">{t(`${crWarnings} with a CR already in the list. They will still be sent (one company can have two numbers).`, `${crWarnings} بسجل تجاري موجود مسبقاً. سيتم إرسالها (قد يكون للشركة رقمان).`)}</span>}
              </p>
            )}
            {!importName && filled.length > 0 && (
              <p className="text-xs font-bold text-gray-700">
                {t(`${fresh.length} ready to send`, `${fresh.length} جاهزة للإرسال`)}
                {skipped.length > 0 && <span className="block font-medium text-amber-800">{t('Skipped, already in the system or repeated:', 'تم تخطيها لأنها موجودة أو مكررة:')} {skipped.join(', ')}</span>}
                {unusable.length > 0 && <span className="block font-medium text-amber-800">{t('Needs a full phone number:', 'يحتاج رقم هاتف كاملاً:')} {unusable.join(' | ')}</span>}
              </p>
            )}
            <fieldset>
              <legend className="text-[11px] font-bold text-gray-500">{t('Send to (several people share the list equally)', 'إرسال إلى (عند اختيار عدة أشخاص تقسم القائمة بالتساوي)')}</legend>
              {salesPeople.length === 0 && <p className="mt-1 text-xs font-medium text-amber-800">{t('No employee has the Sales portal yet. The manager can add it.', 'لا يوجد موظف لديه بوابة المبيعات بعد. يمكن للمدير إضافتها.')}</p>}
              <div className="mt-1 flex flex-wrap gap-2">
                {salesPeople.map(s => (
                  <label key={s.id} className="flex items-center gap-1.5 rounded-md border border-gray-200 px-2.5 py-1.5 text-xs font-bold text-gray-700 cursor-pointer">
                    <input type="checkbox" checked={chosen.includes(s.id)} onChange={e => setChosen(c => e.target.checked ? [...c, s.id] : c.filter(id => id !== s.id))} />
                    {s.name}
                  </label>
                ))}
              </div>
              {chosen.length > 0 && fresh.length > 0 && (
                <p className="mt-1.5 text-[11px] font-bold text-gray-600">{chosen.map((id, k) => `${nameOf(id)}: ${shareOf(k)}`).join(' · ')}</p>
              )}
            </fieldset>
            <button type="submit" className={`${PRIMARY} w-full`} disabled={busy || !fresh.length || !chosen.length}>
              {fresh.length ? t(`Send ${fresh.length} contacts`, `إرسال ${fresh.length} جهة اتصال`) : t('Send', 'إرسال')}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
