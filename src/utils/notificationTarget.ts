/**
 * Where a notice should take the person who clicks it.
 * Returns null when the notice has nothing to open.
 */
interface Target { chat_key?: string | null; ref_table?: string | null; ref_id?: string | null; type?: string }

const PORTAL: Record<string, string> = {
  manager: '/manager', employee: '/employee', accountant: '/accountant', crm: '/crm',
  sales: '/crm', hr: '/hr', department_head: '/hod', client: '/client',
};

export function notificationTarget(n: Target, role?: string | null): string | null {
  const base = PORTAL[role || ''];
  if (!base) return null;

  if (n.chat_key) return `${base}/messages${role === 'client' ? '' : `?chat=${encodeURIComponent(n.chat_key)}`}`;

  switch (n.ref_table) {
    case 'services':
      if (role === 'client') return '/client/works';
      if (!n.ref_id) return role === 'department_head' ? '/hod/works' : role === 'sales' ? '/sales' : null;
      return ['employee', 'crm', 'sales', 'department_head'].includes(role || '') ? `/employee/tasks?task=${n.ref_id}` : null;
    case 'crm_leads':
      return role === 'sales' ? '/sales' : role === 'crm' ? '/crm/leads' : null;
    case 'document_files':
      return role === 'client' ? '/client/documents' : null;
    case 'club_events':
      // a booked event changed or was cancelled
      if (role === 'client') return '/client/club';
      return role === 'crm' ? '/crm/club' : role === 'manager' ? '/manager/club' : null;
    case 'dsr_entries':
      // "Payment confirmed"
      return role === 'client' ? '/client/payments' : null;
    case 'work_feedback':
    case 'client_requests':
      if (role === 'client') return '/client';
      return role === 'manager' || role === 'crm' ? '/crm/dashboard' : null;
    case 'clients':
      if (role === 'crm' || role === 'sales') return n.ref_id ? `/crm/clients/${n.ref_id}` : '/crm/clients';
      if (role === 'employee') return '/employee/clients';
      if (role === 'department_head') return '/hod/clients';
      if (role === 'manager') return '/manager/clients';
      return null;
    case 'quotations':
      // the home page shows a quotation waiting for the client's answer
      if (role === 'client') return '/client';
      return role === 'crm' || role === 'sales' ? '/crm/quotations' : role === 'accountant' ? '/accountant/dsr' : null;
    case 'hr_leave_requests':
      if (role === 'manager') return '/manager/approvals';
      if (role === 'hr') return '/hr/leave';
      return '/employee/hr?tab=overview';
    default:
      // older work notices had no table
      if (n.type === 'job_assigned') return role === 'department_head' ? '/hod/works' : role === 'sales' ? '/sales' : null;
      return null;
  }
}
