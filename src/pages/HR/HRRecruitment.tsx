import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, MoreHorizontal, Search, X } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import {
  type RecruitCandidate as Candidate,
  syncRecruitsFromSupabase,
  insertRecruit,
  deleteRecruitFromDatabase,
  updateRecruitStatus,
} from '../../utils/recruitmentSync';
import { getAllDepartments, getJobPositionsByDepartment } from '../../config/departments';
import { deleteDocument, formatDay, openDocument, pathFromUrl, storageName, tooLarge, uploadDocument } from '../../utils/documentFiles';

/*
 * Recruitment and onboarding.
 * Pipeline: CV received -> Shortlisted -> Interview -> Offered (waiting for the manager) -> Placed (manager approved).
 * The manager's "new hire" list reads the same records: placement_status 'pending_placement' means waiting, 'placed' means done.
 * Everything comes from the database. Nothing is kept in the browser.
 */

type Tab = 'pipeline' | 'onboarding';
type Column = 'cv_received' | 'shortlisted' | 'interview' | 'offered' | 'on_hold' | 'rejected';
type TaskKey = 'contract_signed' | 'bank_details_submitted' | 'documents_uploaded' | 'it_assets_ready';
type OnbFilter = 'all' | 'waiting' | 'placed' | 'done';
interface Emp { id: string; full_name: string; email: string | null; civil_id: string | null; passport_no: string | null; status: string | null }
interface Form {
  id: string; name: string; email: string; phone: string; id_type: 'civil_id' | 'passport'; civil_id: string; passport_no: string;
  dob: string; nationality: string; gender: string; dept: string; role: string; customDept: string; customRole: string;
  employment_type: 'Experienced' | 'Trainee' | 'Worker'; stage: Candidate['stage'];
}
interface Ask { title: string; body: string; label: string; danger?: boolean; run: () => Promise<void> }

const COLUMNS: { key: Column; en: string; ar: string; dot: string }[] = [
  { key: 'cv_received', en: 'CV received', ar: 'سير ذاتية مستلمة', dot: 'bg-blue-500' },
  { key: 'shortlisted', en: 'Shortlisted', ar: 'القائمة المختصرة', dot: 'bg-indigo-500' },
  { key: 'interview', en: 'Interview', ar: 'المقابلة', dot: 'bg-amber-500' },
  { key: 'offered', en: 'Offered, with manager', ar: 'عرض، لدى المدير', dot: 'bg-emerald-600' },
  { key: 'on_hold', en: 'On hold', ar: 'معلّق', dot: 'bg-gray-400' },
  { key: 'rejected', en: 'Rejected', ar: 'مرفوض', dot: 'bg-red-500' },
];
const TASKS: { key: TaskKey; en: string; ar: string; auto?: 'contract' | 'docs' }[] = [
  { key: 'contract_signed', en: 'Signed contract', ar: 'العقد الموقع', auto: 'contract' },
  { key: 'bank_details_submitted', en: 'Bank details', ar: 'البيانات البنكية' },
  { key: 'documents_uploaded', en: 'ID & documents', ar: 'الهوية والمستندات', auto: 'docs' },
  { key: 'it_assets_ready', en: 'IT assets', ar: 'الأجهزة والحسابات' },
];
const NATIONALITIES = ['Omani', 'Indian', 'Pakistani', 'Bangladeshi', 'Egyptian', 'Jordanian', 'Sudanese', 'Filipino', 'Sri Lankan', 'Nepali', 'Yemeni', 'Syrian'];

const lower = (s?: string | null) => (s || '').trim().toLowerCase();
const isPlaced = (c: Candidate) => c.placement_status === 'placed';
const isWaiting = (c: Candidate) => !isPlaced(c) && (c.placement_status === 'pending_placement' || c.stage === 'offered');
const columnOf = (c: Candidate): Column | null => {
  if (isPlaced(c)) return null;
  if (isWaiting(c)) return 'offered';
  if (c.stage === 'interview_scheduled' || c.stage === 'interview_done') return 'interview';
  if (c.stage === 'shortlisted' || c.stage === 'on_hold' || c.stage === 'rejected') return c.stage;
  return 'cv_received';
};
const idNumber = (c: { id_type?: string; civil_id?: string; passport_no?: string }) => (c.id_type === 'passport' ? c.passport_no : c.civil_id) || '';
const cvPath = (c: Candidate) => (c.resume_url?.startsWith('hr_documents/') ? c.resume_url : pathFromUrl(c.resume_url));
const emptyForm = (): Form => ({
  id: '', name: '', email: '', phone: '', id_type: 'civil_id', civil_id: '', passport_no: '', dob: '', nationality: '', gender: '',
  dept: '', role: '', customDept: '', customRole: '', employment_type: 'Experienced', stage: 'offered',
});

