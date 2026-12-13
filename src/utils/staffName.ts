export const ROLE_LABELS: Record<string, [string, string]> = {
  manager: ['Manager', 'المدير'],
  hr: ['HR', 'الموارد البشرية'],
  accountant: ['Accountant', 'محاسب'],
  employee: ['Employee', 'موظف'],
  department_head: ['Department Head', 'رئيس قسم'],
  crm: ['Client Relations', 'علاقات العملاء'],
  sales: ['Sales', 'المبيعات'],
  b2b_coordinator: ['B2B Coordinator', 'منسق الشركاء'],
};

export const roleLabel = (role: string | null | undefined, isAr: boolean) =>
  ROLE_LABELS[role || '']?.[isAr ? 1 : 0] || (isAr ? 'موظف' : 'Staff');

/** The person's saved name; only when there is none, one made from the email address. */
export const staffName = (p: { full_name?: string | null; email?: string | null }) =>
  p.full_name?.trim() ||
  (p.email || '').split('@')[0].split(/[._-]+/).filter(Boolean).map(s => s[0].toUpperCase() + s.slice(1)).join(' ');
