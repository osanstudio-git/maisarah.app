export const MIN_PASSWORD_LENGTH = 8;

/** The problem with a new password, or '' when it can be saved. */
export function checkNewPassword(password: string, confirm: string, isAr: boolean): string {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return isAr
      ? `يجب أن تتكون كلمة المرور من ${MIN_PASSWORD_LENGTH} أحرف على الأقل.`
      : `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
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