export default function HRRecruitment() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = useCallback((en: string, ar: string) => (isAr ? ar : en), [isAr]);

  const [recruits, setRecruits] = useState<Candidate[]>([]);
  const [emps, setEmps] = useState<Emp[]>([]);
  const [contractIds, setContractIds] = useState<Set<string>>(new Set());
  const [docIds, setDocIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);

  const [tab, setTab] = useState<Tab>('pipeline');
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [onbFilter, setOnbFilter] = useState<OnbFilter>('all');
  const [menuId, setMenuId] = useState('');
  const [busyId, setBusyId] = useState('');
  const [detailId, setDetailId] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [formError, setFormError] = useState('');
  const [cvFile, setCvFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [asking, setAsking] = useState(false);
  const firstLoad = useRef(true);

  const say = (text: string, tone: 'ok' | 'error' = 'ok') => setMessage({ text, tone });

  const load = useCallback(async () => {
    const problems: string[] = [];
    let list: Candidate[] | null = null;
    try { list = await syncRecruitsFromSupabase(); } catch (e: any) { problems.push(`${L('Candidates', 'المرشحون')}: ${e?.message || e}`); }

    const [e, c, d] = await Promise.all([
      supabase.from('hr_employees').select('id, full_name, email, civil_id, passport_no, status'),
      supabase.from('hr_contracts').select('employee_id'),
      supabase.from('hr_documents').select('employee_id'),
    ]);
    if (list) setRecruits(list);
    if (e.error) problems.push(`${L('Employees', 'الموظفون')}: ${e.error.message}`); else setEmps((e.data || []) as Emp[]);
    if (c.error) problems.push(`${L('Contracts', 'العقود')}: ${c.error.message}`); else setContractIds(new Set((c.data || []).map((r: any) => r.employee_id)));
    if (d.error) problems.push(`${L('Documents', 'المستندات')}: ${d.error.message}`); else setDocIds(new Set((d.data || []).map((r: any) => r.employee_id)));
    setLoadError(problems.join(' | '));
    if (firstLoad.current) { firstLoad.current = false; setLoading(false); }
  }, [L]);

  useEffect(() => {
    load();
    let timer: ReturnType<typeof setTimeout>;
    const soon = () => { clearTimeout(timer); timer = setTimeout(load, 500); };
    const channel = supabase.channel('hr_recruitment_page')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_recruits' }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_contracts' }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_documents' }, soon)
      .subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(channel); };
  }, [load]);

  /* ── Onboarding progress (contract and documents are read from the real records) ── */
  const empOf = useCallback((c: Candidate) => {
    const emails = [lower(c.email), lower(c.personal_email)].filter(Boolean);
    const no = lower(idNumber(c));
    return emps.find(e => (e.email && emails.includes(lower(e.email))) || (no && (lower(e.civil_id) === no || lower(e.passport_no) === no)));
  }, [emps]);

  const progress = useCallback((c: Candidate) => {
    const emp = empOf(c);
    const saved = c.onboarding_tasks;
    return TASKS.map(t => {
      const auto = t.auto === 'contract' ? !!emp && contractIds.has(emp.id) : t.auto === 'docs' ? !!emp && docIds.has(emp.id) : false;
      const manual = !!saved?.[t.key];
      return { ...t, auto, done: auto || manual, manual };
    });
  }, [empOf, contractIds, docIds]);

  const deptName = (name: string) => {
    const d = getAllDepartments().find(x => x.name === name);
    return isAr && d?.nameAr ? d.nameAr : name;
  };
  const columnLabel = (k: Column) => { const c = COLUMNS.find(x => x.key === k)!; return isAr ? c.ar : c.en; };

  const shown = useMemo(() => {
    const q = lower(search);
    return recruits.filter(c =>
      (deptFilter === 'all' || c.dept === deptFilter) &&
      (!q || lower(c.name).includes(q) || lower(c.email).includes(q) || lower(c.role).includes(q) || lower(c.phone).includes(q)));
  }, [recruits, search, deptFilter]);

  const onboarding = useMemo(() => shown.filter(c => isPlaced(c) || isWaiting(c)), [shown]);
  const inOnb = useMemo(() => recruits.filter(c => isPlaced(c) || isWaiting(c)), [recruits]);
  const doneCount = (c: Candidate) => progress(c).filter(t => t.done).length;
  const onbShown = onboarding.filter(c =>
    onbFilter === 'waiting' ? isWaiting(c) : onbFilter === 'placed' ? isPlaced(c) : onbFilter === 'done' ? doneCount(c) === 4 : true);

  const depts = useMemo(() => Array.from(new Set(recruits.map(c => c.dept).filter(Boolean))).sort(), [recruits]);
  const inPipeline = recruits.filter(c => { const k = columnOf(c); return k === 'cv_received' || k === 'shortlisted' || k === 'interview'; }).length;
  const waiting = recruits.filter(isWaiting).length;
  const placed = recruits.filter(isPlaced).length;
  const unfinished = inOnb.filter(c => doneCount(c) < 4).length;
  const figures = [
    { label: L('In the pipeline', 'في مسار التوظيف'), value: inPipeline, note: L('CV, shortlist, interview', 'سيرة، قائمة، مقابلة'), alert: false },
    { label: L('Waiting for manager', 'بانتظار المدير'), value: waiting, note: L('Offers sent for placement', 'عروض أرسلت للتسكين'), alert: waiting > 0 },
    { label: L('Placed', 'تم تسكينهم'), value: placed, note: L('Approved by the manager', 'اعتمدهم المدير'), alert: false },
    { label: L('Onboarding not finished', 'التهيئة غير مكتملة'), value: unfinished, note: L('Less than 4 of 4 steps', 'أقل من 4 من 4 خطوات'), alert: unfinished > 0 },
  ];

  /* ── Actions ── */
  const run = async (id: string, work: () => Promise<void>) => {
    setBusyId(id);
    try { await work(); } catch (e: any) { say(e?.message || L('Something went wrong.', 'حدث خطأ.'), 'error'); }
    finally { setBusyId(''); }
  };

  const toggleTask = (c: Candidate, key: TaskKey) => run(c.id, async () => {
    const old = c.onboarding_tasks || { contract_signed: false, bank_details_submitted: false, documents_uploaded: false, it_assets_ready: false };
    const next = { ...old, [key]: !old[key] };
    setRecruits(prev => prev.map(r => (r.id === c.id ? { ...r, onboarding_tasks: next } : r)));
    try { await updateRecruitStatus(c.id, { onboarding_tasks: next }); }
    catch (e) { await load(); throw e; }
  });

  const moveTo = (c: Candidate, to: Column) => {
    setMenuId('');
    const updates: Partial<Candidate> = to === 'interview'
      ? { stage: 'interview_scheduled', placement_status: null }
      : to === 'offered' ? { stage: 'offered', placement_status: 'pending_placement' } : { stage: to, placement_status: null };
    const doIt = async () => {
      await updateRecruitStatus(c.id, updates);
      setRecruits(prev => prev.map(r => (r.id === c.id ? { ...r, ...updates } : r)));
      say(to === 'offered'
        ? L(`${c.name} was sent to the manager for placement.`, `تم إرسال ${c.name} إلى المدير للتسكين.`)
        : L(`${c.name} moved to "${columnLabel(to)}".`, `تم نقل ${c.name} إلى "${columnLabel(to)}".`));
    };
    if (to === 'offered') {
      setAsk({
        title: L('Send to the manager?', 'إرسال إلى المدير؟'),
        body: L(`${c.name} will appear in the manager's new hire list to be placed and given a login.`, `سيظهر ${c.name} في قائمة التعيينات الجديدة لدى المدير ليتم تسكينه وإنشاء حسابه.`),
        label: L('Send to manager', 'إرسال إلى المدير'),
        run: doIt,
      });
    } else run(c.id, doIt);
  };

  const askDelete = (c: Candidate) => {
    setMenuId('');
    setAsk({
      title: L('Delete this record?', 'حذف هذا السجل؟'),
      body: isPlaced(c)
        ? L(`${c.name} is already placed. This removes only the recruitment record (and the CV). The employee file is not deleted.`, `${c.name} تم تسكينه. سيحذف هذا سجل التوظيف (والسيرة الذاتية) فقط، ولن يحذف ملف الموظف.`)
        : L(`${c.name} will be removed from recruitment, with the CV file.`, `سيتم حذف ${c.name} من التوظيف مع ملف السيرة الذاتية.`),
      label: L('Delete', 'حذف'),
      danger: true,
      run: async () => {
        await deleteRecruitFromDatabase(c.id);
        const path = cvPath(c);
        if (path) await deleteDocument(path);
        setRecruits(prev => prev.filter(r => r.id !== c.id));
        if (detailId === c.id) setDetailId('');
        say(L('Record deleted.', 'تم حذف السجل.'));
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

  const openCv = async (c: Candidate) => {
    if (!c.resume_url) return;
    const path = cvPath(c);
    // Older CVs are in their own private folder
    const oldPath = path ? '' : pathFromUrl(c.resume_url, 'resumes');
    if (path || oldPath) { if (!(await (path ? openDocument(path) : openDocument(oldPath, 'resumes')))) say(L('Could not open the CV. You may not have permission.', 'تعذر فتح السيرة الذاتية. قد لا تملك الصلاحية.'), 'error'); }
    else window.open(c.resume_url, '_blank', 'noopener');
  };

  /* ── Form ── */
  const openNew = () => { setForm(emptyForm()); setStep(1); setFormError(''); setCvFile(null); };
  const openEdit = (c: Candidate) => {
    setMenuId('');
    const dept = getAllDepartments().some(d => d.name === c.dept) ? c.dept : (c.dept ? 'custom' : '');
    const jobs = dept && dept !== 'custom' ? getJobPositionsByDepartment(dept) : [];
    const role = jobs.includes(c.role) ? c.role : (c.role ? 'custom' : '');
    setForm({
      id: c.id, name: c.name, email: c.personal_email || c.email || '', phone: c.phone || '',
      id_type: c.id_type === 'passport' ? 'passport' : 'civil_id', civil_id: c.civil_id || '', passport_no: c.passport_no || '',
      dob: c.dob || '', nationality: c.nationality || '', gender: c.gender || '', dept, role,
      customDept: dept === 'custom' ? c.dept : '', customRole: role === 'custom' ? c.role : '',
      employment_type: c.employment_type || 'Experienced', stage: c.stage,
    });
    setStep(1); setFormError(''); setCvFile(null);
  };

  const check = (f: Form, which: 1 | 2): string => {
    if (which === 1) {
      if (!f.name.trim()) return L('Enter the full name.', 'أدخل الاسم الكامل.');
      if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) return L('Enter a valid email address.', 'أدخل بريداً إلكترونياً صحيحاً.');
      if (!f.phone.trim()) return L('Enter the phone number.', 'أدخل رقم الهاتف.');
      if (!f.nationality.trim()) return L('Enter the nationality.', 'أدخل الجنسية.');
      if (!f.gender) return L('Choose the gender.', 'اختر الجنس.');
      if (!(f.id_type === 'civil_id' ? f.civil_id : f.passport_no).trim()) return f.id_type === 'civil_id' ? L('Enter the Civil ID number.', 'أدخل رقم البطاقة المدنية.') : L('Enter the passport number.', 'أدخل رقم جواز السفر.');
      return '';
    }
    const dept = f.dept === 'custom' ? f.customDept.trim() : f.dept;
    const role = f.role === 'custom' ? f.customRole.trim() : f.role;
    if (!dept) return L('Choose the department.', 'اختر القسم.');
    if (!role) return L('Choose the job title.', 'اختر المسمى الوظيفي.');
    return '';
  };

  const duplicate = (f: Form): string => {
    const email = lower(f.email);
    const no = lower(f.id_type === 'civil_id' ? f.civil_id : f.passport_no);
    const other = recruits.find(r => r.id !== f.id && (lower(r.email) === email || lower(r.personal_email) === email || (no && (lower(r.civil_id) === no || lower(r.passport_no) === no))));
    if (other) return L(`${other.name} is already registered with the same email or ID number.`, `${other.name} مسجل بنفس البريد أو رقم الهوية.`);
    if (!f.id) {
      const emp = emps.find(e => e.status !== 'pending_placement' && ((email && lower(e.email) === email) || (no && (lower(e.civil_id) === no || lower(e.passport_no) === no))));
      if (emp) return L(`${emp.full_name} is already an employee with the same email or ID number.`, `${emp.full_name} موظف بالفعل بنفس البريد أو رقم الهوية.`);
    }
    return '';
  };

  const next = () => {
    if (!form) return;
    const problem = check(form, 1);
    if (problem) { setFormError(problem); return; }
    setFormError(''); setStep(2);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    if (step === 1) { next(); return; }
    const problem = check(form, 1) || check(form, 2) || duplicate(form);
    if (problem) { setFormError(problem); return; }
    if (cvFile) { const big = tooLarge(cvFile, isAr); if (big) { setFormError(big); return; } }

    setSaving(true); setFormError('');
    const dept = form.dept === 'custom' ? form.customDept.trim() : form.dept;
    const role = form.role === 'custom' ? form.customRole.trim() : form.role;
    const email = form.email.trim().toLowerCase();
    const id = form.id || crypto.randomUUID();
    const old = form.id ? recruits.find(r => r.id === form.id) : undefined;
    let cvWarning = '';
    let resume: { resume_name?: string; resume_url?: string } = {};
    let uploaded = '';
    try {
      if (cvFile) {
        const path = `hr_documents/cv_${id}_${storageName(cvFile)}`;
        try { await uploadDocument(path, cvFile); uploaded = path; resume = { resume_name: cvFile.name, resume_url: path }; }
        catch (err: any) { cvWarning = L('The CV file was not uploaded. Open the record and add it again.', 'لم يتم رفع السيرة الذاتية. افتح السجل وأضفها مرة أخرى.') + (err?.message ? ` (${err.message})` : ''); }
      }
      const personal = {
        personal_email: email, id_type: form.id_type,
        civil_id: form.id_type === 'civil_id' ? form.civil_id.trim() : '', passport_no: form.id_type === 'passport' ? form.passport_no.trim() : '',
        dob: form.dob || '', nationality: form.nationality.trim(), gender: form.gender,
      };
      if (old) {
        const tasks: NonNullable<Candidate['onboarding_tasks']> = { ...(old.onboarding_tasks || { contract_signed: false, bank_details_submitted: false, documents_uploaded: false, it_assets_ready: false }) };
        tasks.dossier = { ...(tasks.dossier || {}), ...personal, dob: personal.dob || null };
        const updates: Partial<Candidate> = {
          name: form.name.trim(), phone: form.phone.trim(), dept, role, employment_type: form.employment_type, onboarding_tasks: tasks, ...resume,
          ...(isPlaced(old) ? {} : { email }),
        };
        await updateRecruitStatus(id, updates);
        const oldPath = cvPath(old);
        if (uploaded && oldPath) await deleteDocument(oldPath);
        say(cvWarning || L('Changes saved.', 'تم حفظ التعديلات.'), cvWarning ? 'error' : 'ok');
      } else {
        const toManager = form.stage === 'offered';
        await insertRecruit({
          id, name: form.name.trim(), email, phone: form.phone.trim(), dept, role, stage: form.stage,
          employment_type: form.employment_type, placement_status: toManager ? 'pending_placement' : null, ...personal, ...resume,
          onboarding_tasks: { contract_signed: false, bank_details_submitted: false, documents_uploaded: false, it_assets_ready: false },
        });
        say(cvWarning || (toManager
          ? L(`${form.name.trim()} was registered and sent to the manager for placement.`, `تم تسجيل ${form.name.trim()} وإرساله إلى المدير للتسكين.`)
          : L(`${form.name.trim()} was added to the pipeline.`, `تمت إضافة ${form.name.trim()} إلى مسار التوظيف.`)), cvWarning ? 'error' : 'ok');
      }
      setForm(null);
      await load();
    } catch (err: any) {
      if (uploaded) await deleteDocument(uploaded);
      setFormError(err?.message || L('Could not save.', 'تعذر الحفظ.'));
    } finally { setSaving(false); }
  };

  /* ── Look ── */
  const card = 'rounded-xl border border-gray-200 bg-white';
  const control = 'cursor-pointer rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 outline-none';
  const field = 'mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]';
  const detail = recruits.find(r => r.id === detailId);

  const renderMenu = (c: Candidate) => {
    const col = columnOf(c);
    return (
      <div className="relative" onClick={e => e.stopPropagation()}>
        <button type="button" aria-label={L('More', 'المزيد')} onClick={() => setMenuId(menuId === c.id ? '' : c.id)} className="cursor-pointer rounded-lg border border-gray-200 p-1.5 text-gray-500 hover:bg-gray-50"><MoreHorizontal size={16} /></button>
        {menuId === c.id && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setMenuId('')} />
            <div className="absolute end-0 top-full z-20 mt-1 w-56 rounded-lg border border-gray-200 bg-white py-1 text-sm shadow-lg">
              <button type="button" onClick={() => { setMenuId(''); setDetailId(c.id); }} className="block w-full cursor-pointer px-3 py-2 text-start text-gray-700 hover:bg-gray-50">{L('View dossier', 'عرض الملف')}</button>
              <button type="button" onClick={() => openEdit(c)} className="block w-full cursor-pointer px-3 py-2 text-start text-gray-700 hover:bg-gray-50">{L('Edit details', 'تعديل البيانات')}</button>
              {col && COLUMNS.filter(x => x.key !== col).map(x => (
                <button key={x.key} type="button" onClick={() => moveTo(c, x.key)} className="block w-full cursor-pointer px-3 py-2 text-start text-gray-700 hover:bg-gray-50">
                  {x.key === 'offered' ? L('Send to manager', 'إرسال إلى المدير') : `${L('Move to', 'نقل إلى')} ${columnLabel(x.key)}`}
                </button>
              ))}
              <button type="button" onClick={() => askDelete(c)} className="block w-full cursor-pointer px-3 py-2 text-start text-red-700 hover:bg-red-50">{L('Delete record', 'حذف السجل')}</button>
            </div>
          </>
        )}
      </div>
    );
  };

  const renderChecklist = (c: Candidate) => (
    <div className="flex flex-wrap gap-1.5">
      {progress(c).map(t => (
        <button
          key={t.key} type="button" disabled={t.auto || busyId === c.id} onClick={() => toggleTask(c, t.key)}
          title={t.auto ? L('Found in the HR records', 'موجود في سجلات الموارد البشرية') : L('Click to tick or untick', 'اضغط للتأشير أو إلغائه')}
          className={`rounded-full border px-2.5 py-1 text-xs font-medium ${t.done ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-gray-200 bg-white text-gray-500'} ${t.auto ? 'cursor-default' : 'cursor-pointer hover:border-gray-300'}`}
        >
          {t.done ? '✓ ' : ''}{isAr ? t.ar : t.en}{t.auto ? ` · ${L('auto', 'تلقائي')}` : ''}
        </button>
      ))}
    </div>
  );

  const dossierRows = (c: Candidate): [string, string][] => [
    [L('Email', 'البريد'), c.personal_email || c.email],
    [L('Phone', 'الهاتف'), c.phone],
    [c.id_type === 'passport' ? L('Passport', 'جواز السفر') : L('Civil ID', 'البطاقة المدنية'), idNumber(c)],
    [L('Nationality', 'الجنسية'), c.nationality || ''],
    [L('Gender', 'الجنس'), c.gender ? (c.gender === 'Male' ? L('Male', 'ذكر') : c.gender === 'Female' ? L('Female', 'أنثى') : c.gender) : ''],
    [L('Date of birth', 'تاريخ الميلاد'), formatDay(c.dob, isAr)],
    [L('Department', 'القسم'), c.dept ? deptName(c.dept) : ''],
    [L('Job title', 'المسمى الوظيفي'), c.role],
    [L('Type', 'النوع'), c.employment_type || ''],
    [L('Registered', 'تاريخ التسجيل'), formatDay(c.created_at, isAr)],
  ];

  const tabs: [Tab, string, number][] = [
    ['pipeline', L('Pipeline', 'مسار التوظيف'), recruits.filter(c => columnOf(c)).length],
    ['onboarding', L('Onboarding', 'التهيئة'), inOnb.length],
  ];
  const onbTabs: [OnbFilter, string][] = [
    ['all', L('All', 'الكل')], ['waiting', L('Waiting for manager', 'بانتظار المدير')],
    ['placed', L('Placed', 'تم التسكين')], ['done', L('Fully onboarded', 'تهيئة مكتملة')],
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">{L('Recruitment & Onboarding', 'التوظيف والتهيئة')}</h1>
          <p className="text-sm text-gray-500">{L('Track candidates, send offers to the manager for placement, and follow onboarding.', 'تابع المرشحين، وأرسل العروض للمدير للتسكين، وتابع التهيئة.')}</p>
        </div>
        <button type="button" onClick={openNew} className="cursor-pointer rounded-lg bg-[#A11212] px-4 py-2 text-sm font-medium text-white hover:bg-[#800e0e]">{L('Register new hire', 'تسجيل موظف جديد')}</button>
      </div>

      {loadError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{L('Could not load', 'تعذر التحميل')}: {loadError}</p>}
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
                  <p className={`mt-1 text-2xl font-semibold ${f.alert ? 'text-[#A11212]' : 'text-gray-900'}`}>{f.value}</p>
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
                <input value={search} onChange={e => setSearch(e.target.value)} placeholder={L('Search name, email, phone or job', 'ابحث بالاسم أو البريد أو الهاتف أو الوظيفة')} className="w-64 rounded-lg border border-gray-200 bg-white py-2 ps-9 pe-3 text-sm outline-none focus:border-[#A11212]" />
              </label>
              {depts.length > 0 && (
                <select aria-label={L('Department', 'القسم')} value={deptFilter} onChange={e => setDeptFilter(e.target.value)} className={control}>
                  <option value="all">{L('All departments', 'كل الأقسام')}</option>
                  {depts.map(d => <option key={d} value={d}>{deptName(d)}</option>)}
                </select>
              )}
            </div>
          </div>

          {tab === 'pipeline' ? (
            <div className="flex gap-3 overflow-x-auto pb-2">
              {COLUMNS.map(col => {
                const items = shown.filter(c => columnOf(c) === col.key);
                return (
                  <section key={col.key} className="w-72 shrink-0 rounded-xl bg-gray-50 p-3">
                    <div className="mb-2 flex items-center justify-between px-1">
                      <span className="flex items-center gap-2 text-sm font-medium text-gray-800"><span className={`h-2 w-2 rounded-full ${col.dot}`} />{isAr ? col.ar : col.en}</span>
                      <span className="text-xs text-gray-500">{items.length}</span>
                    </div>
                    <div className="space-y-2">
                      {items.length === 0 && <p className="rounded-lg border border-dashed border-gray-200 py-6 text-center text-xs text-gray-400">{L('Nobody here', 'لا أحد هنا')}</p>}
                      {items.map(c => (
                        <div key={c.id} onClick={() => setDetailId(c.id)} className={`${card} cursor-pointer p-3 hover:border-gray-300`}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-gray-900">{c.name}</p>
                              <p className="truncate text-xs text-gray-500">{c.role}{c.dept ? ` · ${deptName(c.dept)}` : ''}</p>
                            </div>
                            <div className="flex items-center gap-1">
                              {busyId === c.id && <Loader2 size={14} className="animate-spin text-gray-400" />}
                              {renderMenu(c)}
                            </div>
                          </div>
                          <p className="mt-2 truncate text-xs text-gray-500">{c.personal_email || c.email}</p>
                          <p className="mt-0.5 flex items-center justify-between text-xs text-gray-400">
                            <span>{c.phone}</span>
                            <span>{formatDay(c.created_at, isAr)}</span>
                          </p>
                          {c.resume_url && <p className="mt-1 text-xs text-gray-500">{L('CV attached', 'السيرة الذاتية مرفقة')}</p>}
                        </div>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          ) : (
            <section className={card}>
              <div className="flex flex-wrap gap-1 border-b border-gray-100 px-4 pt-2">
                {onbTabs.map(([id, label]) => (
                  <button key={id} type="button" onClick={() => setOnbFilter(id)} className={`-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm font-medium ${onbFilter === id ? 'border-[#A11212] text-[#A11212]' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>{label}</button>
                ))}
              </div>
              {onbShown.length === 0 ? (
                <p className="py-12 text-center text-sm text-gray-400">{inOnb.length ? L('Nobody matches these filters.', 'لا يوجد أحد مطابق.') : L('Nobody here yet. People appear here when they are sent to the manager.', 'لا أحد هنا بعد. يظهر الأشخاص هنا عند إرسالهم للمدير.')}</p>
              ) : (
                <ul className="divide-y divide-gray-100">
                  {onbShown.map(c => {
                    const n = doneCount(c);
                    return (
                      <li key={c.id} className="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gray-100 text-sm font-semibold text-gray-600">{(c.name || '?').trim().charAt(0).toUpperCase()}</span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <button type="button" onClick={() => setDetailId(c.id)} className="cursor-pointer text-sm font-semibold text-gray-900 hover:underline">{c.name}</button>
                              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${isPlaced(c) ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{isPlaced(c) ? L('Placed', 'تم التسكين') : L('Waiting for manager', 'بانتظار المدير')}</span>
                            </div>
                            <p className="mt-0.5 text-sm text-gray-600">{c.role}{c.dept ? ` · ${deptName(c.dept)}` : ''}{c.employment_type ? ` · ${c.employment_type}` : ''}</p>
                            <p className="mt-0.5 text-xs text-gray-400">{c.personal_email || c.email}{c.phone ? ` · ${c.phone}` : ''}{idNumber(c) ? ` · ${idNumber(c)}` : ''} · {L('Registered', 'سُجّل')} {formatDay(c.created_at, isAr)}</p>
                            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                              <div className="flex items-center gap-2">
                                <div className="h-1.5 w-28 overflow-hidden rounded-full bg-gray-100"><div className={`h-full ${n === 4 ? 'bg-emerald-500' : 'bg-[#A11212]'}`} style={{ width: `${(n / 4) * 100}%` }} /></div>
                                <span className="text-xs font-medium text-gray-600">{n}/4</span>
                              </div>
                              {renderChecklist(c)}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {busyId === c.id && <Loader2 size={14} className="animate-spin text-gray-400" />}
                          <button type="button" onClick={() => setDetailId(c.id)} className={`${control} px-3 py-1.5 text-xs`}>{L('View dossier', 'عرض الملف')}</button>
                          {renderMenu(c)}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
        </>
      )}

      {detail && (
        <div className="fixed inset-0 z-[70] flex justify-end bg-black/40" onClick={() => setDetailId('')}>
          <aside onClick={e => e.stopPropagation()} className="flex h-full w-full max-w-md flex-col bg-white shadow-xl" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#A11212]/10 text-base font-semibold text-[#A11212]">{(detail.name || '?').trim().charAt(0).toUpperCase()}</span>
                <div className="min-w-0">
                  <h3 className="truncate text-lg font-semibold text-gray-900">{detail.name}</h3>
                  <p className="truncate text-sm text-gray-500">{detail.role}{detail.dept ? ` · ${deptName(detail.dept)}` : ''}</p>
                  <span className={`mt-1.5 inline-block rounded-full px-2 py-0.5 text-xs font-medium ${isPlaced(detail) ? 'bg-emerald-50 text-emerald-700' : isWaiting(detail) ? 'bg-amber-50 text-amber-800' : 'bg-gray-100 text-gray-700'}`}>
                    {isPlaced(detail) ? L('Placed', 'تم التسكين') : isWaiting(detail) ? L('Waiting for manager', 'بانتظار المدير') : columnLabel(columnOf(detail) || 'cv_received')}
                  </span>
                </div>
              </div>
              <button type="button" aria-label={L('Close', 'إغلاق')} onClick={() => setDetailId('')} className="cursor-pointer rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"><X size={18} /></button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
              <section>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">{L('Personal details', 'البيانات الشخصية')}</p>
                <dl className="divide-y divide-gray-100 rounded-xl border border-gray-200 px-4 text-sm">
                  {dossierRows(detail).map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-4 py-2.5"><dt className="shrink-0 text-gray-500">{k}</dt><dd className="min-w-0 break-words text-end font-medium text-gray-900">{v || <span className="font-normal text-gray-400">{L('Not added', 'غير مضاف')}</span>}</dd></div>
                  ))}
                </dl>
              </section>

              <section>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">{L('CV', 'السيرة الذاتية')}</p>
                <div className="rounded-xl border border-gray-200 p-4">
                  {detail.resume_url ? (
                    <button type="button" onClick={() => openCv(detail)} className={`${control} text-xs`}>{L('Open', 'فتح')} {detail.resume_name || L('CV', 'السيرة الذاتية')}</button>
                  ) : <p className="text-sm text-gray-400">{L('No CV attached. Use "Edit details" to add one.', 'لا توجد سيرة ذاتية. استخدم "تعديل البيانات" لإضافتها.')}</p>}
                </div>
              </section>

              {(isPlaced(detail) || isWaiting(detail)) && (
                <section>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">{L('Onboarding', 'التهيئة')}</p>
                  <div className="rounded-xl border border-gray-200 p-4">
                    <div className="mb-3 flex items-center gap-3">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100"><div className={`h-full ${doneCount(detail) === 4 ? 'bg-emerald-500' : 'bg-[#A11212]'}`} style={{ width: `${(doneCount(detail) / 4) * 100}%` }} /></div>
                      <span className="text-xs font-medium text-gray-600">{doneCount(detail)}/4</span>
                    </div>
                    {renderChecklist(detail)}
                    <p className="mt-3 text-xs text-gray-400">{L('Contract and documents tick by themselves when they exist in HR records for this person.', 'العقد والمستندات تُؤشَّر تلقائياً عند وجودها في سجلات الموارد البشرية لهذا الشخص.')}</p>
                  </div>
                </section>
              )}
            </div>

            <div className="flex flex-wrap gap-2 border-t border-gray-100 px-5 py-3">
              <button type="button" onClick={() => { const c = detail; setDetailId(''); openEdit(c); }} className={control}>{L('Edit details', 'تعديل البيانات')}</button>
              {!isPlaced(detail) && !isWaiting(detail) && <button type="button" onClick={() => moveTo(detail, 'offered')} className="cursor-pointer rounded-lg bg-[#A11212] px-3 py-2 text-sm font-medium text-white hover:bg-[#800e0e]">{L('Send to manager', 'إرسال إلى المدير')}</button>}
              <button type="button" onClick={() => askDelete(detail)} className="ms-auto cursor-pointer rounded-lg border border-red-200 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50">{L('Delete', 'حذف')}</button>
            </div>
          </aside>
        </div>
      )}

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={submit} className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-xl bg-white p-5" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-gray-900">{form.id ? L('Edit details', 'تعديل البيانات') : L('Register new hire', 'تسجيل موظف جديد')}</h3>
                <p className="text-xs text-gray-500">{step === 1 ? L('Step 1 of 2: Personal details and ID', 'الخطوة 1 من 2: البيانات الشخصية والهوية') : L('Step 2 of 2: Job and CV', 'الخطوة 2 من 2: الوظيفة والسيرة الذاتية')}</p>
              </div>
              <button type="button" aria-label={L('Close', 'إغلاق')} onClick={() => setForm(null)} className="cursor-pointer text-gray-400"><X size={18} /></button>
            </div>

            {step === 1 ? (
              <>
                <label className="block text-sm text-gray-600">{L('Full name', 'الاسم الكامل')}
                  <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className={field} />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-sm text-gray-600">{L('Personal email', 'البريد الشخصي')}
                    <input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} className={field} />
                  </label>
                  <label className="block text-sm text-gray-600">{L('Phone', 'الهاتف')}
                    <input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} className={field} />
                  </label>
                </div>
                <p className="-mt-2 text-xs text-gray-400">{L('The manager gives the company email when placing the person.', 'يحدد المدير بريد الشركة عند التسكين.')}</p>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-sm text-gray-600">{L('Nationality', 'الجنسية')}
                    <input list="nationality-list" value={form.nationality} onChange={e => setForm({ ...form, nationality: e.target.value })} className={field} />
                    <datalist id="nationality-list">{NATIONALITIES.map(n => <option key={n} value={n} />)}</datalist>
                  </label>
                  <label className="block text-sm text-gray-600">{L('Gender', 'الجنس')}
                    <select value={form.gender} onChange={e => setForm({ ...form, gender: e.target.value })} className={field}>
                      <option value="">{L('Choose', 'اختر')}</option>
                      <option value="Male">{L('Male', 'ذكر')}</option>
                      <option value="Female">{L('Female', 'أنثى')}</option>
                    </select>
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-sm text-gray-600">{L('ID type', 'نوع الهوية')}
                    <select value={form.id_type} onChange={e => setForm({ ...form, id_type: e.target.value as Form['id_type'] })} className={field}>
                      <option value="civil_id">{L('Civil ID', 'بطاقة مدنية')}</option>
                      <option value="passport">{L('Passport', 'جواز سفر')}</option>
                    </select>
                  </label>
                  <label className="block text-sm text-gray-600">{form.id_type === 'civil_id' ? L('Civil ID number', 'رقم البطاقة المدنية') : L('Passport number', 'رقم الجواز')}
                    <input value={form.id_type === 'civil_id' ? form.civil_id : form.passport_no} onChange={e => setForm(form.id_type === 'civil_id' ? { ...form, civil_id: e.target.value } : { ...form, passport_no: e.target.value })} className={field} />
                  </label>
                </div>
                <label className="block text-sm text-gray-600">{L('Date of birth (optional)', 'تاريخ الميلاد (اختياري)')}
                  <input type="date" value={form.dob} onChange={e => setForm({ ...form, dob: e.target.value })} className={field} />
                </label>
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-sm text-gray-600">{L('Department', 'القسم')}
                    <select value={form.dept} onChange={e => setForm({ ...form, dept: e.target.value, role: '', customRole: '' })} className={field}>
                      <option value="">{L('Choose department', 'اختر القسم')}</option>
                      {getAllDepartments().map(d => <option key={d.id} value={d.name}>{isAr && d.nameAr ? d.nameAr : d.name}</option>)}
                      <option value="custom">{L('Other...', 'أخرى...')}</option>
                    </select>
                  </label>
                  <label className="block text-sm text-gray-600">{L('Job title', 'المسمى الوظيفي')}
                    <select value={form.role} onChange={e => setForm({ ...form, role: e.target.value })} className={field}>
                      <option value="">{L('Choose job title', 'اختر المسمى')}</option>
                      {form.dept && form.dept !== 'custom' && getJobPositionsByDepartment(form.dept).map(p => <option key={p} value={p}>{p}</option>)}
                      <option value="custom">{L('Other...', 'أخرى...')}</option>
                    </select>
                  </label>
                </div>
                {(form.dept === 'custom' || form.role === 'custom') && (
                  <div className="grid grid-cols-2 gap-3">
                    {form.dept === 'custom' ? <label className="block text-sm text-gray-600">{L('Department name', 'اسم القسم')}<input value={form.customDept} onChange={e => setForm({ ...form, customDept: e.target.value })} className={field} /></label> : <span />}
                    {form.role === 'custom' ? <label className="block text-sm text-gray-600">{L('Job title', 'المسمى الوظيفي')}<input value={form.customRole} onChange={e => setForm({ ...form, customRole: e.target.value })} className={field} /></label> : <span />}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-sm text-gray-600">{L('Employment type', 'نوع التوظيف')}
                    <select value={form.employment_type} onChange={e => setForm({ ...form, employment_type: e.target.value as Form['employment_type'] })} className={field}>
                      <option value="Experienced">{L('Experienced', 'ذو خبرة')}</option>
                      <option value="Trainee">{L('Trainee', 'متدرب')}</option>
                      <option value="Worker">{L('Worker', 'عامل')}</option>
                    </select>
                  </label>
                  {!form.id && (
                    <label className="block text-sm text-gray-600">{L('Start at', 'البدء من')}
                      <select value={form.stage} onChange={e => setForm({ ...form, stage: e.target.value as Candidate['stage'] })} className={field}>
                        <option value="cv_received">{L('CV received', 'سيرة ذاتية مستلمة')}</option>
                        <option value="shortlisted">{L('Shortlisted', 'القائمة المختصرة')}</option>
                        <option value="interview_scheduled">{L('Interview', 'المقابلة')}</option>
                        <option value="offered">{L('Offered: send to manager', 'عرض: إرسال إلى المدير')}</option>
                      </select>
                    </label>
                  )}
                </div>
                <label className="block text-sm text-gray-600">{L('CV (optional)', 'السيرة الذاتية (اختياري)')}
                  <input type="file" accept=".pdf,.doc,.docx,image/*" onChange={e => setCvFile(e.target.files?.[0] || null)} className={`${field} cursor-pointer text-xs`} />
                </label>
                {form.id && recruits.find(r => r.id === form.id)?.resume_url && !cvFile && <p className="-mt-2 text-xs text-gray-400">{L('A CV is already attached. Choose a file only to replace it.', 'هناك سيرة ذاتية مرفقة. اختر ملفاً فقط لاستبدالها.')}</p>}
              </>
            )}

            {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
            <div className="flex gap-2">
              {step === 1
                ? <button type="button" onClick={() => setForm(null)} className={`${control} flex-1`}>{L('Cancel', 'إلغاء')}</button>
                : <button type="button" onClick={() => { setStep(1); setFormError(''); }} className={`${control} flex-1`}>{L('Back', 'رجوع')}</button>}
              <button type="submit" disabled={saving} className="flex-1 cursor-pointer rounded-lg bg-[#A11212] py-2 text-sm font-medium text-white disabled:opacity-50">
                {step === 1 ? L('Next', 'التالي') : saving ? L('Saving...', 'جارٍ الحفظ...') : form.id ? L('Save changes', 'حفظ التعديلات') : form.stage === 'offered' ? L('Save and send to manager', 'حفظ وإرسال إلى المدير') : L('Save', 'حفظ')}
              </button>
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
