import { useRef, useState } from 'react';
import { ExternalLink, FileText, Paperclip, X } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { hrConfirm } from '../common/confirm';
import { Modal } from '../manager/ClientForm';
import { MAX_DOCUMENT_MB, openDocument, storageName, uploadDocument } from '../../utils/documentFiles';

/**
 * The Tally invoice of one Sales Register line. Invoices are made in Tally;
 * here accounts keep its number and PDF so the client can see them on the Payments page.
 */

export interface InvoiceLine {
  id: string;
  /** All lines of one payment for several services: one invoice for all of them */
  lineIds?: string[];
  client_id?: string | null;
  company_name: string;
  service: string;
  invoice_issued?: boolean;
  invoice_number?: string | null;
  invoice_file_path?: string | null;
  b2b_partner_name?: string | null;
}

const input = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]';
const primary = 'inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#A11212] px-3 py-2 text-sm font-medium text-white hover:bg-[#860e0e] disabled:cursor-default disabled:opacity-50';
const plain = 'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-default disabled:opacity-50';

export default function TallyInvoiceDialog({ line, isAr, onClose, onSaved }: { line: InvoiceLine; isAr: boolean; onClose: () => void; onSaved: () => void }) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [number, setNumber] = useState(line.invoice_number || '');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const partner = !!line.b2b_partner_name;

  const explain = (raw: string) => {
    if (/number_needed/.test(raw)) return L('Write the Tally invoice number.', 'اكتب رقم فاتورة Tally.');
    if (/no_client/.test(raw)) return L('This line has no client, so a PDF cannot be added. Save the number only.', 'هذا السطر بلا عميل، لذا لا يمكن إضافة PDF. احفظ الرقم فقط.');
    if (/PGRST202|42883|does not exist|schema cache/.test(raw)) return L('Run tally_invoices.sql in Supabase first.', 'شغّل tally_invoices.sql في Supabase أولاً.');
    if (/row-level security|violates|Unauthorized|403/i.test(raw)) return L('The PDF could not be uploaded. You may not have permission.', 'تعذر رفع ملف PDF. قد لا تملك الصلاحية.');
    return raw;
  };

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    e.target.value = '';
    if (!chosen) return;
    setError('');
    if (!/\.pdf$/i.test(chosen.name) && chosen.type !== 'application/pdf') return setError(L('Choose a PDF file.', 'اختر ملف PDF.'));
    if (chosen.size > MAX_DOCUMENT_MB * 1048576) return setError(L(`The file is larger than ${MAX_DOCUMENT_MB} MB.`, `الملف أكبر من ${MAX_DOCUMENT_MB} ميجابايت.`));
    setFile(chosen);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!number.trim()) return setError(explain('number_needed'));
    if (file && !line.client_id) return setError(explain('no_client'));
    setError('');
    try {
      let path: string | null = null;
      if (file) {
        setBusy(L('Uploading…', 'جارٍ الرفع…'));
        path = `companies/${line.client_id}/invoices/${storageName(file)}`;
        await uploadDocument(path, file);
      }
      setBusy(L('Saving…', 'جارٍ الحفظ…'));
      for (const id of line.lineIds?.length ? line.lineIds : [line.id]) {
        const { error: failed } = await supabase.rpc('attach_tally_invoice', { p_line: id, p_number: number.trim(), p_path: path, p_name: file?.name || null });
        if (failed) throw new Error(failed.message);
      }
      onSaved();
      onClose();
    } catch (err: any) {
      setError(explain(err?.message || String(err)));
    } finally {
      setBusy('');
    }
  };

  const remove = async () => {
    const sure = await hrConfirm({
      title: L('Remove the Tally invoice?', 'إزالة فاتورة Tally؟'),
      message: L('The number is cleared and the client no longer sees the PDF. Tally is not changed.', 'يُحذف الرقم ولن يرى العميل ملف PDF. لا يتغير شيء في Tally.'),
      confirmText: L('Remove', 'إزالة'), cancelText: L('Keep', 'إبقاء'), tone: 'danger',
    });
    if (!sure) return;
    setBusy(L('Removing…', 'جارٍ الإزالة…'));
    let failed: { message: string } | null = null;
    for (const id of line.lineIds?.length ? line.lineIds : [line.id]) {
      failed = failed || (await supabase.rpc('clear_tally_invoice', { p_line: id })).error;
    }
    setBusy('');
    if (failed) return setError(explain(failed.message));
    onSaved();
    onClose();
  };

  return (
    <Modal title={L('Tally invoice', 'فاتورة Tally')} isAr={isAr} onClose={onClose}>
      <form onSubmit={save} className="space-y-4" dir={isAr ? 'rtl' : 'ltr'}>
        <div className="text-sm">
          <p className="font-semibold text-gray-900">{line.company_name}</p>
          <p className="text-gray-600">{line.service}</p>
        </div>
        <p className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600">
          {partner
            ? L(`Billed to ${line.b2b_partner_name}. The client does not see this invoice.`, `تُصدر الفاتورة إلى ${line.b2b_partner_name}. لا يرى العميل هذه الفاتورة.`)
            : L('Make the invoice in Tally first. The client sees the number and the PDF on their Payments page.', 'أنشئ الفاتورة في Tally أولاً. يرى العميل الرقم وملف PDF في صفحة المدفوعات.')}
        </p>
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-gray-700">{L('Tally invoice number', 'رقم فاتورة Tally')}</span>
          <input autoFocus value={number} maxLength={60} onChange={e => setNumber(e.target.value)} className={input} dir="ltr" placeholder="INV-2026-0001" />
        </label>
        <div className="space-y-2">
          <span className="block text-sm font-medium text-gray-700">{L('Invoice PDF', 'ملف PDF للفاتورة')}</span>
          {line.invoice_file_path && !file && (
            <button type="button" className={plain} onClick={() => void openDocument(line.invoice_file_path!)}><ExternalLink size={15} />{L('Open the saved PDF', 'فتح ملف PDF المحفوظ')}</button>
          )}
          {file && (
            <p className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 text-sm text-gray-800">
              <FileText size={15} className="shrink-0 text-gray-500" /><bdi className="min-w-0 flex-1 break-all py-2">{file.name}</bdi>
              <button type="button" onClick={() => setFile(null)} aria-label={L('Remove the file', 'إزالة الملف')} className="shrink-0 cursor-pointer p-1.5 text-gray-500"><X size={16} /></button>
            </p>
          )}
          <input ref={picker} type="file" accept="application/pdf,.pdf" className="hidden" onChange={pick} />
          {line.client_id ? (
            <button type="button" className={plain} disabled={!!busy} onClick={() => picker.current?.click()}>
              <Paperclip size={15} />{line.invoice_file_path || file ? L('Choose another PDF', 'اختيار ملف PDF آخر') : L('Add the PDF', 'إضافة ملف PDF')}
            </button>
          ) : (
            <p className="text-xs text-gray-500">{L('No client is linked to this line, so only the number can be saved.', 'لا يوجد عميل مرتبط بهذا السطر، لذا يُحفظ الرقم فقط.')}</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          {line.invoice_issued && (
            <button type="button" className={`${plain} border-red-200 text-red-700 hover:bg-red-50`} disabled={!!busy} onClick={remove}>{L('Remove invoice', 'إزالة الفاتورة')}</button>
          )}
          <button type="submit" className={primary} disabled={!!busy}>{busy || L('Save', 'حفظ')}</button>
        </div>
      </form>
    </Modal>
  );
}
