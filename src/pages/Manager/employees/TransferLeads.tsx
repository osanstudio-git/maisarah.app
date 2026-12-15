import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabaseClient';
import { sendWorkNotices } from '../../../utils/assignWork';
import { encodeLeadNotes, parseLeadNotes } from '../../../utils/salesCrmSync';
import { plainButton, primaryButton, input } from './ui';
import type { Person } from './data';


interface Props {
  person: Person;
  people: Person[];
  isAr: boolean;
  /** Called with a message after leads were moved */
  onDone: (message: string) => void;
}

const CLOSED = ['accepted', 'rejected', 'won', 'lost'];

/**
 * When a sales person leaves, all their open leads move to someone else.
 * Closed leads (won or lost) stay as they are, for the record.
 */
export default function TransferLeads({ person, people, isAr, onDone }: Props) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [count, setCount] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const targets = people.filter(p => p.active && p.id !== person.id && [p.role, ...p.extraRoles].includes('sales'));

  const load = useCallback(async () => {
    const { data, error: readError } = await supabase.from('crm_leads').select('id, status').eq('assigned_to', person.id);
    if (readError) { setCount(null); return; }
    setCount((data || []).filter(l => !CLOSED.includes(String(l.status))).length);
  }, [person.id]);

  useEffect(() => { void load(); }, [load]);

  if (count === null || count === 0) return null;

  const run = async () => {
    const receiver = targets.find(p => p.id === to);
    if (!receiver) return;
    setBusy(true);
    setError('');
    try {
      const { data, error: readError } = await supabase.from('crm_leads').select('id, status, notes').eq('assigned_to', person.id);
      if (readError) throw readError;
      const mine = (data || []).filter(l => !CLOSED.includes(String(l.status)));
      const now = new Date().toISOString();
      let moved = 0;
      let failed = '';
      // in small groups, so the database is not asked for hundreds of changes at once
      for (let i = 0; i < mine.length; i += 10) {
        const results = await Promise.all(mine.slice(i, i + 10).map(async lead => {
          const { userNotes, meta } = parseLeadNotes(lead.notes);
          const notes = encodeLeadNotes(userNotes, {
            ...meta,
            owner: receiver.name,
            activity_log: [{
              id: `log-${Date.now()}-${lead.id}`, timestamp: now,
              action: `Transferred from ${person.name} to ${receiver.name}`, author: 'Manager',
            }, ...(meta.activity_log || [])],
          });
          const { data: saved, error: saveError } = await supabase.from('crm_leads')
            .update({ assigned_to: receiver.id, notes, updated_at: now }).eq('id', lead.id).select('id');
          return saveError ? saveError.message : saved?.length ? '' : 'permission';
        }));
        results.forEach(r => { if (r) failed = r; else moved += 1; });
      }
      if (moved > 0) {
        await sendWorkNotices([{
          recipientId: receiver.id,
          title: L(`${moved} leads were transferred to you`, `تم تحويل ${moved} فرصة إليك`),
          message: L(`From ${person.name}. Open Sales to see them.`, `من ${person.name}. افتح المبيعات لعرضها.`),
        }]);
      }
      if (failed) setError(`${L('Some leads were not moved', 'لم يتم نقل بعض الفرص')}: ${failed}`);
      setOpen(false);
      setTo('');
      await load();
      if (moved > 0 && !failed) onDone(L(`${moved} leads moved to ${receiver.name}.`, `تم نقل ${moved} فرصة إلى ${receiver.name}.`));
    } catch (err: any) {
      setError(err.message || L('Could not move the leads', 'تعذر نقل الفرص'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-gray-900">{L('Leads', 'الفرص')}</h3>
      <div className="space-y-3 rounded-lg bg-gray-50 p-3">
        <p className="text-sm text-gray-700">
          {L(`${person.name} has ${count} open lead(s).`, `لدى ${person.name} ${count} فرصة مفتوحة.`)}
        </p>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        {!open ? (
          <button type="button" className={plainButton} onClick={() => setOpen(true)}>{L('Transfer all leads…', 'نقل كل الفرص…')}</button>
        ) : (
          <div className="space-y-2">
            <select className={input} value={to} onChange={e => setTo(e.target.value)} aria-label={L('New sales person', 'موظف المبيعات الجديد')}>
              <option value="">{L('Choose the new sales person…', 'اختر موظف المبيعات الجديد…')}</option>
              {targets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {targets.length === 0 && <p className="text-xs text-amber-700">{L('There is no other active sales person.', 'لا يوجد موظف مبيعات نشط آخر.')}</p>}
            <p className="text-xs text-gray-500">{L('Won and lost leads stay as they are. The new person is told.', 'الفرص المربوحة والخاسرة تبقى كما هي. سيتم إبلاغ الموظف الجديد.')}</p>
            <div className="flex gap-2">
              <button type="button" className={plainButton} disabled={busy} onClick={() => { setOpen(false); setTo(''); }}>{L('Cancel', 'إلغاء')}</button>
              <button type="button" className={primaryButton} disabled={busy || !to} onClick={() => void run()}>
                {busy ? L('Moving…', 'جارٍ النقل…') : L(`Move ${count} lead(s)`, `نقل ${count} فرصة`)}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
