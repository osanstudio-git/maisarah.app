import { getAllDepartments } from '../config/departments';
import { isServiceMatchingDepartment, normalizeDepartmentId } from './departmentScoping';
import { SERVICE_DEPARTMENT_IDS } from './serviceCatalog';

/** The department a sale is reported under: the saved one, else a guess from the service; else 'other' */
export function departmentOfSale(sale: { department_id?: string | null; service?: string | null }): string {
  const id = sale.department_id ? normalizeDepartmentId(sale.department_id) : guessDepartmentFromService(sale.service);
  return SERVICE_DEPARTMENT_IDS.includes(id) ? id : 'other';
}

/**
 * Best-effort guess of the department a free-text service belongs to, using the
 * services configured on each department. Returns '' when nothing matches.
 */
export function guessDepartmentFromService(service?: string | null): string {
  const s = (service || '').toLowerCase().trim();
  if (s.length < 3) return '';
  let best = '';
  let bestLen = 0;
  for (const dept of getAllDepartments()) {
    for (const name of dept.services || []) {
      const n = name.toLowerCase().trim();
      if (!n) continue;
      if (s.includes(n) || (s.length >= 4 && n.includes(s))) {
        if (n.length > bestLen) {
          best = dept.id;
          bestLen = n.length;
        }
      }
    }
  }
  if (best) return normalizeDepartmentId(best);
  // Older or hand-typed names: fall back to keywords
  return SERVICE_DEPARTMENT_IDS.find(id => isServiceMatchingDepartment(s, id)) || '';
}
