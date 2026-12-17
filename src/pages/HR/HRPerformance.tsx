import { hrConfirm } from '../../components/common/confirm';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, MoreHorizontal, Search, Star, X } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';

/*
 * Staff appraisals. One overall score from 1 to 5 (half steps), chosen by the reviewer.
 * 1 Poor, 2 Below expectations, 3 Meets expectations, 4 Exceeds expectations, 5 Outstanding.
 */

interface Staff { id: string; name: string; role: string; dept: string }

interface Review {
  id: string;
  employeeId: string;
  name: string;
  role: string;
  dept: string;
  rating: number;
  cycle: string;
  goalsMet: string;
  strengths: string;
  improvements: string;
  reviewer: string;
  date: string;
}

type Form = { id: string; employeeId: string; rating: string; cycle: string; date: string; goalsMet: string; strengths: string; improvements: string };

const CYCLES = ['Q1', 'Q2', 'Q3', 'Q4', 'Annual'];
const SCORES = [5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1];

const today = () => new Date().toISOString().slice(0, 10);
const cycleOfToday = () => `Q${Math.floor(new Date().getMonth() / 3) + 1}`;
const yearOf = (r: Review) => r.date.slice(0, 4);

export default function HRPerformance() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { user } = useAuth();
  const reviewerName = (user?.user_metadata?.full_name as string) || user?.email || '';

  const scoreLabel = (n: number) =>
    n >= 4.5 ? L('Outstanding', 'متميز')
      : n >= 3.5 ? L('Exceeds expectations', 'يفوق التوقعات')
      : n >= 2.5 ? L('Meets expectations', 'يلبي التوقعات')
      : n >= 1.5 ? L('Below expectations', 'أقل من المتوقع')
      : L('Poor', 'ضعيف');
  const scoreTone = (n: number) => (n >= 3.5 ? 'text-emerald-700' : n >= 2.5 ? 'text-amber-700' : 'text-red-700');

  const [staff, setStaff] = useState<Staff[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [search, setSearch] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [cycleFilter, setCycleFilter] = useState('all');
  const [deptFilter, setDeptFilter] = useState('all');
  const [form, setForm] = useState<Form | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const firstLoad = useRef(true);

  const load = useCallback(async () => {
    const [hr, profiles, perf] = await Promise.all([
      supabase.from('hr_employees').select('id, full_name, email, role, dept, status'),
      supabase.from('profiles').select('id, full_name, email'),
      supabase.from('hr_performance').select('*').order('review_date', { ascending: false }),
    ]);
    const problems: string[] = [];
    if (hr.error) problems.push(`${L('Staff files', 'ملفات الموظفين')}: ${hr.error.message}`);
    if (perf.error) problems.push(`${L('Reviews', 'التقييمات')}: ${perf.error.message}`);
    // Names only; a failed profile read is not worth stopping the page for
    setLoadError(problems.join(' | '));

    const people = new Map<string, Staff>();
    const active: Staff[] = [];
    (hr.data || []).forEach((e: any) => {
      const s = { id: e.id, name: e.full_name || e.email || L('No name', 'بدون اسم'), role: e.role || '', dept: e.dept || '' };
      people.set(e.id, s);
      const gone = ['inactive', 'terminated'].includes(String(e.status || '').toLowerCase());
      if (!gone && !String(e.role || '').includes('Managing Partner')) active.push(s);
    });
    (profiles.data || []).forEach((p: any) => {
      if (!people.has(p.id)) people.set(p.id, { id: p.id, name: p.full_name || p.email || L('No name', 'بدون اسم'), role: '', dept: '' });
    });
    active.sort((a, b) => a.name.localeCompare(b.name));
    setStaff(active);

    if (!perf.error) {
      setReviews((perf.data || []).map((r: any) => {
        const p = people.get(r.employee_id);
        return {
          id: r.id,
          employeeId: r.employee_id,
          name: p?.name || L('Unknown staff', 'موظف غير معروف'),
          role: p?.role || '',
          dept: p?.dept || '',
          rating: Number(r.rating) || 0,
          cycle: r.cycle || '',
          goalsMet: r.goals_met || '',
          strengths: r.strengths || '',
          improvements: r.improvements || '',
          reviewer: r.reviewer || '',
          date: String(r.review_date || r.created_at || '').slice(0, 10),
        };
      }));
    }
    firstLoad.current = false;
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load();
    let timer: ReturnType<typeof setTimeout>;
    const channel = supabase
      .channel('hr_performance_live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_performance' }, () => {
        clearTimeout(timer);
        timer = setTimeout(load, 500);
      })
      .subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(channel); };
  }, [load]);

  const years = useMemo(() => {
    const set = new Set<string>([String(new Date().getFullYear())]);
    reviews.forEach(r => r.date && set.add(yearOf(r)));
    return [...set].sort().reverse();
  }, [reviews]);
  const depts = useMemo(() => [...new Set(staff.map(s => s.dept).filter(Boolean))].sort(), [staff]);

  const q = search.trim().toLowerCase();
  const shown = reviews.filter(r =>
    (year === 'all' || yearOf(r) === year) &&
    (cycleFilter === 'all' || r.cycle === cycleFilter) &&
    (deptFilter === 'all' || r.dept === deptFilter) &&
    (!q || `${r.name} ${r.role} ${r.dept}`.toLowerCase().includes(q)),
  );
  const selected = shown.find(r => r.id === selectedId) || shown[0];

  const inYear = reviews.filter(r => year === 'all' || yearOf(r) === year);
  const reviewedIds = new Set(inYear.map(r => r.employeeId));
  const toReview = staff.filter(s => !reviewedIds.has(s.id));
  const average = inYear.length ? inYear.reduce((t, r) => t + r.rating, 0) / inYear.length : 0;
  const weak = inYear.filter(r => r.rating < 2.5).length;
  const figures = [
    { label: L('Reviews', 'التقييمات'), value: String(inYear.length), note: year === 'all' ? L('all time', 'كل الأوقات') : year },
    { label: L('Average score', 'متوسط التقييم'), value: inYear.length ? average.toFixed(1) : '-', note: inYear.length ? scoreLabel(average) : L('no reviews yet', 'لا تقييمات بعد') },
    { label: L('Not reviewed yet', 'لم يقيَّم بعد'), value: String(toReview.length), note: L('active staff', 'موظف نشط'), alert: toReview.length > 0 },
    { label: L('Below expectations', 'أقل من المتوقع'), value: String(weak), note: L('score under 2.5', 'أقل من 2.5'), alert: weak > 0 },
  ];

  const openNew = (employeeId = '') => {
    setSaveError('');
    setForm({ id: '', employeeId, rating: '', cycle: cycleOfToday(), date: today(), goalsMet: '', strengths: '', improvements: '' });
  };
  const openEdit = (r: Review) => {
    setSaveError('');
    setMenuOpen(false);
    setForm({ id: r.id, employeeId: r.employeeId, rating: String(r.rating), cycle: r.cycle || 'Annual', date: r.date || today(), goalsMet: r.goalsMet, strengths: r.strengths, improvements: r.improvements });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    if (!form.employeeId) { setSaveError(L('Choose the employee.', 'اختر الموظف.')); return; }
    if (!form.rating) { setSaveError(L('Choose a score.', 'اختر التقييم.')); return; }
    setSaving(true);
    setSaveError('');
    const values = {
      employee_id: form.employeeId,
      rating: Number(form.rating),
      cycle: form.cycle,
      goals_met: form.goalsMet.trim(),
      strengths: form.strengths.trim(),
      improvements: form.improvements.trim(),
      review_date: form.date || today(),
    };
    const result = form.id
      ? await supabase.from('hr_performance').update({ ...values, updated_at: new Date().toISOString() }).eq('id', form.id).select('id')
      : await supabase.from('hr_performance').insert([{ ...values, reviewer: reviewerName || null }]).select('id');
    setSaving(false);
    if (result.error || !result.data?.length) {
      setSaveError(`${L('Not saved', 'لم يتم الحفظ')}: ${result.error?.message || L('You may not have permission.', 'قد لا تملك الصلاحية.')}`);
      return;
    }
    if (result.data[0]?.id) setSelectedId(result.data[0].id);
    setForm(null);
    await load();
  };

  const remove = async (r: Review) => {
    setMenuOpen(false);
    if (!(await hrConfirm({ message: L(`Delete the ${r.cycle} review of ${r.name}?`, `حذف تقييم ${r.name} (${r.cycle})؟`), confirmText: L('Delete', 'حذف'), tone: 'danger' }))) return;
    const result = await supabase.from('hr_performance').delete().eq('id', r.id).select('id');
    if (result.error || !result.data?.length) {
      setSaveError(`${L('Not deleted', 'لم يتم الحذف')}: ${result.error?.message || L('You may not have permission.', 'قد لا تملك الصلاحية.')}`);
      return;
    }
    setSelectedId('');
    await load();
  };

  const stars = (n: number, size = 15) => (
    <span className="flex gap-0.5" aria-label={`${n} / 5`}>
      {[1, 2, 3, 4, 5].map(i => (
        <Star key={i} size={size} className={n >= i ? 'fill-amber-400 text-amber-400' : n >= i - 0.5 ? 'fill-amber-400/40 text-amber-400' : 'text-gray-300'} />
      ))}
    </span>
  );

  const card = 'rounded-xl border border-gray-200 bg-white';
  const control = 'cursor-pointer rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 outline-none';
  const field = 'mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]';

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">{L('Performance', 'تقييم الأداء')}</h1>
          <p className="text-sm text-gray-500">{L('Staff appraisals. One overall score from 1 to 5.', 'تقييمات الموظفين. درجة إجمالية واحدة من 1 إلى 5.')}</p>
        </div>
        <button type="button" onClick={() => openNew()} className="cursor-pointer rounded-lg bg-[#A11212] px-4 py-2 text-sm font-medium text-white hover:bg-[#800e0e]">
          {L('New review', 'تقييم جديد')}
        </button>
      </div>

      {(loadError || (saveError && !form)) && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {saveError || `${L('Could not load', 'تعذر التحميل')}: ${loadError}`}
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
                  <p className={`mt-1 text-2xl font-semibold ${f.alert ? 'text-[#A11212]' : 'text-gray-900'}`}>{f.value}</p>
                  <p className="text-xs text-gray-500">{f.note}</p>
                </div>
              ))}
            </div>
          </section>

          {toReview.length > 0 && (
            <section className={`${card} p-4`}>
              <p className="text-sm font-medium text-gray-900">
                {L(`Still to review${year === 'all' ? '' : ' in ' + year}`, `بانتظار التقييم${year === 'all' ? '' : ' في ' + year}`)} <span className="text-gray-400">({toReview.length})</span>
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {toReview.map(s => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => openNew(s.id)}
                    title={L('Start a review', 'ابدأ تقييماً')}
                    className="cursor-pointer rounded-full border border-gray-200 bg-gray-50 px-3 py-1 text-xs font-medium text-gray-700 hover:border-[#A11212] hover:text-[#A11212]"
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            </section>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <Search size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder={L('Search name, position, department', 'ابحث بالاسم أو المسمى أو القسم')} className="w-64 rounded-lg border border-gray-200 bg-white py-2 ps-8 pe-3 text-sm outline-none focus:border-[#A11212]" />
            </label>
            <select aria-label={L('Year', 'السنة')} value={year} onChange={e => setYear(e.target.value)} className={control}>
              <option value="all">{L('All years', 'كل السنوات')}</option>
              {years.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
            <select aria-label={L('Cycle', 'الدورة')} value={cycleFilter} onChange={e => setCycleFilter(e.target.value)} className={control}>
              <option value="all">{L('All cycles', 'كل الدورات')}</option>
              {CYCLES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <select aria-label={L('Department', 'القسم')} value={deptFilter} onChange={e => setDeptFilter(e.target.value)} className={control}>
              <option value="all">{L('All departments', 'كل الأقسام')}</option>
              {depts.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <section className={`${card} max-h-[560px] space-y-2 overflow-y-auto p-3`}>
              {shown.map(r => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => { setSelectedId(r.id); setMenuOpen(false); }}
                  className={`block w-full cursor-pointer rounded-lg border p-3 text-start ${selected?.id === r.id ? 'border-[#A11212]/40 bg-red-50/50' : 'border-gray-100 hover:border-gray-200'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-gray-900">{r.name}</p>
                      <p className="truncate text-xs text-gray-500">{[r.role, r.dept].filter(Boolean).join(' · ')}</p>
                    </div>
                    <span className="shrink-0 rounded bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">{r.cycle} {yearOf(r)}</span>
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    {stars(r.rating, 13)}
                    <span className={`text-xs font-medium ${scoreTone(r.rating)}`}>{r.rating.toFixed(1)}</span>
                  </div>
                </button>
              ))}
              {!shown.length && (
                <p className="py-10 text-center text-sm text-gray-400">{reviews.length ? L('No reviews match these filters.', 'لا توجد تقييمات مطابقة.') : L('No reviews yet. Use "New review".', 'لا توجد تقييمات بعد. استخدم "تقييم جديد".')}</p>
              )}
            </section>

            <section className={`${card} p-5 lg:col-span-2`}>
              {selected ? (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-gray-100 pb-4">
                    <div>
                      <p className="text-xs font-medium text-[#A11212]">{selected.cycle} {yearOf(selected)} {L('appraisal', 'تقييم')}</p>
                      <h2 className="mt-1 text-lg font-semibold text-gray-900">{selected.name}</h2>
                      <p className="text-sm text-gray-500">{[selected.role, selected.dept].filter(Boolean).join(' · ')}</p>
                    </div>
                    <div className="relative flex items-start gap-3">
                      <div className="text-end">
                        <p className="text-2xl font-semibold text-gray-900">{selected.rating.toFixed(1)} <span className="text-sm font-medium text-gray-400">/ 5</span></p>
                        <div className="mt-1 flex justify-end">{stars(selected.rating)}</div>
                        <p className={`mt-1 text-xs font-medium ${scoreTone(selected.rating)}`}>{scoreLabel(selected.rating)}</p>
                      </div>
                      <button type="button" aria-label={L('More', 'المزيد')} onClick={() => setMenuOpen(o => !o)} className="cursor-pointer rounded-lg border border-gray-200 p-1.5 text-gray-500 hover:bg-gray-50">
                        <MoreHorizontal size={16} />
                      </button>
                      {menuOpen && (
                        <>
                          <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                          <div className="absolute end-0 top-full z-20 mt-1 w-40 rounded-lg border border-gray-200 bg-white py-1 text-sm shadow-lg">
                            <button type="button" onClick={() => openEdit(selected)} className="block w-full cursor-pointer px-3 py-2 text-start text-gray-700 hover:bg-gray-50">{L('Edit review', 'تعديل التقييم')}</button>
                            <button type="button" onClick={() => remove(selected)} className="block w-full cursor-pointer px-3 py-2 text-start text-red-700 hover:bg-red-50">{L('Delete review', 'حذف التقييم')}</button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {([
                    [L('Goals met and key work', 'الأهداف المحققة والإنجازات'), selected.goalsMet, 'text-gray-500'],
                    [L('Strengths', 'نقاط القوة'), selected.strengths, 'text-emerald-700'],
                    [L('Areas to improve', 'فرص التحسين'), selected.improvements, 'text-amber-700'],
                  ] as const).map(([title, text, tone]) => (
                    <div key={title}>
                      <p className={`text-xs font-medium uppercase tracking-wide ${tone}`}>{title}</p>
                      <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-gray-700">{text || '-'}</p>
                    </div>
                  ))}

                  <div className="flex flex-wrap justify-between gap-2 border-t border-gray-100 pt-3 text-xs text-gray-500">
                    <span>{L('Reviewed by', 'المقيّم')}: {selected.reviewer || '-'}</span>
                    <span>{L('Date', 'التاريخ')}: {selected.date || '-'}</span>
                  </div>

                  {reviews.filter(r => r.employeeId === selected.employeeId).length > 1 && (
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{L('Earlier reviews of this person', 'تقييمات سابقة لهذا الموظف')}</p>
                      <ul className="mt-1 divide-y divide-gray-100 rounded-lg border border-gray-100 text-sm">
                        {reviews.filter(r => r.employeeId === selected.employeeId).map(r => (
                          <li key={r.id}>
                            <button type="button" onClick={() => setSelectedId(r.id)} className={`flex w-full cursor-pointer items-center justify-between px-3 py-1.5 text-start hover:bg-gray-50 ${r.id === selected.id ? 'bg-gray-50' : ''}`}>
                              <span className="text-gray-600">{r.cycle} {yearOf(r)}</span>
                              <span className={`font-medium ${scoreTone(r.rating)}`}>{r.rating.toFixed(1)}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <p className="py-16 text-center text-sm text-gray-400">{L('Select a review to see its details.', 'اختر تقييماً لعرض تفاصيله.')}</p>
              )}
            </section>
          </div>
        </>
      )}

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={submit} className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-xl bg-white p-5" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-gray-900">{form.id ? L('Edit review', 'تعديل التقييم') : L('New review', 'تقييم جديد')}</h3>
              <button type="button" aria-label={L('Close', 'إغلاق')} onClick={() => setForm(null)} className="cursor-pointer text-gray-400"><X size={18} /></button>
            </div>

            <label className="block text-sm text-gray-600">
              {L('Employee', 'الموظف')}
              <select value={form.employeeId} onChange={e => setForm({ ...form, employeeId: e.target.value })} className={field}>
                <option value="">{L('Choose employee', 'اختر الموظف')}</option>
                {staff.map(s => <option key={s.id} value={s.id}>{s.name}{s.dept ? ` (${s.dept})` : ''}</option>)}
              </select>
            </label>

            <div className="grid grid-cols-3 gap-3">
              <label className="col-span-3 block text-sm text-gray-600 sm:col-span-1">
                {L('Cycle', 'الدورة')}
                <select value={form.cycle} onChange={e => setForm({ ...form, cycle: e.target.value })} className={field}>
                  {CYCLES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label className="col-span-3 block text-sm text-gray-600 sm:col-span-2">
                {L('Review date', 'تاريخ التقييم')}
                <input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className={field} />
              </label>
            </div>

            <label className="block text-sm text-gray-600">
              {L('Overall score', 'الدرجة الإجمالية')}
              <select value={form.rating} onChange={e => setForm({ ...form, rating: e.target.value })} className={field}>
                <option value="">{L('Choose a score', 'اختر الدرجة')}</option>
                {SCORES.map(n => <option key={n} value={n}>{n.toFixed(1)} - {scoreLabel(n)}</option>)}
              </select>
            </label>

            <label className="block text-sm text-gray-600">
              {L('Goals met and key work', 'الأهداف المحققة والإنجازات')}
              <textarea required rows={3} value={form.goalsMet} onChange={e => setForm({ ...form, goalsMet: e.target.value })} className={`${field} resize-none`} />
            </label>
            <label className="block text-sm text-gray-600">
              {L('Strengths', 'نقاط القوة')}
              <textarea required rows={2} value={form.strengths} onChange={e => setForm({ ...form, strengths: e.target.value })} className={`${field} resize-none`} />
            </label>
            <label className="block text-sm text-gray-600">
              {L('Areas to improve (optional)', 'فرص التحسين (اختياري)')}
              <textarea rows={2} value={form.improvements} onChange={e => setForm({ ...form, improvements: e.target.value })} className={`${field} resize-none`} />
            </label>

            {!form.id && reviewerName && <p className="text-xs text-gray-400">{L('Reviewer', 'المقيّم')}: {reviewerName}</p>}
            {saveError && <p role="alert" className="text-sm text-red-700">{saveError}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={() => setForm(null)} className={`${control} flex-1`}>{L('Cancel', 'إلغاء')}</button>
              <button type="submit" disabled={saving} className="flex-1 cursor-pointer rounded-lg bg-[#A11212] py-2 text-sm font-medium text-white disabled:opacity-50">
                {saving ? L('Saving...', 'جاري الحفظ...') : L('Save review', 'حفظ التقييم')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
