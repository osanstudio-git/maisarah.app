import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, Lock, X } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { checkNewPassword, currentPasswordIsRight, passwordErrorText, passwordRules } from '../utils/password';

interface Props { email: string; isAr: boolean; onClose: () => void }

/** One password box with a show / hide button */
function PasswordField({ label, value, onChange, autoComplete, isAr, autoFocus }: {
  label: string; value: string; onChange: (v: string) => void; autoComplete: string; isAr: boolean; autoFocus?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label className="mb-1.5 block text-xs font-semibold text-gray-600">{label}</label>
      <div className="relative">
        <Lock size={17} className={`absolute top-1/2 -translate-y-1/2 text-gray-400 ${isAr ? 'right-3.5' : 'left-3.5'}`} />
        <input
          type={show ? 'text' : 'password'}
          required
          autoFocus={autoFocus}
          autoComplete={autoComplete}
          value={value}
          onChange={e => onChange(e.target.value)}
          className="w-full rounded-xl border border-gray-300 bg-white py-3 pl-11 pr-11 text-sm outline-none focus:border-[#A11212]"
        />
        <button
          type="button"
          onClick={() => setShow(!show)}
          aria-label={show ? (isAr ? 'إخفاء' : 'Hide') : (isAr ? 'إظهار' : 'Show')}
          className={`absolute top-1/2 -translate-y-1/2 rounded-lg p-1 text-gray-400 hover:text-gray-700 cursor-pointer ${isAr ? 'left-3' : 'right-3'}`}
        >
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </div>
  );
}

export default function ChangePasswordModal({ email, isAr, onClose }: Props) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [busy, onClose]);

  const rules = passwordRules(password, isAr);
  const matches = confirm.length > 0 && password === confirm;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const problem = checkNewPassword(password, confirm, isAr);
    if (problem) return setError(problem);
    if (password === current) return setError(L('The new password must be different from the current one.', 'يجب أن تختلف كلمة المرور الجديدة عن الحالية.'));

    setBusy(true);
    try {
      const right = await currentPasswordIsRight(email, current);
      if (right === false) { setError(L('The current password is not correct.', 'كلمة المرور الحالية غير صحيحة.')); return; }
      if (right === 'unknown') { setError(L('Could not check the current password. Try again in a minute.', 'تعذر التحقق من كلمة المرور الحالية. حاول بعد دقيقة.')); return; }

      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;

      // everyone else logged in with this account is signed out
      await supabase.auth.signOut({ scope: 'others' }).catch(() => undefined);
      setDone(true);
      setTimeout(onClose, 2000);
    } catch (err: any) {
      console.error('Password update notice:', err);
      setError(passwordErrorText(err, isAr));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}
    >
      <div className="relative w-full max-w-md rounded-2xl border border-gray-100 bg-white p-6 shadow-2xl sm:p-7" dir={isAr ? 'rtl' : 'ltr'} role="dialog" aria-modal="true">
        <button type="button" onClick={onClose} aria-label={L('Close', 'إغلاق')} className={`absolute top-4 rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 cursor-pointer ${isAr ? 'left-4' : 'right-4'}`}>
          <X size={18} />
        </button>

        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-50 text-[#A11212]"><KeyRound size={22} /></span>
          <div>
            <h3 className="text-lg font-bold text-gray-900">{L('Change password', 'تغيير كلمة المرور')}</h3>
            <p className="text-xs text-gray-500">{L('Other devices will be signed out.', 'سيتم تسجيل الخروج من الأجهزة الأخرى.')}</p>
          </div>
        </div>

        {done ? (
          <div className="space-y-2 py-6 text-center">
            <CheckCircle2 size={40} className="mx-auto text-emerald-600" />
            <p className="text-sm font-bold text-gray-900">{L('Password updated', 'تم تحديث كلمة المرور')}</p>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
                <AlertTriangle size={15} className="mt-0.5 shrink-0" /><span>{error}</span>
              </div>
            )}

            <PasswordField label={L('Current password', 'كلمة المرور الحالية')} value={current} onChange={setCurrent} autoComplete="current-password" isAr={isAr} autoFocus />
            <PasswordField label={L('New password', 'كلمة المرور الجديدة')} value={password} onChange={setPassword} autoComplete="new-password" isAr={isAr} />

            <ul className="space-y-1">
              {[...rules, { ok: matches, text: L('Both new passwords match', 'كلمتا المرور متطابقتان') }].map(r => (
                <li key={r.text} className={`flex items-center gap-2 text-xs ${r.ok ? 'text-emerald-700' : 'text-gray-400'}`}>
                  <span className={`flex h-4 w-4 items-center justify-center rounded-full ${r.ok ? 'bg-emerald-100' : 'bg-gray-100'}`}>
                    {r.ok && <Check size={11} strokeWidth={3} />}
                  </span>
                  {r.text}
                </li>
              ))}
            </ul>

            <PasswordField label={L('Confirm new password', 'تأكيد كلمة المرور الجديدة')} value={confirm} onChange={setConfirm} autoComplete="new-password" isAr={isAr} />

            <div className="flex gap-3 pt-1">
              <button type="button" onClick={onClose} disabled={busy} className="flex-1 rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-600 hover:bg-gray-50 cursor-pointer disabled:opacity-50">
                {L('Cancel', 'إلغاء')}
              </button>
              <button type="submit" disabled={busy} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#A11212] px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-800 cursor-pointer disabled:opacity-60">
                {busy && <Loader2 size={15} className="animate-spin" />}
                {busy ? L('Saving…', 'جارٍ الحفظ…') : L('Update password', 'تحديث كلمة المرور')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
