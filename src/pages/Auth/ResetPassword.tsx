import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabaseClient';
import { Lock, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import AuthLayout, { AuthField, Spinner, authButton } from '../../components/auth/AuthLayout';
import { rememberSignInWay } from '../../utils/signInWay';
import { MIN_PASSWORD_LENGTH, checkNewPassword, passwordErrorText } from '../../utils/password';

/** What the emailed link put in the address bar. */
const readLink = () => {
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const query = new URLSearchParams(window.location.search);
  return {
    failed: !!(hash.get('error') || query.get('error')),
    accessToken: hash.get('access_token'),
    refreshToken: hash.get('refresh_token'),
    code: query.get('code'),
  };
};

const ResetPassword = () => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const navigate = useNavigate();

  const [link] = useState(readLink);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  // null while the link is being checked, then the account it belongs to ('' when the link is no good)
  const [account, setAccount] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const accept = (email?: string) => { if (alive) setAccount(email || ''); };

    const open = async () => {
      // A dead link must never fall back to whoever is already signed in on this browser
      if (link.failed) return accept();

      if (link.accessToken && link.refreshToken) {
        const { data, error } = await supabase.auth.setSession({ access_token: link.accessToken, refresh_token: link.refreshToken });
        window.history.replaceState(window.history.state, '', window.location.pathname);
        return accept(error ? '' : data.session?.user.email);
      }

      // Links sent before this change carry a code instead
      if (link.code) await supabase.auth.exchangeCodeForSession(link.code);
      const { data: { session } } = await supabase.auth.getSession();
      accept(session?.user.email);
    };

    open().catch(err => {
      console.warn('Reset link could not be read:', err);
      accept();
    });
    return () => { alive = false; };
  }, [link]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = checkNewPassword(password, confirmPassword, isAr);
    setError(problem);
    if (problem) return;

    setIsSubmitting(true);
    const { error: updateErr } = await supabase.auth.updateUser({ password });
    setIsSubmitting(false);
    if (updateErr) {
      console.error('Password update error:', updateErr);
      setError(passwordErrorText(updateErr, isAr));
      return;
    }
    rememberSignInWay('password');
    setSuccess(true);
    setTimeout(() => navigate('/dashboard', { replace: true }), 2500);
  };

  return (
    <AuthLayout isAr={isAr}>
      <h1 className="mt-2 text-center text-2xl font-black text-gray-900">{isAr ? 'كلمة مرور جديدة' : 'Set a new password'}</h1>

      {success ? (
        <div className="pt-6 text-center">
          <CheckCircle2 size={48} className="mx-auto text-emerald-600" />
          <p className="mt-3 font-bold text-gray-900">{isAr ? 'تم حفظ كلمة المرور.' : 'Your password is saved.'}</p>
          <p className="mt-1 text-sm text-gray-500">{isAr ? 'جارٍ فتح بوابتك...' : 'Opening your portal...'}</p>
        </div>
      ) : account === null ? (
        <div className="flex justify-center pt-8">
          <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-brand-dark" />
        </div>
      ) : account === '' ? (
        <div className="pt-4 text-center">
          <AlertTriangle size={40} className="mx-auto text-amber-500" />
          <p className="mt-3 text-sm text-gray-600">
            {isAr ? 'انتهت صلاحية هذا الرابط أو سبق استخدامه.' : 'This link has expired or was already used.'}
          </p>
          <button type="button" onClick={() => navigate('/login', { state: { forgot: true } })} className={`${authButton} mt-6`}>
            {isAr ? 'طلب رابط جديد' : 'Send me a new link'}
          </button>
        </div>
      ) : (
        <>
          <p className="mb-7 mt-1 text-center text-sm text-gray-500"><bdi>{account}</bdi></p>
          {error && (
            <div role="alert" className="mb-5 flex items-center gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-700">
              <AlertTriangle size={18} className="shrink-0" /> <span>{error}</span>
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-4">
            <AuthField
              id="new-password" label={isAr ? 'كلمة المرور الجديدة' : 'New password'} icon={Lock} type="password" required autoComplete="new-password"
              value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••"
            />
            <AuthField
              id="confirm-password" label={isAr ? 'أعد كتابة كلمة المرور' : 'Type it again'} icon={Lock} type="password" required autoComplete="new-password"
              value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="••••••••"
            />
            <p className="text-sm text-gray-500">
              {isAr ? `${MIN_PASSWORD_LENGTH} أحرف على الأقل.` : `At least ${MIN_PASSWORD_LENGTH} characters.`}
            </p>
            <button type="submit" disabled={isSubmitting} className={`${authButton} !mt-6`}>
              {isSubmitting ? <Spinner /> : (isAr ? 'حفظ كلمة المرور' : 'Save password')}
            </button>
          </form>
        </>
      )}

      {!success && account !== '' && (
        <div className="mt-6 text-center">
          <button type="button" onClick={() => navigate('/login')} className="text-sm font-bold text-gray-500 hover:text-gray-800 cursor-pointer">
            {isAr ? 'العودة لتسجيل الدخول' : 'Back to sign in'}
          </button>
        </div>
      )}
    </AuthLayout>
  );
};

export default ResetPassword;
