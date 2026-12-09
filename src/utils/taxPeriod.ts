// Tax period (year / quarters) for Income Tax and VAT work.
export type TaxKind = 'income' | 'vat' | null;

export function taxServiceKind(service?: string | null): TaxKind {
  const t = (service || '').toLowerCase();
  if (!t) return null;
  if (/\bvat\b|value added|القيمة المضافة|ضريبة القيمة/.test(t)) return 'vat';
  if (/income tax|ضريبة الدخل/.test(t)) return 'income';
  return null;
}

export function defaultTaxYear(kind: TaxKind): string {
  const y = new Date().getFullYear();
  return String(kind === 'income' ? y - 1 : y);
}

export function quartersLabel(quarters: string[]): string {
  const nums = quarters.map(q => Number(q)).filter(n => n >= 1 && n <= 4).sort((a, b) => a - b);
  if (!nums.length) return '';
  const contiguous = nums.every((n, i) => i === 0 || n === nums[i - 1] + 1);
  if (nums.length > 2 && contiguous) return `Q${nums[0]}–Q${nums[nums.length - 1]}`;
  return nums.map(n => `Q${n}`).join(' + ');
}

// Text added after the service name, e.g. " — Q1 + Q2 2026" or " — 2025"
export function taxPeriodSuffix(service: string, year: string, quarters: string[]): string {
  const kind = taxServiceKind(service);
  if (!kind || !year) return '';
  if (kind === 'vat') {
    const q = quartersLabel(quarters);
    return q ? ` — ${q} ${year}` : '';
  }
  return ` — ${year}`;
}

/**
 * Period text for any task: a custom period, or year (+ quarters). Empty when nothing is chosen.
 * Examples: " — Q1 + Q2 2026", " — 2025", " — Jan–Mar 2026"
 */
export function periodSuffix(year: string, quarters: string[], custom: string): string {
  const c = custom.trim();
  if (c) return ` — ${c}`;
  if (!year) return '';
  const q = quartersLabel(quarters);
  return q ? ` — ${q} ${year}` : ` — ${year}`;
}
