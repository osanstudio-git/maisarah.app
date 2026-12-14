import { taxServiceKind, type TaxKind } from './taxPeriod';

// The period of one piece of work. VAT: quarter keys "2025-2" (Q2 2025). Income tax: year keys "2025".
// One task covers everything chosen, e.g. "VAT filing — Q2 2025 – Q3 2026".

export const quarterKey = (year: number, quarter: number) => `${year}-${quarter}`;

const order = (key: string) => {
  const [y, q] = key.split('-').map(Number);
  return q ? y * 4 + q - 1 : y;
};

export const sortKeys = (keys: string[]) => [...new Set(keys)].sort((a, b) => order(a) - order(b));

/** Every quarter from one to the other, in either direction. */
export function quarterRange(from: string, to: string): string[] {
  const [a, b] = [order(from), order(to)].sort((x, y) => x - y);
  return Array.from({ length: b - a + 1 }, (_, i) => quarterKey(Math.floor((a + i) / 4), ((a + i) % 4) + 1));
}

/** Splits sorted keys into unbroken stretches. */
function runs(keys: string[]): string[][] {
  const out: string[][] = [];
  for (const key of sortKeys(keys)) {
    const last = out[out.length - 1];
    if (last && order(key) === order(last[last.length - 1]) + 1) last.push(key);
    else out.push([key]);
  }
  return out;
}

export function periodLabel(kind: TaxKind, keys: string[]): string {
  if (!kind || !keys.length) return '';
  return runs(keys)
    .map(run => {
      if (kind === 'income') return run.length > 2 ? `${run[0]}–${run[run.length - 1]}` : run.join(', ');
      const [y1, q1] = run[0].split('-');
      const [y2, q2] = run[run.length - 1].split('-');
      if (run.length === 1) return `Q${q1} ${y1}`;
      return y1 === y2 ? `Q${q1}–Q${q2} ${y1}` : `Q${q1} ${y1} – Q${q2} ${y2}`;
    })
    .join(', ');
}

/** Text added after the service name, or '' when the service has no period. */
export function periodText(service: string, keys: string[]): string {
  const label = periodLabel(taxServiceKind(service), keys);
  return label ? ` — ${label}` : '';
}

/** A return cannot be assigned without saying which period it is for. A registration can. */
export const needsPeriod = (service: string) => !!taxServiceKind(service) && /filing|return|إقرار/i.test(service);
