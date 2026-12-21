import { CalendarClock, ChevronDown } from 'lucide-react';
import { clientDay } from '../../utils/clientText';
import type { ClientWork, WorkEvent } from '../../utils/clientWorks';

/** Stage reached by a status, as the client sees the work */
const stageOf = (status?: string | null) =>
  status === 'completed' ? 3 : status === 'under_review' ? 2 : !status || status === 'pending' ? 0 : 1;

const STAGE_TEXT = [
  { en: 'Received', ar: 'تم الاستلام' },
  { en: 'Work started', ar: 'بدأ العمل' },
  { en: 'Under review', ar: 'قيد المراجعة' },
  { en: 'Completed', ar: 'اكتمل' },
];

/**
 * The lines the client sees: each stage the first time it was reached, a reopened work,
 * and every expected date. Moves back and forth inside the office are left out.
 */
export function clientEvents(history: WorkEvent[], isAr: boolean): { at: string; text: string; note?: string | null }[] {
  const out: { at: string; text: string; note?: string | null }[] = [];
  let reached = -1;
  let dates = 0;
  for (const e of history) {
    if (e.kind === 'estimate' && e.date) {
      dates += 1;
      const day = clientDay(e.date, isAr);
      out.push({ at: e.at, text: dates === 1 ? (isAr ? `الموعد المتوقع: ${day}` : `Expected by ${day}`) : (isAr ? `تغيّر الموعد المتوقع إلى ${day}` : `Expected date changed to ${day}`), note: dates > 1 ? e.note : null });
      continue;
    }
    if (e.kind !== 'status') continue;
    const stage = stageOf(e.status);
    if (reached === 3 && stage < 3) {
      out.push({ at: e.at, text: isAr ? 'أعيد فتح العمل' : 'Work reopened' });
      reached = stage;
    } else if (stage > reached) {
      // A stage skipped on the way (for example completed straight from received) is not invented
      out.push({ at: e.at, text: isAr ? STAGE_TEXT[stage].ar : STAGE_TEXT[stage].en });
      reached = stage;
    }
  }
  return out;
}

export default function WorkTimeline({ work, isAr }: { work: ClientWork; isAr: boolean }) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const events = clientEvents(work.history || [], isAr);
  const lastDate = [...(work.history || [])].reverse().find(e => e.kind === 'estimate');
  const changed = (work.history || []).filter(e => e.kind === 'estimate').length > 1;

  return (
    <>
      {work.estimated_date && work.status !== 'completed' && (
        <div className="mt-3 flex items-start gap-2 rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">
          <CalendarClock size={16} className="mt-0.5 shrink-0" />
          <div className="min-w-0">
            <p><span className="font-semibold">{L('Expected by', 'الموعد المتوقع')}</span> {clientDay(work.estimated_date, isAr)}</p>
            {changed && lastDate?.note && <p dir="auto" className="mt-0.5 break-words text-xs text-blue-800">{L('Why it changed:', 'سبب التغيير:')} {lastDate.note}</p>}
            <p className="mt-0.5 text-xs text-blue-800">{L('An estimate. We will tell you if it changes.', 'تقدير. سنخبرك إذا تغيّر.')}</p>
          </div>
        </div>
      )}
      {events.length > 0 && (
        <details className="group mt-3">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-gray-600 hover:text-gray-900">
            <ChevronDown size={14} className="transition-transform group-open:rotate-180" />{L('History', 'السجل')} ({events.length})
          </summary>
          <ol className="mt-2 space-y-2 border-s-2 border-gray-200 ps-3">
            {events.map((e, i) => (
              <li key={`${e.at}-${i}`} className="text-xs">
                <p className="font-medium text-gray-900">{e.text}</p>
                {e.note && <p dir="auto" className="break-words text-gray-600">{e.note}</p>}
                <p className="text-gray-500">{clientDay(e.at, isAr)}</p>
              </li>
            ))}
          </ol>
        </details>
      )}
    </>
  );
}
