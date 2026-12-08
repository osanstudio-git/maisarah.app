import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { generateUUID, getDSREntries } from '../../utils/dsrSync';

export interface PartnerLite {
  id: string;
  name: string;
}

export interface PartnerValue {
  b2b_partner_id: string;
  b2b_partner_name: string;
  partner_contact: string;
}

interface Props {
  partnerId: string;
  partnerName: string;
  contact: string;
  isAr: boolean;
  disabled?: boolean;
  /** Show the list below the box instead of floating (for table cells that clip). */
  inline?: boolean;
  /** Client forms have no "contact at partner" */
  hideContact?: boolean;
  onChange: (value: PartnerValue) => void;
}

/** "OSBIC", "Osbic LLC" and "osbic co." are the same company. */
const normalize = (name: string) => {
  const words = name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const core = words.filter(w => !['llc', 'co', 'company', 'spc', 'saoc', 'saog', 'ش', 'م', 'شركة'].includes(w));
  return (core.length ? core : words).join('');
};

/**
 * B2B partner that referred the work (and pays for it): search the list, or add a new one in place.
 * A typed name is always kept on the entry, even if adding it to the partner list fails.
 */
export function PartnerFields({ partnerId, partnerName, contact, isAr, disabled, inline, hideContact, onChange }: Props) {
  const [partners, setPartners] = useState<PartnerLite[]>([]);
  const [query, setQueryState] = useState<string | null>(null); // null = not typing
  // Read by onBlur, which can run before React has re-rendered after a pick
  const queryRef = useRef<string | null>(null);
  const setQuery = (next: string | null) => {
    queryRef.current = next;
    setQueryState(next);
  };
  const [adding, setAdding] = useState(false);
  const [failed, setFailed] = useState('');
  const latest = useRef({ name: partnerName, contact });
  const mounted = useRef(true);
  const newId = useRef({ name: '', id: '' });

  latest.current = { name: partnerName, contact };

  useEffect(() => {
    mounted.current = true;
    supabase
      .from('b2b_partners')
      .select('id, name')
      .order('name')
      .then(({ data }) => {
        if (mounted.current && data) setPartners(data as PartnerLite[]);
      });
    return () => {
      mounted.current = false;
    };
  }, []);

  const typed = (query ?? '').trim();
  const key = normalize(typed);
  const matches = useMemo(
    () => (key ? partners.filter(p => normalize(p.name).includes(key) || key.includes(normalize(p.name))) : partners),
    [partners, key]
  );
  const same = key ? partners.find(p => normalize(p.name) === key) : undefined;

  // Names previously used at this partner (Ayoob, Suvaid…)
  const contacts = useMemo(() => {
    if (!partnerName) return [];
    const names = getDSREntries()
      .filter(e => normalize(e.b2b_partner_name || '') === normalize(partnerName))
      .map(e => (e.partner_contact || '').trim())
      .filter(Boolean);
    return Array.from(new Set(names));
  }, [partnerName]);

  const apply = (id: string, name: string) => {
    const keepContact = name ? latest.current.contact : '';
    latest.current = { name, contact: keepContact };
    onChange({ b2b_partner_id: id, b2b_partner_name: name, partner_contact: keepContact });
    setQuery(null);
    setFailed('');
  };

  const add = async (name: string) => {
    if (adding) return;
    apply('', name); // kept on the entry straight away
    setAdding(true);
    if (newId.current.name !== name) newId.current = { name, id: generateUUID() };
    const id = newId.current.id;
    try {
      const { error } = await supabase
        .from('b2b_partners')
        .insert([{ id, name, partner_type: 'company', contact_person: '', phone: '' }]);
      // 23505 = an earlier attempt already reached the database
      if (error && error.code !== '23505') throw error;
      if (!mounted.current) return;
      setPartners(prev => (prev.some(p => p.id === id) ? prev : [...prev, { id, name }]));
      if (latest.current.name === name) apply(id, name);
    } catch (err: any) {
      if (mounted.current) setFailed(err?.message || 'Unknown error');
    } finally {
      if (mounted.current) setAdding(false);
    }
  };

  // Leaving the box must never drop what was typed
  const commit = () => {
    if (queryRef.current === null) return;
    if (typed === partnerName) setQuery(null);
    else if (same) apply(same.id, same.name);
    else apply('', typed);
  };

  const label = 'font-semibold text-gray-700 block mb-1';
  const cls = 'w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700 font-medium disabled:opacity-60';
  const option = 'flex w-full items-center gap-1.5 px-3 py-2 text-start cursor-pointer';
  const listed = Boolean(partnerId) || partners.some(p => p.name === partnerName);

  return (
    <>
      <div className="relative">
        <label className={label}>{isAr ? 'من شريك B2B (اختياري)' : 'From B2B partner (optional)'}</label>
        <div className="relative">
          <input
            type="text"
            autoComplete="off"
            disabled={disabled}
            value={query ?? partnerName}
            placeholder={isAr ? 'ابحث أو أضف، أو اتركه فارغاً' : 'Search or add, or leave empty'}
            onChange={e => setQuery(e.target.value)}
            onFocus={e => { setQuery(partnerName); e.target.select(); }}
            onBlur={commit}
            onKeyDown={e => {
              if (e.key === 'Enter' && query !== null) {
                e.preventDefault();
                e.stopPropagation();
                if (!typed) apply('', '');
                else if (same || matches[0]) apply((same || matches[0]).id, (same || matches[0]).name);
                else add(typed);
                e.currentTarget.blur();
              } else if (e.key === 'Escape' && query !== null) {
                e.stopPropagation();
                setQuery(null);
              }
            }}
            className={`${cls} ${partnerName && !disabled ? 'pe-9' : ''}`}
          />
          {partnerName && !disabled && (
            <button
              type="button"
              aria-label={isAr ? 'إزالة الشريك' : 'Remove partner'}
              onMouseDown={e => e.preventDefault()}
              onClick={() => apply('', '')}
              className="absolute end-2.5 top-1/2 -translate-y-1/2 p-0.5 text-gray-400 hover:text-red-700 cursor-pointer"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {query !== null && !disabled && (matches.length > 0 || (typed && !same)) && (
          <ul
            onMouseDown={e => e.preventDefault()}
            className={`${inline ? 'relative' : 'absolute'} z-20 mt-1 max-h-48 w-full min-w-[12rem] overflow-auto rounded-xl border border-gray-200 bg-white py-1 shadow-lg`}
          >
            {matches.map(p => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={e => {
                    apply(p.id, p.name);
                    (e.currentTarget.closest('div')?.querySelector('input') as HTMLInputElement | null)?.blur();
                  }}
                  className={`${option} font-medium text-gray-900 hover:bg-gray-50`}
                >
                  {p.name}
                </button>
              </li>
            ))}
            {typed && !same && (
              <li>
                <button
                  type="button"
                  onClick={e => {
                    add(typed);
                    (e.currentTarget.closest('div')?.querySelector('input') as HTMLInputElement | null)?.blur();
                  }}
                  className={`${option} border-t border-gray-100 font-bold text-red-800 hover:bg-red-50`}
                >
                  <Plus size={13} className="shrink-0" />
                  {isAr ? `إضافة "${typed}" كشريك جديد` : `Add "${typed}" as a new partner`}
                </button>
              </li>
            )}
          </ul>
        )}

        {query === null && partnerName && (
          adding ? (
            <p className="mt-1 text-[11px] font-semibold text-gray-500">{isAr ? 'جارٍ إضافة الشريك…' : 'Adding partner…'}</p>
          ) : listed ? (
            <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
              <Check size={12} /> {isAr ? 'شريك مسجل' : 'Saved partner'}
            </p>
          ) : !disabled && (
            <p className="mt-1 text-[11px] font-semibold text-amber-700">
              {failed
                ? (isAr ? 'لم يُضف إلى قائمة الشركاء، وسيُحفظ الاسم مع السجل. ' : 'Not added to the partner list; the name is still saved on this entry. ')
                : (isAr ? 'غير موجود في قائمة الشركاء. ' : 'Not in the partner list. ')}
              <button type="button" onClick={() => add(partnerName)} className="font-bold underline cursor-pointer">
                {failed ? (isAr ? 'إعادة المحاولة' : 'Retry') : (isAr ? 'أضفه' : 'Add it')}
              </button>
            </p>
          )
        )}
      </div>

      {partnerName && !hideContact && (
        <div>
          <label className={label}>{isAr ? 'الشخص لدى الشريك' : 'Contact at partner'}</label>
          <input
            type="text"
            list="partner-contacts"
            disabled={disabled}
            value={contact}
            onChange={e => onChange({ b2b_partner_id: partnerId, b2b_partner_name: partnerName, partner_contact: e.target.value })}
            placeholder={isAr ? 'مثال: أيوب' : 'e.g. Ayoob'}
            className={cls}
          />
          <datalist id="partner-contacts">
            {contacts.map(name => <option key={name} value={name} />)}
          </datalist>
        </div>
      )}
    </>
  );
}
