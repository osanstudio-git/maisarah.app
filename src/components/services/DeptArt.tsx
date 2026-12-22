import React from 'react';

/** Small drawings, one per department, in the brand's soft colours. Drawn here, so no outside pictures. */
const INK = '#1f2937';

type Tone = { bg: string; main: string; soft: string };
const TONES: Record<string, Tone> = {
  tax_vat: { bg: '#FDECEC', main: '#A11212', soft: '#F6B9B9' },
  income_tax: { bg: '#FEF3C7', main: '#B45309', soft: '#FCD34D' },
  bookkeeping: { bg: '#E0F2FE', main: '#0369A1', soft: '#7DD3FC' },
  audit: { bg: '#D1FAE5', main: '#047857', soft: '#6EE7B7' },
  consultancy: { bg: '#EDE9FE', main: '#6D28D9', soft: '#C4B5FD' },
  liquidation: { bg: '#F1F5F9', main: '#334155', soft: '#CBD5E1' },
};

const line = { stroke: INK, strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

const drawings: Record<string, (t: Tone) => React.ReactNode> = {
  // A receipt with a per cent sign
  tax_vat: t => (
    <>
      <path d="M20 12h24v40l-4-3-4 3-4-3-4 3-4-3-4 3z" fill="#fff" {...line} />
      <path d="M26 22h12M26 28h8" {...line} />
      <g className="art-float">
        <circle cx="46" cy="40" r="10" fill={t.main} />
        <path d="M42 44l8-8" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
        <circle cx="42.5" cy="36.5" r="1.6" fill="#fff" />
        <circle cx="49.5" cy="43.5" r="1.6" fill="#fff" />
      </g>
    </>
  ),
  // A government building with a coin
  income_tax: t => (
    <>
      <path d="M12 26l18-10 18 10z" fill={t.soft} {...line} />
      <path d="M16 30v14M24 30v14M36 30v14M44 30v14M12 48h36" {...line} />
      <g className="art-float">
        <circle cx="48" cy="20" r="8" fill={t.main} />
        <path d="M48 16v8M45.5 18.5h4a1.5 1.5 0 010 3h-3a1.5 1.5 0 000 3h4" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" fill="none" />
      </g>
    </>
  ),
  // An open ledger with a pen
  bookkeeping: t => (
    <>
      <path d="M10 18c7-3 14-3 21 1v30c-7-4-14-4-21-1z" fill="#fff" {...line} />
      <path d="M31 19c7-4 14-4 21-1v30c-7-3-14-3-21 1z" fill="#fff" {...line} />
      <path d="M15 25h11M15 31h11M15 37h8M36 25h11M36 31h7" stroke={t.main} strokeWidth="2" strokeLinecap="round" />
      <g className="art-float">
        <path d="M46 34l8-8 3 3-8 8-4 1z" fill={t.soft} {...line} />
      </g>
    </>
  ),
  // A page with a chart and a magnifying glass
  audit: t => (
    <>
      <rect x="12" y="10" width="28" height="38" rx="4" fill="#fff" {...line} />
      <path d="M18 38v-6M24 38v-11M30 38v-8" stroke={t.main} strokeWidth="3" strokeLinecap="round" />
      <g className="art-float">
        <circle cx="42" cy="38" r="9" fill={t.soft} fillOpacity=".55" {...line} />
        <path d="M48.5 44.5l6 6" {...line} strokeWidth="3" />
      </g>
    </>
  ),
  // Two speech bubbles and an idea
  consultancy: t => (
    <>
      <path d="M10 16h28a4 4 0 014 4v14a4 4 0 01-4 4H22l-8 6v-6h-4a4 4 0 01-4-4V20a4 4 0 014-4z" fill="#fff" {...line} />
      <path d="M14 24h18M14 30h12" {...line} />
      <g className="art-float">
        <path d="M44 28h10a4 4 0 014 4v10a4 4 0 01-4 4h-2v5l-6-5h-2a4 4 0 01-4-4V32a4 4 0 014-4z" fill={t.main} />
        <circle cx="45" cy="37" r="1.6" fill="#fff" /><circle cx="49" cy="37" r="1.6" fill="#fff" /><circle cx="53" cy="37" r="1.6" fill="#fff" />
      </g>
    </>
  ),
  // A closed shop with a box of files
  liquidation: t => (
    <>
      <path d="M10 24l4-10h28l4 10z" fill={t.soft} {...line} />
      <path d="M12 24v24h32V24M24 48V36h8v12" fill="#fff" {...line} />
      <g className="art-float">
        <rect x="40" y="34" width="16" height="14" rx="2" fill={t.main} />
        <path d="M44 40h8" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
      </g>
    </>
  ),
};

export const DeptArt: React.FC<{ dept: string; size?: number; className?: string }> = ({ dept, size = 56, className = '' }) => {
  const tone = TONES[dept] || TONES.liquidation;
  const draw = drawings[dept] || drawings.consultancy;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className={`shrink-0 ${className}`}>
      <rect width="64" height="64" rx="18" fill={tone.bg} />
      {draw(tone)}
    </svg>
  );
};

export default DeptArt;
