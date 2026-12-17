/**
 * One way to write money in the Accounts portal: Omani rial, 3 decimals, thousands separators,
 * Latin digits (so the same amount looks the same in English and Arabic views).
 */
export const formatOMR = (value: number | string | null | undefined, decimals = 3): string => {
  const n = Number(value);
  return (Number.isFinite(n) ? n : 0).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
};
