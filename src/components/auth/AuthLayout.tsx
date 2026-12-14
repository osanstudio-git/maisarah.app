import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import LanguageSwitcher from '../LanguageSwitcher';

/** Decorative side of the sign-in screens (computer only): brand red with an eight-point star lattice. */
const BrandPanel = ({ isAr }: { isAr: boolean }) => (
  <aside className="hidden lg:block lg:w-1/2 lg:sticky lg:top-0 lg:h-screen relative overflow-hidden bg-gradient-to-br from-[#A01020] via-[#850c1a] to-[#4d0710] text-white">
    <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
      <defs>
        <pattern id="auth-stars" width="96" height="96" patternUnits="userSpaceOnUse">
          <g fill="none" stroke="white" strokeWidth="1">
            <rect x="24" y="24" width="48" height="48" />
            <rect x="24" y="24" width="48" height="48" transform="rotate(45 48 48)" />
            <path d="M0 48H14M82 48H96M48 0V14M48 82V96" />
            <circle cx="48" cy="48" r="9" />
          </g>
        </pattern>
        <radialGradient id="auth-fade" cx="50%" cy="45%" r="75%">
          <stop offset="0%" stopColor="white" stopOpacity="0.05" />
          <stop offset="100%" stopColor="white" stopOpacity="0.2" />
        </radialGradient>
        <mask id="auth-mask"><rect width="100%" height="100%" fill="url(#auth-fade)" /></mask>
      </defs>
      <rect width="100%" height="100%" fill="url(#auth-stars)" mask="url(#auth-mask)" />
    </svg>
    <div className="absolute -bottom-40 -end-32 h-[28rem] w-[28rem] rounded-full border border-white/15" />
    <div className="absolute -bottom-24 -end-16 h-72 w-72 rounded-full border border-white/15" />

    <div className="relative flex h-full flex-col justify-center px-12 xl:px-20">
      <p className="text-5xl xl:text-6xl font-black leading-tight">{isAr ? 'ميسرة' : 'Maisarah'}</p>
      <p className="mt-3 text-lg xl:text-xl font-bold text-red-100">
        {isAr ? 'للتدقيق والاستشارات المالية' : 'Auditing & Financial Consultant'}
      </p>
      <div className="my-8 h-1 w-16 rounded-full bg-white/70" />
      <p className="max-w-md text-base leading-relaxed text-red-50/90">
        {isAr ? 'حساباتك ومستنداتك وخدماتك في بوابة آمنة واحدة.' : 'Your accounts, documents and services in one secure portal.'}
      </p>
      <ul className="mt-8 flex flex-wrap gap-2">
        {(isAr ? ['التدقيق', 'الضرائب', 'مسك الدفاتر'] : ['Audit', 'Tax', 'Bookkeeping']).map(item => (
          <li key={item} className="rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-sm font-bold">{item}</li>
        ))}
      </ul>
    </div>
  </aside>
);

/** Full-screen sign-in layout: form on the reading-start side, brand panel on the other. */
export default function AuthLayout({ isAr, children }: { isAr: boolean; children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex bg-white" dir={isAr ? 'rtl' : 'ltr'}>
      <main className="flex w-full lg:w-1/2 flex-col px-6 py-6 sm:px-10">
        <div className="flex justify-end">
          <LanguageSwitcher />
        </div>
        <div className="m-auto w-full max-w-sm py-6">
          <img src="/logo.png" alt="Maisarah" className="mx-auto h-32 object-contain" />
          {children}
        </div>
        <p className="text-center text-xs text-gray-400">© {new Date().getFullYear()} {isAr ? 'ميسرة' : 'Maisarah'}</p>
      </main>
      <BrandPanel isAr={isAr} />
    </div>
  );
}

export const authButton = 'w-full rounded-xl bg-brand-dark py-3.5 text-sm font-bold text-white transition hover:bg-red-800 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer';

export const Spinner = () => <span className="h-5 w-5 rounded-full border-2 border-white/30 border-t-white animate-spin" />;

interface AuthFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  icon: React.ElementType;
  /** Shown beside the label, e.g. "Forgot password?" */
  aside?: React.ReactNode;
}

export function AuthField({ label, icon: Icon, aside, type, id, ...input }: AuthFieldProps) {
  const [show, setShow] = useState(false);
  const isPassword = type === 'password';
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm font-bold text-gray-700">{label}</label>
        {aside}
      </div>
      <div className="relative">
        <Icon size={18} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          {...input}
          id={id}
          type={isPassword && show ? 'text' : type}
          className={`w-full rounded-xl border border-gray-300 bg-white py-3 ps-11 ${isPassword ? 'pe-11' : 'pe-4'} text-base outline-none transition focus:border-brand-dark focus:ring-4 focus:ring-red-900/10`}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setShow(!show)}
            aria-label={show ? 'Hide password' : 'Show password'}
            className="absolute end-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-gray-400 hover:text-gray-700"
          >
            {show ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        )}
      </div>
    </div>
  );
}
