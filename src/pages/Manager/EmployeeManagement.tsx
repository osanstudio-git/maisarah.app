import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CalendarOff, Search, UserPlus, Users, Wallet } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import { getAllDepartments, getDepartmentById } from '../../config/departments';
import { loadEmployees, roleName, type NewHire, type Person } from './employees/data';
import { LoginDetails, WindowGuard, plainButton, primaryButton, type Login } from './employees/ui';
import ProfileModal from './employees/ProfileModal';
import AddEmployeeModal from './employees/AddEmployeeModal';
import NewHireModal from './employees/NewHireModal';

const card = 'rounded-xl border border-gray-200 bg-white';
const control = 'cursor-pointer rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 outline-none';

type Tab = 'active' | 'hires' | 'deactivated';
type Only = 'all' | 'leave' | 'salary';

export default function EmployeeManagement() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { user } = useAuth();

  const [people, setPeople] = useState<Person[]>([]);
  const [newHires, setNewHires] = useState<NewHire[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState<Tab>('active');
  const [only, setOnly] = useState<Only>('all');
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [hire, setHire] = useState<NewHire | null>(null);
  const [login, setLogin] = useState<Login | null>(null);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try {
      console.log('[emp-debug] list reload started');
      const data = await loadEmployees();
      console.log('[emp-debug] list reload done, people =', data.people.length);
      setPeople(data.people);
      setNewHires(data.newHires);
      setLoadError('');
    } catch (err: any) {
      // Keep what is already on screen when a reload fails
      setLoadError(err?.message || String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 600);
    };
    const channel = supabase.channel('manager-employees-live');
    ['profiles', 'hr_employees', 'hr_recruits', 'hr_leave_requests']
      .forEach(table => channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh));
    channel.subscribe();
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [load]);

  const changed = (text: string) => {
    console.log('[emp-debug] changed() called, closing window:', text);
    setOpenId(null);
    setAdding(false);
    setHire(null);
    setMessage(text);
    void load();
  };

  const active = people.filter(p => p.active);
  const deactivated = people.filter(p => !p.active);
  const onLeave = active.filter(p => p.onLeave);
  const noSalary = active.filter(p => p.salary <= 0);

  const query = search.trim().toLowerCase();
  const base = tab === 'deactivated' ? deactivated : only === 'leave' ? onLeave : only === 'salary' ? noSalary : active;
  const shown = base.filter(p =>
    (!query || [p.name, p.email, p.jobTitle].some(v => v.toLowerCase().includes(query))) &&
    (department === 'all' || p.departmentId === department || p.extraDepartments.includes(department)),
  );
  const open = people.find(p => p.id === openId);
  // TEMPORARY debug logging (remove after the Edit-window issue is solved)
  useEffect(() => { console.log('[emp-debug] openId =', openId, '| person found =', !!open, '| people =', people.length); }, [openId, open, people.length]);
  useEffect(() => { console.log('[emp-debug] page mounted'); return () => console.log('[emp-debug] page UNMOUNTED'); }, []);

  const tiles: { key: Only; label: string; value: number; icon: typeof Users }[] = [
    { key: 'all', label: L('Total staff', 'إجمالي الموظفين'), value: active.length, icon: Users },
    { key: 'leave', label: L('On leave today', 'في إجازة اليوم'), value: onLeave.length, icon: CalendarOff },
    { key: 'salary', label: L('Missing salary', 'راتب غير مضاف'), value: noSalary.length, icon: Wallet },
  ];
  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'active', label: L('Employees', 'الموظفون'), count: active.length },
    { key: 'hires', label: L('New hires', 'التعيينات الجديدة'), count: newHires.length },
    { key: 'deactivated', label: L('Deactivated', 'الموقوفون'), count: deactivated.length },
  ];
  const missing = <span className="text-gray-400">{L('Not added', 'غير مضاف')}</span>;

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="mx-auto max-w-7xl space-y-5 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">{L('Employees', 'الموظفون')}</h1>
          <p className="text-sm text-gray-500">{L('Staff accounts, details and salaries', 'حسابات الموظفين وبياناتهم ورواتبهم')}</p>
        </div>
        <button type="button" className={`${primaryButton} flex items-center gap-2`} onClick={() => setAdding(true)}>
          <UserPlus size={16} /> {L('Add employee', 'إضافة موظف')}
        </button>
      </div>

      {loadError && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          <AlertTriangle size={16} />
          <span className="flex-1">{L('Could not load', 'تعذر التحميل')}: {loadError}</span>
          <button type="button" className={plainButton} onClick={() => void load()}>{L('Try again', 'إعادة المحاولة')}</button>
        </div>
      )}
      {message && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-lg bg-gray-100 p-3 text-sm text-gray-800">
          {message}
          <button type="button" className="cursor-pointer text-xs font-medium text-gray-500" onClick={() => setMessage('')}>{L('Dismiss', 'إخفاء')}</button>
        </div>
      )}

      <div className={`${card} grid gap-3 p-4 sm:grid-cols-3`}>
        {tiles.map(t => (
          <button
            key={t.key}
            type="button"
            onClick={() => { setTab('active'); setOnly(t.key); }}
            className={`cursor-pointer rounded-lg bg-gray-50 p-3 text-start ${tab === 'active' && only === t.key && t.key !== 'all' ? 'ring-2 ring-[#A11212]' : ''}`}
          >
            <span className="flex items-center gap-2 text-xs font-medium text-gray-500">
              <span className="rounded-md bg-white p-1.5 text-[#A11212]"><t.icon size={14} /></span>
              {t.label}
            </span>
            <span className="mt-2 block text-2xl font-semibold text-gray-900">{loading ? '…' : t.value}</span>
          </button>
        ))}
      </div>

      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 p-4">
          <div className="flex flex-wrap gap-1 rounded-lg bg-gray-100 p-1">
            {tabs.map(t => (
              <button
                key={t.key}
                type="button"
                onClick={() => { setTab(t.key); setOnly('all'); }}
                className={`cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium ${tab === t.key ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}
              >
                {t.label} ({t.count})
              </button>
            ))}
          </div>
          {tab !== 'hires' && (
            <div className="flex flex-wrap gap-2">
              <label className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2">
                <Search size={15} className="text-gray-400" />
                <input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder={L('Search name, email or title', 'ابحث بالاسم أو البريد')}
                  className="w-52 text-sm outline-none"
                />
              </label>
              <select className={control} value={department} onChange={e => setDepartment(e.target.value)}>
                <option value="all">{L('All departments', 'كل الأقسام')}</option>
                {getAllDepartments().map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          {tab === 'hires' ? (
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500">
                <tr>
                  <th className="px-4 py-3 text-start font-medium">{L('Name', 'الاسم')}</th>
                  <th className="px-4 py-3 text-start font-medium">{L('Suggested job', 'الوظيفة المقترحة')}</th>
                  <th className="px-4 py-3 text-start font-medium">{L('Contact', 'التواصل')}</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {newHires.map(h => (
                  <tr key={h.key}>
                    <td className="px-4 py-3 font-medium text-gray-900">{h.name}</td>
                    <td className="px-4 py-3 text-gray-700">{[h.role, h.dept].filter(Boolean).join(' · ') || missing}</td>
                    <td className="px-4 py-3 text-gray-700" dir="ltr">{h.phone || h.email || missing}</td>
                    <td className="px-4 py-3 text-end">
                      <button type="button" className={primaryButton} onClick={() => setHire(h)}>{L('Activate', 'تفعيل')}</button>
                    </td>
                  </tr>
                ))}
                {!newHires.length && (
                  <tr><td colSpan={4} className="px-4 py-10 text-center text-gray-500">
                    {loading ? L('Loading…', 'جارٍ التحميل…') : L('No new hires are waiting. People appear here when HR marks them as offered.', 'لا توجد تعيينات بانتظارك. تظهر هنا عندما تسجلها الموارد البشرية كعرض عمل.')}
                  </td></tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500">
                <tr>
                  <th className="px-4 py-3 text-start font-medium">{L('Name', 'الاسم')}</th>
                  <th className="px-4 py-3 text-start font-medium">{L('Job title', 'المسمى الوظيفي')}</th>
                  <th className="px-4 py-3 text-start font-medium">{L('Department', 'القسم')}</th>
                  <th className="px-4 py-3 text-start font-medium">{L('Access', 'الصلاحية')}</th>
                  <th className="px-4 py-3 text-start font-medium">{L('Salary', 'الراتب')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {shown.map(p => (
                  <tr key={p.id} onClick={() => setOpenId(p.id)} className="cursor-pointer hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <button type="button" className="cursor-pointer text-start font-medium text-gray-900">{p.name}</button>
                      {p.active && p.onLeave && <span className="ms-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-700">{L('On leave', 'في إجازة')}</span>}
                      <span className="block text-xs text-gray-500" dir="ltr">{p.email}</span>
                    </td>
                    <td className="px-4 py-3 text-gray-700">{p.jobTitle || missing}</td>
                    <td className="px-4 py-3 text-gray-700">{p.department || missing}
                      {p.extraDepartments.length > 0 && <span className="block text-xs text-gray-500">+ {p.extraDepartments.map(d => getDepartmentById(d)?.name || d).join(', ')}</span>}
                    </td>
                    <td className="px-4 py-3 text-gray-700">
                      {p.profile ? [p.role, ...p.extraRoles.filter(r => r !== 'employee')].map(r => roleName(r, isAr)).join(isAr ? '، ' : ', ') : <span className="text-gray-400">{L('No login', 'بدون حساب')}</span>}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${p.salary > 0 ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
                        {p.salary > 0 ? L('Added', 'مضاف') : L('Missing', 'غير مضاف')}
                      </span>
                    </td>
                  </tr>
                ))}
                {!shown.length && (
                  <tr><td colSpan={5} className="px-4 py-10 text-center text-gray-500">{loading ? L('Loading…', 'جارٍ التحميل…') : L('No employees found.', 'لا يوجد موظفون.')}</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {open && (
        <WindowGuard key={open.id} isAr={isAr} onClose={() => setOpenId(null)}>
        <ProfileModal
          person={open}
          people={people}
          isAr={isAr}
          isSelf={open.id === user?.id}
          onClose={() => setOpenId(null)}
          onChanged={changed}
          onLogin={setLogin}
        />
        </WindowGuard>
      )}
      {adding && <AddEmployeeModal isAr={isAr} onClose={() => setAdding(false)} onChanged={changed} onLogin={setLogin} />}
      {hire && <NewHireModal hire={hire} people={people} isAr={isAr} onClose={() => setHire(null)} onChanged={changed} onLogin={setLogin} />}
      {login && <LoginDetails login={login} isAr={isAr} onClose={() => setLogin(null)} />}
    </div>
  );
}
