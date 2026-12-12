import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabaseClient';
import { myEmployeeId, REQUEST_TYPES, requestTypeName, type Decision } from '../../utils/staffRequests';

interface Row extends Decision {
  id: string;
  type: string;
  details?: string | null;
  status: string;
  submitted_date?: string | null;
}

const field = 'w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm outline-none focus:border-[#A11212]';

/** Lets a staff member send a request to the manager and follow the answer */
export default function MyRequests({ isAr }: { isAr: boolean }) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { user } = useAuth();

  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [type, setType] = useState(REQUEST_TYPES[0].value);
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);

  const userId = user?.id;
  const email = user?.email;

  const load = useCallback(async () => {
    if (!userId) return;
    const employeeId = await myEmployeeId({ id: userId, email });
    const { data, error } = await supabase
      .from('hr_requests')
      .select('*')
      .in('employee_id', Array.from(new Set([employeeId, userId])))
      .order('created_at', { ascending: false });
    if (error) setMessage({ text: error.message, bad: true });
    else setRows((data as Row[]) || []);
    setLoading(false);
  }, [userId, email]);

  useEffect(() => {
    void load();
    const channel = supabase
      .channel('my-requests-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_requests' }, () => void load())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [load]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId || !details.trim()) return;
    setSending(true);
    setMessage(null);
    const employeeId = await myEmployeeId({ id: userId, email });
    const { error } = await supabase.from('hr_requests').insert([{
      employee_id: employeeId,
      type,
      details: details.trim(),
      status: 'Pending',
      submitted_date: new Date().toLocaleDateString('en-CA'),
    }]);
    if (error) {
      setMessage({ text: error.message, bad: true });
    } else {
      const name = String(user?.user_metadata?.full_name || email || '');
      await supabase.from('notifications').insert(['manager', 'hr'].map(role => ({
        role,
        type: 'general',
        title: L('New staff request', 'طلب موظف جديد'),
        message: L(`${name} sent a request: ${type}.`, `أرسل ${name} طلباً: ${requestTypeName(type, true)}.`),
        ref_table: 'hr_requests',
      })));
      setDetails('');
      setMessage({ text: L('Request sent.', 'تم إرسال الطلب.') });
      void load();
    }
    setSending(false);
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <form onSubmit={send} className="space-y-3 rounded-3xl border border-gray-100 bg-white p-6 shadow-sm">
        <h3 className="text-base font-bold text-gray-900">{L('New request', 'طلب جديد')}</h3>
        <select aria-label={L('Request type', 'نوع الطلب')} value={type} onChange={e => setType(e.target.value)} className={field}>
          {REQUEST_TYPES.map(t => <option key={t.value} value={t.value}>{requestTypeName(t.value, isAr)}</option>)}
        </select>
        <textarea required rows={4} value={details} onChange={e => setDetails(e.target.value)} placeholder={L('Write what you need and why', 'اكتب ما تحتاجه والسبب')} className={field} />
        {message && <p role="status" className={`text-sm font-medium ${message.bad ? 'text-red-600' : 'text-green-700'}`}>{message.text}</p>}
        <button type="submit" disabled={sending || !details.trim()} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#A11212] py-3 text-sm font-bold text-white hover:bg-[#800e0e] disabled:opacity-50 cursor-pointer">
          {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} {L('Send to manager', 'إرسال للمدير')}
        </button>
      </form>

      <div className="rounded-3xl border border-gray-100 bg-white p-6 shadow-sm lg:col-span-2">
        <h3 className="mb-2 text-base font-bold text-gray-900">{L('My requests', 'طلباتي')}</h3>
        {loading ? (
          <div className="flex justify-center py-10 text-gray-400"><Loader2 className="animate-spin" size={24} /></div>
        ) : rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-gray-500">{L('You have not sent any requests.', 'لم ترسل أي طلبات.')}</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {rows.map(r => (
              <li key={r.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gray-900">{requestTypeName(r.type, isAr)}</p>
                  <p className="whitespace-pre-line text-sm text-gray-600">{r.details}</p>
                  <p className="text-xs text-gray-400">{r.submitted_date}</p>
                  {r.decision_note && <p className="text-xs text-red-600">{L('Reason:', 'السبب:')} {r.decision_note}</p>}
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${r.status === 'Approved' ? 'bg-green-50 text-green-700' : r.status === 'Rejected' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'}`}>
                  {r.status === 'Approved' ? L('Approved', 'معتمد') : r.status === 'Rejected' ? L('Rejected', 'مرفوض') : L('Waiting', 'بالانتظار')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
