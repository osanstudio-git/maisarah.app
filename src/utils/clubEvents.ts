import { supabase } from '../lib/supabaseClient';

/** Columns everyone may read. The meeting link is not one of them: see loadMeetingLinks. */
export const EVENT_COLUMNS = 'id, title, title_ar, description, description_ar, event_type, speaker_name, event_date, location, max_attendees, is_free, registration_deadline, status';

/**
 * Online meeting links by event: all of them for staff, the booked ones for a member.
 * Null when they could not be read, so a form does not save an empty link over a real one.
 */
export async function loadMeetingLinks(): Promise<Map<string, string> | null> {
  const { data, error } = await supabase.rpc('club_meeting_links');
  if (!error) return new Map((data || []).map((r: any) => [r.event_id, r.meeting_url]));
  // Before portal_security_fixes.sql is run the function does not exist yet
  const old = await supabase.from('club_events').select('id, meeting_url').not('meeting_url', 'is', null);
  if (old.error) {
    console.warn('Meeting links:', error.message);
    return null;
  }
  return new Map((old.data || []).map(r => [r.id, r.meeting_url]));
}
