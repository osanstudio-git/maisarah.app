import { hrConfirm } from '../../components/common/confirm';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check, Copy, DollarSign, Download, Eye, FileText, GraduationCap, Loader2, MessageCircle, Paperclip,
  Pencil, Phone, Plus, Mail, Trash2, TrendingUp, User, X,
} from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import NumericInput from '../../components/common/NumericInput';
import { TONES, expiryText } from '../../utils/companyDocs';
import { deleteDocument, downloadDocument, openDocument, pathFromUrl, storageName, tooLarge, uploadDocument } from '../../utils/documentFiles';

/*
 * The detail panel of one employee file: header, profile, compensation, credentials, documents and history.
 * Documents come from the HR Documents records, and rewards and warnings from the Disciplinary records,
 * so this file and those pages always show the same thing.
 */

export interface FileDocument {
  id?: string;
  name: string;
  type: string;
  expiry: string;
  status: 'active' | 'expired' | 'warning';
  url?: string;
  number?: string;
}

export interface FileEmployee {
  id: string;
  name: string;
  role: string;
  dept: string;
  email: string;
  phone: string;
  companyPhone?: string;
  civilId: string;
  passportNo: string;
  residencyNo: string;
  nationality: string;
  dob: string;
  gender: string;
  maritalStatus: string;
  joinedDate: string;
  immediateSupervisor: string;
  basicSalary: number;
  type: 'Experienced' | 'Trainee' | 'Worker';
  status?: 'active' | 'pending_placement' | 'inactive' | 'on_leave' | string;
  accommodationStatus?: string;
  accommodationDetails?: string;
  allowances: { transport: number; housing: number; other: number };
  education: Array<{ degree: string; field: string; institution: string; year: string }>;
  experience: Array<{ role: string; company: string; duration: string }>;
  family: Array<{ name: string; relation: string; dob: string }>;
  emergencyContact: { name: string; relation: string; phone: string };
  documents: FileDocument[];
  /** Entries kept in the old list on the HR file, before documents had their own records */
  oldDocuments?: Array<{ name: string; type: string; expiry: string }>;
  promotions: Array<{ from: string; to: string; date: string }>;
  /** Older warnings kept on the HR file. New ones are Disciplinary records. */
  disciplinaries: Array<{ type?: string; reason: string; date: string; action: string }>;
  bonuses: Array<{ amount: number | string; reason: string; date: string }>;
  transfers: Array<{ fromDept: string; toDept: string; date: string }>;
}

type Tab = 'profile' | 'salary' | 'background' | 'documents' | 'history';
type Schedule = { days: number; weekend: string; weekendAr: string; schedule: string; scheduleAr: string };

interface Props {
  emp: FileEmployee;
  isAr: boolean;
  /** The "..." menu shown beside Edit */
  menu: React.ReactNode;
  schedule: (nationality: string) => Schedule;
  onPatch: (id: string, patch: Partial<FileEmployee>) => void;
  saveHrFields: (emp: FileEmployee, fields: Record<string, unknown>) => Promise<void>;
  notify: (title: string, message: string, type: 'success' | 'error') => void;
  /** Open the edit window as soon as this file is shown */
  autoEdit?: boolean;
  onAutoEditDone?: () => void;
}

/** What is still empty in a file. The key says which field it is. */
export const missingFields = (e: FileEmployee, L: (en: string, ar: string) => string) => ([
  !e.civilId && { key: 'civilId', label: L('Civil ID', 'الرقم المدني') },
  !e.phone && { key: 'phone', label: L('Phone', 'الهاتف') },
  !e.dob && { key: 'dob', label: L('Date of birth', 'تاريخ الميلاد') },
  !e.joinedDate && { key: 'joinedDate', label: L('Joined date', 'تاريخ الانضمام') },
  !(e.basicSalary > 0) && { key: 'salary', label: L('Salary', 'الراتب') },
  !e.emergencyContact?.name && { key: 'emergency', label: L('Emergency contact', 'جهة الطوارئ') },
].filter(Boolean) as { key: string; label: string }[]);

const OMR = (n: number) => `${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} OMR`;
const todayStr = () => new Date().toISOString().slice(0, 10);
const validDay = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}/.test(s);

const field = 'mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-[#A11212]';
const ghost = 'cursor-pointer rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:border-[#A11212] hover:text-[#A11212]';
const primary = 'cursor-pointer rounded-lg bg-[#A11212] px-4 py-2 text-sm font-medium text-white hover:bg-[#800e0e] disabled:opacity-50';

function Modal({ title, onClose, children, footer, isAr }: { title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; isAr: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-xl bg-white" dir={isAr ? 'rtl' : 'ltr'}>
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
          <h3 className="font-semibold text-gray-900">{title}</h3>
          <button type="button" aria-label={isAr ? 'إغلاق' : 'Close'} onClick={onClose} className="cursor-pointer text-gray-400 hover:text-gray-700"><X size={18} /></button>
        </div>
        <div className="space-y-3 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-gray-100 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white">
      <div className="flex items-center justify-between border-b border-gray-100 px-4 py-2.5">
        <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
        {action}
      </div>
      <div className="px-4 py-1">{children}</div>
    </section>
  );
}

function EmptyNote({ text }: { text: string }) {
  return <p className="py-6 text-center text-sm text-gray-400">{text}</p>;
}

/** One label and value. With onSave, a pencil (or "Add" when empty) edits just this field. */
function Row({ label, value, isAr, mono, copy, href, extra, type = 'text', options, onSave }: {
  label: string; value: string; isAr: boolean; mono?: boolean; copy?: boolean; href?: string; extra?: React.ReactNode;
  type?: 'text' | 'date' | 'select'; options?: { value: string; label: string }[];
  onSave?: (value: string) => Promise<string>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);

  const start = () => { setDraft(value); setErr(''); setEditing(true); };
  const save = async () => {
    if (!onSave) return;
    setSaving(true);
    const message = await onSave(draft.trim());
    setSaving(false);
    if (message) setErr(message); else setEditing(false);
  };
  const doCopy = () => {
    navigator.clipboard?.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const shown = type === 'select' ? options?.find(o => o.value === value)?.label || value : value;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm [&:not(:last-child)]:border-b [&:not(:last-child)]:border-gray-100">
      <span className="w-40 shrink-0 text-gray-500">{label}</span>
      {editing ? (
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {type === 'select' ? (
            <select value={draft} onChange={e => setDraft(e.target.value)} className="rounded-lg border border-gray-200 px-2 py-1.5 text-sm outline-none focus:border-[#A11212]">
              {options?.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          ) : (
            <input autoFocus type={type} value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(false); }} className="min-w-0 flex-1 rounded-lg border border-gray-200 px-2 py-1.5 text-sm outline-none focus:border-[#A11212]" />
          )}
          <button type="button" disabled={saving} onClick={save} className="cursor-pointer rounded-lg bg-[#A11212] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">{saving ? '…' : isAr ? 'حفظ' : 'Save'}</button>
          <button type="button" onClick={() => setEditing(false)} className="cursor-pointer text-xs text-gray-500 hover:text-gray-800">{isAr ? 'إلغاء' : 'Cancel'}</button>
          {err && <span className="w-full text-xs text-red-700">{err}</span>}
        </span>
      ) : (
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {value ? (
            href ? <a href={href} className={`font-medium text-gray-900 hover:text-[#A11212] ${mono ? 'font-mono' : ''}`} dir={mono ? 'ltr' : undefined}>{shown}</a>
              : <span className={`font-medium text-gray-900 ${mono ? 'font-mono' : ''}`} dir={mono ? 'ltr' : undefined}>{shown}</span>
          ) : (
            <span className="text-gray-400">{isAr ? 'غير مضاف' : 'Not added'}</span>
          )}
          {extra}
          {value && copy && (
            <button type="button" aria-label={isAr ? 'نسخ' : 'Copy'} onClick={doCopy} className="cursor-pointer text-gray-400 hover:text-gray-700">
              {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
            </button>
          )}
          {onSave && (value
            ? <button type="button" aria-label={`${isAr ? 'تعديل' : 'Edit'} ${label}`} onClick={start} className="cursor-pointer text-gray-400 hover:text-[#A11212]"><Pencil size={13} /></button>
            : <button type="button" onClick={start} className="cursor-pointer text-xs font-medium text-[#A11212] hover:underline">{isAr ? 'إضافة' : 'Add'}</button>)}
        </span>
      )}
    </div>
  );
}

