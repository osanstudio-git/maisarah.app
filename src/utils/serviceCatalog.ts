import { useEffect, useSyncExternalStore } from 'react';
import { DEPARTMENTS, getDepartmentById } from '../config/departments';
import { supabase } from '../lib/supabaseClient';

/**
 * The one service list used across the app: the built-in services on each department
 * (config/departments.ts) plus the ones staff add (table custom_services).
 * Added services are merged into the department config, so every screen sees them.
 */

export const SERVICE_DEPARTMENT_IDS = ['tax_vat', 'income_tax', 'bookkeeping', 'audit', 'consultancy', 'liquidation'];

const CACHE_KEY = 'maisarah_custom_services';
type Custom = { name: string; department_id: string };

export const plainService = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

let version = 0;
const listeners = new Set<() => void>();
const changed = () => {
  version += 1;
  listeners.forEach(l => l());
};

function register({ name, department_id }: Custom) {
  const dept = getDepartmentById(department_id);
  if (!dept || !name) return;
  if (!dept.services.some(s => plainService(s) === plainService(name))) {
    dept.services = [...dept.services, name];
  }
}

const readCache = (): Custom[] => {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || '[]');
  } catch {
    return [];
  }
};
const writeCache = (list: Custom[]) => {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(list));
  } catch {
    // storage full: the list is still in memory
  }
};
readCache().forEach(register);

let loading: Promise<void> | null = null;
export function loadCustomServices(): Promise<void> {
  if (!loading) {
    loading = (async () => {
      const { data, error } = await supabase.from('custom_services').select('name, department_id').order('name');
      if (error || !data) {
        loading = null; // try again next time
        return;
      }
      data.forEach(register);
      writeCache(data);
      changed();
    })();
  }
  return loading;
}

export interface ServiceGroup {
  id: string;
  name: string;
  nameAr: string;
  services: { name: string; label: string }[];
}

export function getServiceGroups(isAr: boolean, preferDept?: string): ServiceGroup[] {
  const ids = [...SERVICE_DEPARTMENT_IDS].sort((a, b) => Number(b === preferDept) - Number(a === preferDept));
  return ids.map(id => {
    const d = DEPARTMENTS[id];
    return {
      id,
      name: d.name,
      nameAr: d.name_ar || d.name,
      services: d.services.map(name => ({ name, label: (isAr && d.services_ar?.[name]) || name })),
    };
  });
}

/** Keeps a component up to date when services are loaded or added. */
export function useServiceList() {
  const v = useSyncExternalStore(
    cb => {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
    () => version,
  );
  useEffect(() => { loadCustomServices(); }, []);
  return v;
}

export async function addCustomService(name: string, departmentId: string): Promise<void> {
  const row = { name: name.trim(), department_id: departmentId };
  const { error } = await supabase.from('custom_services').insert([row]);
  // 23505 = someone already added this name
  if (error && error.code !== '23505') throw error;
  register(row);
  writeCache([...readCache(), row]);
  changed();
}

// ── VAT filing keeps its quarter beside the name: "VAT filing (Q2 2026)" ──
export const PERIOD_SERVICE = 'VAT filing';
const PERIOD = /^(.*) \((Q[1-4]) (\d{4})\)$/;

export function splitPeriod(value: string): { base: string; quarter: string; year: string } {
  const m = (value || '').match(PERIOD);
  return m ? { base: m[1], quarter: m[2], year: m[3] } : { base: value || '', quarter: '', year: '' };
}

export const joinPeriod = (base: string, quarter: string, year: string) =>
  quarter && year ? `${base} (${quarter} ${year})` : base;

/** The last finished quarter, which is the one normally being filed. */
export function lastQuarter(now = new Date()): { quarter: string; year: string } {
  const q = Math.floor(now.getMonth() / 3);
  return q === 0 ? { quarter: 'Q4', year: String(now.getFullYear() - 1) } : { quarter: `Q${q}`, year: String(now.getFullYear()) };
}

/** Department of a listed service, or '' when it is not in the list. */
export function departmentOfService(value: string): string {
  const key = plainService(splitPeriod(value).base);
  return SERVICE_DEPARTMENT_IDS.find(id => DEPARTMENTS[id].services.some(s => plainService(s) === key)) || '';
}
