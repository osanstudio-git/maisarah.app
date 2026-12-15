import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2 } from 'lucide-react';
import { previewWorksFromDSR, createWorksFromCandidates, type WorkCandidate } from '../../utils/dsrWorks';
import type { ClientLite } from '../../utils/clientMatch';
import { getAllDepartments } from '../../config/departments';
import { formatDateDMY } from '../common/DateDMYInput';

interface Props {
  isAr: boolean;
  clients: ClientLite[];
  onClose: () => void;
  onCreated: () => void;
}

/** Preview of the works found in the DSR. Nothing is created until the user confirms. */
export default function ImportWorksFromDSRModal({ isAr, clients, onClose, onCreated }: Props) {
  const t = (en: string, ar: string) => (isAr ? ar : en);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [list, setList] = useState<WorkCandidate[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<'completed' | 'ongoing'>('completed');
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let cancelled = false;
    previewWorksFromDSR(clients)
      .then(found => {
        if (cancelled) return;
        setList(found);
        setSelected(new Set(found.map(c => c.key)));
      })
      .catch(err => { if (!cancelled) setMessage(err?.message || 'Could not read the DSR'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // read once when the window opens
  }, []);

  const q = search.trim().toLowerCase();
  const shown = q ? list.filter(c => `${c.company} ${c.title}`.toLowerCase().includes(q)) : list;
  const allShownSelected = shown.length > 0 && shown.every(c => selected.has(c.key));

  const toggle = (key: string) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  const toggleShown = () => setSelected(prev => {
    const next = new Set(prev);
    shown.forEach(c => (allShownSelected ? next.delete(c.key) : next.add(c.key)));
    return next;
  });

  const create = async () => {
    const chosen = list.filter(c => selected.has(c.key));
    if (!chosen.length || saving) return;
    if (!window.confirm(t(`Create ${chosen.length} work(s)?`, `إنشاء ${chosen.length} عمل؟`))) return;
    setSaving(true);
    const res = await createWorksFromCandidates(chosen, status);
    setSaving(false);
    setMessage(t(
      `${res.created} work(s) created.${res.skipped ? ` ${res.skipped} already existed.` : ''}${res.failed ? ` ${res.failed} could not be saved.` : ''}`,
      `تم إنشاء ${res.created} عمل.${res.skipped ? ` ${res.skipped} موجود مسبقاً.` : ''}${res.failed ? ` تعذر حفظ ${res.failed}.` : ''}`,
    ));
    setList(prev => prev.filter(c => !selected.has(c.key)));
    setSelected(new Set());
    onCreated();
  };

  const deptName = (id: string) => {
    const d = getAllDepartments().find(x => x.id === id);
    return d ? (isAr ? d.name_ar : d.name) : id;
  };

  return createPortal(
    <div dir={isAr ? 'rtl' : 'ltr'} className="fixed inset-0 z-[100] bg-black/60 flex items-center justify-center p-3">
      <div className="bg-white rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-200">
          <div>
            <h3 className="text-base font-bold text-gray-900">{t('Create works from DSR', 'إنشاء الأعمال من DSR')}</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              {t('One work per client and service found in the DSR. Works that already exist are not listed.',
                'عمل واحد لكل عميل وخدمة في سجل DSR. الأعمال الموجودة لا تظهر.')}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-md text-gray-400 hover:bg-gray-100 cursor-pointer" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {message && <div className="mx-5 mt-3 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs font-medium text-green-800">{message}</div>}

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-gray-500">
            <Loader2 size={18} className="animate-spin" /> {t('Reading the DSR…', 'جارٍ قراءة DSR…')}
          </div>
        ) : list.length === 0 ? (
          <p className="py-16 text-center text-sm text-gray-500">
            {t('No new works to create. Every DSR service already has a work.', 'لا توجد أعمال جديدة لإنشائها.')}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3 px-5 py-3">
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder={t('Search company or service', 'ابحث عن شركة أو خدمة')}
                className="flex-1 min-w-[180px] rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-[#A11212]"
              />
              <label className="flex items-center gap-2 text-xs text-gray-600">
                {t('Add them as', 'إضافتها كـ')}
                <select
                  value={status}
                  onChange={e => setStatus(e.target.value as 'completed' | 'ongoing')}
                  className="rounded-lg border border-gray-200 bg-white px-2 py-2 text-sm outline-none focus:border-[#A11212]"
                >
                  <option value="completed">{t('Completed', 'مكتمل')}</option>
                  <option value="ongoing">{t('In progress', 'قيد التنفيذ')}</option>
                </select>
              </label>
            </div>

            <div className="flex-1 min-h-0 overflow-auto border-t border-gray-100">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="sticky top-0 bg-gray-50 text-xs text-gray-500">
                  <tr>
                    <th className="w-10 px-4 py-2"><input type="checkbox" checked={allShownSelected} onChange={toggleShown} className="accent-[#A11212]" /></th>
                    <th className="px-3 py-2 text-start font-medium">{t('Company', 'الشركة')}</th>
                    <th className="px-3 py-2 text-start font-medium">{t('Work', 'العمل')}</th>
                    <th className="px-3 py-2 text-start font-medium">{t('Department', 'القسم')}</th>
                    <th className="px-3 py-2 text-start font-medium">{t('DSR lines', 'قيود DSR')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {shown.map(c => (
                    <tr key={c.key} onClick={() => toggle(c.key)} className="cursor-pointer hover:bg-gray-50">
                      <td className="px-4 py-2 text-center">
                        <input type="checkbox" checked={selected.has(c.key)} onChange={() => toggle(c.key)} onClick={e => e.stopPropagation()} className="accent-[#A11212]" />
                      </td>
                      <td className="px-3 py-2 font-medium text-gray-900">{c.company}</td>
                      <td className="px-3 py-2 text-gray-700">{c.title}</td>
                      <td className="px-3 py-2 text-gray-500">{deptName(c.department_id)}</td>
                      <td className="px-3 py-2 text-gray-500">{c.entries} · {formatDateDMY(c.lastDate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-gray-200">
          <span className="text-xs text-gray-500">{list.length > 0 && t(`${selected.size} of ${list.length} selected`, `تم تحديد ${selected.size} من ${list.length}`)}</span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer">
              {t('Close', 'إغلاق')}
            </button>
            <button
              type="button"
              onClick={create}
              disabled={saving || selected.size === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#A11212] px-4 py-2 text-sm font-medium text-white hover:bg-[#860e0e] disabled:opacity-50 cursor-pointer"
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              {t('Create selected works', 'إنشاء الأعمال المحددة')}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
