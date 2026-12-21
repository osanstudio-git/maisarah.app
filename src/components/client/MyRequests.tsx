import { useState } from 'react';
import { Check, FileText, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../hooks/useAuth';
import { decideQuotation, quoteOpen, useMyRequestsAndQuotes, type ClientQuote, type MyRequest } from '../../utils/clientRequests';
import { clientDay, currencyLabel, friendlyError } from '../../utils/clientText';
import { hrConfirm } from '../common/confirm';
import { MessageBar, StatusBadge } from '../common/uiParts';
import { input, plainButton, primaryButton } from '../crm/club/shared';
import { LoadProblem, RowsSkeleton } from './states';

/**
 * The client's service requests, from asking to the finished work, with the quotations
 * our team sent. A quotation waiting for an answer can be accepted or declined here.
 * `home`: only what is still open, and nothing at all when there is none.
 */

const STAGES: [string, string][] = [
  ['Sent', 'أُرسل'],
  ['Quotation', 'عرض السعر'],
  ['Accepted', 'مقبول'],
  ['In progress', 'قيد التنفيذ'],
  ['Completed', 'مكتمل'],
];

const accepted = (q: ClientQuote) => q.decision === 'accepted' || ['approved', 'invoiced'].includes(q.status);

function stageOf(r: MyRequest, quotes: ClientQuote[]): number {
  if (r.work_status === 'completed') return 4;
  if (r.work_status) return 3;
  if (quotes.some(accepted)) return 2;
  if (quotes.length) return 1;
  return 0;
}

const money = (n: number | null | undefined) => Number(n || 0).toFixed(3);

export default function MyRequests({ home }: { home?: boolean }) {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { user } = useAuth();
  const { requests, quotations, loaded, error, reload } = useMyRequestsAndQuotes(user?.id);

  const quotesOf = (id: string) => quotations.filter(q => q.request_id === id);
  const open = (r: MyRequest) => r.work_status !== 'completed' && (r.status === 'new' || !!r.work_status || quotesOf(r.id).some(quoteOpen));
  const shownRequests = home ? requests.filter(open) : requests;
  const loose = quotations.filter(q => !q.request_id || !requests.some(r => r.id === q.request_id));
  const shownLoose = home ? loose.filter(quoteOpen) : loose;

  if (error) return home ? null : <LoadProblem error={error} onRetry={() => void reload()} />;
  if (!loaded) return home ? null : <RowsSkeleton count={2} />;
  if (!shownRequests.length && !shownLoose.length) {
    return home ? null : (
      <p className="rounded-xl border border-dashed border-gray-200 bg-white p-6 text-center text-sm text-gray-500">
        {L('No requests yet. Open a service and press "Request this service".', 'لا توجد طلبات بعد. افتح أي خدمة واضغط «اطلب هذه الخدمة».')}
      </p>
    );
  }

  // Quotations waiting for an answer first
  const waiting = (r: MyRequest) => Number(quotesOf(r.id).some(quoteOpen));
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-gray-900">{L('My requests', 'طلباتي')}</h2>
      <ul className="space-y-3">
        {shownLoose.map(q => (
          <li key={q.id} className="rounded-xl border border-gray-200 bg-white p-4">
            <QuoteCard quote={q} isAr={isAr} onChanged={reload} />
          </li>
        ))}
        {[...shownRequests].sort((a, b) => waiting(b) - waiting(a)).map(r => {
          const quotes = quotesOf(r.id);
          const stage = stageOf(r, quotes);
          const closed = r.status === 'done' && stage < 2 && !quotes.some(quoteOpen);
          // the newest quotation is the one to answer; older ones stay in the record
          const latest = quotes[0];
          return (
            <li key={r.id} className="rounded-xl border border-gray-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold text-gray-900">
                    {r.service_name}{r.financial_year ? ` · ${L('Financial year', 'السنة المالية')} ${r.financial_year}` : ''}
                  </p>
                  <p className="mt-0.5 text-xs text-gray-500">
                    <bdi dir="ltr">{r.ref_no}</bdi> · {L('Sent', 'أُرسل في')} {clientDay(r.created_at, isAr)}
                  </p>
                </div>
                {closed && <StatusBadge tone="grey">{L('Handled by our team', 'تمت معالجته من فريقنا')}</StatusBadge>}
              </div>
              {!closed && (
                <ol className="mt-3 grid grid-cols-5 gap-1.5">
                  {STAGES.map(([en, ar], i) => (
                    <li key={en} aria-current={i === stage ? 'step' : undefined}>
                      <div className={`h-1.5 rounded-full ${i > stage ? 'bg-gray-200' : stage === 4 ? 'bg-emerald-500' : 'bg-[#A11212]'}`} />
                      <p className={`mt-1.5 text-[11px] leading-tight sm:text-xs ${i === stage ? 'font-semibold text-gray-900' : 'text-gray-500'}`}>{isAr ? ar : en}</p>
                    </li>
                  ))}
                </ol>
              )}
              {stage === 0 && !closed && (
                <p className="mt-2 text-sm text-gray-600">{L('Our team will contact you within 2 working days.', 'سيتواصل معك فريقنا خلال يومي عمل.')}</p>
              )}
              {latest && (stage < 3 || !home) && (
                <div className="mt-3 border-t border-gray-100 pt-3">
                  <QuoteCard quote={latest} isAr={isAr} onChanged={reload} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function QuoteCard({ quote: q, isAr, onChanged }: { quote: ClientQuote; isAr: boolean; onChanged: () => void }) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const omr = currencyLabel(isAr);
  const items = (q.studio?.items || []).filter(i => i?.description);
  const docs = (q.studio?.docs || []).filter(Boolean);
  const notes = (q.studio?.notes || []).filter(Boolean);
  const name = `${L('Quotation', 'عرض السعر')} ${q.number || ''}${q.version > 1 ? ` · ${L('version', 'النسخة')} ${q.version}` : ''}`;

  const explain = (err: unknown) => {
    const code = err instanceof Error ? err.message : '';
    if (code.includes('expired')) return L('This quotation has expired. Ask us for a new one.', 'انتهت صلاحية عرض السعر. اطلب منا عرضاً جديداً.');
    if (code.includes('already_answered') || code.includes('not_open')) return L('This quotation was already answered or changed. Please refresh the page.', 'تمت الإجابة على هذا العرض أو تغيّر. يرجى تحديث الصفحة.');
    if (code.includes('reason_needed')) return L('Please write why, so we can help.', 'يرجى كتابة السبب لنتمكن من المساعدة.');
    return friendlyError(err, isAr);
  };

  const answer = async (accept: boolean) => {
    if (accept && !(await hrConfirm({
      title: L('Accept this quotation?', 'قبول عرض السعر؟'),
      message: `${name} · ${omr} ${money(q.total_amount)}. ${L('Our team will contact you to start the work.', 'سيتواصل معك فريقنا لبدء العمل.')}`,
      confirmText: L('Accept', 'قبول'),
      cancelText: L('Not yet', 'ليس الآن'),
    }))) return;
    setBusy(true);
    setProblem('');
    try {
      await decideQuotation(q.id, accept, reason);
      setDeclining(false);
      onChanged();
    } catch (err) {
      setProblem(explain(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-gray-900"><FileText size={15} className="shrink-0 text-gray-500" /><bdi>{name}</bdi></p>
          <p className="mt-0.5 text-xs text-gray-500">
            {clientDay(q.created_at, isAr)}{q.valid_until ? ` · ${L('valid until', 'صالح حتى')} ${clientDay(q.valid_until, isAr)}` : ''}
          </p>
        </div>
        {q.decision === 'accepted' ? <StatusBadge tone="green">{L('You accepted', 'قبلته')}</StatusBadge>
          : q.decision === 'rejected' ? <StatusBadge tone="red">{L('You declined', 'رفضته')}</StatusBadge>
            : accepted(q) ? <StatusBadge tone="green">{L('Accepted', 'مقبول')}</StatusBadge>
              : q.expired ? <StatusBadge tone="grey">{L('Expired', 'منتهي الصلاحية')}</StatusBadge>
                : <StatusBadge tone="amber">{L('Waiting for your answer', 'بانتظار ردك')}</StatusBadge>}
      </div>

      {items.length > 0 ? (
        <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
          {items.map((i, n) => (
            <li key={n} className="flex items-start justify-between gap-3 px-3 py-2">
              <span className="min-w-0 break-words text-gray-700">
                {i.description}
                {q.studio?.show_qty && Number(i.qty) > 1 && <span className="block text-xs text-gray-500"><bdi dir="ltr">{i.qty} × {money(i.rate)}</bdi></span>}
              </span>
              <bdi dir="ltr" className="shrink-0 tabular-nums text-gray-900">{money(Number(i.qty || 1) * Number(i.rate || 0))}</bdi>
            </li>
          ))}
          {Number(q.studio?.discount) > 0 && (
            <li className="flex justify-between gap-3 px-3 py-2 text-gray-600"><span>{L('Discount', 'الخصم')}</span><bdi dir="ltr" className="tabular-nums">−{money(q.studio?.discount)}</bdi></li>
          )}
        </ul>
      ) : (q.services?.length || q.service_details) ? (
        <p className="break-words text-sm text-gray-700">{q.services?.length ? q.services.join(' · ') : q.service_details}</p>
      ) : null}
      <p className="flex justify-between gap-3 text-sm font-semibold text-gray-900">
        <span>{L('Total', 'الإجمالي')}</span><span className="tabular-nums">{omr} {money(q.total_amount)}</span>
      </p>

      {docs.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-gray-700">{L('Papers we will need', 'المستندات المطلوبة')}</p>
          <ul className="mt-1 list-disc space-y-0.5 ps-5 text-xs text-gray-600">{docs.map(d => <li key={d} className="break-words">{d}</li>)}</ul>
        </div>
      )}
      {notes.length > 0 && <ul className="list-disc space-y-0.5 ps-5 text-xs text-gray-600">{notes.map(n => <li key={n} className="break-words">{n}</li>)}</ul>}
      {q.decision === 'rejected' && q.reason && <p className="break-words text-sm text-gray-600">{L('Your reason', 'سببك')}: {q.reason}</p>}
      {q.expired && !q.decision && !accepted(q) && <p className="text-sm text-gray-600">{L('Ask us for a new quotation if you still need this service.', 'اطلب منا عرضاً جديداً إن كنت لا تزال تحتاج هذه الخدمة.')}</p>}

      {problem && <MessageBar tone="error" onClose={() => setProblem('')}>{problem}</MessageBar>}
      {quoteOpen(q) && (declining ? (
        <form className="space-y-2" onSubmit={e => { e.preventDefault(); if (reason.trim()) void answer(false); }}>
          <label className="block text-sm font-medium text-gray-700">
            {L('Why are you declining? Our team will read it.', 'لماذا ترفض؟ سيقرأ فريقنا السبب.')}
            <textarea required autoFocus rows={2} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} className={`${input} mt-1`} />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={plainButton} onClick={() => setDeclining(false)}>{L('Back', 'رجوع')}</button>
            <button type="submit" className={primaryButton} disabled={busy || !reason.trim()}>{L('Decline quotation', 'رفض العرض')}</button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={plainButton} disabled={busy} onClick={() => { setDeclining(true); setReason(''); }}><X size={15} />{L('Decline', 'رفض')}</button>
          <button type="button" className={primaryButton} disabled={busy} onClick={() => void answer(true)}><Check size={15} />{L('Accept', 'قبول')}</button>
        </div>
      ))}
    </div>
  );
}
