import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from '../hooks/useAuth';

/**
 * "All / Mine" for the CRM pages. One rule everywhere:
 *  - a work is mine when I assigned it, or its client is one I supervise
 *  - a lead is mine when it is assigned to me or I am its owner
 * The choice is remembered, so every CRM page opens the same way.
 */

export type Scope = 'all' | 'mine';
const KEY = 'maisarah_crm_scope';

const read = (): Scope => {
  try { return localStorage.getItem(KEY) === 'mine' ? 'mine' : 'all'; } catch { return 'all'; }
};

export function useMyScope(userId?: string | null, myName?: string) {
  const { role } = useAuth();
  // A sales person always sees only their own leads, clients and works: no "All"
  const locked = role === 'sales';
  const [chosen, setScopeState] = useState<Scope>(read);
  const [clientIds, setClientIds] = useState<Set<string>>(new Set());
  const [ready, setReady] = useState(false);
  // Bumped to load the list again (after a convert, a new client or a new work)
  const [version, setVersion] = useState(0);
  const [loadedVersion, setLoadedVersion] = useState(-1);
  const reload = useCallback(() => setVersion(v => v + 1), []);
  const scope: Scope = locked ? 'mine' : chosen;
  const mine = scope === 'mine';

  const setScope = useCallback((next: Scope) => {
    if (locked) return;
    setScopeState(next);
    try { localStorage.setItem(KEY, next); } catch { /* private window */ }
  }, [locked]);

  // Clients I supervise + clients of works I assigned. Only loaded when "Mine" is on.
  useEffect(() => {
    if (!mine || !userId) return;
    let alive = true;
    (async () => {
      const [supervised, assigned, fromMyLeads] = await Promise.all([
        supabase.from('clients').select('id').eq('assigned_employee_id', userId),
        supabase.from('services').select('client_id').eq('assigned_by', userId),
        // clients that came from my own leads
        supabase.from('crm_leads').select('converted_client_id').eq('assigned_to', userId).not('converted_client_id', 'is', null),
      ]);
      if (!alive) return;
      const ids = new Set<string>();
      (supervised.data || []).forEach((c: any) => ids.add(c.id));
      (assigned.data || []).forEach((s: any) => { if (s.client_id) ids.add(s.client_id); });
      (fromMyLeads.data || []).forEach((l: any) => { if (l.converted_client_id) ids.add(l.converted_client_id); });
      setClientIds(ids);
      setReady(true);
      setLoadedVersion(version);
    })();
    return () => { alive = false; };
  }, [mine, userId, version]);

  const isMyWork = useCallback(
    (w: any) => !!userId && (w.assigned_by === userId || (!!w.client_id && clientIds.has(w.client_id))),
    [userId, clientIds]
  );
  const isMyClient = useCallback((id?: string | null) => !!id && clientIds.has(id), [clientIds]);
  const isMyLead = useCallback(
    (l: any) => !!userId && (l.assigned_to === userId || l.assignedTo === userId || (!!myName && l.owner === myName)
      || (!!l.converted_client_id && clientIds.has(l.converted_client_id))),
    [userId, myName, clientIds]
  );

  return useMemo(
    () => ({
      scope, setScope, mine, locked, ready: ready || !mine, isMyWork, isMyClient, isMyLead, reload,
      /** The newest reload has finished */
      fresh: !mine || loadedVersion === version,
    }),
    [scope, setScope, mine, locked, ready, isMyWork, isMyClient, isMyLead, reload, loadedVersion, version]
  );
}
