import { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Check, Plus, Sparkles } from 'lucide-react';
import { type ClientLite, crConflicts, findClientMatches, findExactClient } from '../../utils/clientMatch';

interface Props {
  value: string;
  cr: string;
  clients: ClientLite[];
  isAr: boolean;
  error?: string;
  onChange: (name: string) => void;
  /** Called when the user picks an existing client (fills name + CR). */
  onPick: (client: ClientLite) => void;
}

/** Client name field that finds existing clients (typo-tolerant) and signals when a new one will be created. */
export function ClientNameInput({ value, cr, clients, isAr, error, onChange, onPick }: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const matches = useMemo(() => findClientMatches(value, clients), [value, clients]);
  const exact = useMemo(() => findExactClient(value, cr, clients), [value, cr, clients]);
  const trimmed = value.trim();
  const near = !exact ? matches.find(m => m.score >= 0.8 && !crConflicts(cr, m.client)) : undefined;

  const pick = (c: ClientLite) => { onPick(c); setOpen(false); };

  return (
    <div ref={boxRef} className="relative">
      <div className="relative">
        <Building2 size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          data-field="company_name"
          autoComplete="off"
          value={value}
          onChange={e => { onChange(e.target.value); setOpen(true); setActive(0); }}
          onFocus={() => setOpen(true)}
          onKeyDown={e => {
            if (!open || matches.length === 0) return;
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, matches.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
            else if (e.key === 'Enter' && !exact && !crConflicts(cr, matches[active].client)) { e.preventDefault(); e.stopPropagation(); pick(matches[active].client); }
            else if (e.key === 'Escape') setOpen(false);
          }}
          placeholder={isAr ? 'ابحث عن عميل أو اكتب اسماً جديداً' : 'Search an existing client or type a new name'}
          className={`w-full rounded-xl border bg-white py-2.5 ps-9 pe-3 text-sm font-semibold outline-none focus:border-red-700 ${error ? 'border-red-500 ring-1 ring-red-400' : 'border-gray-200'}`}
        />
      </div>

      {open && matches.length > 0 && !(exact && matches.length === 1) && (
        <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-xl border border-gray-200 bg-white py-1 shadow-lg">
          {matches.map((m, i) => (
            <li key={m.client.id}>
              <button
                type="button"
                onMouseDown={e => e.preventDefault()}
                onClick={() => pick(m.client)}
                className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-start text-sm cursor-pointer ${i === active ? 'bg-red-50' : 'hover:bg-gray-50'}`}
              >
                <span className="truncate font-medium text-gray-900">{m.client.company_name}</span>
                {m.client.cr_number && <span className="shrink-0 font-mono text-xs text-gray-500">CR {m.client.cr_number}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}

      {error ? (
        <p className="mt-1 text-[11px] font-bold text-red-600">{error}</p>
      ) : trimmed ? (
        exact ? (
          <p className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
            <Check size={12} />
            {isAr ? 'عميل موجود في قائمة العملاء' : 'Existing client'}{exact.cr_number ? ` · CR ${exact.cr_number}` : ''}
          </p>
        ) : near ? (
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold text-amber-700">
            <Sparkles size={12} />
            {isAr ? 'هل تقصد' : 'Did you mean'}
            <button type="button" onClick={() => pick(near.client)} className="rounded-md bg-amber-100 px-2 py-0.5 font-bold text-amber-900 hover:bg-amber-200 cursor-pointer">
              {near.client.company_name}
            </button>
            {isAr ? '؟ وإلا سيُضاف كعميل جديد.' : '? Otherwise it will be added as a new client.'}
          </p>
        ) : (
          <p className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-700">
            <Plus size={12} />
            {isAr ? 'عميل جديد — سيُضاف تلقائياً إلى قائمة العملاء عند الحفظ' : 'New client — will be added to the Clients list on save'}
          </p>
        )
      ) : null}
    </div>
  );
}
