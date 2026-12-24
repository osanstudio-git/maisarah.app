import React, { useState, useEffect } from 'react';
import { createClient } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabaseClient';
import { useTranslation } from 'react-i18next';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import AuthLayout, { AuthField, Spinner, authButton } from '../../components/auth/AuthLayout';
import { ClubInboundRegisterModal, type ClubModalMode } from '../../components/club/ClubInboundRegisterModal';
import { Lock, Mail, AlertTriangle, CheckCircle2, X, KeyRound, Sparkles, Download } from 'lucide-react';
import { keptInviteCode } from '../../utils/clubSignIn';
import { isInstalledApp } from '../../utils/pwa';

// The emailed reset link must work on any phone or computer. The app's normal ("pkce") links only
// work in the browser that asked for them, so the request is sent through a client of its own.
const sendResetLink = (email: string) =>
  createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, {
    auth: { flowType: 'implicit', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'maisarah-reset-request' },
  }).auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });

type LoginError = '' | 'credentials' | 'tooMany' | 'offline' | 'noRole';

const Login = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { session, role, loading, sessionReady } = useAuth();
  const isAr = i18n.language === 'ar';
  
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<LoginError>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Emailed-code window: sign in, or join the club
  const [codeModal, setCodeModal] = useState<ClubModalMode | null>(null);

  // Forgot Password Modal State (opened directly when coming from an expired reset link)
  const location = useLocation();
  const [showForgotModal, setShowForgotModal] = useState(!!(location.state as any)?.forgot);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotSuccess, setForgotSuccess] = useState(false);
  const [forgotError, setForgotError] = useState<string | null>(null);

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = forgotEmail.trim().toLowerCase();
    if (!clean) return;

    setForgotLoading(true);
    setForgotError(null);
    try {
      const { error: resetErr } = await sendResetLink(clean);
      if (resetErr) {
        throw resetErr;
      }
      setForgotSuccess(true);
    } catch (err: any) {
      console.error('Password reset request error:', err);
      setForgotError(err?.status === 429
        ? (isAr ? 'طلبت روابط كثيرة. انتظر قليلاً ثم حاول مرة أخرى.' : 'Too many requests. Wait a few minutes, then try again.')
        : (isAr ? 'تعذر إرسال الرابط. تحقق من اتصالك وحاول مرة أخرى.' : 'The link could not be sent. Check your connection and try again.'));
    } finally {
      setForgotLoading(false);
    }
  };

  // Redirect if already logged in
  useEffect(() => {
    if (session && role) {
      if (role === 'manager') navigate('/manager');
      else if (role === 'hr') navigate('/hr/dashboard');
      else if (role === 'crm') navigate('/crm/dashboard');
      else if (role === 'accountant') navigate('/accountant');
      else if (role === 'employee') navigate('/employee');
      else if (role === 'client') navigate('/client');
      else if (role === 'department_head') navigate('/hod/dashboard');
      else if (role === 'sales') navigate('/sales');
      else navigate('/dashboard');
    } else if (!loading && sessionReady && session && !role) {
      setError('noRole');
    }
  }, [session, role, loading, sessionReady, navigate]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError('');

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (signInError) {
      setError(signInError.status === 429 ? 'tooMany' : signInError.status === 400 ? 'credentials' : 'offline');
      setIsSubmitting(false);
    }
    // If successful, onAuthStateChange will fetch the role and redirect
  };

  // Wait for session to be fully resolved before showing login form
  // This prevents the login page from flashing during refresh
  if (!sessionReady || loading || (session && !role && !error)) {
    return (
      <div className="min-h-screen flex flex-col justify-center items-center bg-gray-50 gap-4">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-brand-dark"></div>
        <p className="text-gray-500 text-sm font-medium animate-pulse">{isAr ? 'جارٍ التحقق...' : 'Authenticating...'}</p>
      </div>
    );
  }

  const errorText: Record<Exclude<LoginError, ''>, string> = {
    credentials: t('auth.invalidCredentials'),
    tooMany: isAr ? 'محاولات كثيرة. انتظر قليلاً ثم حاول مرة أخرى.' : 'Too many attempts. Wait a few minutes, then try again.',
    offline: isAr ? 'تعذر الوصول إلى الخادم. تحقق من اتصالك بالإنترنت.' : 'Could not reach the server. Check your internet connection.',
    noRole: isAr ? 'لا توجد صلاحية لهذا الحساب. تواصل مع المسؤول.' : 'No role assigned to this account. Please contact admin.',
  };

  return (
    <AuthLayout isAr={isAr}>
      <h1 className="mt-2 text-center text-2xl font-black text-gray-900">{t('auth.signIn')}</h1>
      <p className="mb-7 mt-1 text-center text-sm text-gray-500">{t('auth.loginSubtitle')}</p>

      {error && (
        <div role="alert" className="mb-5 flex items-center gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-700">
          <AlertTriangle size={18} className="shrink-0" /> <span>{errorText[error]}</span>
        </div>
      )}

      <form onSubmit={handleLogin} className="space-y-4">
        <AuthField
          id="login-email" label={t('auth.email')} icon={Mail} type="email" required autoComplete="username"
          value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com"
        />
        <AuthField
          id="login-password" label={t('auth.password')} icon={Lock} type="password" required autoComplete="current-password"
          value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••"
          aside={
            <button
              type="button"
              onClick={() => {
                setForgotEmail(email || '');
                setForgotSuccess(false);
                setForgotError(null);
                setShowForgotModal(true);
              }}
              className="text-sm font-bold text-brand-dark hover:underline cursor-pointer"
            >
              {isAr ? 'نسيت كلمة المرور؟' : 'Forgot password?'}
            </button>
          }
        />
        <button type="submit" disabled={isSubmitting} className={`${authButton} !mt-6`}>
          {isSubmitting ? <Spinner /> : t('auth.signInButton')}
        </button>
      </form>

      {/* Members join without a password, so they sign in with an emailed 6-digit code */}
      <div className="mt-6">
        <div className="flex items-center gap-3 text-xs font-medium text-gray-400">
          <span className="h-px flex-1 bg-gray-200" />
          {isAr ? 'أو' : 'or'}
          <span className="h-px flex-1 bg-gray-200" />
        </div>
        <button
          type="button"
          onClick={() => setCodeModal('login')}
          className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-4 text-sm font-bold text-gray-800 transition-colors hover:border-gray-900 cursor-pointer"
        >
          <KeyRound size={17} className="text-brand-dark" />
          {isAr ? 'أرسل لي رمز دخول بالبريد' : 'Email me a sign-in code'}
        </button>
        <p className="mt-2 text-center text-xs text-gray-500">
          {isAr ? 'لأعضاء نادي الأعمال: بدون كلمة مرور.' : 'For Business Club members: no password needed.'}
        </p>
        <p className="mt-5 border-t border-gray-100 pt-4 text-center text-sm text-gray-600">
          {isAr ? 'لست عضواً بعد؟' : 'Not a member yet?'}{' '}
          <button type="button" onClick={() => setCodeModal('join')} className="font-bold text-brand-dark hover:underline cursor-pointer">
            {isAr ? 'انضم مجاناً' : 'Join free'}
          </button>
        </p>
        {/* Anyone can look at the club first, without an account */}
        <button
          type="button"
          onClick={() => navigate('/business-club')}
          className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-red-50 px-4 text-sm font-bold text-brand-dark transition-colors hover:bg-red-100 cursor-pointer"
        >
          <Sparkles size={17} />
          {isAr ? 'استكشف نادي الأعمال (بدون تسجيل دخول)' : 'Explore the Business Club (no sign-in)'}
        </button>
        {!isInstalledApp() && (
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event('show-install-prompt'))}
            className="mx-auto mt-3 flex items-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-gray-900 cursor-pointer"
          >
            <Download size={13} />
            {isAr ? 'تثبيت التطبيق على هاتفك (iPhone و Android)' : 'Install the app on your phone (iPhone & Android)'}
          </button>
        )}
      </div>

      <ClubInboundRegisterModal
        isOpen={codeModal !== null}
        onClose={() => setCodeModal(null)}
        initialMode={codeModal || 'login'}
        initialEmail={email.trim() || undefined}
        afterSignInPath={codeModal === 'join' ? '/client' : '/login'}
        referralCode={keptInviteCode()}
      />

      {showForgotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div role="dialog" aria-modal="true" className="relative w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <button type="button" onClick={() => setShowForgotModal(false)} aria-label="Close" className="absolute end-3 top-3 rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
              <X size={18} />
            </button>
            <h2 className="pe-8 text-lg font-black text-gray-900">{isAr ? 'استعادة كلمة المرور' : 'Reset your password'}</h2>

            {forgotSuccess ? (
              <div className="pt-4 text-center">
                <CheckCircle2 size={40} className="mx-auto text-emerald-600" />
                <p className="mt-3 text-sm text-gray-600">
                  {isAr
                    ? <>إذا كان لهذا البريد حساب، فقد أرسلنا إليه رابطاً. تحقق من بريدك <bdi className="font-bold">{forgotEmail}</bdi> ومن مجلد الرسائل غير المرغوبة.</>
                    : <>If this email has an account, we sent it a link. Check <bdi className="font-bold">{forgotEmail}</bdi>, including the spam folder.</>}
                </p>
                <button type="button" onClick={() => setShowForgotModal(false)} className={`${authButton} mt-5`}>
                  {isAr ? 'حسناً' : 'OK'}
                </button>
              </div>
            ) : (
              <form onSubmit={handleForgotPassword} className="space-y-4 pt-2">
                <p className="text-sm text-gray-500">{isAr ? 'أدخل بريدك وسنرسل لك رابطاً لاختيار كلمة مرور جديدة.' : 'Enter your email and we will send you a link to choose a new password.'}</p>
                {forgotError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-bold text-red-700">{forgotError}</p>}
                <AuthField
                  id="forgot-email" label={t('auth.email')} icon={Mail} type="email" required autoFocus
                  value={forgotEmail} onChange={e => setForgotEmail(e.target.value)} placeholder="name@example.com"
                />
                <button type="submit" disabled={forgotLoading} className={authButton}>
                  {forgotLoading ? <Spinner /> : (isAr ? 'إرسال الرابط' : 'Send link')}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </AuthLayout>
  );
};

export default Login;
