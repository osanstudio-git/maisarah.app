import { supabase } from '../lib/supabaseClient';
import { getDSREntries, saveDSREntries } from './dsrSync';

/**
 * Works, invoices and receipts follow a client by its id, so they show a new name by themselves.
 * DSR lines and quotations keep their own copy of the company name. These helpers keep that copy
 * in step when a client is renamed, and attach older lines that were saved by name only.
 */

const digits = (v?: string | null) => (v || '').replace(/\D/g, '');
const escapeLike = (v: string) => v.replace(/[\\%_]/g, m => `\\${m}`);

type LooseRow = { id: string; cr_number?: string | null };

/** Older DSR lines with no client link, saved under this name (and not under a different CR). */
async function unlinkedDsrIds(oldName: string, clientCr: string): Promise<string[]> {
  if (!oldName.trim()) return [];
  const { data } = await supabase
    .from('dsr_entries')
    .select('id, cr_number')
    .is('client_id', null)
    .ilike('company_name', escapeLike(oldName.trim()));
  return ((data || []) as LooseRow[])
    .filter(r => !digits(r.cr_number) || digits(r.cr_number) === clientCr)
    .map(r => r.id);
}

export interface RenameCounts { dsr: number; quotations: number }

/** How many records a rename would touch, to show before the user confirms. */
export async function countRenameRecords(clientId: string, oldName: string, clientCr: string): Promise<RenameCounts> {
  const [linked, quotes, loose] = await Promise.all([
    supabase.from('dsr_entries').select('id', { count: 'exact', head: true }).eq('client_id', clientId),
    supabase.from('quotations').select('id', { count: 'exact', head: true }).eq('client_id', clientId),
    unlinkedDsrIds(oldName, digits(clientCr)),
  ]);
  return { dsr: (linked.count || 0) + loose.length, quotations: quotes.count || 0 };
}

/**
 * Applies the new name to the client's DSR lines and quotations.
 * Returns the problems found; an empty list means everything was updated.
 */
export async function renameClientRecords(
  clientId: string,
  oldName: string,
  newName: string,
  clientCr: string,
): Promise<string[]> {
  const problems: string[] = [];

  const linked = await supabase.from('dsr_entries').update({ company_name: newName }).eq('client_id', clientId).select('id');
  if (linked.error) problems.push(`DSR: ${linked.error.message}`);

  const looseIds = await unlinkedDsrIds(oldName, digits(clientCr));
  if (looseIds.length) {
    const attached = await supabase
      .from('dsr_entries')
      .update({ company_name: newName, client_id: clientId })
      .in('id', looseIds)
      .select('id');
    if (attached.error) problems.push(`DSR: ${attached.error.message}`);
  }

  const quotes = await supabase.from('quotations').update({ client_name: newName }).eq('client_id', clientId).select('id');
  if (quotes.error) problems.push(`Quotations: ${quotes.error.message}`);

  // This browser's copy of the DSR list
  try {
    const looseSet = new Set(looseIds);
    const entries = getDSREntries();
    let changed = false;
    const next = entries.map(e => {
      if (e.client_id === clientId || looseSet.has(e.id)) {
        changed = true;
        return { ...e, company_name: newName, client_id: clientId };
      }
      return e;
    });
    if (changed) saveDSREntries(next);
  } catch {
    /* the cloud copy is the one that counts */
  }

  return problems;
}
