import { supabase } from '../lib/supabaseClient';

/**
 * What a won lead is worth now. A lead keeps the value it was won at, but when the work it
 * created has been cancelled, the deal no longer counts, so its value is 0.
 *  - leads converted after work ids were stored: those works decide
 *  - older leads: all the works of the client decide
 * When nothing can be checked, the lead's own value is used.
 */
interface WonLead {
  id: string;
  status: string;
  converted_client_id?: string | null;
  estimated_value: number;
  work_ids?: string[];
}

const chunk = <T,>(list: T[], size = 100) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

export async function wonValues(leads: WonLead[]): Promise<Record<string, number>> {
  const won = leads.filter(l => l.status === 'won' && Number(l.estimated_value) > 0);
  const result: Record<string, number> = {};
  if (!won.length) return result;

  const workIds = Array.from(new Set(won.flatMap(l => l.work_ids || [])));
  const clientIds = Array.from(new Set(won.filter(l => !(l.work_ids || []).length && l.converted_client_id).map(l => l.converted_client_id as string)));
  try {
    const rows: { id: string; client_id: string; status: string }[] = [];
    for (const part of chunk(workIds)) {
      const { data } = await supabase.from('services').select('id, client_id, status').in('id', part);
      rows.push(...((data as any[]) || []));
    }
    for (const part of chunk(clientIds)) {
      const { data } = await supabase.from('services').select('id, client_id, status').in('client_id', part);
      rows.push(...((data as any[]) || []));
    }
    const byId = new Map(rows.map(r => [r.id, r]));
    won.forEach(l => {
      const linked = (l.work_ids || []).length
        ? (l.work_ids || []).map(id => byId.get(id)).filter(Boolean) as { status: string }[]
        : rows.filter(r => r.client_id === l.converted_client_id);
      if (linked.length > 0 && linked.every(w => w.status === 'cancelled')) result[l.id] = 0;
    });
  } catch {
    /* the lead's own value is used */
  }
  return result;
}
