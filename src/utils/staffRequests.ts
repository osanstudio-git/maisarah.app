import { supabase } from '../lib/supabaseClient';

/** Requests a staff member can send. The value is what gets saved. */
export const REQUEST_TYPES: { value: string; ar: string }[] = [
  { value: 'Salary Certificate', ar: 'شهادة راتب' },
  { value: 'Certificate for Relevant Parties', ar: 'شهادة لمن يهمه الأمر' },
  { value: 'Advance Payment', ar: 'سلفة مالية' },
  { value: 'Allowance Request', ar: 'طلب بدل' },
  { value: 'Resignation', ar: 'استقالة' },
  { value: 'Department Transfer', ar: 'طلب نقل قسم' },
  { value: 'Schedule Change', ar: 'تغيير أوقات الدوام' },
  { value: 'Data Update', ar: 'تحديث بيانات' },
  { value: 'Training Request', ar: 'طلب دورة تدريبية' },
  { value: 'Equipment/Custody Request', ar: 'طلب عهدة ومعدات' },
];

export const requestTypeName = (value: string, isAr: boolean) =>
  (isAr && REQUEST_TYPES.find(t => t.value === value)?.ar) || value;

/** HR records use the HR employee id where there is one, otherwise the login id */
export async function myEmployeeId(user: { id: string; email?: string | null }): Promise<string> {
  if (user.email) {
    const { data } = await supabase.from('hr_employees').select('id').ilike('email', user.email).limit(1);
    if (data?.[0]?.id) return data[0].id;
  }
  return user.id;
}

/** Saved by the approvals setup script. Saving still works before it has been run. */
export interface Decision {
  decided_by?: string | null;
  decided_at?: string | null;
  decision_note?: string | null;
}

/**
 * Saves a decision. Returns an error message ('' when saved), and whether who, when
 * and why could be stored too.
 */
export async function saveDecision(
  table: 'hr_leave_requests' | 'hr_requests',
  id: string | number,
  changes: Record<string, string>,
  decision: Decision,
): Promise<{ error: string; recorded: boolean }> {
  const write = (values: object) => supabase.from(table).update(values).eq('id', id).select('id');

  let recorded = true;
  let result = await write({ ...changes, ...decision });
  if (result.error && /decided_|decision_note/.test(result.error.message)) {
    recorded = false;
    result = await write(changes);
  }
  if (result.error) return { error: result.error.message, recorded };
  // No row back means the database did not allow the change
  if (!result.data?.length) return { error: 'Not saved. You may not have permission.', recorded };
  return { error: '', recorded };
}
