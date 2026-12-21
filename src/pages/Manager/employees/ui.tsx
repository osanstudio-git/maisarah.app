import { waNumber } from '../../../utils/whatsapp';
import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { ROLES } from './data';
import { getDepartmentById } from '../../../config/departments';
import { serviceDepartment } from '../../../utils/assignWork';
import { SERVICE_DEPARTMENT_IDS } from '../../../utils/serviceCatalog';

export const input =
  'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-[#A11212] disabled:bg-gray-50 disabled:text-gray-500';
export const primaryButton =
  'cursor-pointer rounded-lg bg-[#A11212] px-4 py-2 text-sm font-semibold text-white hover:bg-[#8a0f0f] disabled:cursor-not-allowed disabled:opacity-50';
export const plainButton =
  'cursor-pointer rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50';

export function Modal({ title, isAr, onClose, footer, children, scrollKey }: {
  /** When this value changes the window scrolls back to the top */
  scrollKey?: unknown;
  title: React.ReactNode;
  isAr: boolean;
  onClose: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => { body.current?.scrollTo({ top: 0 }); }, [scrollKey]);
  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 p-4">
      <div role="dialog" aria-modal="true" className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-xl bg-white shadow-xl">
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-3">
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label={isAr ? 'إغلاق' : 'Close'} className="cursor-pointer rounded-lg p-1.5 text-gray-400 hover:bg-gray-100">
            <X size={18} />
          </button>
        </div>
        <div ref={body} className="flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-gray-100 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-gray-500">{label}</span>
      {children}
    </label>
  );
}

/** Catches a crash inside a window and shows the real error, instead of the window silently vanishing */
export class WindowGuard extends React.Component<{ isAr: boolean; onClose: () => void; children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('Employee window crashed:', error); }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { isAr, onClose } = this.props;
    return (
      <Modal
        title={isAr ? 'حدث خطأ' : 'Something went wrong'}
        isAr={isAr}
        onClose={onClose}
        footer={<button type="button" className={primaryButton} onClick={onClose}>{isAr ? 'إغلاق' : 'Close'}</button>}
      >
        <p className="mb-2 text-sm text-gray-700">{isAr ? 'تعذر عرض هذه النافذة. أرسل هذا النص للمطور:' : 'This window could not be shown. Please send this text to the developer:'}</p>
        <pre className="whitespace-pre-wrap break-words rounded-lg bg-red-50 p-3 text-xs text-red-700">{error.message}{'\n'}{(error.stack || '').split('\n').slice(1, 6).join('\n')}</pre>
      </Modal>
    );
  }
}

export const ErrorBox = ({ text }: { text: string }) =>
  text ? <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm font-medium text-red-700">{text}</p> : null;

/** Departments a person works in besides the main one */
export function AlsoWorksIn({ main, value, isAr, onChange }: {
  main: string;
  value: string[];
  isAr: boolean;
  onChange: (value: string[]) => void;
}) {
  const mainId = serviceDepartment(main);
  return (
    <div>
      <span className="mb-1 block text-xs font-medium text-gray-500">{isAr ? 'يعمل أيضاً في' : 'Also works in'}</span>
      <div className="flex flex-wrap gap-2">
        {SERVICE_DEPARTMENT_IDS.filter(id => id !== mainId).map(id => (
          <label key={id} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs text-gray-700">
            <input
              type="checkbox"
              className="accent-[#A11212]"
              checked={value.includes(id)}
              onChange={e => onChange(e.target.checked ? [...value, id] : value.filter(x => x !== id))}
            />
            {isAr ? getDepartmentById(id)?.name_ar || id : getDepartmentById(id)?.name || id}
          </label>
        ))}
      </div>
    </div>
  );
}

/** Main access role plus any extra portals */
export function AccessPicker({ role, extraRoles, isAr, onChange }: {
  role: string;
  extraRoles: string[];
  isAr: boolean;
  onChange: (role: string, extraRoles: string[]) => void;
}) {
  return (
    <div className="space-y-3">
      <Field label={isAr ? 'الصلاحية الأساسية' : 'Main access'}>
        <select className={input} value={role} onChange={e => onChange(e.target.value, extraRoles.filter(r => r !== e.target.value))}>
          {ROLES.map(r => <option key={r.id} value={r.id}>{isAr ? r.ar : r.en}</option>)}
        </select>
      </Field>
      <div>
        <span className="mb-1 block text-xs font-medium text-gray-500">{isAr ? 'بوابات إضافية' : 'Also allow these portals'}</span>
        <div className="flex flex-wrap gap-2">
          {ROLES.filter(r => r.id !== role).map(r => (
            <label key={r.id} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs text-gray-700">
              <input
                type="checkbox"
                className="accent-[#A11212]"
                checked={extraRoles.includes(r.id)}
                onChange={e => onChange(role, e.target.checked ? [...extraRoles, r.id] : extraRoles.filter(x => x !== r.id))}
              />
              {isAr ? r.ar : r.en}
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}

export interface Login {
  name: string;
  email: string;
  password: string;
  phone: string;
  note?: string;
}

/** Login details, shown only after they have been confirmed to work */
export function LoginDetails({ login, isAr, onClose }: { login: Login; isAr: boolean; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/login`;
  const text = `Hi ${login.name},\n\nYour Maisarah portal account is ready.\nLogin: ${url}\nEmail: ${login.email}\nPassword: ${login.password}`;
  const phone = waNumber(login.phone);

  return (
    <Modal
      title={isAr ? 'بيانات الدخول' : 'Login details'}
      isAr={isAr}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className={plainButton}
            onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}
          >
            <span className="flex items-center gap-1.5">
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? (isAr ? 'تم النسخ' : 'Copied') : (isAr ? 'نسخ' : 'Copy')}
            </span>
          </button>
          {phone && (
            <a className={plainButton} target="_blank" rel="noreferrer" href={`https://wa.me/${phone}?text=${encodeURIComponent(text)}`}>
              WhatsApp
            </a>
          )}
          <button type="button" className={primaryButton} onClick={onClose}>{isAr ? 'تم' : 'Done'}</button>
        </>
      }
    >
      {login.note && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{login.note}</p>}
      <dl className="space-y-2">
        {[
          [isAr ? 'الرابط' : 'Login page', url],
          [isAr ? 'البريد' : 'Email', login.email],
          [isAr ? 'كلمة المرور' : 'Password', login.password],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg bg-gray-50 p-3">
            <dt className="text-xs text-gray-500">{label}</dt>
            <dd className="select-all break-all text-sm font-semibold text-gray-900" dir="ltr">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-gray-500">
        {isAr ? 'لن تظهر كلمة المرور مرة أخرى.' : 'The password is not shown again, so send it to them now.'}
      </p>
    </Modal>
  );
}
