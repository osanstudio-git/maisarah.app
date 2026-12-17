import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, MoreHorizontal, Search, X } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';

/*
 * Offboarding. A case holds the reason, last working day, end-of-service amount and an exit checklist.
 * "Complete offboarding" really ends the employment: the login is blocked and the employee file is set to terminated
 * (the same two changes Employee Files makes). A case counts as completed when the person is terminated.
 */

type Reason = 'Resignation' | 'Dismissal' | 'Redundancy' | 'End of Contract';
type Tab = 'open' | 'done' | 'all';
interface Task { id: string; title: string; completed: boolean }
interface Person {
  id: string; profileId: string; hrIds: string[]; name: string; email: string; job: string; dept: string;
  salary: number; joined: string; nationality: string; terminated: boolean; blocked: boolean; profileRole: string;
}
interface Case {
  id: string; employeeId: string; reason: Reason; last: string; notice: string; eos: number; tasks: Task[];
  notes: string; previousRole: string; createdAt: string;
}
interface Form { id: string; employeeId: string; reason: Reason; last: string; notice: string; eos: string; notes: string; touchedEos: boolean }
interface Ask { title: string; body: string; label: string; danger?: boolean; run: () => Promise<void> }

const REASONS: Reason[] = ['Resignation', 'Dismissal', 'Redundancy', 'End of Contract'];
const TASK_IDS = ['t1', 't2', 't3', 't4', 't5', 't6', 't7'];

const todayStr = () => new Date().toISOString().slice(0, 10);
const lower = (s?: string | null) => (s || '').trim().toLowerCase();
const daysFromToday = (day: string) => Math.round((new Date(`${day.slice(0, 10)}T00:00:00`).getTime() - new Date(`${todayStr()}T00:00:00`).getTime()) / 86400000);
const refOf = (c: Case) => `EX-${(c.last || todayStr()).slice(0, 4)}-${c.id.replace(/-/g, '').slice(0, 6).toUpperCase()}`;

/* Draft estimate: 15 days of basic pay per year for the first 3 years, 30 days per year after that (daily pay = basic / 30). HR must confirm it. */
function estimateEos(basic: number, joined: string, last: string) {
  if (!basic || !joined || !last) return null;
  const years = (new Date(last).getTime() - new Date(joined).getTime()) / (365.25 * 86400000);
  if (!(years > 0)) return { years: 0, amount: 0 };
  const days = Math.min(years, 3) * 15 + Math.max(0, years - 3) * 30;
  return { years, amount: Math.round((basic / 30) * days * 1000) / 1000 };
}

