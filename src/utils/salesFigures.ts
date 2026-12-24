import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';

/**
 * One won deal: an approved quotation, a Won lead that has no approved quotation, or a direct work
 * (a work the sales person assigned himself, with no quotation and no Won lead)
 */
export interface SalesDeal {
  kind: 'quotation' | 'lead' | 'work';
  deal_id: string;
  ref: string;
  company: string;
  won_at: string | null;
  won_in_month: boolean;
  amount: number;
  /** Verified by Accounts */
  collected: number;
  /** Entered as paid, not verified yet */
  checking: number;
  collected_in_month: number;
  works: number;
}

export interface SalesPerson {
  person: string;
  person_name: string;
  won_count: number;
  won_value: number;
  collected_in_month: number;
  waiting: number;
}

export interface SalesTotals {
  wonCount: number;
  wonValue: number;
  collectedInMonth: number;
  /** Won and not collected yet, all months */
  waiting: number;
  checking: number;
}

const num = (v: unknown) => Number(v) || 0;

export const totalsOf = (deals: SalesDeal[]): SalesTotals => ({
  wonCount: deals.filter(d => d.won_in_month).length,
  wonValue: deals.filter(d => d.won_in_month).reduce((s, d) => s + d.amount, 0),
  collectedInMonth: deals.reduce((s, d) => s + d.collected_in_month, 0),
  waiting: deals.reduce((s, d) => s + Math.max(d.amount - d.collected, 0), 0),
  checking: deals.reduce((s, d) => s + d.checking, 0),
});

/**
 * The signed-in person's deals (from sales_figures.sql), and, for the manager and CRM, every sales person's totals.
 * `ready` is false when the SQL has not been run yet; the page then keeps its older figures.
 */
export function useSalesFigures(options: { team?: boolean; reloadKey?: unknown; period?: { from: string; to: string } | null } = {}) {
  const [deals, setDeals] = useState<SalesDeal[]>([]);
  /** The period was used (false: sales_deals_period.sql not run yet, so the figures are for this month) */
  const [periodUsed, setPeriodUsed] = useState(false);
  const from = options.period?.from || '';
  const to = options.period?.to || '';
  const [team, setTeam] = useState<SalesPerson[]>([]);
  const [ready, setReady] = useState(false);

  const load = useCallback(async () => {
    // "won" and "collected" in the chosen period; an older database only knows one month
    const byPeriod = from ? await supabase.rpc('sales_deals', { p_from: from, p_to: to.startsWith('9999') ? null : to }) : null;
    const [mine, all] = await Promise.all([
      byPeriod && !byPeriod.error ? Promise.resolve(byPeriod) : supabase.rpc('sales_deals'),
      options.team ? supabase.rpc('sales_team') : Promise.resolve({ data: [], error: null }),
    ]);
    if (mine.error) return setReady(false);
    setPeriodUsed(!!byPeriod && !byPeriod.error);
    setDeals(((mine.data as any[]) || []).map(d => ({
      ...d,
      amount: num(d.amount), collected: num(d.collected), checking: num(d.checking), collected_in_month: num(d.collected_in_month), works: num(d.works),
    })));
    setTeam(all.error ? [] : ((all.data as any[]) || []).map(p => ({
      ...p,
      won_count: num(p.won_count), won_value: num(p.won_value), collected_in_month: num(p.collected_in_month), waiting: num(p.waiting),
    })));
    setReady(true);
  }, [options.team, from, to]);

  useEffect(() => { void load(); }, [load, options.reloadKey]);

  return { deals, team, ready, periodUsed, reload: load };
}
