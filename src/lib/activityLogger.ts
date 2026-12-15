export type ActivityType = 
  | 'client_created' 
  | 'client_archived' 
  | 'service_created' 
  | 'service_updated' 
  | 'service_deleted' 
  | 'invoice_created' 
  | 'invoice_paid' 
  | 'broadcast_sent'
  | 'service_approved'
  | 'delay_escalated'
  | 'delay_action_logged'
  | 'task_dispatched';

/**
 * The Activity Log is written by the database itself (triggers from activity_log_setup.sql).
 * The browser is not allowed to write to that table, so this does nothing. It stays so
 * the pages that still call it keep working.
 */
export const logActivity = async (
  _userId: string,
  _userName: string,
  _type: ActivityType,
  _detailsEn: string,
  _detailsAr: string
): Promise<void> => undefined;
