import { clientIdForQuoteName } from '../../utils/clientMatch';
import { createLeadForQuote } from '../../utils/quoteLead';
import { encodeLetterNotes, letterClientData } from '../../utils/letterStore';
import { draftNumber, isEngagementNotes, savedStudio, sendDraft, studioNotes } from '../../utils/draftDocs';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText, FileSignature, Plus, Search, Pencil, RefreshCw, X, Loader2 } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import { normalizeDepartmentId } from '../../utils/departmentScoping';
import { getDepartmentById } from '../../config/departments';
import { formatDateDMY } from '../../components/common/DateDMYInput';
import EngagementLetterModal from '../../components/crm/EngagementLetterModal';
import QuotationStudioModal, {
  DEFAULT_QUOTE_FORM, DEFAULT_LINE_ITEMS, DEFAULT_DOCS_REQUIRED, DEFAULT_PAYMENT_SCHEDULE, DEFAULT_IMPORTANT_NOTES,
  type QuoteFormState, type QuoteLineItem, type PaymentSchedule,
} from '../../components/crm/QuotationStudioModal';

interface ClientRow { id: string; company_name: string; cr_number?: string | null; email?: string | null; phone?: string | null }
interface DocRow {
  id: string;
  quote_number: string | null;
  client_name: string | null;
  service_details: string | null;
  services: string[] | null;
  subtotal: number | null;
  vat_amount: number | null;
  total_amount: number | null;
  status: string | null;
  client_type: string | null;
  notes: string | null;
  valid_until: string | null;
  created_at: string;
}

type Filter = 'all' | 'pending' | 'draft' | 'approved';

const money = (n?: number | null) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

const statusMeta = (s?: string | null) => {
  if (s === 'approved' || s === 'invoiced') return { cls: 'bg-green-50 text-green-700 border-green-200', en: s === 'invoiced' ? 'Invoiced' : 'Approved', ar: s === 'invoiced' ? 'مفوترة' : 'معتمد' };
  if (s === 'declined' || s === 'rejected') return { cls: 'bg-red-50 text-red-700 border-red-200', en: 'Rejected', ar: 'مرفوض' };
  if (s === 'draft') return { cls: 'bg-gray-100 text-gray-600 border-gray-200', en: 'Draft', ar: 'مسودة' };
  return { cls: 'bg-amber-50 text-amber-700 border-amber-200', en: 'Pending', ar: 'بانتظار الموافقة' };
};

const isEngagement = (d: DocRow) => isEngagementNotes(d.notes);

