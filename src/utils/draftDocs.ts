import { supabase } from '../lib/supabaseClient';
import { encodeLetterNotes, parseLetterNotes } from './letterStore';

/**
 * Drafts of quotations and engagement letters.
 * A draft is a saved document with the status "draft": it is not counted in the
 * figures, nobody is told about it, and it gets its real number only when it is sent.
 */

const MARK = '\n##LETTER##';

/** A temporary number, so the real numbering has no gaps */
export const draftNumber = (prefix: string) => `DRAFT-${prefix}-${Math.floor(1000 + Math.random() * 9000)}`;

/** The readable part of a quotation's notes (the saved state follows the marker) */
export const notesText = (notes?: string | null) => (notes || '').split(MARK)[0];
export const isEngagementNotes = (notes?: string | null) => /engagement letter/i.test(notesText(notes));

/** Everything typed in the Quotation Studio, kept so a saved quote reopens exactly as it was */
export interface StudioState {
  form: any;
  items: any[];
  discount: number;
  docs: string[];
  schedule: any;
  notes: string[];
  showQty: boolean;
  mode: 'detailed' | 'simple';
}
export const studioNotes = (summary: string, state: StudioState) => encodeLetterNotes(summary, { studio: state });
export const savedStudio = (notes?: string | null): StudioState | null => {
  const s = parseLetterNotes(notes)?.studio;
  return s && s.form && Array.isArray(s.items) ? (s as StudioState) : null;
};

/**
 * Turns a draft into a real document with its real number.
 * Returns true when it really was a draft (so the caller does what sending needs).
 */
export async function sendDraft(id: string, status: 'sent' | 'pending', number: string): Promise<boolean> {
  const { data } = await supabase.from('quotations')
    .update({ status, quote_number: number })
    .eq('id', id).eq('status', 'draft').select('id');
  return !!data?.length;
}
