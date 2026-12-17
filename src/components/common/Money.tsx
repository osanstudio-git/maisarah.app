import { formatOMR } from '../../utils/money';

/**
 * An amount that keeps its left-to-right order inside Arabic text, with equal-width digits
 * so columns of amounts line up. Add `unit` to show the currency after it.
 */
export function Money({ value, decimals = 3, unit, className = '' }: { value: number | string | null | undefined; decimals?: number; unit?: string; className?: string }) {
  return (
    <bdi dir="ltr" className={`tabular-nums ${className}`}>
      {formatOMR(value, decimals)}{unit ? <span className="ms-1 text-[0.75em] font-normal text-gray-400">{unit}</span> : null}
    </bdi>
  );
}