export default function InvoiceCreator() {
  const { i18n } = useTranslation();
  const { user, role, departmentId } = useAuth();
  const isAr = i18n.language === 'ar';
  const t = (en: string, ar: string) => (isAr ? ar : en);

  const effectiveDeptId = useMemo(
    () => normalizeDepartmentId(departmentId || user?.user_metadata?.department_id || 'bookkeeping'),
    [departmentId, user?.user_metadata?.department_id],
  );
  const deptConfig = useMemo(() => getDepartmentById(effectiveDeptId), [effectiveDeptId]);

  const [docs, setDocs] = useState<DocRow[]>([]);
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  // Quotation Studio (same builder as the CRM)
  const [studioOpen, setStudioOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [quoteForm, setQuoteForm] = useState<QuoteFormState>(DEFAULT_QUOTE_FORM);
  const [lineItems, setLineItems] = useState<QuoteLineItem[]>(DEFAULT_LINE_ITEMS);
  const [discount, setDiscount] = useState(0);
  const [docsRequired, setDocsRequired] = useState<string[]>(DEFAULT_DOCS_REQUIRED);
  const [customDoc, setCustomDoc] = useState('');
  const [schedule, setSchedule] = useState<PaymentSchedule>(DEFAULT_PAYMENT_SCHEDULE);
  const [importantNotes, setImportantNotes] = useState<string[]>(DEFAULT_IMPORTANT_NOTES);
  const [showQty, setShowQty] = useState(true);
  const [mode, setMode] = useState<'detailed' | 'simple'>('detailed');

  // Engagement letter (same as the CRM)
  const [pickOpen, setPickOpen] = useState(false);
  const [pickClientId, setPickClientId] = useState('');
  const [pickName, setPickName] = useState('');
  const [letterOpen, setLetterOpen] = useState(false);
  const [letterClient, setLetterClient] = useState<any>(null);
  const [editingLetterId, setEditingLetterId] = useState<string | null>(null);

  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      let q = supabase
        .from('quotations')
        .select('id, quote_number, client_name, service_details, services, subtotal, vat_amount, total_amount, status, client_type, notes, valid_until, created_at')
        .order('created_at', { ascending: false })
        .limit(100);
      if (role !== 'manager') {
        q = user?.id ? q.or(`created_by.eq.${user.id},department_id.eq.${effectiveDeptId}`) : q.eq('department_id', effectiveDeptId);
      }
      const [docsRes, clientsRes] = await Promise.all([
        q,
        supabase.from('clients').select('id, company_name, cr_number, email, phone').eq('is_archived', false).order('company_name'),
      ]);
      if (docsRes.error) setMsg({ ok: false, text: (isAr ? 'تعذر تحميل المستندات: ' : 'Could not load the documents: ') + docsRes.error.message });
      if (docsRes.data) setDocs(docsRes.data as DocRow[]);
      if (clientsRes.data) setClients(clientsRes.data as ClientRow[]);
    } finally {
      setLoading(false);
    }
  }, [role, user?.id, effectiveDeptId]);

  useEffect(() => { load(); }, [load]);

  // Clients in the shape the Studio expects
  const studioClients = useMemo(
    () => clients.map(c => ({ id: c.id, name: c.company_name, companyName: c.company_name, email: c.email || '', phone: c.phone || '', type: 'B2B' as const })),
    [clients],
  );

  const openNewQuote = () => {
    setEditingId(null);
    setQuoteForm(DEFAULT_QUOTE_FORM);
    setLineItems(DEFAULT_LINE_ITEMS);
    setDiscount(0);
    setStudioOpen(true);
  };

  const openEditQuote = (d: DocRow) => {
    const subtotal = Number(d.subtotal || 0);
    setEditingId(d.id);
    // saved with everything typed: open it exactly as it was
    const saved = savedStudio(d.notes);
    if (saved) {
      setQuoteForm(saved.form);
      setLineItems(saved.items);
      setDiscount(saved.discount || 0);
      setDocsRequired(saved.docs);
      setSchedule(saved.schedule);
      setImportantNotes(saved.notes);
      setShowQty(saved.showQty);
      setMode(saved.mode);
      setStudioOpen(true);
      return;
    }
    setQuoteForm({
      ...DEFAULT_QUOTE_FORM,
      clientName: d.client_name || '',
      clientType: (d.client_type as any) === 'B2C' ? 'B2C' : 'B2B',
      services: d.services && d.services.length ? d.services : DEFAULT_QUOTE_FORM.services,
      baseAmount: String(subtotal),
    });
    setLineItems([{ id: '1', description: (d.services && d.services[0]) || d.service_details || 'Services', qty: 1, rate: subtotal }]);
    setDiscount(0);
    setStudioOpen(true);
  };

  const saveQuote = async (asDraft = false) => {
    if (saving) return;
    setSaving(true);
    try {
      const lineSubtotal = lineItems.reduce((acc, i) => acc + i.qty * i.rate, 0);
      const base = Math.max(0, lineSubtotal - discount);
      const vat = 0;
      const total = +base.toFixed(3);
      const names = lineItems.map(i => i.description);
      const clientName = quoteForm.companyName
        ? (quoteForm.clientName && quoteForm.clientName !== quoteForm.companyName ? `${quoteForm.companyName} (${quoteForm.clientName})` : quoteForm.companyName)
        : (quoteForm.clientName || 'Valued Client');
      const row = {
        client_id: clientIdForQuoteName(clientName, clients),
        client_name: clientName,
        notes: studioNotes(`Proposal for ${quoteForm.companyName || quoteForm.clientName || 'Client'}`, {
          form: quoteForm, items: lineItems, discount, docs: docsRequired, schedule, notes: importantNotes, showQty, mode,
        }),
        client_type: quoteForm.clientType,
        services: names.length ? names : quoteForm.services,
        service_details: names.join(', '),
        subtotal: base,
        vat_amount: vat,
        total_amount: total,
      };
      if (editingId) {
        const { error } = await supabase.from('quotations').update(asDraft ? { ...row, status: 'draft' } : row).eq('id', editingId);
        if (error) throw error;
        if (asDraft) {
          setMsg({ ok: true, text: t('Draft saved.', 'تم حفظ المسودة.') });
        } else {
          const num = `QT-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
          if (await sendDraft(editingId, 'sent', num)) {
            // a draft becomes a real quotation now
            if (!row.client_id) {
              const leadId = await createLeadForQuote({
                contactName: quoteForm.clientName, companyName: quoteForm.companyName, phone: quoteForm.phone, email: quoteForm.email,
                services: names, value: total, owner: user?.user_metadata?.full_name, userId: user?.id,
              });
              if (leadId) await supabase.from('quotations').update({ lead_id: leadId }).eq('id', editingId);
            }
            setMsg({ ok: true, text: t(`Quotation ${num} created from your draft.`, `تم إنشاء عرض السعر ${num} من مسودتك.`) });
          } else {
            setMsg({ ok: true, text: t('Quotation updated.', 'تم تحديث عرض السعر.') });
          }
        }
      } else {
        const num = asDraft ? draftNumber('QT') : `QT-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
        // Not a registered client: add it to the lead pipeline (only when really sent)
        const leadId = row.client_id || asDraft ? null : await createLeadForQuote({
          contactName: quoteForm.clientName,
          companyName: quoteForm.companyName,
          phone: quoteForm.phone,
          email: quoteForm.email,
          services: names,
          value: total,
          owner: user?.user_metadata?.full_name,
          userId: user?.id,
        });
        const { error } = await supabase.from('quotations').insert([{
          ...row,
          ...(leadId ? { lead_id: leadId } : {}),
          quote_number: num,
          status: asDraft ? 'draft' : 'sent',
          valid_until: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
          created_by: user?.id || null,
          department_id: effectiveDeptId,
        }]);
        if (error) throw error;
        setMsg({ ok: true, text: asDraft ? t('Draft saved.', 'تم حفظ المسودة.') : t(`Quotation ${num} created.`, `تم إنشاء عرض السعر ${num}.`) });
      }
      setStudioOpen(false);
      setEditingId(null);
      await load();
    } catch (err: any) {
      setMsg({ ok: false, text: err.message || 'Could not save the quotation' });
    } finally {
      setSaving(false);
    }
  };

  const startLetter = () => {
    const c = clients.find(x => x.id === pickClientId);
    const name = (c?.company_name || pickName).trim();
    if (!name) return;
    setLetterClient({
      clientName: name,
      companyName: name,
      crNumber: c?.cr_number || '',
      email: c?.email || '',
      phone: c?.phone || '',
      serviceType: 'Annual Statutory Audit',
      quoteNumber: `EL-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
    });
    setPickOpen(false);
    setPickClientId('');
    setPickName('');
    setEditingLetterId(null);
    setLetterOpen(true);
  };

  const openLetter = (d: DocRow) => {
    setLetterClient(letterClientData({ notes: d.notes, clientName: d.client_name, total: Number(d.total_amount ?? d.subtotal ?? 0), number: d.quote_number }));
    setEditingLetterId(d.id);
    setLetterOpen(true);
  };

  const saveLetter = async (letter: any, asDraft?: boolean) => {
    try {
      const fee = Number(letter.totalFeeOMR) || 0;
      const row = {
        client_id: clientIdForQuoteName(letter.clientName || letterClient?.companyName || '', clients),
        client_name: letter.clientName || letterClient?.companyName || 'Client',
        client_type: 'B2B',
        subtotal: fee,
        vat_amount: 0,
        total_amount: fee,
        services: ['Statutory Audit & Assurance'],
        service_details: `Annual Statutory Audit Engagement for ${letter.yearsCovered}. Total: OMR ${fee}`,
        notes: encodeLetterNotes(`Audit Engagement Letter for ${letter.clientName} (CR: ${letter.clientCr}). Covers ${letter.yearsCovered}.`, letter),
      };
      if (editingLetterId) {
        const { data, error } = await supabase.from('quotations').update(row).eq('id', editingLetterId).select('id');
        if (error) throw error;
        if (!data?.length) throw new Error(t('You do not have permission to change this letter.', 'لا توجد صلاحية لتعديل هذا الخطاب.'));
        if (asDraft) await supabase.from('quotations').update({ status: 'draft' }).eq('id', editingLetterId);
        else await sendDraft(editingLetterId, 'pending', `EL-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`);
      } else {
        const { error } = await supabase.from('quotations').insert({
          ...row,
          quote_number: asDraft ? draftNumber('EL') : (letterClient?.quoteNumber || null),
          status: asDraft ? 'draft' : 'pending',
          created_by: user?.id || null,
          department_id: effectiveDeptId,
        });
        if (error) throw error;
      }
      setMsg({ ok: true, text: asDraft ? t('Draft saved.', 'تم حفظ المسودة.') : t('Engagement letter saved.', 'تم حفظ خطاب الارتباط.') });
      setLetterOpen(false);
      await load();
    } catch (err: any) {
      setMsg({ ok: false, text: err.message || 'Could not save the letter' });
    }
  };

  const visible = docs.filter(d => {
    const s = d.status || 'pending';
    const okFilter = filter === 'all' || (filter === 'draft' ? s === 'draft' : filter === 'approved' ? s === 'approved' || s === 'invoiced' : !['approved', 'invoiced', 'declined', 'rejected', 'draft'].includes(s));
    const q = search.trim().toLowerCase();
    const okSearch = !q || (d.client_name || '').toLowerCase().includes(q) || (d.quote_number || '').toLowerCase().includes(q) || (d.service_details || '').toLowerCase().includes(q);
    return okFilter && okSearch;
  });

  const pendingCount = docs.filter(d => !['approved', 'invoiced', 'declined', 'rejected', 'draft'].includes(d.status || 'pending')).length;
  const draftCount = docs.filter(d => d.status === 'draft').length;
  const approvedCount = docs.filter(d => d.status === 'approved' || d.status === 'invoiced').length;

  const tabs: { id: Filter; en: string; ar: string; n: number }[] = [
    { id: 'all', en: 'All', ar: 'الكل', n: docs.length },
    { id: 'pending', en: 'Pending', ar: 'قيد الانتظار', n: pendingCount },
    { id: 'draft', en: 'Drafts', ar: 'المسودات', n: draftCount },
    { id: 'approved', en: 'Approved', ar: 'معتمدة', n: approvedCount },
  ];

  return (
    <div className="max-w-6xl mx-auto space-y-5 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Header */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 border-s-4 border-s-brand-dark">
        <div>
          <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">{isAr ? deptConfig?.name_ar || deptConfig?.name : deptConfig?.name}</p>
          <h2 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">{t('Quotes & Engagement Letters', 'عروض الأسعار وخطابات الارتباط')}</h2>
          <p className="text-xs sm:text-sm text-gray-500 mt-1">{t('Create the same quotations and engagement letters as the CRM, and follow their status.', 'أنشئ عروض الأسعار وخطابات الارتباط نفسها المستخدمة في CRM وتابع حالتها.')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={openNewQuote} className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-dark hover:bg-brand text-white text-xs font-black cursor-pointer shadow-sm">
            <Plus size={15} /> {t('New quotation', 'عرض سعر جديد')}
          </button>
          <button onClick={() => setPickOpen(true)} className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-gray-200 hover:border-brand-dark text-gray-800 text-xs font-black cursor-pointer">
            <FileSignature size={15} /> {t('New engagement letter', 'خطاب ارتباط جديد')}
          </button>
        </div>
      </div>

      {msg && (
        <div className={`flex items-start justify-between gap-3 p-3 rounded-xl border text-xs font-bold ${msg.ok ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
          <span>{msg.text}</span>
          <button onClick={() => setMsg(null)} className="cursor-pointer"><X size={14} /></button>
        </div>
      )}

      {/* Summary */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { l: t('All documents', 'كل المستندات'), v: docs.length },
          { l: t('Pending', 'قيد الانتظار'), v: pendingCount },
          { l: t('Approved', 'معتمدة'), v: approvedCount },
        ].map(k => (
          <div key={k.l} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
            <p className="text-2xl font-black text-gray-900 leading-none">{k.v}</p>
            <p className="text-[11px] font-bold text-gray-400 mt-1.5">{k.l}</p>
          </div>
        ))}
      </div>

      {/* List */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm">
        <div className="p-4 flex flex-wrap items-center justify-between gap-3 border-b border-gray-100">
          <div className="flex gap-1 bg-gray-100 p-1 rounded-xl">
            {tabs.map(tb => (
              <button key={tb.id} onClick={() => setFilter(tb.id)} className={`px-3 py-1.5 rounded-lg text-xs font-black cursor-pointer ${filter === tb.id ? 'bg-white text-brand-dark shadow-sm' : 'text-gray-500'}`}>
                {t(tb.en, tb.ar)} <span className="text-gray-400">{tb.n}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search size={14} className="absolute top-1/2 -translate-y-1/2 start-3 text-gray-400" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('Search client, number or service', 'ابحث بالعميل أو الرقم أو الخدمة')} className="ps-9 pe-3 py-2 w-64 max-w-full bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold outline-none focus:border-brand-dark" />
            </div>
            <button onClick={load} title={t('Refresh', 'تحديث')} className="p-2 rounded-xl border border-gray-200 text-gray-500 hover:text-brand-dark cursor-pointer"><RefreshCw size={14} /></button>
          </div>
        </div>

        {loading ? (
          <div className="p-10 flex justify-center text-gray-400"><Loader2 className="animate-spin" /></div>
        ) : visible.length === 0 ? (
          <div className="p-12 text-center text-sm text-gray-400">
            <FileText className="mx-auto mb-2 text-gray-300" size={30} />
            {docs.length === 0 ? t('No quotations or engagement letters yet. Create the first one above.', 'لا توجد عروض أسعار أو خطابات بعد. أنشئ أول مستند من الأعلى.') : t('Nothing matches your search.', 'لا توجد نتائج مطابقة.')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[10px] uppercase tracking-widest text-gray-400 text-start">
                  <th className="px-4 py-3 text-start">{t('Document', 'المستند')}</th>
                  <th className="px-4 py-3 text-start">{t('Client', 'العميل')}</th>
                  <th className="px-4 py-3 text-start">{t('Service', 'الخدمة')}</th>
                  <th className="px-4 py-3 text-end">{t('Total (OMR)', 'الإجمالي (ر.ع)')}</th>
                  <th className="px-4 py-3 text-start">{t('Status', 'الحالة')}</th>
                  <th className="px-4 py-3 text-start">{t('Date', 'التاريخ')}</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {visible.map(d => {
                  const st = statusMeta(d.status);
                  const letter = isEngagement(d);
                  return (
                    <tr key={d.id} className="hover:bg-gray-50/70">
                      <td className="px-4 py-3">
                        <p className="font-black text-gray-900 font-mono">{d.quote_number || '—'}</p>
                        <span className="text-[10px] font-bold text-gray-400">{letter ? t('Engagement letter', 'خطاب ارتباط') : t('Quotation', 'عرض سعر')}</span>
                      </td>
                      <td className="px-4 py-3 font-bold text-gray-800">{d.client_name || '—'}</td>
                      <td className="px-4 py-3 text-gray-600 max-w-[16rem] truncate">{(d.services && d.services[0]) || d.service_details || '—'}</td>
                      <td className="px-4 py-3 text-end font-mono font-black text-gray-900">{money(d.total_amount ?? d.subtotal)}</td>
                      <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-full border text-[10px] font-black ${st.cls}`}>{t(st.en, st.ar)}</span></td>
                      <td className="px-4 py-3 text-gray-500">{formatDateDMY(d.created_at)}</td>
                      <td className="px-4 py-3 text-end">
                        {letter ? (
                          <button onClick={() => openLetter(d)} className="inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 py-1.5 rounded-lg border border-gray-200 text-[11px] font-bold text-gray-700 hover:border-brand-dark hover:text-brand-dark cursor-pointer">
                            <Pencil size={13} /> {t('View / Edit', 'عرض / تعديل')}
                          </button>
                        ) : (
                          <button onClick={() => openEditQuote(d)} title={t('Open', 'فتح')} className="p-1.5 rounded-lg text-gray-400 hover:text-brand-dark hover:bg-gray-100 cursor-pointer"><Pencil size={14} /></button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Client chooser for a new engagement letter */}
      {pickOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setPickOpen(false)}>
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl p-6 space-y-4" dir={isAr ? 'rtl' : 'ltr'} onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-black text-gray-900">{t('New engagement letter', 'خطاب ارتباط جديد')}</h3>
                <p className="text-xs text-gray-500 mt-0.5">{t('Choose the client first.', 'اختر العميل أولاً.')}</p>
              </div>
              <button onClick={() => setPickOpen(false)} className="text-gray-400 cursor-pointer"><X size={18} /></button>
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1">{t('Existing client', 'عميل موجود')}</label>
              <select value={pickClientId} onChange={e => setPickClientId(e.target.value)} className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:border-brand-dark">
                <option value="">{t('-- Choose a client --', '-- اختر عميلاً --')}</option>
                {clients.map(c => <option key={c.id} value={c.id}>{c.company_name}</option>)}
              </select>
            </div>
            {!pickClientId && (
              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1">{t('Or type a new name', 'أو اكتب اسماً جديداً')}</label>
                <input value={pickName} onChange={e => setPickName(e.target.value)} placeholder={t('Company name', 'اسم الشركة')} className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:border-brand-dark" />
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setPickOpen(false)} className="px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 text-xs font-black cursor-pointer">{t('Cancel', 'إلغاء')}</button>
              <button onClick={startLetter} disabled={!pickClientId && !pickName.trim()} className="px-5 py-2.5 rounded-xl bg-brand-dark text-white text-xs font-black cursor-pointer disabled:opacity-50">{t('Continue', 'متابعة')}</button>
            </div>
          </div>
        </div>
      )}

      <QuotationStudioModal
        isAr={isAr}
        leads={[]}
        clients={studioClients}
        showQuotationModal={studioOpen}
        setShowQuotationModal={v => { setStudioOpen(v); if (!v) setEditingId(null); }}
        editingQuoteId={editingId}
        isSubmittingQuotation={saving}
        quoteForm={quoteForm} setQuoteForm={setQuoteForm}
        quoteLineItems={lineItems} setQuoteLineItems={setLineItems}
        quoteDiscount={discount} setQuoteDiscount={setDiscount}
        quoteDocsRequired={docsRequired} setQuoteDocsRequired={setDocsRequired}
        customDocInput={customDoc} setCustomDocInput={setCustomDoc}
        quotePaymentSchedule={schedule} setQuotePaymentSchedule={setSchedule}
        quoteImportantNotes={importantNotes} setQuoteImportantNotes={setImportantNotes}
        quoteShowQty={showQty} setQuoteShowQty={setShowQty}
        quotePresentationMode={mode} setQuotePresentationMode={setMode}
        handleOpenCreateEngagementLetter={(init: any) => { setStudioOpen(false); setPickName(init?.companyName || init?.clientName || ''); setPickOpen(true); }}
        handleSaveQuotationSubmit={asDraft => saveQuote(!!asDraft)}
        canSaveDraft={!editingId || docs.find(d => d.id === editingId)?.status === 'draft'}
      />

      <EngagementLetterModal
        isOpen={letterOpen}
        onClose={() => setLetterOpen(false)}
        clientData={letterClient}
        onSave={saveLetter}
        canSaveDraft={!editingLetterId || docs.find(d => d.id === editingLetterId)?.status === 'draft'}
      />
    </div>
  );
}
