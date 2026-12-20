import { Check } from 'lucide-react';

/** The stage of a work, from the status the office has recorded. */

const STAGES = [
  { en: 'Received', ar: 'تم الاستلام' },
  { en: 'In progress', ar: 'قيد التنفيذ' },
  { en: 'Under review', ar: 'قيد المراجعة' },
  { en: 'Completed', ar: 'مكتمل' },
];

const stageOf = (status: string) =>
  status === 'completed' ? 3 : status === 'under_review' ? 2 : !status || status === 'pending' ? 0 : 1;

export default function WorkStages({ status, isAr }: { status: string; isAr: boolean }) {
  const stage = stageOf(status);
  return (
    <ol className="mt-3 grid grid-cols-4 gap-1.5">
      {STAGES.map((s, i) => (
        <li key={s.en} aria-current={i === stage ? 'step' : undefined}>
          <div className={`h-1.5 rounded-full ${i > stage ? 'bg-gray-200' : stage === 3 ? 'bg-emerald-500' : 'bg-[#A11212]'}`} />
          <p className={`mt-1.5 flex items-center gap-1 text-xs ${i === stage ? 'font-semibold text-gray-900' : 'text-gray-500'}`}>
            {i === 3 && stage === 3 && <Check size={12} className="text-emerald-600" />}
            {isAr ? s.ar : s.en}
          </p>
        </li>
      ))}
    </ol>
  );
}