export default function HRTermination() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = useCallback((en: string, ar: string) => (isAr ? ar : en), [isAr]);
  const { user } = useAuth();
  const myName = (user?.user_metadata?.full_name as string) || user?.email || '';

  const reasonName = (r: string) => ({
    Resignation: L('Resignation', 'استقالة'), Dismissal: L('Dismissal', 'فصل'), Redundancy: L('Redundancy', 'تقليص وظائف'), 'End of Contract': L('End of contract', 'انتهاء العقد'),
  } as Record<string, string>)[r] || r;
  const taskName = (t: Task) => ({
    t1: L('Return laptop, monitors and access card', 'استلام الحاسب وبطاقة الدخول'),
    t2: L('Close company email and system accounts', 'إغلاق البريد والحسابات المؤسسية'),
    t3: L('Calculate and approve end-of-service pay', 'احتساب واعتماد مستحقات نهاية الخدمة'),
    t4: L('Prepare the experience certificate', 'تجهيز شهادة الخبرة'),
    t5: L('Final salary paid', 'صرف الراتب الأخير'),
    t6: L('Leave balance settled', 'تسوية رصيد الإجازات'),
    t7: L('Work handed over', 'تسليم الأعمال'),
  } as Record<string, string>)[t.id] || t.title;
  const newTasks = (): Task[] => TASK_IDS.map(id => ({ id, title: id, completed: false }));

  const [people, setPeople] = useState<Person[]>([]);
  const [cases, setCases] = useState<Case[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const [extrasOk, setExtrasOk] = useState(true);
  const [tab, setTab] = useState<Tab>('open');
  const [search, setSearch] = useState('');
  const [reasonFilter, setReasonFilter] = useState('all');
  const [selectedId, setSelectedId] = useState('');
  const [menuId, setMenuId] = useState('');
  const [busyId, setBusyId] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [asking, setAsking] = useState(false);
  const firstLoad = useRef(true);

  const say = (text: string, tone: 'ok' | 'error' = 'ok') => setMessage({ text, tone });

  const load = useCallback(async () => {
    const problems: string[] = [];
    const [p, h, t] = await Promise.all([
      supabase.from('profiles').select('id, full_name, email, role, department_id'),
      supabase.from('hr_employees').select('id, full_name, email, role, dept, status, basic_salary, joined_date, nationality'),
      supabase.from('hr_terminations').select('*').order('created_at', { ascending: false }),
    ]);
    if (p.error) problems.push(`${L('Accounts', 'الحسابات')}: ${p.error.message}`);
    if (h.error) problems.push(`${L('Employees', 'الموظفون')}: ${h.error.message}`);
    if (t.error) problems.push(`${L('Cases', 'الحالات')}: ${t.error.message}`);

    if (!p.error && !h.error) {
      const profiles: any[] = (p.data || []).filter((x: any) => x.role !== 'client');
      const records: any[] = h.data || [];
      const used = new Set<string>();
      const list: Person[] = [];
      const build = (profile: any | null, mine: any[]): Person => {
        const hr = [...mine].sort((a, b) => (Number(b.basic_salary) > 0 ? 1 : 0) - (Number(a.basic_salary) > 0 ? 1 : 0))[0] || null;
        const status = lower(hr?.status);
        return {
          id: profile?.id || hr.id,
          profileId: profile?.id || '',
          hrIds: mine.map(m => m.id),
          name: (hr?.full_name || profile?.full_name || profile?.email?.split('@')[0] || '').trim() || L('Staff member', 'موظف'),
          email: lower(profile?.email || hr?.email),
          job: hr?.role || profile?.role || '',
          dept: hr?.dept || profile?.department_id || '',
          salary: Number(hr?.basic_salary || 0),
          joined: hr?.joined_date || '',
          nationality: hr?.nationality || '',
          terminated: profile?.role === 'terminated' || mine.some(m => lower(m.status) === 'terminated'),
          blocked: status === 'inactive' || status === 'pending_placement',
          profileRole: profile?.role || '',
        };
      };
      for (const pr of profiles) {
        const mine = records.filter(r => r.id === pr.id || (r.email && lower(r.email) === lower(pr.email)));
        mine.forEach(m => used.add(m.id));
        list.push(build(pr, mine));
      }
      for (const r of records) if (!used.has(r.id)) list.push(build(null, [r]));
      setPeople(list);
    }

    if (!t.error) {
      setCases((t.data || []).map((r: any): Case => ({
        id: r.id, employeeId: r.employee_id, reason: r.reason, last: r.last_working_day || '', notice: r.notice_date || '',
        eos: Number(r.eos_benefits || 0), tasks: Array.isArray(r.tasks) && r.tasks.length ? r.tasks : newTasks(),
        notes: r.notes || '', previousRole: r.previous_role || '', createdAt: r.created_at || '',
      })));
    }
    setLoadError(problems.join(' | '));
    if (firstLoad.current) { firstLoad.current = false; setLoading(false); }
  }, [L]);

  useEffect(() => {
    load();
    let timer: ReturnType<typeof setTimeout>;
    const soon = () => { clearTimeout(timer); timer = setTimeout(load, 500); };
    const channel = supabase.channel('hr_terminations_page')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_terminations' }, soon)
      .subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(channel); };
  }, [load]);

  const personOf = useCallback((c: Case) => people.find(p => p.id === c.employeeId || p.hrIds.includes(c.employeeId)), [people]);
  const isDone = useCallback((c: Case) => !!personOf(c)?.terminated, [personOf]);
  const progress = (c: Case) => Math.round((c.tasks.filter(t => t.completed).length / Math.max(1, c.tasks.length)) * 100);

  const shown = useMemo(() => {
    const q = lower(search);
    return cases.filter(c => {
      const done = isDone(c);
      if (tab === 'open' && done) return false;
      if (tab === 'done' && !done) return false;
      if (reasonFilter !== 'all' && c.reason !== reasonFilter) return false;
      const p = personOf(c);
      return !q || lower(p?.name).includes(q) || lower(p?.dept).includes(q) || lower(p?.job).includes(q);
    });
  }, [cases, tab, search, reasonFilter, isDone, personOf]);

  const openCases = cases.filter(c => !isDone(c));
  const year = String(new Date().getFullYear());
  const figures = [
    { label: L('Open cases', 'حالات مفتوحة'), value: openCases.length, note: L('Not finished yet', 'لم تنتهِ بعد'), alert: false },
    { label: L('Leaving in 30 days', 'مغادرة خلال 30 يوماً'), value: openCases.filter(c => c.last && daysFromToday(c.last) >= 0 && daysFromToday(c.last) <= 30).length, note: L('Last day soon', 'اليوم الأخير قريب'), alert: false },
    { label: L('Completed this year', 'مكتملة هذا العام'), value: cases.filter(c => isDone(c) && c.last.startsWith(year)).length, note: year, alert: false },
    { label: L('End-of-service due', 'نهاية الخدمة المستحقة'), value: openCases.reduce((s, c) => s + c.eos, 0).toFixed(3), note: L('OMR, open cases', 'ر.ع، الحالات المفتوحة'), alert: false },
  ];

  const selected = cases.find(c => c.id === selectedId) || shown[0];
  const selectedPerson = selected ? personOf(selected) : undefined;

  const run = async (id: string, work: () => Promise<void>) => {
    setBusyId(id);
    try { await work(); } catch (e: any) { say(e?.message || L('Something went wrong.', 'حدث خطأ.'), 'error'); }
    finally { setBusyId(''); }
  };

  /* Saving with the new columns; if they are missing in the database the case is still saved without them */
  const writeCase = async (id: string | null, base: Record<string, any>, extras: Record<string, any>) => {
    const send = async (payload: Record<string, any>) => id
      ? supabase.from('hr_terminations').update(payload).eq('id', id).select('id')
      : supabase.from('hr_terminations').insert(payload).select('id');
    let res = await send({ ...base, ...extras });
    if (res.error && /notes|notice_date|previous_role|column/i.test(res.error.message)) {
      setExtrasOk(false);
      res = await send(base);
    }
    if (res.error || !res.data?.length) throw new Error(res.error?.message || L('Not saved. You may not have permission.', 'لم يُحفظ. قد لا تملك الصلاحية.'));
  };

  const toggleTask = (c: Case, taskId: string) => run(c.id, async () => {
    const tasks = c.tasks.map(t => (t.id === taskId ? { ...t, completed: !t.completed } : t));
    setCases(prev => prev.map(x => (x.id === c.id ? { ...x, tasks } : x)));
    const { data, error } = await supabase.from('hr_terminations').update({ tasks }).eq('id', c.id).select('id');
    if (error || !data?.length) { await load(); throw new Error(error?.message || L('Not saved. You may not have permission.', 'لم يُحفظ. قد لا تملك الصلاحية.')); }
  });

  const completeCase = (c: Case) => {
    const p = personOf(c);
    if (!p) { say(L('This person was not found.', 'لم يتم العثور على هذا الشخص.'), 'error'); return; }
    setMenuId('');
    setAsk({
      title: L('Complete offboarding?', 'إتمام إنهاء الخدمة؟'),
      body: L(`${p.name} will be blocked from logging in and marked as terminated in Employee Files. You can reopen the case later.`, `سيتم منع ${p.name} من الدخول وتعليم ملفه كمنتهي الخدمة. يمكنك إعادة فتح الحالة لاحقاً.`),
      label: L('Complete offboarding', 'إتمام إنهاء الخدمة'),
      danger: true,
      run: async () => {
        if (p.profileId) {
          // The old role is kept first, so the case can be reopened
          try { await supabase.from('hr_terminations').update({ previous_role: p.profileRole }).eq('id', c.id); } catch { /* column not added yet */ }
          const { data, error } = await supabase.from('profiles').update({ role: 'terminated' }).eq('id', p.profileId).select('id');
          if (error) throw new Error(error.message);
          if (!data?.length) throw new Error(L('Not saved. You may not have permission.', 'لم يُحفظ. قد لا تملك الصلاحية.'));
        }
        if (p.hrIds.length) {
          const { error } = await supabase.from('hr_employees').update({ status: 'terminated' }).in('id', p.hrIds);
          if (error) throw new Error(L('The login was blocked but the employee file was not updated: ', 'تم منع الدخول لكن لم يتحدث ملف الموظف: ') + error.message);
        }
        const { error: nErr } = await supabase.from('notifications').insert([{
          recipient_role: 'manager', type: 'termination',
          title: L('Employee offboarding completed', 'اكتمال إنهاء خدمة موظف'),
          message: L(`${p.name} left on ${c.last} (${reasonName(c.reason)}). Login access is blocked.`, `${p.name} غادر بتاريخ ${c.last} (${reasonName(c.reason)}). تم منع الدخول.`),
        }]);
        await load();
        say(nErr ? L('Offboarding completed, but the manager could not be notified.', 'تم الإتمام لكن تعذر إشعار المدير.') : L(`${p.name} is now terminated and the login is blocked.`, `تم إنهاء خدمة ${p.name} ومنع الدخول.`), nErr ? 'error' : 'ok');
      },
    });
  };

  const reopenCase = (c: Case) => {
    const p = personOf(c);
    if (!p) return;
    setMenuId('');
    setAsk({
      title: L('Reopen this case?', 'إعادة فتح الحالة؟'),
      body: c.previousRole
        ? L(`${p.name} will be active again with the old login role (${c.previousRole}).`, `سيعود ${p.name} نشطاً بصلاحيته السابقة (${c.previousRole}).`)
        : L(`${p.name} will be marked active in Employee Files. The old login role was not saved, so the manager must set it again.`, `سيعود ${p.name} نشطاً في ملفات الموظفين. لم تُحفظ الصلاحية السابقة لذا يجب على المدير تحديدها من جديد.`),
      label: L('Reopen', 'إعادة فتح'),
      run: async () => {
        if (p.profileId && c.previousRole) {
          const { data, error } = await supabase.from('profiles').update({ role: c.previousRole }).eq('id', p.profileId).select('id');
          if (error) throw new Error(error.message);
          if (!data?.length) throw new Error(L('Not saved. You may not have permission.', 'لم يُحفظ. قد لا تملك الصلاحية.'));
        }
        if (p.hrIds.length) {
          const { error } = await supabase.from('hr_employees').update({ status: 'active' }).in('id', p.hrIds);
          if (error) throw new Error(error.message);
        }
        await load();
        say(L('Case reopened.', 'تمت إعادة فتح الحالة.'));
      },
    });
  };

  const askDelete = (c: Case) => {
    setMenuId('');
    const done = isDone(c);
    setAsk({
      title: L('Delete this case?', 'حذف هذه الحالة؟'),
      body: done
        ? L('The person stays terminated. Only this offboarding record is deleted. To bring them back, reopen the case first.', 'يبقى الشخص منتهي الخدمة. سيحذف هذا سجل إنهاء الخدمة فقط. لإعادته افتح الحالة أولاً.')
        : L('This offboarding record will be deleted. The employee is not affected.', 'سيتم حذف سجل إنهاء الخدمة. لا يتأثر الموظف.'),
      label: L('Delete', 'حذف'),
      danger: true,
      run: async () => {
        const { data, error } = await supabase.from('hr_terminations').delete().eq('id', c.id).select('id');
        if (error || !data?.length) throw new Error(error?.message || L('Not deleted. You may not have permission.', 'لم يُحذف. قد لا تملك الصلاحية.'));
        setCases(prev => prev.filter(x => x.id !== c.id));
        say(L('Case deleted.', 'تم حذف الحالة.'));
      },
    });
  };

  const confirmAsk = async () => {
    if (!ask) return;
    setAsking(true);
    try { await ask.run(); setAsk(null); }
    catch (e: any) { setAsk(null); say(e?.message || L('Something went wrong.', 'حدث خطأ.'), 'error'); }
    finally { setAsking(false); }
  };

  /* ── Form ── */
  const candidates = useMemo(() => {
    const busy = new Set(openCases.map(c => personOf(c)?.id));
    return people.filter(p => !p.terminated && !p.blocked && !busy.has(p.id)).sort((a, b) => a.name.localeCompare(b.name));
  }, [people, openCases, personOf]);

  const suggestion = useMemo(() => {
    if (!form) return null;
    const p = people.find(x => x.id === form.employeeId) || (form.id ? personOf(cases.find(c => c.id === form.id)!) : undefined);
    return p ? { person: p, est: estimateEos(p.salary, p.joined, form.last) } : null;
  }, [form, people, cases, personOf]);

  const openNew = () => { setForm({ id: '', employeeId: '', reason: 'Resignation', last: '', notice: '', eos: '', notes: '', touchedEos: false }); setFormError(''); };
  const openEdit = (c: Case) => {
    setMenuId('');
    setForm({ id: c.id, employeeId: c.employeeId, reason: c.reason, last: c.last, notice: c.notice, eos: String(c.eos), notes: c.notes, touchedEos: true });
    setFormError('');
  };
  const patchForm = (patch: Partial<Form>) => {
    if (!form) return;
    const next = { ...form, ...patch };
    if (!next.touchedEos && !('eos' in patch)) {
      const p = people.find(x => x.id === next.employeeId);
      const est = p ? estimateEos(p.salary, p.joined, next.last) : null;
      next.eos = est ? String(est.amount) : '';
    }
    setForm(next);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    if (!form.employeeId) { setFormError(L('Choose the employee.', 'اختر الموظف.')); return; }
    if (!form.last) { setFormError(L('Enter the last working day.', 'أدخل آخر يوم عمل.')); return; }
    if (form.notice && form.notice > form.last) { setFormError(L('The notice date cannot be after the last working day.', 'تاريخ الإشعار لا يمكن أن يكون بعد آخر يوم عمل.')); return; }
    const eos = Number(form.eos || 0);
    if (!(eos >= 0)) { setFormError(L('The end-of-service amount cannot be negative.', 'مبلغ نهاية الخدمة لا يمكن أن يكون سالباً.')); return; }
    setSaving(true); setFormError('');
    try {
      const base: Record<string, any> = { last_working_day: form.last, reason: form.reason, eos_benefits: eos };
      const extras = { notes: form.notes.trim() || null, notice_date: form.notice || null };
      if (form.id) await writeCase(form.id, base, extras);
      else await writeCase(null, { ...base, employee_id: form.employeeId, tasks: newTasks() }, extras);
      setForm(null);
      await load();
      say(form.id ? L('Changes saved.', 'تم حفظ التعديلات.') : L('Case opened.', 'تم فتح الحالة.'));
    } catch (err: any) { setFormError(err?.message || L('Could not save.', 'تعذر الحفظ.')); }
    finally { setSaving(false); }
  };

  /* ── Certificate: only after offboarding is completed. English only (the PDF font has no Arabic). ── */
  const certificate = (c: Case) => {
    const p = personOf(c);
    if (!p) return;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    doc.setFillColor(161, 18, 18); doc.rect(0, 0, 210, 8, 'F');
    doc.setTextColor(161, 18, 18); doc.setFont('Helvetica', 'bold'); doc.setFontSize(22); doc.text('MAISARAH GROUP', 14, 24);
    doc.setTextColor(110, 110, 110); doc.setFont('Helvetica', 'normal'); doc.setFontSize(8); doc.text('Human Resources | Muscat, Sultanate of Oman', 14, 29);
    doc.setTextColor(26, 26, 26); doc.setFont('Helvetica', 'bold'); doc.setFontSize(13); doc.text('CERTIFICATE OF EXPERIENCE', 196, 24, { align: 'right' });
    doc.setTextColor(161, 18, 18); doc.setFontSize(9); doc.text(`Reference: ${refOf(c)}`, 196, 29, { align: 'right' });
    doc.setDrawColor(220, 220, 220); doc.setLineWidth(0.5); doc.line(14, 34, 196, 34);

    doc.setTextColor(26, 26, 26); doc.setFont('Helvetica', 'bold'); doc.setFontSize(14); doc.text('TO WHOM IT MAY CONCERN', 105, 52, { align: 'center' });
    const period = p.joined ? `from ${p.joined} until ${c.last}` : `until ${c.last}`;
    const text = `This is to certify that ${p.name} was employed by Maisarah Group${p.job ? ` as ${p.job}` : ''}${p.dept ? ` in the ${p.dept} department` : ''}, ${period}.\n\nThis certificate is issued at the employee's request, without any liability on the company.`;
    doc.setFont('Helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(50, 50, 50);
    doc.text(doc.splitTextToSize(text, 180), 14, 66);

    const y = 200;
    doc.setDrawColor(200, 200, 200); doc.line(14, y, 80, y);
    doc.setFont('Helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(26, 26, 26); doc.text(myName || 'Authorized HR', 14, y + 6);
    doc.setFont('Helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(110, 110, 110);
    doc.text('Human Resources, Maisarah Group', 14, y + 11);
    doc.text(`Issued on ${todayStr()}`, 14, y + 16);
    doc.save(`Experience_Certificate_${p.name.replace(/\s+/g, '_')}.pdf`);
  };

  const card = 'rounded-xl border border-gray-200 bg-white';
  const control = 'cursor-pointer rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 outline-none';
  const field = 'mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]';
  const tabs: [Tab, string, number][] = [
    ['open', L('Open', 'مفتوحة'), openCases.length], ['done', L('Completed', 'مكتملة'), cases.length - openCases.length], ['all', L('All', 'الكل'), cases.length],
  ];
  const allTasksDone = (c: Case) => c.tasks.every(t => t.completed);
  const leftText = (c: Case) => {
    if (!c.last) return '';
    const d = daysFromToday(c.last);
    return d > 0 ? L(`${d} days left`, `باقي ${d} يوم`) : d === 0 ? L('Last day is today', 'آخر يوم اليوم') : L(`${-d} days ago`, `قبل ${-d} يوم`);
  };

  const renderMenu = (c: Case) => (
    <div className="relative" onClick={e => e.stopPropagation()}>
      <button type="button" aria-label={L('More', 'المزيد')} onClick={() => setMenuId(menuId === c.id ? '' : c.id)} className="cursor-pointer rounded-lg border border-gray-200 p-1.5 text-gray-500 hover:bg-gray-50"><MoreHorizontal size={16} /></button>
      {menuId === c.id && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setMenuId('')} />
          <div className="absolute end-0 top-full z-20 mt-1 w-52 rounded-lg border border-gray-200 bg-white py-1 text-sm shadow-lg">
            <button type="button" onClick={() => openEdit(c)} className="block w-full cursor-pointer px-3 py-2 text-start text-gray-700 hover:bg-gray-50">{L('Edit case', 'تعديل الحالة')}</button>
            {isDone(c) && <button type="button" onClick={() => reopenCase(c)} className="block w-full cursor-pointer px-3 py-2 text-start text-gray-700 hover:bg-gray-50">{L('Reopen case', 'إعادة فتح الحالة')}</button>}
            <button type="button" onClick={() => askDelete(c)} className="block w-full cursor-pointer px-3 py-2 text-start text-red-700 hover:bg-red-50">{L('Delete case', 'حذف الحالة')}</button>
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">{L('Termination & Offboarding', 'إنهاء الخدمة وإخلاء الطرف')}</h1>
          <p className="text-sm text-gray-500">{L('Exit checklist, end-of-service pay, and ending the login when the person leaves.', 'قائمة الإخلاء ومستحقات نهاية الخدمة وإيقاف الدخول عند المغادرة.')}</p>
        </div>
        <button type="button" onClick={openNew} className="cursor-pointer rounded-lg bg-[#A11212] px-4 py-2 text-sm font-medium text-white hover:bg-[#800e0e]">{L('New case', 'حالة جديدة')}</button>
      </div>

      {loadError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{L('Could not load', 'تعذر التحميل')}: {loadError}</p>}
      {!extrasOk && <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{L('Notes and notice date were not saved: run add_termination_columns.sql in Supabase once.', 'لم تُحفظ الملاحظات وتاريخ الإشعار: شغّل ملف add_termination_columns.sql في Supabase مرة واحدة.')}</p>}
      {message && (
        <p role="status" className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${message.tone === 'error' ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          <span>{message.text}</span>
          <button type="button" aria-label={L('Close', 'إغلاق')} onClick={() => setMessage(null)} className="cursor-pointer opacity-70"><X size={16} /></button>
        </p>
      )}

      {loading ? (
        <div className="flex justify-center py-24 text-gray-400"><Loader2 className="animate-spin" size={28} /></div>
      ) : (
        <>
          <section className={`${card} p-4`}>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:divide-x lg:divide-gray-100 rtl:lg:divide-x-reverse">
              {figures.map(f => (
                <div key={f.label} className="lg:px-4 first:lg:ps-0">
                  <p className="text-sm text-gray-500">{f.label}</p>
                  <p className="mt-1 text-2xl font-semibold text-gray-900">{f.value}</p>
                  <p className="text-xs text-gray-500">{f.note}</p>
                </div>
              ))}
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 border-b border-gray-200">
              {tabs.map(([id, label, n]) => (
                <button key={id} type="button" onClick={() => setTab(id)} className={`-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm font-medium ${tab === id ? 'border-[#A11212] text-[#A11212]' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
                  {label} <span className="text-xs text-gray-400">{n}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative">
                <Search size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input value={search} onChange={e => setSearch(e.target.value)} placeholder={L('Search name or department', 'ابحث بالاسم أو القسم')} className="w-56 rounded-lg border border-gray-200 bg-white py-2 ps-9 pe-3 text-sm outline-none focus:border-[#A11212]" />
              </label>
              <select aria-label={L('Reason', 'السبب')} value={reasonFilter} onChange={e => setReasonFilter(e.target.value)} className={control}>
                <option value="all">{L('All reasons', 'كل الأسباب')}</option>
                {REASONS.map(r => <option key={r} value={r}>{reasonName(r)}</option>)}
              </select>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-5">
            <section className={`${card} lg:col-span-2`}>
              {shown.length === 0 ? (
                <p className="py-12 text-center text-sm text-gray-400">{cases.length ? L('No cases match these filters.', 'لا توجد حالات مطابقة.') : L('No cases yet. Use "New case".', 'لا توجد حالات. استخدم "حالة جديدة".')}</p>
              ) : (
                <ul className="divide-y divide-gray-100">
                  {shown.map(c => {
                    const p = personOf(c);
                    const done = isDone(c);
                    return (
                      <li key={c.id} onClick={() => setSelectedId(c.id)} className={`cursor-pointer px-4 py-3.5 ${selected?.id === c.id ? 'bg-red-50/40' : 'hover:bg-gray-50'}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-gray-900">{p?.name || L('Unknown staff', 'موظف غير معروف')}</p>
                            <p className="truncate text-xs text-gray-500">{p?.job}{p?.dept ? ` · ${p.dept}` : ''}</p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {busyId === c.id && <Loader2 size={14} className="animate-spin text-gray-400" />}
                            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${done ? 'bg-gray-100 text-gray-600' : 'bg-amber-50 text-amber-800'}`}>{done ? L('Completed', 'مكتملة') : L('Open', 'مفتوحة')}</span>
                          </div>
                        </div>
                        <div className="mt-2 flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100"><div className={`h-full ${progress(c) === 100 ? 'bg-emerald-500' : 'bg-[#A11212]'}`} style={{ width: `${progress(c)}%` }} /></div>
                          <span className="text-xs text-gray-500">{progress(c)}%</span>
                        </div>
                        <p className="mt-1 text-xs text-gray-400">{reasonName(c.reason)} · {c.last}{!done && c.last ? ` · ${leftText(c)}` : ''}</p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className={`${card} p-5 lg:col-span-3`}>
              {!selected ? (
                <p className="py-12 text-center text-sm text-gray-400">{L('Select a case to see its checklist.', 'اختر حالة لعرض القائمة.')}</p>
              ) : (
                <div className="space-y-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-semibold text-gray-900">{selectedPerson?.name || L('Unknown staff', 'موظف غير معروف')}</h2>
                      <p className="text-sm text-gray-500">{selectedPerson?.job}{selectedPerson?.dept ? ` · ${selectedPerson.dept}` : ''}</p>
                    </div>
                    {renderMenu(selected)}
                  </div>

                  <dl className="divide-y divide-gray-100 text-sm">
                    {([
                      [L('Reason', 'السبب'), reasonName(selected.reason)],
                      [L('Notice given on', 'تاريخ الإشعار'), selected.notice],
                      [L('Last working day', 'آخر يوم عمل'), selected.last ? `${selected.last}${!isDone(selected) ? ` · ${leftText(selected)}` : ''}` : ''],
                      [L('End-of-service pay', 'مستحقات نهاية الخدمة'), `${selected.eos.toFixed(3)} ${L('OMR', 'ر.ع')}`],
                      [L('Note', 'ملاحظة'), selected.notes],
                    ] as [string, string][]).map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-gray-500">{k}</dt><dd className="text-end font-medium text-gray-900">{v || <span className="font-normal text-gray-400">{L('Not added', 'غير مضاف')}</span>}</dd></div>
                    ))}
                  </dl>

                  <div>
                    <p className="mb-2 text-sm font-medium text-gray-900">{L('Exit checklist', 'قائمة الإخلاء')} <span className="text-gray-400">{selected.tasks.filter(t => t.completed).length}/{selected.tasks.length}</span></p>
                    <ul className="space-y-1.5">
                      {selected.tasks.map(t => (
                        <li key={t.id}>
                          <label className={`flex items-center gap-3 rounded-lg border px-3 py-2 text-sm ${t.completed ? 'border-emerald-200 bg-emerald-50/50 text-gray-500' : 'border-gray-200 text-gray-800'} ${isDone(selected) ? '' : 'cursor-pointer hover:border-gray-300'}`}>
                            <input type="checkbox" checked={t.completed} disabled={isDone(selected) || busyId === selected.id} onChange={() => toggleTask(selected, t.id)} className="h-4 w-4 accent-[#A11212]" />
                            <span className={t.completed ? 'line-through' : ''}>{taskName(t)}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {isDone(selected) ? (
                      <button type="button" onClick={() => certificate(selected)} className="cursor-pointer rounded-lg bg-[#A11212] px-4 py-2 text-sm font-medium text-white hover:bg-[#800e0e]">{L('Experience certificate', 'شهادة الخبرة')}</button>
                    ) : (
                      <>
                        <button type="button" disabled={!allTasksDone(selected) || !selectedPerson} onClick={() => completeCase(selected)} className="cursor-pointer rounded-lg bg-[#A11212] px-4 py-2 text-sm font-medium text-white hover:bg-[#800e0e] disabled:cursor-not-allowed disabled:opacity-40">{L('Complete offboarding', 'إتمام إنهاء الخدمة')}</button>
                        {!allTasksDone(selected) && <span className="text-xs text-gray-500">{L('Tick every step in the checklist first.', 'أكمل كل خطوات القائمة أولاً.')}</span>}
                      </>
                    )}
                  </div>
                  {isDone(selected) && <p className="text-xs text-gray-500">{L('Offboarding is complete: the login is blocked and the employee file shows terminated.', 'اكتمل إنهاء الخدمة: تم منع الدخول وملف الموظف يظهر منتهي الخدمة.')}</p>}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={submit} className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-xl bg-white p-5" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-gray-900">{form.id ? L('Edit case', 'تعديل الحالة') : L('New case', 'حالة جديدة')}</h3>
              <button type="button" aria-label={L('Close', 'إغلاق')} onClick={() => setForm(null)} className="cursor-pointer text-gray-400"><X size={18} /></button>
            </div>

            <label className="block text-sm text-gray-600">{L('Employee', 'الموظف')}
              {form.id ? (
                <p className="mt-1 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-800">{suggestion?.person.name}</p>
              ) : (
                <select value={form.employeeId} onChange={e => patchForm({ employeeId: e.target.value })} className={field}>
                  <option value="">{L('Choose employee', 'اختر الموظف')}</option>
                  {candidates.map(p => <option key={p.id} value={p.id}>{p.name}{p.dept ? ` (${p.dept})` : ''}</option>)}
                </select>
              )}
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm text-gray-600">{L('Reason', 'السبب')}
                <select value={form.reason} onChange={e => patchForm({ reason: e.target.value as Reason })} className={field}>
                  {REASONS.map(r => <option key={r} value={r}>{reasonName(r)}</option>)}
                </select>
              </label>
              <label className="block text-sm text-gray-600">{L('Notice given on (optional)', 'تاريخ الإشعار (اختياري)')}
                <input type="date" value={form.notice} onChange={e => patchForm({ notice: e.target.value })} className={field} />
              </label>
            </div>
            <label className="block text-sm text-gray-600">{L('Last working day', 'آخر يوم عمل')}
              <input type="date" value={form.last} onChange={e => patchForm({ last: e.target.value })} className={field} />
            </label>

            <label className="block text-sm text-gray-600">{L('End-of-service pay (OMR)', 'مستحقات نهاية الخدمة (ر.ع)')}
              <input type="number" min="0" step="0.001" value={form.eos} onChange={e => setForm({ ...form, eos: e.target.value, touchedEos: true })} className={field} />
            </label>
            {suggestion && (
              <div className="-mt-2 space-y-1 text-xs text-gray-500">
                {suggestion.est ? (
                  <p>
                    {L('Estimate', 'تقدير')}: <b>{suggestion.est.amount.toFixed(3)} {L('OMR', 'ر.ع')}</b> ({suggestion.est.years.toFixed(1)} {L('years of service, basic', 'سنة خدمة، الأساسي')} {suggestion.person.salary}).{' '}
                    {Number(form.eos) !== suggestion.est.amount && <button type="button" onClick={() => setForm({ ...form, eos: String(suggestion.est!.amount), touchedEos: false })} className="cursor-pointer font-medium text-[#A11212] underline">{L('Use estimate', 'استخدم التقدير')}</button>}
                  </p>
                ) : <p>{L('No estimate: the salary or joining date is missing in Employee Files.', 'لا يوجد تقدير: الراتب أو تاريخ الانضمام ناقص في ملفات الموظفين.')}</p>}
                <p>{L('Draft rule: 15 days of basic pay per year for 3 years, then 30 days per year. Please confirm it. Omani staff are usually covered by Social Insurance.', 'قاعدة مبدئية: 15 يوماً من الأساسي عن كل سنة لأول 3 سنوات ثم 30 يوماً. يرجى التأكد منها. الموظف العماني غالباً مشمول بالتأمينات الاجتماعية.')}</p>
              </div>
            )}

            <label className="block text-sm text-gray-600">{L('Note (optional)', 'ملاحظة (اختياري)')}
              <textarea rows={2} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} className={`${field} resize-none`} />
            </label>

            {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={() => setForm(null)} className={`${control} flex-1`}>{L('Cancel', 'إلغاء')}</button>
              <button type="submit" disabled={saving} className="flex-1 cursor-pointer rounded-lg bg-[#A11212] py-2 text-sm font-medium text-white disabled:opacity-50">{saving ? L('Saving...', 'جارٍ الحفظ...') : L('Save', 'حفظ')}</button>
            </div>
          </form>
        </div>
      )}

      {ask && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm space-y-4 rounded-xl bg-white p-5" dir={isAr ? 'rtl' : 'ltr'}>
            <h3 className="font-semibold text-gray-900">{ask.title}</h3>
            <p className="text-sm text-gray-600">{ask.body}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setAsk(null)} className={`${control} flex-1`}>{L('Cancel', 'إلغاء')}</button>
              <button type="button" disabled={asking} onClick={confirmAsk} className={`flex-1 cursor-pointer rounded-lg py-2 text-sm font-medium text-white disabled:opacity-50 ${ask.danger ? 'bg-red-700' : 'bg-[#A11212]'}`}>{asking ? L('Please wait...', 'يرجى الانتظار...') : ask.label}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
