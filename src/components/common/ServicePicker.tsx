import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, X } from 'lucide-react';
import { nameSimilarity } from '../../utils/clientMatch';
import {
  addCustomService, departmentOfService, getServiceGroups, joinPeriod, lastQuarter, PERIOD_SERVICE,
  plainService, SERVICE_DEPARTMENT_IDS, splitPeriod, useServiceList,
} from '../../utils/serviceCatalog';

const INPUT = 'w-full rounded-xl border bg-white px-3 py-2.5 text-xs font-medium text-gray-900 outline-none focus:border-[#A11212]';

interface ListProps {
  query: string;
  selected: string[];
  isAr: boolean;
  preferDept?: string;
  onPick: (name: string, departmentId: string) => void;
}

/** Services grouped by department, with "add new" at the bottom. */
function ServiceList({ query, selected, isAr, preferDept, onPick }: ListProps) {
  const [adding, setAdding] = useState(false);
  const [newDept, setNewDept] = useState(
    SERVICE_DEPARTMENT_IDS.includes(preferDept || '') ? preferDept! : '',
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const typed = query.trim();
  const key = plainService(typed);
  const all = getServiceGroups(isAr, preferDept);
  const groups = all
    .map(g => ({ ...g, services: key ? g.services.filter(s => plainService(s.name).includes(key) || plainService(s.label).includes(key)) : g.services }))
    .filter(g => g.services.length > 0);
  const exists = all.some(g => g.services.some(s => plainService(s.name) === key));
  const chosen = selected.map(s => plainService(splitPeriod(s).base));

  // Keep the list clean: no years or quarters inside a name, and point out a near-identical service
  const hasPeriod = /(^|\D)(19|20)\d{2}(\D|$)|\bq[1-4]\b|quarter|ربع/i.test(typed);
  const near = typed.length >= 4 && !exists
    ? all.flatMap(g => g.services.map(s => ({ ...s, departmentId: g.id, score: nameSimilarity(typed, s.name) })))
        .filter(s => s.score >= 0.8 && !/(19|20)\d{2}/.test(s.name))
        .sort((a, b) => b.score - a.score)[0]
    : undefined;

  const save = async () => {
    if (!typed || !newDept || saving) return;
    setSaving(true);
    setError('');
    try {
      await addCustomService(typed, newDept);
      setAdding(false);
      onPick(typed, newDept);
    } catch (err: any) {
      setError((isAr ? 'لم يتم الحفظ: ' : 'Not saved: ') + (err?.message || 'Unknown error'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="absolute z-30 mt-1 w-full min-w-[15rem] overflow-hidden rounded-xl border border-gray-200 bg-white text-xs shadow-lg">
      <div className="max-h-56 overflow-auto py-1">
        {groups.map(g => (
          <div key={g.id}>
            <p className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wide text-gray-400">{isAr ? g.nameAr : g.name}</p>
            {g.services.map(s => {
              const on = chosen.includes(plainService(s.name));
              return (
                <button
                  key={s.name}
                  type="button"
                  onClick={() => onPick(s.name, g.id)}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-start font-medium cursor-pointer ${on ? 'bg-red-50 text-[#A11212]' : 'text-gray-800 hover:bg-gray-50'}`}
                >
                  {s.label}
                  {on && <Check size={13} className="shrink-0" />}
                </button>
              );
            })}
          </div>
        ))}
        {groups.length === 0 && <p className="px-3 py-2 text-gray-500">{isAr ? 'لا توجد خدمة مطابقة' : 'No matching service'}</p>}
      </div>

      <div className="border-t border-gray-100 p-2">
        {near && !adding && (
          <p className="px-1.5 pb-1 font-semibold text-amber-800">
            {isAr ? 'هل تقصد' : 'Did you mean'}{' '}
            <button type="button" onClick={() => onPick(near.name, near.departmentId)} className="rounded-md bg-amber-100 px-2 py-0.5 font-bold cursor-pointer hover:bg-amber-200">{near.label}</button>
          </p>
        )}
        {hasPeriod && !exists ? (
          <p className="px-1.5 py-1 font-semibold text-gray-600">
            {isAr ? 'لا تكتب السنة أو الربع في اسم الخدمة. اختر الخدمة، ثم حدد الفترة.' : 'Do not type years or quarters in the name. Pick the service, then tick the period.'}
          </p>
        ) : !adding ? (
          <button
            type="button"
            disabled={!typed || exists}
            onClick={() => setAdding(true)}
            className="flex w-full items-center gap-1.5 rounded-lg px-1.5 py-1 text-start font-bold text-[#A11212] hover:bg-red-50 disabled:font-medium disabled:text-gray-400 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default"
          >
            <Plus size={13} className="shrink-0" />
            {typed && !exists
              ? (isAr ? `إضافة "${typed}" كخدمة جديدة` : `Add "${typed}" as a new service`)
              : (isAr ? 'لإضافة خدمة جديدة اكتب اسمها' : 'To add a new service, type its name')}
          </button>
        ) : (
          <div className="space-y-2">
            <p className="font-semibold text-gray-700">{isAr ? `قسم "${typed}"` : `Department for "${typed}"`}</p>
            <div className="flex gap-2">
              <select value={newDept} onChange={e => setNewDept(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-2 py-1.5">
                <option value="">{isAr ? 'اختر القسم' : 'Choose department'}</option>
                {all.map(g => <option key={g.id} value={g.id}>{isAr ? g.nameAr : g.name}</option>)}
              </select>
              <button type="button" onClick={save} disabled={!newDept || saving} className="rounded-lg bg-[#A11212] px-3 py-1.5 font-bold text-white disabled:opacity-50 cursor-pointer">
                {saving ? '…' : isAr ? 'حفظ' : 'Save'}
              </button>
            </div>
            {error && <p className="font-semibold text-red-700">{error}</p>}
          </div>
        )}
      </div>
    </div>
  );
}

/** Closes the list when the user clicks or tabs away. */
function useDropdown(onClose: () => void) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (box.current && !box.current.contains(e.target as Node)) {
        setOpen(false);
        close.current();
      }
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('focusin', away);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('focusin', away);
    };
  }, [open]);

  return { box, open, setOpen };
}

interface SelectProps {
  /** The screen has its own period grid, so no quarter is asked here */
  noPeriod?: boolean;
  value: string;
  /** departmentId is '' for a name that is not in the list */
  onChange: (service: string, departmentId: string) => void;
  isAr: boolean;
  preferDept?: string;
  required?: boolean;
  invalid?: boolean;
  disabled?: boolean;
}

/** One service. VAT filing also asks for the quarter. */
export function ServiceSelect({ value, onChange, isAr, preferDept, required, invalid, disabled, noPeriod }: SelectProps) {
  useServiceList();
  const [query, setQuery] = useState<string | null>(null);
  const { base, quarter, year } = splitPeriod(value);
  const { box, open, setOpen } = useDropdown(() => setQuery(null));

  const pick = (name: string, departmentId: string) => {
    const p = !noPeriod && plainService(name) === plainService(PERIOD_SERVICE) ? lastQuarter() : { quarter: '', year: '' };
    onChange(joinPeriod(name, p.quarter, p.year), departmentId);
    setQuery(null);
    setOpen(false);
  };

  const thisYear = new Date().getFullYear();
  const listed = departmentOfService(value);

  return (
    <div ref={box} className="relative text-xs">
      <div className="relative">
        <input
          type="text"
          data-field="service"
          autoComplete="off"
          required={required}
          disabled={disabled}
          value={query ?? base}
          placeholder={isAr ? 'ابحث عن خدمة' : 'Search a service'}
          onFocus={() => { setQuery(''); setOpen(true); }}
          onClick={() => setOpen(true)}
          onChange={e => {
            setQuery(e.target.value);
            setOpen(true);
            // Typed text is the value until a service is picked, so nothing typed is lost
            onChange(e.target.value, departmentOfService(e.target.value));
          }}
          onKeyDown={e => {
            if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); setQuery(null); }
            if (e.key === 'Enter' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); setQuery(null); }
          }}
          className={`${INPUT} pe-8 disabled:bg-gray-100 ${invalid ? 'border-red-500 ring-1 ring-red-400' : 'border-gray-200'}`}
        />
        <ChevronDown size={14} className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-gray-400" />
      </div>

      {open && !disabled && (
        <ServiceList query={query || ''} selected={value ? [value] : []} isAr={isAr} preferDept={preferDept} onPick={pick} />
      )}

      {!noPeriod && plainService(base) === plainService(PERIOD_SERVICE) && (
        <div className="mt-1.5 flex gap-2">
          <select
            aria-label={isAr ? 'الربع' : 'Quarter'}
            disabled={disabled}
            value={quarter}
            onChange={e => onChange(joinPeriod(base, e.target.value, year || String(thisYear)), listed)}
            className="flex-1 rounded-lg border border-gray-200 bg-white px-2 py-1.5"
          >
            <option value="">{isAr ? 'الربع' : 'Quarter'}</option>
            {['Q1', 'Q2', 'Q3', 'Q4'].map(q => <option key={q} value={q}>{q}</option>)}
          </select>
          <select
            aria-label={isAr ? 'السنة' : 'Year'}
            disabled={disabled || !quarter}
            value={year}
            onChange={e => onChange(joinPeriod(base, quarter, e.target.value), listed)}
            className="flex-1 rounded-lg border border-gray-200 bg-white px-2 py-1.5"
          >
            {!year && <option value="">{isAr ? 'السنة' : 'Year'}</option>}
            {Array.from(new Set([year, String(thisYear + 1), String(thisYear), String(thisYear - 1), String(thisYear - 2)]))
              .filter(Boolean)
              .sort()
              .reverse()
              .map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
      )}

      {!open && base.trim() && !listed && !disabled && (
        <p className="mt-1 text-[11px] font-semibold text-amber-700">
          {isAr ? 'ليست في قائمة الخدمات. ' : 'Not in the service list. '}
          <button type="button" onClick={() => { setQuery(base); setOpen(true); }} className="font-bold underline cursor-pointer">
            {isAr ? 'أضفها' : 'Add it'}
          </button>
        </p>
      )}
    </div>
  );
}

interface MultiProps {
  value: string[];
  onChange: (services: string[]) => void;
  isAr: boolean;
  preferDept?: string;
}

/** Several services, shown as removable tags. */
export function ServiceMultiSelect({ value, onChange, isAr, preferDept }: MultiProps) {
  useServiceList();
  const [query, setQuery] = useState('');
  const { box, open, setOpen } = useDropdown(() => setQuery(''));

  const toggle = (name: string) => {
    onChange(value.includes(name) ? value.filter(v => v !== name) : [...value, name]);
    setQuery('');
  };

  return (
    <div ref={box} className="relative text-xs">
      {value.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {value.map(s => (
            <span key={s} className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 py-1 ps-2.5 pe-1.5 font-semibold text-[#A11212]">
              {s}
              <button type="button" aria-label={`Remove ${s}`} onClick={() => onChange(value.filter(v => v !== s))} className="rounded-full p-0.5 hover:bg-red-100 cursor-pointer">
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}
      <input
        type="text"
        autoComplete="off"
        value={query}
        placeholder={isAr ? 'ابحث وأضف خدمات' : 'Search and add services'}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={e => { setQuery(e.target.value); setOpen(true); }}
        onKeyDown={e => {
          if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); }
          if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); }
        }}
        className={`${INPUT} border-gray-200`}
      />
      {open && <ServiceList query={query} selected={value} isAr={isAr} preferDept={preferDept} onPick={toggle} />}
    </div>
  );
}
