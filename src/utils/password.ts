export const MIN_PASSWORD_LENGTH = 8;

/** The problem with a new password, or '' when it can be saved. */
export function checkNewPassword(password: string, confirm: string, isAr: boolean): string {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return isAr
      ? `يجب أن تتكون كلمة المرور من ${MIN_PASSWORD_LENGTH} أحرف على الأقل.`
      : `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (!/[A-Za-z\u0600-\u06FF]/.test(password) || !/\d/.test(password)) {
    return isAr ? 'يجب أن تحتوي كلمة المرور على حروف وأرقام.' : 'Password must contain letters and numbers.';
  }
  if (password !== confirm) return isAr ? 'كلمتا المرور غير متطابقتين.' : 'The two passwords do not match.';
  return '';
}

/** Supabase's answer to a password change, in words a person can act on. */
export function passwordErrorText(error: any, isAr: boolean): string {
  if (error?.code === 'same_password') {
    return isAr ? 'يجب أن تختلف كلمة المرور الجديدة عن القديمة.' : 'The new password must be different from the old one.';
  }
  if (error?.code === 'weak_password') {
    return isAr ? 'كلمة المرور ضعيفة. استخدم كلمة أطول من حروف وأرقام.' : 'This password is too weak. Use a longer one with letters and numbers.';
  }
  return isAr ? 'تعذر حفظ كلمة المرور. اطلب رابطاً جديداً أو حاول مرة أخرى.' : 'The password could not be saved. Ask for a new link or try again.';
}

/** The rules a new password must follow, each with whether it is met */
export function passwordRules(password: string, isAr: boolean): { ok: boolean; text: string }[] {
  return [
    { ok: password.length >= MIN_PASSWORD_LENGTH, text: isAr ? `${MIN_PASSWORD_LENGTH} أحرف على الأقل` : `At least ${MIN_PASSWORD_LENGTH} characters` },
    { ok: /[A-Za-z\u0600-\u06FF]/.test(password), text: isAr ? 'تحتوي على حروف' : 'Contains letters' },
    { ok: /\d/.test(password), text: isAr ? 'تحتوي على أرقام' : 'Contains numbers' },
  ];
}

/**
 * Checks the current password without touching the open session:
 * a separate client signs in once and is thrown away.
 */
export async function currentPasswordIsRight(email: string, password: string): Promise<boolean | 'unknown'> {
  const { createClient } = await import('@supabase/supabase-js');
  const checker = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'maisarah-password-check' },
  });
  const { error } = await checker.auth.signInWithPassword({ email, password });
  if (!error) return true;
  if (error.code === 'invalid_credentials' || /invalid login/i.test(error.message)) return false;
  return 'unknown';
}