// ───────────────────────────────────────────────────────────────────────────────────────
export default function EmployeeFileDetail({ emp, isAr, menu, schedule, onPatch, saveHrFields, notify, autoEdit, onAutoEditDone }: Props) {
  const L = useCallback((en: string, ar: string) => (isAr ? ar : en), [isAr]);
  const { user } = useAuth();
  const myName = (user?.user_metadata?.full_name as string) || user?.email || '';

  const [tab, setTab] = useState<Tab>('profile');
  const [profileForm, setProfileForm] = useState<null | { only: string[] | null }>(null);
  const [salaryOpen, setSalaryOpen] = useState(false);

  useEffect(() => {
    if (autoEdit) { setProfileForm({ only: null }); onAutoEditDone?.(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoEdit]);

  const missing = missingFields(emp, L);
  const sch = schedule(emp.nationality);
  const isOmani = sch.days === 5;

  const tabs: { id: Tab; label: string; icon: typeof User }[] = [
    { id: 'profile', label: L('Profile', 'الملف الشخصي'), icon: User },
    { id: 'salary', label: L('Compensation', 'الراتب والبدلات'), icon: DollarSign },
    { id: 'background', label: L('Credentials & Family', 'المؤهلات والأسرة'), icon: GraduationCap },
    { id: 'documents', label: L('Documents', 'الوثائق'), icon: FileText },
    { id: 'history', label: L('History & Records', 'السجلات والترقيات'), icon: TrendingUp },
  ];

  const statusTag = emp.status === 'pending_placement'
    ? { text: L('Pending placement', 'بانتظار التسكين'), cls: 'bg-amber-50 text-amber-800' }
    : emp.status === 'inactive'
      ? { text: L('Inactive', 'غير نشط'), cls: 'bg-gray-100 text-gray-600' }
      : { text: L('Active', 'نشط'), cls: 'bg-emerald-50 text-emerald-700' };

  const phoneDigits = (emp.phone || '').replace(/[^\d]/g, '');
  const whatsapp = phoneDigits ? `https://wa.me/${phoneDigits.length === 8 ? `968${phoneDigits}` : phoneDigits}` : '';

  /** Saves one field on the HR record and on the screen. Returns an error text, or '' when saved. */
  const savePatch = async (columns: Record<string, unknown>, local: Partial<FileEmployee>, after?: () => Promise<void>) => {
    try {
      await saveHrFields(emp, columns);
      if (after) await after();
      onPatch(emp.id, local);
      return '';
    } catch (e: any) {
      return e?.message || L('Not saved', 'لم يتم الحفظ');
    }
  };

  const expiryOfType = (type: string) => {
    const dates = emp.documents.filter(d => d.type === type && validDay(d.expiry)).map(d => d.expiry).sort();
    const last = dates[dates.length - 1];
    const info = last ? expiryText(last, isAr) : null;
    return info ? <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONES[info.tone]}`}>{info.text}</span> : null;
  };

  const tenure = (() => {
    if (!validDay(emp.joinedDate)) return '';
    const months = Math.max(0, Math.floor((Date.now() - new Date(`${emp.joinedDate.slice(0, 10)}T00:00:00`).getTime()) / (30.44 * 86400000)));
    const y = Math.floor(months / 12);
    const m = months % 12;
    return y ? L(`${y} yr ${m} mo`, `${y} سنة و${m} شهر`) : L(`${m} mo`, `${m} شهر`);
  })();

  const phoneSync = (value: string) => async () => {
    // The login profile carries the phone shown in the employee's portal; a failure here is not worth stopping for
    await supabase.from('profiles').update({ phone: value }).eq('id', emp.id);
  };

  const selectOptions = {
    gender: [{ value: 'Male', label: L('Male', 'ذكر') }, { value: 'Female', label: L('Female', 'أنثى') }],
    marital: [{ value: 'Single', label: L('Single', 'أعزب') }, { value: 'Married', label: L('Married', 'متزوج') }, { value: 'Divorced', label: L('Divorced', 'مطلق') }],
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-[#A11212] text-xl font-semibold text-white">{emp.name.charAt(0)}</div>
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-gray-900">{emp.name}</h2>
            <p className="text-sm text-gray-500">{[emp.role, emp.dept].filter(Boolean).join(' · ')}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${statusTag.cls}`}>{statusTag.text}</span>
              {emp.nationality && <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600">{emp.nationality}</span>}
              {emp.immediateSupervisor && !/to be assigned/i.test(emp.immediateSupervisor) && (
                <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600">{L('Supervisor', 'المشرف')}: {emp.immediateSupervisor}</span>
              )}
            </div>
          </div>
        </div>
        <div className="relative flex items-center gap-2">
          {emp.phone && <a href={`tel:${emp.phone}`} aria-label={L('Call', 'اتصال')} title={L('Call', 'اتصال')} className="rounded-lg border border-gray-200 p-2 text-gray-600 hover:border-[#A11212] hover:text-[#A11212]"><Phone size={15} /></a>}
          {whatsapp && <a href={whatsapp} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp" title="WhatsApp" className="rounded-lg border border-gray-200 p-2 text-gray-600 hover:border-[#A11212] hover:text-[#A11212]"><MessageCircle size={15} /></a>}
          {emp.email && <a href={`mailto:${emp.email}`} aria-label={L('Email', 'بريد')} title={L('Email', 'بريد')} className="rounded-lg border border-gray-200 p-2 text-gray-600 hover:border-[#A11212] hover:text-[#A11212]"><Mail size={15} /></a>}
          <button type="button" onClick={() => { setTab('profile'); setProfileForm({ only: null }); }} className={`${ghost} flex items-center gap-1.5`}><Pencil size={14} />{L('Edit profile', 'تعديل الملف')}</button>
          {menu}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 overflow-x-auto border-b border-gray-200">
        {tabs.map(t => (
          <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`-mb-px flex cursor-pointer items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium ${tab === t.id ? 'border-[#A11212] text-[#A11212]' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
            <t.icon size={15} />{t.label}
          </button>
        ))}
      </div>

      {tab === 'profile' && (
        <div className="space-y-4">
          {missing.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <span><b>{L('Missing information', 'بيانات ناقصة')}:</b> {missing.map(m => m.label).join(', ')}</span>
              <button type="button" onClick={() => {
                const keys = missing.map(m => m.key).filter(k => k !== 'salary');
                if (keys.length) setProfileForm({ only: keys }); else setTab('salary');
              }} className="cursor-pointer rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-sm font-medium">{L('Complete now', 'إكمال الآن')}</button>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Section title={L('Personal', 'بيانات شخصية')}>
              <Row isAr={isAr} label={L('Date of birth', 'تاريخ الميلاد')} value={emp.dob || ''} type="date" onSave={v => savePatch({ dob: v || null }, { dob: v })} />
              <Row isAr={isAr} label={L('Gender', 'الجنس')} value={emp.gender || ''} type="select" options={selectOptions.gender} onSave={v => savePatch({ gender: v }, { gender: v })} />
              <Row isAr={isAr} label={L('Marital status', 'الحالة الاجتماعية')} value={emp.maritalStatus || ''} type="select" options={selectOptions.marital} onSave={v => savePatch({ marital_status: v }, { maritalStatus: v })} />
              <Row isAr={isAr} label={L('Nationality', 'الجنسية')} value={emp.nationality || ''} />
            </Section>

            <Section title={L('Identity documents', 'وثائق الهوية')}>
              <Row isAr={isAr} mono copy label={L('Civil ID', 'الرقم المدني')} value={emp.civilId || ''} extra={expiryOfType('Civil ID')} onSave={v => savePatch({ civil_id: v }, { civilId: v })} />
              <Row isAr={isAr} mono copy label={L('Passport no.', 'رقم الجواز')} value={emp.passportNo || ''} extra={expiryOfType('Passport')} onSave={v => savePatch({ passport_no: v }, { passportNo: v })} />
              {(!isOmani || emp.residencyNo) && (
                <Row isAr={isAr} mono copy label={L('Residency no.', 'رقم الإقامة')} value={emp.residencyNo || ''} extra={expiryOfType('Residency Card')} onSave={v => savePatch({ residency_no: v }, { residencyNo: v })} />
              )}
              <p className="py-2 text-xs text-gray-400">{L('Expiry dates come from the Documents tab.', 'تواريخ الانتهاء من تبويب الوثائق.')}</p>
            </Section>

            <Section title={L('Contact', 'التواصل')}>
              <Row isAr={isAr} copy label={L('Email', 'البريد الإلكتروني')} value={emp.email || ''} href={emp.email ? `mailto:${emp.email}` : undefined} />
              <Row isAr={isAr} mono copy label={L('Personal phone', 'الهاتف الشخصي')} value={emp.phone || ''} href={emp.phone ? `tel:${emp.phone}` : undefined} onSave={v => savePatch({ phone: v }, { phone: v }, phoneSync(v))} />
              <Row isAr={isAr} mono copy label={L('Company phone', 'هاتف العمل')} value={emp.companyPhone || ''} onSave={v => savePatch({ company_phone: v }, { companyPhone: v })} />
              <Row isAr={isAr} label={L('Accommodation', 'السكن')} value={emp.accommodationStatus ? `${emp.accommodationStatus}${emp.accommodationStatus === 'Company Accommodation' && emp.accommodationDetails ? ` (${emp.accommodationDetails})` : ''}` : ''} />
            </Section>

            <Section title={L('Work', 'العمل')}>
              <Row isAr={isAr} label={L('Position', 'المسمى الوظيفي')} value={emp.role || ''} onSave={v => savePatch({ role: v }, { role: v })} />
              <Row isAr={isAr} label={L('Department', 'القسم')} value={emp.dept || ''} />
              <Row isAr={isAr} label={L('Category', 'التصنيف')} value={emp.type === 'Experienced' ? L('Experienced', 'خبير') : emp.type === 'Trainee' ? L('Trainee', 'متدرب') : L('Worker', 'عامل')} />
              <Row isAr={isAr} label={L('Joined', 'تاريخ الانضمام')} value={emp.joinedDate || ''} type="date" extra={tenure ? <span className="text-xs text-gray-500">{tenure}</span> : undefined} onSave={v => savePatch({ joined_date: v || null }, { joinedDate: v })} />
              <Row isAr={isAr} label={L('Supervisor', 'المشرف المباشر')} value={/to be assigned/i.test(emp.immediateSupervisor || '') ? '' : emp.immediateSupervisor || ''} onSave={v => savePatch({ immediate_supervisor: v }, { immediateSupervisor: v })} />
              <Row isAr={isAr} label={L('Work schedule', 'أيام العمل')} value={isAr ? `${sch.days} أيام (${sch.scheduleAr})` : `${sch.days} days (${sch.schedule})`} />
              <Row isAr={isAr} label={L('Weekly rest', 'عطلة نهاية الأسبوع')} value={isAr ? sch.weekendAr : sch.weekend} />
            </Section>

            <div className="lg:col-span-2">
              <Section title={L('Emergency contact', 'جهة الاتصال في الطوارئ')} action={<button type="button" onClick={() => setProfileForm({ only: ['emergency'] })} className="cursor-pointer text-xs font-medium text-[#A11212] hover:underline">{emp.emergencyContact?.name ? L('Edit', 'تعديل') : L('Add', 'إضافة')}</button>}>
                <Row isAr={isAr} label={L('Name', 'الاسم')} value={emp.emergencyContact?.name ? `${emp.emergencyContact.name}${emp.emergencyContact.relation ? ` (${emp.emergencyContact.relation})` : ''}` : ''} />
                <Row isAr={isAr} mono copy label={L('Phone', 'الهاتف')} value={emp.emergencyContact?.phone || ''} href={emp.emergencyContact?.phone ? `tel:${emp.emergencyContact.phone}` : undefined} />
              </Section>
            </div>
          </div>
        </div>
      )}

      {tab === 'salary' && <CompensationTab emp={emp} isAr={isAr} L={L} onEdit={() => setSalaryOpen(true)} />}
      {tab === 'background' && <BackgroundTab emp={emp} isAr={isAr} L={L} onPatch={onPatch} saveHrFields={saveHrFields} notify={notify} />}
      {tab === 'documents' && <DocumentsTab emp={emp} isAr={isAr} L={L} notify={notify} />}
      {tab === 'history' && <HistoryTab emp={emp} isAr={isAr} L={L} myName={myName} onPatch={onPatch} saveHrFields={saveHrFields} notify={notify} />}

      {profileForm && (
        <ProfileForm emp={emp} isAr={isAr} L={L} only={profileForm.only} onClose={() => setProfileForm(null)} onGoSalary={() => { setProfileForm(null); setTab('salary'); }} onPatch={onPatch} notify={notify} schedule={schedule} />
      )}
      {salaryOpen && <SalaryForm emp={emp} isAr={isAr} L={L} onClose={() => setSalaryOpen(false)} onPatch={onPatch} saveHrFields={saveHrFields} notify={notify} />}
    </div>
  );
}

// ── Profile edit window (all fields, or just the missing ones) ─────────────────────────
function ProfileForm({ emp, isAr, L, only, onClose, onGoSalary, onPatch, notify, schedule }: {
  emp: FileEmployee; isAr: boolean; L: (en: string, ar: string) => string; only: string[] | null; onClose: () => void; onGoSalary: () => void;
  onPatch: Props['onPatch']; notify: Props['notify']; schedule: Props['schedule'];
}) {
  const [f, setF] = useState({
    name: emp.name || '', role: emp.role || '', email: emp.email || '', phone: emp.phone || '', companyPhone: emp.companyPhone || '',
    civilId: emp.civilId || '', passportNo: emp.passportNo || '', residencyNo: emp.residencyNo || '', dob: emp.dob || '',
    gender: emp.gender || 'Male', maritalStatus: emp.maritalStatus || 'Single', joinedDate: emp.joinedDate || '',
    accommodationStatus: emp.accommodationStatus || 'Lives with family', accommodationDetails: emp.accommodationDetails || '',
    supervisor: /to be assigned/i.test(emp.immediateSupervisor || '') ? '' : emp.immediateSupervisor || '',
    emergencyName: emp.emergencyContact?.name || '', emergencyRelation: emp.emergencyContact?.relation || '', emergencyPhone: emp.emergencyContact?.phone || '',
    nationality: emp.nationality || 'Omani', type: emp.type || 'Experienced',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (patch: Partial<typeof f>) => setF(prev => ({ ...prev, ...patch }));
  const show = (key: string) => !only || only.includes(key);
  const all = !only;

  const submit = async () => {
    const name = f.name.trim();
    if (!name) return setError(L('Type the employee name.', 'اكتب اسم الموظف.'));
    setSaving(true);
    setError('');
    const email = f.email.trim();
    const { data, error: dbErr } = await supabase.from('hr_employees').update({
      full_name: name, role: f.role, email, phone: f.phone, company_phone: f.companyPhone,
      civil_id: f.civilId, passport_no: f.passportNo, residency_no: f.residencyNo, dob: f.dob || null,
      gender: f.gender, marital_status: f.maritalStatus, joined_date: f.joinedDate || null,
      accommodation_status: f.accommodationStatus, accommodation_details: f.accommodationDetails,
      immediate_supervisor: f.supervisor, nationality: f.nationality.trim() || 'Other', employee_type: f.type,
      emergency_contact: { name: f.emergencyName, relation: f.emergencyRelation, phone: f.emergencyPhone },
    }).eq('id', emp.id).select('id');
    if (dbErr || !data?.length) {
      setSaving(false);
      return setError(dbErr?.message || L('The database did not allow this change.', 'لم تسمح قاعدة البيانات بهذا التعديل.'));
    }
    // The login profile carries the name and phone shown in the employee's own portal
    let loginNote = '';
    const byId = await supabase.from('profiles').update({ full_name: name, phone: f.phone }).eq('id', emp.id).select('id');
    if (byId.error) loginNote = byId.error.message;
    else if (!byId.data?.length && email) {
      const byEmail = await supabase.from('profiles').update({ full_name: name, phone: f.phone }).ilike('email', email).select('id');
      if (byEmail.error) loginNote = byEmail.error.message;
    }
    onPatch(emp.id, {
      name, role: f.role, email, phone: f.phone, companyPhone: f.companyPhone, civilId: f.civilId, passportNo: f.passportNo, residencyNo: f.residencyNo,
      dob: f.dob, gender: f.gender, maritalStatus: f.maritalStatus, joinedDate: f.joinedDate, accommodationStatus: f.accommodationStatus,
      accommodationDetails: f.accommodationDetails, immediateSupervisor: f.supervisor, nationality: f.nationality.trim() || 'Other', type: f.type,
      emergencyContact: { name: f.emergencyName, relation: f.emergencyRelation, phone: f.emergencyPhone },
    });
    setSaving(false);
    notify(
      loginNote ? L('HR record saved, login name not updated', 'حُفظ ملف الموارد فقط') : L('Profile updated', 'تم تحديث الملف الشخصي'),
      loginNote ? `${L('The name shown in the employee portal was not updated: ', 'لم يتحدث اسم الدخول: ')}${loginNote}` : L('The details were saved.', 'تم حفظ البيانات.'),
      loginNote ? 'error' : 'success',
    );
    onClose();
  };

  const inp = (key: keyof typeof f, label: string, type = 'text') => (
    <label className="block text-sm text-gray-600">{label}
      <input type={type} value={f[key] as string} onChange={e => set({ [key]: e.target.value } as any)} className={field} />
    </label>
  );
  const omaniChoice = schedule(f.nationality).days === 5 ? 'Omani' : 'Other';

  return (
    <Modal isAr={isAr} title={all ? L('Edit profile', 'تعديل الملف الشخصي') : L('Complete the missing information', 'إكمال البيانات الناقصة')} onClose={onClose}
      footer={<>
        <button type="button" onClick={onClose} className={ghost}>{L('Cancel', 'إلغاء')}</button>
        <button type="button" disabled={saving} onClick={submit} className={primary}>{saving ? L('Saving…', 'جارٍ الحفظ…') : L('Save', 'حفظ')}</button>
      </>}>
      {all && inp('name', L('Full name', 'الاسم الكامل'))}
      {all && <div className="grid grid-cols-2 gap-3">{inp('role', L('Position', 'المسمى الوظيفي'))}{inp('email', L('Email', 'البريد الإلكتروني'), 'email')}</div>}
      {all && (
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm text-gray-600">{L('Nationality', 'الجنسية')}
            <select value={omaniChoice} onChange={e => set({ nationality: e.target.value === 'Omani' ? 'Omani' : '' })} className={field}>
              <option value="Omani">{L('Omani', 'عماني')}</option><option value="Other">{L('Other', 'غير عماني')}</option>
            </select>
            {omaniChoice === 'Other' && <input value={f.nationality} onChange={e => set({ nationality: e.target.value })} placeholder={L('Type the nationality', 'اكتب الجنسية')} className={field} />}
          </label>
          <label className="block text-sm text-gray-600">{L('Category', 'التصنيف')}
            <select value={f.type} onChange={e => set({ type: e.target.value as FileEmployee['type'] })} className={field}>
              <option value="Experienced">{L('Experienced', 'خبير')}</option><option value="Trainee">{L('Trainee', 'متدرب')}</option><option value="Worker">{L('Worker', 'عامل')}</option>
            </select>
          </label>
        </div>
      )}
      {(all || show('dob')) && (
        <div className="grid grid-cols-3 gap-3">
          {inp('dob', L('Date of birth', 'تاريخ الميلاد'), 'date')}
          {all && <label className="block text-sm text-gray-600">{L('Gender', 'الجنس')}<select value={f.gender} onChange={e => set({ gender: e.target.value })} className={field}><option value="Male">{L('Male', 'ذكر')}</option><option value="Female">{L('Female', 'أنثى')}</option></select></label>}
          {all && <label className="block text-sm text-gray-600">{L('Marital status', 'الحالة الاجتماعية')}<select value={f.maritalStatus} onChange={e => set({ maritalStatus: e.target.value })} className={field}><option value="Single">{L('Single', 'أعزب')}</option><option value="Married">{L('Married', 'متزوج')}</option><option value="Divorced">{L('Divorced', 'مطلق')}</option></select></label>}
        </div>
      )}
      {(all || show('civilId')) && <div className="grid grid-cols-2 gap-3">{inp('civilId', L('Civil ID', 'الرقم المدني'))}{all && inp('passportNo', L('Passport no.', 'رقم الجواز'))}</div>}
      {all && inp('residencyNo', L('Residency no.', 'رقم الإقامة'))}
      {(all || show('phone')) && <div className="grid grid-cols-2 gap-3">{inp('phone', L('Personal phone', 'الهاتف الشخصي'))}{all && inp('companyPhone', L('Company phone', 'هاتف العمل'))}</div>}
      {(all || show('joinedDate')) && <div className="grid grid-cols-2 gap-3">{inp('joinedDate', L('Joined date', 'تاريخ الانضمام'), 'date')}{all && inp('supervisor', L('Supervisor', 'المشرف المباشر'))}</div>}
      {all && (
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm text-gray-600">{L('Accommodation', 'السكن')}
            <select value={f.accommodationStatus} onChange={e => set({ accommodationStatus: e.target.value })} className={field}>
              <option value="Lives with family">{L('Lives with family', 'يسكن مع الأسرة')}</option><option value="Company Accommodation">{L('Company accommodation', 'سكن الشركة')}</option><option value="Own accommodation">{L('Own accommodation', 'سكن خاص')}</option>
            </select>
          </label>
          {f.accommodationStatus === 'Company Accommodation' && inp('accommodationDetails', L('Details', 'التفاصيل'))}
        </div>
      )}
      {(all || show('emergency')) && (
        <div>
          <p className="text-sm font-medium text-gray-700">{L('Emergency contact', 'جهة الاتصال في الطوارئ')}</p>
          <div className="grid grid-cols-3 gap-3">
            {inp('emergencyName', L('Name', 'الاسم'))}{inp('emergencyRelation', L('Relation', 'صلة القرابة'))}{inp('emergencyPhone', L('Phone', 'الهاتف'))}
          </div>
        </div>
      )}
      {only?.includes('salary') && (
        <p className="text-sm text-gray-500">{L('Salary is added in the Compensation tab.', 'الراتب يُضاف من تبويب الراتب والبدلات.')} <button type="button" onClick={onGoSalary} className="cursor-pointer font-medium text-[#A11212] hover:underline">{L('Open', 'فتح')}</button></p>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </Modal>
  );
}

// ── Compensation ───────────────────────────────────────────────────────────────────────
function CompensationTab({ emp, isAr, L, onEdit }: { emp: FileEmployee; isAr: boolean; L: (en: string, ar: string) => string; onEdit: () => void }) {
  const a = emp.allowances || { housing: 0, transport: 0, other: 0 };
  const allowances = (a.housing || 0) + (a.transport || 0) + (a.other || 0);
  const [runs, setRuns] = useState<{ month: string; net: number; status: string }[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let live = true;
    supabase.from('hr_payroll_runs').select('month, net_salary, status, updated_at').eq('employee_id', emp.id).order('updated_at', { ascending: false }).limit(6)
      .then(({ data }) => { if (live) { setRuns((data || []).map((r: any) => ({ month: r.month, net: Number(r.net_salary) || 0, status: r.status }))); setLoaded(true); } });
    return () => { live = false; };
  }, [emp.id, emp.basicSalary]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-4">
        <div>
          <p className="text-sm text-gray-500">{L('Total monthly package', 'إجمالي الراتب الشهري')}</p>
          <p className="mt-1 text-2xl font-semibold text-gray-900">{OMR((emp.basicSalary || 0) + allowances)}</p>
        </div>
        <button type="button" onClick={onEdit} className={`${ghost} flex items-center gap-1.5`}><Pencil size={14} />{L('Edit salary', 'تعديل الراتب')}</button>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[[L('Basic salary', 'الراتب الأساسي'), emp.basicSalary], [L('Housing', 'بدل السكن'), a.housing], [L('Transport', 'بدل النقل'), a.transport], [L('Other allowances', 'بدلات أخرى'), a.other]].map(([label, value]) => (
          <div key={label as string} className="rounded-xl border border-gray-200 bg-white p-4">
            <p className="text-sm text-gray-500">{label as string}</p>
            <p className="mt-1 text-base font-semibold text-gray-900">{OMR(value as number)}</p>
          </div>
        ))}
      </div>
      {!(emp.basicSalary > 0) && <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{L('No basic salary saved yet. Payroll cannot pay this person until it is added.', 'لا يوجد راتب أساسي محفوظ. لا يمكن للرواتب صرف راتب هذا الموظف قبل إضافته.')}</p>}

      <Section title={L('Recent payroll', 'آخر الرواتب')}>
        {!loaded ? <div className="py-4 text-center"><Loader2 size={16} className="inline animate-spin text-gray-400" /></div>
          : runs.length === 0 ? <EmptyNote text={L('No payroll recorded for this person yet.', 'لا توجد رواتب مسجلة لهذا الموظف بعد.')} />
          : (
            <ul className="divide-y divide-gray-100 text-sm">
              {runs.map(r => (
                <li key={r.month + r.status + r.net} className="flex items-center justify-between py-2.5">
                  <span className="text-gray-600">{r.month}</span>
                  <span className="flex items-center gap-3"><span className="font-medium text-gray-900">{OMR(r.net)}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.status === 'Paid' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{r.status === 'Paid' ? L('Paid', 'مدفوع') : L('Not paid', 'غير مدفوع')}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
      </Section>
      <p className="text-xs text-gray-400">{isAr ? 'تُقرأ هذه البيانات من صفحة الرواتب نفسها.' : 'This is read from the same records as the Payroll page.'}</p>
    </div>
  );
}

function SalaryForm({ emp, isAr, L, onClose, onPatch, saveHrFields, notify }: {
  emp: FileEmployee; isAr: boolean; L: (en: string, ar: string) => string; onClose: () => void; onPatch: Props['onPatch']; saveHrFields: Props['saveHrFields']; notify: Props['notify'];
}) {
  const [v, setV] = useState({ basic: emp.basicSalary || 0, housing: emp.allowances?.housing || 0, transport: emp.allowances?.transport || 0, other: emp.allowances?.other || 0 });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const total = (Number(v.basic) || 0) + (Number(v.housing) || 0) + (Number(v.transport) || 0) + (Number(v.other) || 0);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const basic = Number(v.basic) || 0, housing = Number(v.housing) || 0, transport = Number(v.transport) || 0, other = Number(v.other) || 0;
      await saveHrFields(emp, { basic_salary: basic, allowances: { housing, transport, other } });
      // A month still waiting to be paid follows the new salary
      await supabase.from('hr_payroll_runs').update({ basic_salary: basic, housing_allowance: housing, transport_allowance: transport, other_allowance: other }).eq('employee_id', emp.id).eq('status', 'Pending');
      onPatch(emp.id, { basicSalary: basic, allowances: { housing, transport, other } });
      notify(L('Salary updated', 'تم تحديث الراتب'), L('Months not yet paid follow the new salary.', 'الأشهر غير المدفوعة تتبع الراتب الجديد.'), 'success');
      onClose();
    } catch (e: any) {
      setError(e?.message || L('Not saved', 'لم يتم الحفظ'));
    } finally {
      setSaving(false);
    }
  };

  const num = (key: keyof typeof v, label: string) => (
    <label className="block text-sm text-gray-600">{label}
      <NumericInput min="0" step="1" placeholder="0.000" value={v[key]} onValueChange={val => setV(p => ({ ...p, [key]: val }))} className={field} />
    </label>
  );
  return (
    <Modal isAr={isAr} title={`${L('Edit salary', 'تعديل الراتب')} · ${emp.name}`} onClose={onClose}
      footer={<><button type="button" onClick={onClose} className={ghost}>{L('Cancel', 'إلغاء')}</button><button type="button" disabled={saving} onClick={save} className={primary}>{saving ? L('Saving…', 'جارٍ الحفظ…') : L('Save', 'حفظ')}</button></>}>
      <div className="grid grid-cols-2 gap-3">
        {num('basic', L('Basic salary (OMR)', 'الراتب الأساسي'))}{num('housing', L('Housing (OMR)', 'بدل السكن'))}
        {num('transport', L('Transport (OMR)', 'بدل النقل'))}{num('other', L('Other allowances (OMR)', 'بدلات أخرى'))}
      </div>
      <p className="flex justify-between rounded-lg bg-gray-50 px-3 py-2 text-sm"><span className="text-gray-500">{L('New total package', 'الإجمالي الجديد')}</span><span className="font-semibold text-gray-900">{OMR(total)}</span></p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </Modal>
  );
}

// ── Credentials & family ───────────────────────────────────────────────────────────────
type ListKey = 'education' | 'experience' | 'family';

function BackgroundTab({ emp, isAr, L, onPatch, saveHrFields, notify }: {
  emp: FileEmployee; isAr: boolean; L: (en: string, ar: string) => string; onPatch: Props['onPatch']; saveHrFields: Props['saveHrFields']; notify: Props['notify'];
}) {
  const [editing, setEditing] = useState<null | { list: ListKey; index: number; values: Record<string, string> }>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const defs: Record<ListKey, { title: string; add: string; fields: { key: string; label: string; type?: string; options?: { value: string; label: string }[] }[]; need: string }> = {
    education: {
      title: L('Education', 'المؤهلات الدراسية'), add: L('Add degree', 'إضافة مؤهل'), need: 'degree',
      fields: [{ key: 'degree', label: L('Degree', 'الدرجة') }, { key: 'field', label: L('Field', 'التخصص') }, { key: 'institution', label: L('Institution', 'الجامعة / الكلية') }, { key: 'year', label: L('Year', 'السنة') }],
    },
    experience: {
      title: L('Prior work experience', 'الخبرات السابقة'), add: L('Add experience', 'إضافة خبرة'), need: 'role',
      fields: [{ key: 'role', label: L('Position', 'المسمى الوظيفي') }, { key: 'company', label: L('Company', 'جهة العمل') }, { key: 'duration', label: L('Duration', 'المدة') }],
    },
    family: {
      title: L('Family members', 'أفراد الأسرة'), add: L('Add family member', 'إضافة فرد'), need: 'name',
      fields: [{ key: 'name', label: L('Name', 'الاسم') }, { key: 'relation', label: L('Relation', 'صلة القرابة'), type: 'select', options: [
        { value: 'Spouse', label: L('Spouse', 'زوج / زوجة') }, { value: 'Child', label: L('Child', 'ابن / ابنة') }, { value: 'Parent', label: L('Parent', 'أب / أم') }, { value: 'Sibling', label: L('Sibling', 'أخ / أخت') }] }, { key: 'dob', label: L('Date of birth', 'تاريخ الميلاد'), type: 'date' }],
    },
  };
  const listOf = (k: ListKey) => (emp[k] || []) as Record<string, string>[];
  const summary = (k: ListKey, item: Record<string, string>) =>
    k === 'education' ? [item.degree, item.field].filter(Boolean).join(' · ') :
    k === 'experience' ? item.role : item.name;
  const detail = (k: ListKey, item: Record<string, string>) =>
    k === 'education' ? [item.institution, item.year].filter(Boolean).join(' · ') :
    k === 'experience' ? [item.company, item.duration].filter(Boolean).join(' · ') :
    [item.relation, item.dob].filter(Boolean).join(' · ');

  const persist = async (list: ListKey, next: Record<string, string>[]) => {
    setSaving(true);
    setError('');
    try {
      await saveHrFields(emp, { [list]: next });
      onPatch(emp.id, { [list]: next } as Partial<FileEmployee>);
      return true;
    } catch (e: any) {
      setError(e?.message || L('Not saved', 'لم يتم الحفظ'));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (!editing) return;
    const def = defs[editing.list];
    if (!editing.values[def.need]?.trim()) return setError(L('Fill in the main field.', 'املأ الحقل الأساسي.'));
    const items = [...listOf(editing.list)];
    if (editing.index < 0) items.push(editing.values); else items[editing.index] = editing.values;
    if (await persist(editing.list, items)) { setEditing(null); notify(L('Saved', 'تم الحفظ'), def.title, 'success'); }
  };
  const remove = async (list: ListKey, index: number) => {
    if (!(await hrConfirm({ message: L('Remove this entry?', 'إزالة هذا السجل؟'), confirmText: L('Remove', 'إزالة'), tone: 'danger' }))) return;
    const ok = await persist(list, listOf(list).filter((_, i) => i !== index));
    if (!ok) notify(L('Not saved', 'لم يتم الحفظ'), error, 'error');
  };

  const open = (list: ListKey, index: number) => {
    const blank: Record<string, string> = {};
    defs[list].fields.forEach(f => { blank[f.key] = f.key === 'relation' ? 'Spouse' : ''; });
    setError('');
    setEditing({ list, index, values: index < 0 ? blank : { ...blank, ...listOf(list)[index] } });
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {(Object.keys(defs) as ListKey[]).map(k => (
        <div key={k} className={k === 'family' ? 'lg:col-span-2' : ''}>
          <Section title={defs[k].title} action={<button type="button" onClick={() => open(k, -1)} className="flex cursor-pointer items-center gap-1 text-xs font-medium text-[#A11212] hover:underline"><Plus size={13} />{defs[k].add}</button>}>
            {listOf(k).length === 0 ? <EmptyNote text={L('Nothing added yet.', 'لم يُضف شيء بعد.')} /> : (
              <ul className="divide-y divide-gray-100">
                {listOf(k).map((item, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <div className="min-w-0"><p className="truncate font-medium text-gray-900">{summary(k, item) || '-'}</p><p className="truncate text-xs text-gray-500">{detail(k, item)}</p></div>
                    <span className="flex shrink-0 items-center gap-2">
                      <button type="button" aria-label={L('Edit', 'تعديل')} onClick={() => open(k, i)} className="cursor-pointer text-gray-400 hover:text-[#A11212]"><Pencil size={14} /></button>
                      <button type="button" aria-label={L('Remove', 'إزالة')} onClick={() => remove(k, i)} className="cursor-pointer text-gray-400 hover:text-red-700"><Trash2 size={14} /></button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      ))}

      {editing && (
        <Modal isAr={isAr} title={`${defs[editing.list].title} · ${editing.index < 0 ? L('Add', 'إضافة') : L('Edit', 'تعديل')}`} onClose={() => setEditing(null)}
          footer={<><button type="button" onClick={() => setEditing(null)} className={ghost}>{L('Cancel', 'إلغاء')}</button><button type="button" disabled={saving} onClick={save} className={primary}>{saving ? L('Saving…', 'جارٍ الحفظ…') : L('Save', 'حفظ')}</button></>}>
          {defs[editing.list].fields.map(fd => (
            <label key={fd.key} className="block text-sm text-gray-600">{fd.label}
              {fd.type === 'select' ? (
                <select value={editing.values[fd.key] || ''} onChange={e => setEditing(c => c && { ...c, values: { ...c.values, [fd.key]: e.target.value } })} className={field}>
                  {fd.options?.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : (
                <input type={fd.type || 'text'} value={editing.values[fd.key] || ''} onChange={e => setEditing(c => c && { ...c, values: { ...c.values, [fd.key]: e.target.value } })} className={field} />
              )}
            </label>
          ))}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        </Modal>
      )}
    </div>
  );
}

// ── Documents: the same records as the HR Documents page ───────────────────────────────
const DOC_TYPES = [
  { id: 'Civil ID', ar: 'بطاقة مدنية' }, { id: 'Passport', ar: 'جواز سفر' }, { id: 'Residency Card', ar: 'بطاقة إقامة' },
  { id: 'Academic Degree', ar: 'مؤهل دراسي' }, { id: 'Medical Report', ar: 'تقرير طبي' }, { id: 'Driver License', ar: 'رخصة قيادة' },
];
type DocRow = { id: string; doc_name: string; doc_type: string; number: string | null; expiry_date: string | null; file_url: string | null };

function DocumentsTab({ emp, isAr, L, notify }: { emp: FileEmployee; isAr: boolean; L: (en: string, ar: string) => string; notify: Props['notify'] }) {
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [adding, setAdding] = useState<null | { type: string; name: string; number: string; expiry: string; file: File | null }>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const attachTo = useRef<DocRow | null>(null);

  const load = useCallback(async () => {
    const r = await supabase.from('hr_documents').select('*').eq('employee_id', emp.id).order('created_at', { ascending: false });
    setLoadError(r.error ? r.error.message : '');
    if (!r.error) setDocs((r.data || []) as DocRow[]);
    setLoading(false);
  }, [emp.id]);

  useEffect(() => {
    load();
    const channel = supabase.channel(`file_docs_${emp.id}`).on('postgres_changes', { event: '*', schema: 'public', table: 'hr_documents' }, () => load()).subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [load, emp.id]);

  const typeName = (id: string) => (isAr ? DOC_TYPES.find(t => t.id === id)?.ar || id : id);
  const store = async (file: File) => {
    const path = `hr_documents/${emp.id}_${storageName(file)}`;
    await uploadDocument(path, file);
    return supabase.storage.from('documents').getPublicUrl(path).data.publicUrl;
  };
  const statusOf = (date: string | null) => { const t = expiryText(date || undefined, false)?.tone; return t === 'red' ? 'Expired' : t === 'amber' ? 'Expiring Soon' : 'Active'; };

  const add = async () => {
    if (!adding || !adding.name.trim()) return setError(L('Type the document title.', 'اكتب عنوان الوثيقة.'));
    const problem = adding.file ? tooLarge(adding.file, isAr) : '';
    if (problem) return setError(problem);
    setBusy('add'); setError('');
    let url = '';
    try {
      url = adding.file ? await store(adding.file) : '';
      const r = await supabase.from('hr_documents').insert({
        employee_id: emp.id, doc_name: adding.name.trim(), doc_type: adding.type, number: adding.number.trim() || null,
        expiry_date: adding.expiry || null, file_url: url || null, status: statusOf(adding.expiry || null),
      }).select('id');
      if (r.error || !r.data?.length) throw new Error(r.error?.message || L('You may not have permission.', 'قد لا تملك الصلاحية.'));
      url = '';
      setAdding(null);
      notify(L('Document added', 'تمت إضافة الوثيقة'), L('It also appears on the Documents page.', 'تظهر أيضاً في صفحة الوثائق.'), 'success');
      await load();
    } catch (e: any) {
      const orphan = pathFromUrl(url);
      if (orphan) await deleteDocument(orphan);
      setError(`${L('Not saved', 'لم يتم الحفظ')}: ${e?.message || e}`);
    } finally { setBusy(''); }
  };

  const attach = async (doc: DocRow, file: File) => {
    const problem = tooLarge(file, isAr);
    if (problem) return setError(problem);
    setBusy(doc.id); setError('');
    let url = '';
    try {
      url = await store(file);
      const r = await supabase.from('hr_documents').update({ file_url: url }).eq('id', doc.id).select('id');
      if (r.error || !r.data?.length) throw new Error(r.error?.message || L('You may not have permission.', 'قد لا تملك الصلاحية.'));
      const old = pathFromUrl(doc.file_url);
      url = '';
      if (old) await deleteDocument(old);
      await load();
    } catch (e: any) {
      const orphan = pathFromUrl(url);
      if (orphan) await deleteDocument(orphan);
      setError(`${L('Not saved', 'لم يتم الحفظ')}: ${e?.message || e}`);
    } finally { setBusy(''); }
  };

  const remove = async (doc: DocRow) => {
    if (!(await hrConfirm({ message: L(`Delete "${doc.doc_name}" and its file? This cannot be undone.`, `حذف "${doc.doc_name}" وملفه؟ لا يمكن التراجع.`), confirmText: L('Delete', 'حذف'), tone: 'danger' }))) return;
    setError('');
    const r = await supabase.from('hr_documents').delete().eq('id', doc.id).select('id');
    if (r.error || !r.data?.length) return setError(L('Not deleted. You may not have permission.', 'لم يتم الحذف. قد لا تملك الصلاحية.'));
    const path = pathFromUrl(doc.file_url);
    if (path) await deleteDocument(path);
    await load();
  };

  const open = async (doc: DocRow, download: boolean) => {
    const url = doc.file_url || '';
    const path = pathFromUrl(url);
    let ok = true;
    if (path) ok = download ? await downloadDocument(path, doc.doc_name) : await openDocument(path);
    else if (url.startsWith('data:')) { const a = document.createElement('a'); a.href = url; a.download = doc.doc_name; a.click(); }
    else if (url) window.open(url, '_blank', 'noopener');
    if (!ok) setError(L('Could not open the file.', 'تعذر فتح الملف.'));
  };

  // Entries from the old list that were never made into a document record
  const older = (emp.oldDocuments || []).filter(o => !docs.some(d => d.doc_name === o.name && (d.expiry_date || '') === (o.expiry === 'N/A' ? '' : o.expiry)));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500">{L('These are the same records as the HR Documents page. Only HR and the manager can open the files.', 'هذه نفس سجلات صفحة وثائق الموارد البشرية. يفتح الملفات فقط الموارد البشرية والمدير.')}</p>
        <button type="button" onClick={() => { setError(''); setAdding({ type: DOC_TYPES[0].id, name: '', number: '', expiry: '', file: null }); }} className={`${primary} flex items-center gap-1.5`}><Plus size={14} />{L('Add document', 'إضافة وثيقة')}</button>
      </div>
      <input ref={picker} type="file" accept="image/*,application/pdf" className="hidden" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f && attachTo.current) attach(attachTo.current, f); }} />
      {(loadError || (error && !adding)) && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error || `${L('Could not load documents', 'تعذر تحميل الوثائق')}: ${loadError}`}</p>}

      <section className="rounded-xl border border-gray-200 bg-white">
        {loading ? <div className="py-8 text-center"><Loader2 size={18} className="inline animate-spin text-gray-400" /></div>
          : docs.length === 0 ? <EmptyNote text={L('No documents yet. Add the Civil ID, passport or residency card.', 'لا توجد وثائق بعد. أضف البطاقة المدنية أو الجواز أو بطاقة الإقامة.')} />
          : (
            <ul className="divide-y divide-gray-100">
              {docs.map(doc => {
                const ex = expiryText(doc.expiry_date || undefined, isAr);
                return (
                  <li key={doc.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-gray-900">{doc.doc_name}{ex && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONES[ex.tone]}`}>{ex.text}</span>}</p>
                      <p className="text-xs text-gray-500">{[typeName(doc.doc_type), doc.number, doc.expiry_date && `${L('Expires', 'ينتهي')} ${doc.expiry_date.slice(0, 10)}`, !doc.file_url && L('No file attached', 'لا يوجد ملف')].filter(Boolean).join(' · ')}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {doc.file_url && !doc.file_url.startsWith('data:') && <button type="button" onClick={() => open(doc, false)} className={`${ghost} flex items-center gap-1 !px-2.5 text-xs`}><Eye size={13} />{L('View', 'عرض')}</button>}
                      {doc.file_url && <button type="button" onClick={() => open(doc, true)} className={`${ghost} flex items-center gap-1 !px-2.5 text-xs`}><Download size={13} />{L('Download', 'تنزيل')}</button>}
                      <button type="button" disabled={!!busy} onClick={() => { attachTo.current = doc; picker.current?.click(); }} className={`${ghost} flex items-center gap-1 !px-2.5 text-xs`}><Paperclip size={13} />{busy === doc.id ? L('Uploading…', 'جارٍ الرفع…') : doc.file_url ? L('Replace', 'استبدال') : L('Attach file', 'إرفاق ملف')}</button>
                      <button type="button" aria-label={L('Delete', 'حذف')} onClick={() => remove(doc)} className="cursor-pointer p-1 text-gray-400 hover:text-red-700"><Trash2 size={15} /></button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
      </section>

      {older.length > 0 && (
        <Section title={L('Older entries (kept from the old list)', 'سجلات أقدم (من القائمة القديمة)')}>
          <ul className="divide-y divide-gray-100 text-sm">
            {older.map((o, i) => <li key={i} className="py-2.5"><span className="font-medium text-gray-700">{o.name}</span> <span className="text-xs text-gray-500">· {o.type}{o.expiry && o.expiry !== 'N/A' ? ` · ${o.expiry}` : ''}</span></li>)}
          </ul>
          <p className="pb-2 text-xs text-gray-400">{L('These have no file. Add them again above if you still need them.', 'ليس لها ملفات. أضفها من جديد أعلاه إن احتجتها.')}</p>
        </Section>
      )}

      {adding && (
        <Modal isAr={isAr} title={L('Add document', 'إضافة وثيقة')} onClose={() => setAdding(null)}
          footer={<><button type="button" onClick={() => setAdding(null)} className={ghost}>{L('Cancel', 'إلغاء')}</button><button type="button" disabled={busy === 'add'} onClick={add} className={primary}>{busy === 'add' ? L('Saving…', 'جارٍ الحفظ…') : L('Save', 'حفظ')}</button></>}>
          <label className="block text-sm text-gray-600">{L('Type', 'النوع')}
            <select value={adding.type} onChange={e => setAdding({ ...adding, type: e.target.value, name: adding.name || typeName(e.target.value) })} className={field}>{DOC_TYPES.map(t => <option key={t.id} value={t.id}>{typeName(t.id)}</option>)}</select>
          </label>
          <label className="block text-sm text-gray-600">{L('Title', 'العنوان')}<input value={adding.name} onChange={e => setAdding({ ...adding, name: e.target.value })} className={field} /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm text-gray-600">{L('Document number', 'رقم الوثيقة')}<input value={adding.number} onChange={e => setAdding({ ...adding, number: e.target.value })} className={field} /></label>
            <label className="block text-sm text-gray-600">{L('Expiry date', 'تاريخ الانتهاء')}<input type="date" value={adding.expiry} onChange={e => setAdding({ ...adding, expiry: e.target.value })} className={field} /></label>
          </div>
          <label className="block text-sm text-gray-600">{L('File (optional)', 'الملف (اختياري)')}<input type="file" accept="image/*,application/pdf" onChange={e => setAdding({ ...adding, file: e.target.files?.[0] || null })} className="mt-1 block w-full text-sm" /></label>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        </Modal>
      )}
    </div>
  );
}

// ── History: promotions and transfers on the file, rewards and warnings from the Disciplinary records ──
type Rec = { id: string; type: 'Reward' | 'Disciplinary'; action_type: string; reason: string; amount_or_penalty: string | null; record_date: string | null; issued_by: string | null; created_at: string };
type Entry = { key: string; kind: 'promotion' | 'transfer' | 'reward' | 'disciplinary'; older?: boolean; date: string; title: string; detail: string; recId?: string };

function HistoryTab({ emp, isAr, L, myName, onPatch, saveHrFields, notify }: {
  emp: FileEmployee; isAr: boolean; L: (en: string, ar: string) => string; myName: string; onPatch: Props['onPatch']; saveHrFields: Props['saveHrFields']; notify: Props['notify'];
}) {
  const [recs, setRecs] = useState<Rec[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [filter, setFilter] = useState<'all' | 'career' | 'reward' | 'disciplinary'>('all');
  const [adding, setAdding] = useState<null | { category: 'promotion' | 'transfer' | 'Reward' | 'Disciplinary'; action: string; title: string; to: string; amount: string; date: string }>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const REWARDS = ['Cash Bonus', 'Appreciation Letter', 'Employee of the Month'];
  const PENALTIES = ['Written Warning', 'Verbal Warning', 'Salary Deduction', 'Suspension'];
  const actionName = (a: string) => ({
    'Cash Bonus': L('Cash bonus', 'مكافأة نقدية'), 'Appreciation Letter': L('Appreciation letter', 'خطاب شكر وتقدير'), 'Employee of the Month': L('Employee of the month', 'موظف الشهر'),
    'Written Warning': L('Written warning', 'إنذار كتابي'), 'Verbal Warning': L('Verbal warning', 'تنبيه شفهي'), 'Salary Deduction': L('Salary deduction', 'خصم من الراتب'), 'Suspension': L('Suspension', 'إيقاف مؤقت'),
  } as Record<string, string>)[a] || a;

  const load = useCallback(async () => {
    const r = await supabase.from('hr_disciplinary').select('*').eq('employee_id', emp.id).order('record_date', { ascending: false });
    setLoadError(r.error ? r.error.message : '');
    if (!r.error) setRecs((r.data || []) as Rec[]);
    setLoading(false);
  }, [emp.id]);

  useEffect(() => {
    load();
    const channel = supabase.channel(`file_disc_${emp.id}`).on('postgres_changes', { event: '*', schema: 'public', table: 'hr_disciplinary' }, () => load()).subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [load, emp.id]);

  const entries: Entry[] = useMemo(() => [
    ...(emp.promotions || []).map((p, i): Entry => ({ key: `p${i}`, kind: 'promotion', date: p.date || '', title: L('Promotion', 'ترقية'), detail: `${p.from || '-'} → ${p.to || '-'}` })),
    ...(emp.transfers || []).map((t, i): Entry => ({ key: `t${i}`, kind: 'transfer', date: t.date || '', title: L('Department transfer', 'نقل قسم'), detail: `${t.fromDept || '-'} → ${t.toDept || '-'}` })),
    ...recs.map((r): Entry => ({
      key: `r${r.id}`, kind: r.type === 'Reward' ? 'reward' : 'disciplinary', recId: r.id, date: (r.record_date || r.created_at || '').slice(0, 10),
      title: actionName(r.action_type), detail: [r.reason, r.amount_or_penalty, r.issued_by && `${L('By', 'بواسطة')} ${r.issued_by}`].filter(Boolean).join(' · '),
    })),
    ...(emp.bonuses || []).map((b, i): Entry => ({ key: `ob${i}`, kind: 'reward', older: true, date: b.date || '', title: L('Bonus', 'مكافأة'), detail: [b.reason, b.amount].filter(Boolean).join(' · ') })),
    ...(emp.disciplinaries || []).map((d, i): Entry => ({ key: `od${i}`, kind: 'disciplinary', older: true, date: d.date || '', title: d.action || L('Warning', 'إنذار'), detail: d.reason || '' })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ].sort((a, b) => b.date.localeCompare(a.date)), [emp.promotions, emp.transfers, emp.bonuses, emp.disciplinaries, recs, isAr]);

  const shown = entries.filter(e => filter === 'all' || (filter === 'career' ? ['promotion', 'transfer'].includes(e.kind) : e.kind === filter));
  const count = (k: Entry['kind'][]) => entries.filter(e => k.includes(e.kind)).length;
  const kindStyle: Record<Entry['kind'], string> = { promotion: 'bg-blue-50 text-blue-700', transfer: 'bg-blue-50 text-blue-700', reward: 'bg-emerald-50 text-emerald-700', disciplinary: 'bg-red-50 text-red-700' };
  const kindName: Record<Entry['kind'], string> = { promotion: L('Career', 'مسار وظيفي'), transfer: L('Career', 'مسار وظيفي'), reward: L('Reward', 'مكافأة'), disciplinary: L('Warning', 'جزاء') };

  const save = async () => {
    if (!adding) return;
    setSaving(true); setError('');
    try {
      if (adding.category === 'promotion' || adding.category === 'transfer') {
        const to = adding.to.trim();
        if (!to) throw new Error(adding.category === 'promotion' ? L('Type the new position.', 'اكتب المسمى الجديد.') : L('Type the new department.', 'اكتب القسم الجديد.'));
        if (adding.category === 'promotion') {
          const list = [...(emp.promotions || []), { from: emp.role, to, date: adding.date }];
          await saveHrFields(emp, { promotions: list, role: to });
          onPatch(emp.id, { promotions: list, role: to });
        } else {
          const list = [...(emp.transfers || []), { fromDept: emp.dept, toDept: to, date: adding.date }];
          await saveHrFields(emp, { transfers: list, dept: to });
          onPatch(emp.id, { transfers: list, dept: to });
        }
      } else {
        if (!adding.title.trim()) throw new Error(L('Type the reason.', 'اكتب السبب.'));
        const r = await supabase.from('hr_disciplinary').insert({
          employee_id: emp.id, type: adding.category, action_type: adding.action, reason: adding.title.trim(),
          amount_or_penalty: adding.amount.trim() || null, record_date: adding.date || todayStr(), issued_by: myName || null,
        }).select('id');
        if (r.error || !r.data?.length) throw new Error(r.error?.message || L('You may not have permission.', 'قد لا تملك الصلاحية.'));
        await load();
      }
      setAdding(null);
      notify(L('Record added', 'تمت إضافة السجل'), adding.category === 'Reward' || adding.category === 'Disciplinary' ? L('It also appears on the Disciplinary page.', 'يظهر أيضاً في صفحة الجزاءات والمكافآت.') : L('The file was updated.', 'تم تحديث الملف.'), 'success');
    } catch (e: any) {
      setError(e?.message || L('Not saved', 'لم يتم الحفظ'));
    } finally { setSaving(false); }
  };

  const remove = async (id: string) => {
    if (!(await hrConfirm({ message: L('Delete this record? It is also removed from the Disciplinary page.', 'حذف هذا السجل؟ سيُحذف أيضاً من صفحة الجزاءات والمكافآت.'), confirmText: L('Delete', 'حذف'), tone: 'danger' }))) return;
    const r = await supabase.from('hr_disciplinary').delete().eq('id', id).select('id');
    if (r.error || !r.data?.length) return notify(L('Not deleted', 'لم يتم الحذف'), r.error?.message || L('You may not have permission.', 'قد لا تملك الصلاحية.'), 'error');
    await load();
  };

  const categories: { id: NonNullable<typeof adding>['category']; label: string }[] = [
    { id: 'promotion', label: L('Promotion', 'ترقية') }, { id: 'transfer', label: L('Department transfer', 'نقل قسم') },
    { id: 'Reward', label: L('Reward or bonus', 'مكافأة') }, { id: 'Disciplinary', label: L('Warning or penalty', 'جزاء أو إنذار') },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {([['all', L('All', 'الكل'), entries.length], ['career', L('Promotions & transfers', 'الترقيات والنقل'), count(['promotion', 'transfer'])], ['reward', L('Rewards', 'المكافآت'), count(['reward'])], ['disciplinary', L('Warnings', 'الجزاءات'), count(['disciplinary'])]] as const).map(([id, label, n]) => (
            <button key={id} type="button" onClick={() => setFilter(id)} className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium ${filter === id ? 'border-[#A11212] bg-red-50 text-[#A11212]' : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'}`}>{label} <span className="text-gray-400">{n}</span></button>
          ))}
        </div>
        <button type="button" onClick={() => { setError(''); setAdding({ category: 'promotion', action: REWARDS[0], title: '', to: '', amount: '', date: todayStr() }); }} className={`${primary} flex items-center gap-1.5`}><Plus size={14} />{L('Add record', 'إضافة سجل')}</button>
      </div>
      <p className="text-xs text-gray-400">{L('Rewards and warnings are the same records as the Disciplinary page.', 'المكافآت والجزاءات هي نفس سجلات صفحة الجزاءات والمكافآت.')}</p>
      {loadError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{L('Could not load records', 'تعذر تحميل السجلات')}: {loadError}</p>}

      <section className="rounded-xl border border-gray-200 bg-white">
        {loading ? <div className="py-8 text-center"><Loader2 size={18} className="inline animate-spin text-gray-400" /></div>
          : shown.length === 0 ? <EmptyNote text={entries.length ? L('Nothing in this filter.', 'لا شيء في هذا الفلتر.') : L('No records yet. A clean file.', 'لا توجد سجلات بعد. ملف نظيف.')} />
          : (
            <ul className="divide-y divide-gray-100">
              {shown.map(e => (
                <li key={e.key} className="flex items-start justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-gray-900">
                      {e.title}
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${kindStyle[e.kind]}`}>{kindName[e.kind]}</span>
                      {e.older && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500">{L('Older entry', 'سجل قديم')}</span>}
                    </p>
                    <p className="mt-0.5 text-sm text-gray-600">{e.detail}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="text-xs text-gray-500">{e.date || '-'}</span>
                    {e.recId && <button type="button" aria-label={L('Delete', 'حذف')} onClick={() => remove(e.recId!)} className="cursor-pointer text-gray-400 hover:text-red-700"><Trash2 size={14} /></button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
      </section>

      {adding && (
        <Modal isAr={isAr} title={L('Add record', 'إضافة سجل')} onClose={() => setAdding(null)}
          footer={<><button type="button" onClick={() => setAdding(null)} className={ghost}>{L('Cancel', 'إلغاء')}</button><button type="button" disabled={saving} onClick={save} className={primary}>{saving ? L('Saving…', 'جارٍ الحفظ…') : L('Save', 'حفظ')}</button></>}>
          <label className="block text-sm text-gray-600">{L('Kind of record', 'نوع السجل')}
            <select value={adding.category} onChange={e => { const c = e.target.value as typeof adding.category; setAdding({ ...adding, category: c, action: c === 'Reward' ? REWARDS[0] : PENALTIES[0] }); }} className={field}>
              {categories.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
          {adding.category === 'promotion' && <p className="text-sm text-gray-500">{L('From', 'من')}: <b>{emp.role || '-'}</b>. {L('The position on the file changes to the new one.', 'سيتغير المسمى في الملف إلى الجديد.')}</p>}
          {adding.category === 'transfer' && <p className="text-sm text-gray-500">{L('From', 'من')}: <b>{emp.dept || '-'}</b>. {L('The department on the file changes to the new one.', 'سيتغير القسم في الملف إلى الجديد.')}</p>}
          {(adding.category === 'promotion' || adding.category === 'transfer') ? (
            <label className="block text-sm text-gray-600">{adding.category === 'promotion' ? L('New position', 'المسمى الجديد') : L('New department', 'القسم الجديد')}<input value={adding.to} onChange={e => setAdding({ ...adding, to: e.target.value })} className={field} /></label>
          ) : (
            <>
              <label className="block text-sm text-gray-600">{L('Type', 'النوع')}
                <select value={adding.action} onChange={e => setAdding({ ...adding, action: e.target.value })} className={field}>{(adding.category === 'Reward' ? REWARDS : PENALTIES).map(a => <option key={a} value={a}>{actionName(a)}</option>)}</select>
              </label>
              <label className="block text-sm text-gray-600">{L('Reason', 'السبب')}<textarea rows={2} value={adding.title} onChange={e => setAdding({ ...adding, title: e.target.value })} className={`${field} resize-none`} /></label>
              <label className="block text-sm text-gray-600">{L('Amount or penalty (optional)', 'المبلغ أو العقوبة (اختياري)')}<input value={adding.amount} onChange={e => setAdding({ ...adding, amount: e.target.value })} placeholder="e.g. 50 OMR" className={field} /></label>
            </>
          )}
          <label className="block text-sm text-gray-600">{L('Date', 'التاريخ')}<input type="date" value={adding.date} onChange={e => setAdding({ ...adding, date: e.target.value })} className={field} /></label>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        </Modal>
      )}
    </div>
  );
}
