import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { X, MailCheck, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../lib/supabaseClient';
import PhoneInputWithCode from '../common/PhoneInputWithCode';
import { keepEventToBook } from '../../utils/clubSignIn';

export type ClubModalMode = 'join' | 'login';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: ClubModalMode;
  referralCode?: string;
  /** An event the visitor wants a seat for: booked right after they sign in */
  bookEventId?: string;
  /** Shown above the form, e.g. why an emailed link did not work */
  notice?: string;
  /** Email to fill in, e.g. what was typed on the login page */
  initialEmail?: string;
  /** Where to go after signing in (default /client). /login sends each role to its own home. */
  afterSignInPath?: string;
}

const RESEND_SECONDS = 60;

const INTERESTS = [
  { value: 'Tax & VAT', ar: 'الضرائب والقيمة المضافة' },
  { value: 'Audit', ar: 'التدقيق' },
  { value: 'Bookkeeping', ar: 'مسك الدفاتر' },
  { value: 'Company setup', ar: 'تأسيس الشركات' },
  { value: 'Business advisory', ar: 'الاستشارات التجارية' },
];

const input = 'w-full rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#A11212]';
const label = 'mb-1 block text-xs font-semibold text-gray-700';

/** Join the Business Club, or sign back in. No password: a 6-digit code (and a backup link) is sent by email. */
export const ClubInboundRegisterModal: React.FC<Props> = ({ isOpen, onClose, initialMode = 'join', referralCode, bookEventId, notice, initialEmail, afterSignInPath = '/client' }) => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);

  const [mode, setMode] = useState<ClubModalMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [company, setCompany] = useState('');
  const [interest, setInterest] = useState(INTERESTS[0].value);
  const [agreed, setAgreed] = useState(false);
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait(wait - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  useEffect(() => {
    if (!isOpen) return;
    setMode(initialMode);
    setSent(false);
    setCode('');
    setError('');
    if (initialEmail) setEmail(initialEmail);
  }, [isOpen, initialMode, initialEmail]);

  if (!isOpen) return null;

  const destination = `${window.location.origin}${afterSignInPath}${bookEventId ? `?book=${bookEventId}` : ''}`;
  const cleanEmail = email.trim().toLowerCase();

  const sendLink = async () => {
    const { error: otpError } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: {
        emailRedirectTo: destination,
        // Signing in must not create accounts; only joining does
        shouldCreateUser: mode === 'join',
        data: mode === 'join' ? { full_name: name.trim(), role: 'client', club_signup: 'true' } : undefined,
      },
    });
    if (otpError) throw otpError;
    keepEventToBook(bookEventId);
    setWait(RESEND_SECONDS);
  };

  const resend = async () => {
    setBusy(true);
    setError('');
    try {
      await sendLink();
      setCode('');
    } catch (err: any) {
      setError(/rate limit|security purposes/i.test(err?.message || '')
        ? L('Please wait a minute, then try again.', 'يرجى الانتظار دقيقة ثم المحاولة مرة أخرى.')
        : L('The email could not be sent. Please try again.', 'تعذر إرسال البريد. يرجى المحاولة مرة أخرى.'));
    } finally {
      setBusy(false);
    }
  };

  const changeEmail = () => {
    setSent(false);
    setCode('');
    setError('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'join') {
        const { error: joinError } = await supabase.rpc('club_join', {
          p_full_name: name.trim(),
          p_email: cleanEmail,
          p_phone: phone,
          p_company: company.trim() || null,
          p_interest: interest,
          p_ref: referralCode || null,
        });
        if (joinError) throw joinError;
      }
      await sendLink();
      setSent(true);
    } catch (err: any) {
      const message: string = err?.message || '';
      if (/signups not allowed|user not found/i.test(message)) {
        setError(L('No account found for this email. Please join first.', 'لا يوجد حساب بهذا البريد. يرجى الانضمام أولاً.'));
      } else if (/rate limit|security purposes/i.test(message)) {
        setError(L('Please wait a minute, then try again.', 'يرجى الانتظار دقيقة ثم المحاولة مرة أخرى.'));
      } else {
        setError(L('Something went wrong. Please try again.', 'حدث خطأ. يرجى المحاولة مرة أخرى.') + (message ? ` (${message})` : ''));
      }
    } finally {
      setBusy(false);
    }
  };

  const checkCode = async (token: string) => {
    if (busy || token.length < 6) return;
    setBusy(true);
    setError('');
    const { error: codeError } = await supabase.auth.verifyOtp({ email: cleanEmail, token, type: 'email' });
    if (codeError) {
      setError(L('That code is wrong or has expired. Please try again.', 'الرمز غير صحيح أو منتهي الصلاحية. حاول مرة أخرى.'));
      setCode('');
      setBusy(false);
      window.setTimeout(() => document.getElementById('club-code')?.focus(), 0);
      return;
    }
    window.location.href = destination;
  };

  const verifyCode = (e: React.FormEvent) => {
    e.preventDefault();
    void checkCode(code);
  };

  // Typing, pasting or autofill: digits only, and the 6th digit checks the code straight away
  const typeCode = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    if (error) setError('');
    if (digits.length === 6) void checkCode(digits);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-5" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex max-h-[94vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4">
          <div>
            <h3 className="text-lg font-bold text-gray-900">
              {sent ? L('Check your email', 'تحقق من بريدك') : mode === 'join' ? L('Join the Business Club', 'انضم إلى نادي الأعمال') : L('Member sign in', 'دخول الأعضاء')}
            </h3>
            {!sent && (
              <p className="mt-0.5 text-sm text-gray-500">
                {mode === 'join' ? L('Free. No password needed: we email you a 6-digit code.', 'مجاناً. بدون كلمة مرور: نرسل لك رمزاً من 6 أرقام.') : L('We will email you a 6-digit sign-in code.', 'سنرسل لك رمز دخول من 6 أرقام بالبريد.')}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label={L('Close', 'إغلاق')} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 cursor-pointer">
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto p-5">
          {notice && !sent && <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{notice}</p>}
          {error && !sent && <p className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

          {sent ? (
            <div>
              {/* Where the code went */}
              <div className="flex items-center gap-3 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#A11212] ring-1 ring-gray-200">
                  <MailCheck size={20} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-gray-500">{L('We sent a 6-digit code to', 'أرسلنا رمزاً من 6 أرقام إلى')}</p>
                  <p className="truncate text-sm font-bold text-gray-900" dir="ltr">{cleanEmail}</p>
                </div>
                <button type="button" onClick={changeEmail} className="min-h-11 shrink-0 rounded-lg px-3 text-xs font-semibold text-[#A11212] hover:bg-white cursor-pointer">
                  {L('Change', 'تغيير')}
                </button>
              </div>

              {/* The code: 6 boxes over one real input, so typing, paste and phone autofill all work */}
              <form onSubmit={verifyCode} className="mt-5">
                <label htmlFor="club-code" className="mb-2 block text-sm font-semibold text-gray-900">
                  {L('Enter the code', 'أدخل الرمز')}
                </label>
                <div className="relative" dir="ltr">
                  <div aria-hidden className="grid grid-cols-6 gap-2">
                    {Array.from({ length: 6 }, (_, i) => {
                      const filled = i < code.length;
                      const current = i === Math.min(code.length, 5) && !busy;
                      return (
                        <div
                          key={i}
                          className={`flex h-14 items-center justify-center rounded-xl border bg-white text-2xl font-bold tabular-nums text-gray-900 transition-colors ${error
                            ? 'border-red-400 bg-red-50/50'
                            : current ? 'border-[#A11212] ring-2 ring-[#A11212]/15'
                              : filled ? 'border-gray-400' : 'border-gray-300'}`}
                        >
                          {code[i] || ''}
                        </div>
                      );
                    })}
                  </div>
                  <input
                    id="club-code"
                    autoFocus
                    value={code}
                    onChange={e => typeCode(e.target.value)}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    disabled={busy}
                    aria-invalid={!!error}
                    aria-describedby={error ? 'club-code-error' : undefined}
                    className="absolute inset-0 h-full w-full cursor-text opacity-0"
                  />
                </div>
                {error && (
                  <p id="club-code-error" role="alert" className="mt-2 text-sm font-medium text-red-600">{error}</p>
                )}
                <button
                  type="submit"
                  disabled={busy || code.length < 6}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#A11212] py-3 text-sm font-bold text-white hover:bg-[#860e0e] disabled:opacity-40 cursor-pointer disabled:cursor-default"
                >
                  {busy && <Loader2 size={16} className="animate-spin" />}
                  {busy ? L('Checking…', 'جارٍ التحقق…') : L('Verify and continue', 'تحقق ومتابعة')}
                </button>
              </form>

              {/* Send again */}
              <p className="mt-4 text-center text-sm text-gray-600">
                {L("Didn't get it?", 'لم يصلك الرمز؟')}{' '}
                <button type="button" onClick={resend} disabled={busy || wait > 0} className="inline-flex min-h-11 items-center font-semibold text-[#A11212] hover:underline disabled:font-medium disabled:text-gray-400 disabled:no-underline cursor-pointer disabled:cursor-default">
                  {wait > 0 ? L(`Send again in ${wait}s`, `إعادة الإرسال بعد ${wait} ث`) : L('Send again', 'إعادة الإرسال')}
                </button>
              </p>

              {/* Help */}
              <ul className="mt-5 space-y-1.5 border-t border-gray-100 pt-4 text-xs leading-5 text-gray-500">
                <li className="flex gap-2"><span aria-hidden className="mt-2 h-1 w-1 shrink-0 rounded-full bg-gray-400" />{L('Check your spam or junk folder if the email is not in your inbox.', 'إذا لم تجد الرسالة في البريد الوارد، تحقق من مجلد البريد المزعج.')}</li>
                <li className="flex gap-2"><span aria-hidden className="mt-2 h-1 w-1 shrink-0 rounded-full bg-gray-400" />{L('The email also has a sign-in link. It works only on this same device and browser.', 'تحتوي الرسالة أيضاً على رابط دخول، يعمل فقط على هذا الجهاز وهذا المتصفح.')}</li>
              </ul>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-3">
              {mode === 'join' && (
                <div>
                  <label className={label}>{L('Your name', 'الاسم')} *</label>
                  <input required value={name} onChange={e => setName(e.target.value)} className={input} autoComplete="name" />
                </div>
              )}
              <div>
                <label className={label}>{L('Email', 'البريد الإلكتروني')} *</label>
                <input required type="email" value={email} onChange={e => setEmail(e.target.value)} className={input} autoComplete="email" />
              </div>
              {mode === 'join' && (
                <>
                  <div>
                    <label className={label}>{L('WhatsApp number', 'رقم الواتساب')} *</label>
                    <PhoneInputWithCode
                      required
                      value={phone}
                      onChange={setPhone}
                      selectClassName="rounded-xl border border-gray-300 bg-white px-2 py-2.5 text-sm outline-none focus:border-[#A11212] shrink-0 cursor-pointer"
                      inputClassName={`${input} min-w-0 flex-1`}
                    />
                  </div>
                  <div>
                    <label className={label}>{L('Company (optional)', 'الشركة (اختياري)')}</label>
                    <input value={company} onChange={e => setCompany(e.target.value)} className={input} autoComplete="organization" />
                  </div>
                  <div>
                    <label className={label}>{L('What interests you most?', 'ما أكثر ما يهمك؟')}</label>
                    <select value={interest} onChange={e => setInterest(e.target.value)} className={input}>
                      {INTERESTS.map(i => <option key={i.value} value={i.value}>{isAr ? i.ar : i.value}</option>)}
                    </select>
                  </div>
                  <label className="flex items-start gap-2 text-xs text-gray-600 cursor-pointer">
                    <input type="checkbox" required checked={agreed} onChange={e => setAgreed(e.target.checked)} className="mt-0.5 accent-[#A11212]" />
                    {L('I agree to receive club updates from Maisarah by email and WhatsApp. I can stop them at any time.', 'أوافق على استلام تحديثات النادي من ميسرة عبر البريد والواتساب، ويمكنني إيقافها في أي وقت.')}
                  </label>
                </>
              )}
              <button type="submit" disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#A11212] py-3 text-sm font-bold text-white hover:bg-[#860e0e] disabled:opacity-60 cursor-pointer">
                {busy && <Loader2 size={16} className="animate-spin" />}
                {mode === 'join' ? L('Join free', 'انضم مجاناً') : L('Send my sign-in code', 'أرسل رمز الدخول')}
              </button>

              <p className="text-center text-sm text-gray-600">
                <button type="button" onClick={() => { setMode(mode === 'join' ? 'login' : 'join'); setError(''); }} className="font-semibold text-[#A11212] hover:underline cursor-pointer">
                  {mode === 'join' ? L('Already a member? Sign in', 'عضو بالفعل؟ سجّل الدخول') : L('New here? Join free', 'جديد هنا؟ انضم مجاناً')}
                </button>
              </p>
              {mode === 'login' && afterSignInPath !== '/login' && (
                <p className="text-center text-xs text-gray-500">
                  {L('Client with a password?', 'عميل ولديك كلمة مرور؟')} <Link to="/login" className="underline">{L('Sign in here', 'ادخل من هنا')}</Link>
                </p>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
