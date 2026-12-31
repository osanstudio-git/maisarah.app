import React from 'react';
import { createPortal } from 'react-dom';
import {
  Users, Target, Clock, PlusCircle, AlertCircle, FileText, CheckCircle2,
  ChevronRight, XCircle, ArrowUpRight, BarChart2, ShieldCheck, Download,
  Trash2, Edit, Award, Sparkles, Building2, UserPlus, FileCheck, Check, ArrowRight,
  TrendingUp, RefreshCw, AlertTriangle, Calendar, Layers, Activity, Loader2,
  PhoneCall, MessageSquare, Send, DollarSign, X, ExternalLink, Filter, Printer, Plus, CheckCheck, Briefcase, KeyRound,
  Search, User
} from 'lucide-react';
import NumericInput from '../common/NumericInput';
import PhoneInputWithCode from '../common/PhoneInputWithCode';

export interface QuoteFormState {
  leadId: string | null;
  clientName: string;
  representativeName: string;
  companyName: string;
  email: string;
  phone: string;
  clientType: 'B2B' | 'B2C';
  preparedBy: string;
  activity: string;
  services: string[];
  baseAmount: string;
  notes: string;
}
/** subs: parts included in this line. They are listed on the document, with no quantity or amount. */
export interface QuoteLineItem { id: string; description: string; qty: number; rate: number; subs?: string[] }
export interface PaymentSchedule { preset: '50_50' | 'full_advance' | 'completion' | 'custom'; advanceTerms: string; balanceTerms: string }

export const DEFAULT_QUOTE_FORM: QuoteFormState = {
  leadId: null, clientName: '', representativeName: '', companyName: '', email: '', phone: '',
  clientType: 'B2B', preparedBy: 'Maisarah Corporate Team', activity: 'Corporate Business Advisory',
  services: ['Tax & VAT'], baseAmount: '350', notes: '',
};
export const DEFAULT_LINE_ITEMS: QuoteLineItem[] = [{ id: '1', description: 'Tax & VAT Advisory & Compliance Services', qty: 1, rate: 350 }];
export const DEFAULT_DOCS_REQUIRED = [
  'COLOR PASSPORT COPIES OF SHAREHOLDERS',
  'COLOR PHOTO OF THE SHARE HOLDER',
  'EMAIL ID',
  'CONTACT NUMBER',
  'DOCUMENTS PROVIDING PREVIOUS EXPERIENCE IN THE SAME LINE OF BUSINESS OR EDUCATION CERTIFICATE',
];
export const DEFAULT_PAYMENT_SCHEDULE: PaymentSchedule = {
  preset: '50_50', advanceTerms: 'Upon signing the quotation: 50%', balanceTerms: 'Upon completion of Visa / Service: 50%',
};
export const DEFAULT_IMPORTANT_NOTES = [
  'All government fees are subject to change without prior notice.',
  'All external approval fees shall be paid by the client as per voucher issued.',
  'Industrial activity fees will be charged based on the specific activity selected.',
  'This quotation is issued based on general business activity. Any variation in cost will be communicated before proceeding.',
];

export const convertNumberToWords = (num: number): string => {
  if (!num || num <= 0) return 'Zero Omani Rials Only';
  const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const inWords = (n: number): string => {
    if (n < 20) return a[n];
    if (n < 100) return b[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + a[n % 10] : '');
    if (n < 1000) return a[Math.floor(n / 100)] + ' Hundred' + (n % 100 !== 0 ? ' ' + inWords(n % 100) : '');
    if (n < 1000000) return inWords(Math.floor(n / 1000)) + ' Thousand' + (n % 1000 !== 0 ? ' ' + inWords(n % 1000) : '');
    return n.toString();
  };

  const whole = Math.floor(num);
  const baisa = Math.round((num - whole) * 1000);
  let result = inWords(whole) + ' Omani Rial';
  if (whole !== 1) result += 's';
  if (baisa > 0) {
    result += ' and ' + inWords(baisa) + ' Baisa';
  }
  result += ' Only';
  return result;
};

interface Props {
  isAr: boolean;
  leads: any[];
  clients: any[];
  clientType?: any;
  showQuotationModal: boolean;
  setShowQuotationModal: (v: boolean) => void;
  editingQuoteId: string | null;
  isSubmittingQuotation: boolean;
  quoteForm: QuoteFormState;
  setQuoteForm: React.Dispatch<React.SetStateAction<QuoteFormState>>;
  quoteLineItems: QuoteLineItem[];
  setQuoteLineItems: React.Dispatch<React.SetStateAction<QuoteLineItem[]>>;
  quoteDiscount: number;
  setQuoteDiscount: (v: number) => void;
  quoteDocsRequired: string[];
  setQuoteDocsRequired: React.Dispatch<React.SetStateAction<string[]>>;
  customDocInput: string;
  setCustomDocInput: (v: string) => void;
  quotePaymentSchedule: PaymentSchedule;
  setQuotePaymentSchedule: React.Dispatch<React.SetStateAction<PaymentSchedule>>;
  quoteImportantNotes: string[];
  setQuoteImportantNotes: React.Dispatch<React.SetStateAction<string[]>>;
  quoteShowQty: boolean;
  setQuoteShowQty: (v: boolean) => void;
  quotePresentationMode: 'detailed' | 'simple';
  setQuotePresentationMode: (v: 'detailed' | 'simple') => void;
  handleOpenCreateEngagementLetter: (initial?: any) => void;
  handleSaveQuotationSubmit: (asDraft?: boolean) => void;
  /** Show "Save draft" (a new quote or one that is still a draft) */
  canSaveDraft?: boolean;
}

/** The Quotation Studio (live A4 builder). Used by the CRM and by the staff Documents page. */
export default function QuotationStudioModal(props: Props) {
  const {
    isAr, leads, clients, clientType, showQuotationModal, setShowQuotationModal, editingQuoteId, isSubmittingQuotation,
    quoteForm, setQuoteForm, quoteLineItems, setQuoteLineItems, quoteDiscount, setQuoteDiscount,
    quoteDocsRequired, setQuoteDocsRequired, customDocInput, setCustomDocInput, quotePaymentSchedule, setQuotePaymentSchedule,
    quoteImportantNotes, setQuoteImportantNotes, quoteShowQty, setQuoteShowQty, quotePresentationMode, setQuotePresentationMode,
    handleOpenCreateEngagementLetter, handleSaveQuotationSubmit, canSaveDraft,
  } = props;
  const [newNote, setNewNote] = React.useState('');

  // what the studio looked like when it opened, to know if anything was changed
  const stateText = JSON.stringify([quoteForm, quoteLineItems, quoteDiscount, quoteDocsRequired, quotePaymentSchedule, quoteImportantNotes, quoteShowQty, quotePresentationMode]);
  const opened = React.useRef('');
  React.useEffect(() => { if (showQuotationModal) opened.current = stateText; }, [showQuotationModal]); // eslint-disable-line react-hooks/exhaustive-deps
  const requestClose = () => {
    if (stateText === opened.current) return setShowQuotationModal(false);
    if (canSaveDraft && window.confirm('Save this quotation as a draft before closing?\n\nOK = Save draft\nCancel = Do not save')) {
      return handleSaveQuotationSubmit(true);
    }
    if (window.confirm('Close without saving? Your changes will be lost.')) setShowQuotationModal(false);
  };

  if (!showQuotationModal) return null;
  return createPortal(
      <div dir="ltr" className="el-print-portal fixed inset-0 z-[100] bg-slate-900/70 flex items-center justify-center p-2 sm:p-4 overflow-hidden">
        {/* Printable CSS style override */}
        <style>{`
          @media print {
          @page { size: A4 portrait; margin: 0; }
          html, body { background: white !important; height: auto !important; overflow: visible !important; }
          body > *:not(.el-print-portal) { display: none !important; }
          .el-print-portal,
          .el-print-portal div:has(#printable-quotation-studio) {
            position: static !important;
            display: block !important;
            overflow: visible !important;
            height: auto !important;
            max-height: none !important;
            width: auto !important;
            max-width: none !important;
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            box-shadow: none !important;
            background: white !important;
            backdrop-filter: none !important;
            animation: none !important;
          }
          #printable-quotation-studio {
            position: static !important;
            width: 100% !important;
            max-width: none !important;
            margin: 0 !important;
            box-shadow: none !important;
            zoom: 1 !important;
            background: white !important;
            color: #1a1a1a !important;
          }
          /* Print the colours and lines exactly as on screen */
          #printable-quotation-studio, #printable-quotation-studio * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .no-print { display: none !important; }
          .el-page { min-height: 295mm !important; padding: 14mm 16mm !important; box-sizing: border-box !important; }
          .el-page-break { break-before: page !important; page-break-before: always !important; }
          #printable-quotation-studio tr, #printable-quotation-studio li { break-inside: avoid; }
        }
        `}</style>

        <div className="bg-slate-100 rounded-xl w-full max-w-7xl h-[94dvh] shadow-2xl flex flex-col overflow-hidden border border-slate-300 text-slate-900">

          {/* Studio Header Bar */}
          <div className="no-print px-5 py-3 bg-white border-b border-slate-300 flex flex-wrap justify-between items-center gap-4 flex-shrink-0">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-slate-100 border border-slate-300 text-slate-700 rounded-md">
                <DollarSign size={22} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-slate-900 text-base">
                    {isAr ? 'استوديو عروض الأسعار التفاعلي' : 'Interactive Quotation Builder'}
                  </h3>
                  {quoteForm.leadId && !editingQuoteId && (
                    <span className="text-[10px] bg-slate-100 text-slate-600 border border-slate-300 px-2.5 py-0.5 rounded-full font-semibold">
                      Pre-filled from Lead #{quoteForm.leadId}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  {isAr ? 'تعديل المعلمات وتوليد مستند طباعة A4 المباشر لشركة ميسرة' : 'Edit parameters to generate a live Maisarah A4 proposal document'}
                </p>
              </div>
            </div>

            {/* Center Mode Switcher */}
            <div className="flex bg-slate-100 p-0.5 rounded-md border border-slate-300">
              <button
                type="button"
                onClick={() => setQuotePresentationMode('detailed')}
                className={`px-3 py-1.5 rounded text-xs font-semibold transition-all cursor-pointer ${quotePresentationMode === 'detailed'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                Detailed View
              </button>
              <button
                type="button"
                onClick={() => setQuotePresentationMode('simple')}
                className={`px-3 py-1.5 rounded text-xs font-semibold transition-all cursor-pointer ${quotePresentationMode === 'simple'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                Simple Summary
              </button>
            </div>

            {/* Action Buttons Right */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-xs font-semibold px-3.5 py-2 rounded-md transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <Printer size={15} /> Print / PDF
              </button>

              {canSaveDraft && (
                <button
                  type="button"
                  onClick={() => handleSaveQuotationSubmit(true)}
                  disabled={isSubmittingQuotation}
                  className="bg-white hover:bg-amber-50 border border-amber-400 text-amber-800 text-xs font-semibold px-3.5 py-2 rounded-md transition-all disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                >
                  Save draft
                </button>
              )}

              <button
                type="button"
                onClick={() => handleSaveQuotationSubmit(false)}
                disabled={isSubmittingQuotation}
                className="bg-slate-900 hover:bg-black text-white text-xs font-semibold px-4 py-2 rounded-md transition-all disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
              >
                {isSubmittingQuotation ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <CheckCircle2 size={15} />
                )}
                <span>{editingQuoteId && !canSaveDraft ? 'Update Quote' : 'Create Quote'}</span>
              </button>

              <button
                onClick={requestClose}
                className="p-2 hover:bg-slate-100 text-slate-500 hover:text-slate-900 rounded-md transition-colors cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>
          </div>

          {/* Split Screen Body */}
          <div className="flex-1 flex flex-col md:flex-row overflow-hidden">

            {/* LEFT PANEL: Interactive Control Panel (50% Width) */}
            <div className="no-print w-full md:w-1/2 p-5 overflow-y-auto space-y-4 bg-white border-b md:border-b-0 md:border-e border-slate-300 text-xs">

              {/* 1. Recipient Selection */}
              <div className="space-y-3 bg-slate-50 p-4 rounded-lg border border-slate-200">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <Users size={15} /> Select Recipient & Client Info
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Choose Existing Lead or Client</label>
                    <select
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) return;
                        const foundLead = leads.find(l => l.id === val);
                        if (foundLead) {
                          setQuoteForm(p => ({
                            ...p,
                            leadId: foundLead.id,
                            clientName: foundLead.name,
                            companyName: foundLead.companyName || '',
                            email: foundLead.email,
                            phone: foundLead.phone,
                            clientType: foundLead.companyName ? 'B2B' : 'B2C'
                          }));
                          return;
                        }
                        const foundClient = clients.find(c => c.id === val);
                        if (foundClient) {
                          setQuoteForm(p => ({
                            ...p,
                            leadId: null,
                            clientName: foundClient.name || foundClient.companyName || '',
                            companyName: foundClient.companyName || '',
                            email: foundClient.email,
                            phone: foundClient.phone,
                            clientType: foundClient.type
                          }));
                        }
                      }}
                      className="w-full bg-white border border-slate-300 text-slate-900 rounded-md px-3 py-2 text-xs font-bold outline-none focus:border-slate-700"
                    >
                      <option value="">-- Choose Client or Lead --</option>
                      <optgroup label="Leads Pipeline">
                        {leads.map(l => (
                          <option key={l.id} value={l.id}>{l.name} {l.companyName ? `(${l.companyName})` : ''}</option>
                        ))}
                      </optgroup>
                      <optgroup label="Onboarded Clients">
                        {clients.map(c => (
                          <option key={c.id} value={c.id}>{c.companyName ? `${c.companyName} (${c.name})` : c.name}</option>
                        ))}
                      </optgroup>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Client Name *</label>
                    <input
                      type="text"
                      required
                      value={quoteForm.clientName}
                      onChange={e => setQuoteForm(p => ({ ...p, clientName: e.target.value }))}
                      className="w-full bg-white border border-slate-300 text-slate-900 rounded-md px-3 py-2 text-xs font-bold outline-none focus:border-slate-700"
                      placeholder="e.g. Al Farsi"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Company Name</label>
                    <input
                      type="text"
                      value={quoteForm.companyName}
                      onChange={e => setQuoteForm(p => ({ ...p, companyName: e.target.value }))}
                      className="w-full bg-white border border-slate-300 text-slate-900 rounded-md px-3 py-2 text-xs font-bold outline-none focus:border-slate-700"
                      placeholder="e.g. Al Farsi LLC / Company"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Client Type</label>
                    <select
                      value={quoteForm.clientType}
                      onChange={e => setQuoteForm(p => ({ ...p, clientType: e.target.value as any }))}
                      className="w-full bg-white border border-slate-300 text-slate-900 rounded-md px-3 py-2 text-xs font-bold outline-none focus:border-slate-700"
                    >
                      <option value="B2B">B2B (Corporate)</option>
                      <option value="B2C">B2C (Individual)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Phone Number</label>
                    <PhoneInputWithCode
                      value={quoteForm.phone}
                      onChange={val => setQuoteForm(p => ({ ...p, phone: val }))}
                      selectClassName="px-2 py-2 bg-white border border-slate-300 text-slate-900 rounded-md text-xs font-bold outline-none focus:border-slate-700 shrink-0 cursor-pointer"
                      inputClassName="flex-1 min-w-0 bg-white border border-slate-300 text-slate-900 rounded-md px-3 py-2 text-xs outline-none focus:border-slate-700"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Email Address</label>
                    <input
                      type="email"
                      value={quoteForm.email}
                      onChange={e => setQuoteForm(p => ({ ...p, email: e.target.value }))}
                      className="w-full bg-white border border-slate-300 text-slate-900 rounded-md px-3 py-2 text-xs outline-none focus:border-slate-700"
                      placeholder="contact@company.om"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Activity / Business Scope</label>
                    <input
                      type="text"
                      value={quoteForm.activity}
                      onChange={e => setQuoteForm(p => ({ ...p, activity: e.target.value }))}
                      className="w-full bg-white border border-slate-300 text-slate-900 rounded-md px-3 py-2 text-xs font-bold outline-none focus:border-slate-700"
                      placeholder="e.g. Corporate Business Advisory"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Prepared By</label>
                    <input
                      type="text"
                      value={quoteForm.preparedBy}
                      onChange={e => setQuoteForm(p => ({ ...p, preparedBy: e.target.value }))}
                      className="w-full bg-white border border-slate-300 text-slate-900 rounded-md px-3 py-2 text-xs font-bold outline-none focus:border-slate-700"
                      placeholder="e.g. Maisarah Corporate Team"
                    />
                  </div>
                </div>
              </div>

              {/* 3. Service Fee Line Items */}
              <div className="space-y-3 bg-slate-50 p-4 rounded-lg border border-slate-200">
                <div className="flex justify-between items-center">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                    <DollarSign size={15} /> Service Fee Items
                  </h4>
                  <label className="ms-auto me-3 flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer">
                    <input type="checkbox" checked={quoteShowQty} onChange={e => setQuoteShowQty(e.target.checked)} className="accent-[#A11212] w-3.5 h-3.5" />
                    Show quantity
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setQuoteLineItems(prev => [
                        ...prev,
                        { id: `item_${Date.now()}`, description: 'Additional Consultancy Line Item', qty: 1, rate: 100 }
                      ]);
                    }}
                    className="bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-[11px] font-semibold px-2.5 py-1 rounded-md flex items-center gap-1 cursor-pointer"
                  >
                    <Plus size={12} /> Add Line Item
                  </button>
                </div>

                <div className="space-y-2">
                  {quoteLineItems.map((item, idx) => (
                    <div key={item.id} className="bg-white p-2 rounded-md border border-slate-200">
                     <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={item.description}
                        onChange={(e) => {
                          const val = e.target.value;
                          setQuoteLineItems(prev => prev.map(i => i.id === item.id ? { ...i, description: val } : i));
                        }}
                        placeholder="Line item title..."
                        className="flex-1 bg-white border border-slate-300 text-slate-900 rounded-md px-2.5 py-1.5 text-xs outline-none focus:border-slate-700"
                      />

                      {quoteShowQty && (
                        <NumericInput
                          min="1"
                          emptyValue={1}
                          placeholder="1"
                          value={item.qty}
                          onValueChange={(val) => {
                            setQuoteLineItems(prev => prev.map(i => i.id === item.id ? { ...i, qty: val } : i));
                          }}
                          className="w-14 bg-white border border-slate-300 text-slate-900 rounded-md px-2 py-1.5 text-xs text-center outline-none"
                        />
                      )}

                      <div className="flex items-center gap-1">
                        <NumericInput
                          step="0.001"
                          placeholder="0.000"
                          value={item.rate}
                          onValueChange={(val) => {
                            setQuoteLineItems(prev => prev.map(i => i.id === item.id ? { ...i, rate: val } : i));
                          }}
                          className="w-24 bg-white border border-slate-300 text-slate-900 font-bold rounded-md px-2 py-1.5 text-xs text-end outline-none focus:border-slate-700"
                        />
                        <span className="text-[10px] text-slate-400 font-bold">OMR</span>
                      </div>

                      {quoteLineItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setQuoteLineItems(prev => prev.filter(i => i.id !== item.id))}
                          className="p-1 text-slate-400 hover:text-red-600 hover:bg-slate-100 rounded-md cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                     </div>

                     {/* Sub-items: parts included in this service. No quantity, no amount. */}
                     <div className="mt-2 ms-3 space-y-1.5 border-s-2 border-slate-200 ps-3">
                       {(item.subs || []).map((sub, subIdx) => (
                         <div key={subIdx} className="flex items-center gap-2">
                           <span className="text-slate-300">•</span>
                           <input
                             type="text"
                             value={sub}
                             onChange={(e) => {
                               const val = e.target.value;
                               setQuoteLineItems(prev => prev.map(i => i.id === item.id ? { ...i, subs: (i.subs || []).map((x, xi) => xi === subIdx ? val : x) } : i));
                             }}
                             placeholder="Included item..."
                             className="flex-1 bg-white border border-slate-200 text-slate-900 rounded-md px-2.5 py-1 text-xs outline-none focus:border-slate-700"
                           />
                           <button
                             type="button"
                             aria-label="Remove sub-item"
                             onClick={() => setQuoteLineItems(prev => prev.map(i => i.id === item.id ? { ...i, subs: (i.subs || []).filter((_, xi) => xi !== subIdx) } : i))}
                             className="p-1 text-slate-400 hover:text-red-600 hover:bg-slate-100 rounded-md cursor-pointer"
                           >
                             <Trash2 size={12} />
                           </button>
                         </div>
                       ))}
                       <button
                         type="button"
                         onClick={() => setQuoteLineItems(prev => prev.map(i => i.id === item.id ? { ...i, subs: [...(i.subs || []), ''] } : i))}
                         className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-[#A11212] cursor-pointer"
                       >
                         <Plus size={11} /> Add sub-item
                       </button>
                     </div>
                    </div>
                  ))}
                </div>

                {/* Financial Adjustments: Discount & VAT */}
                <div className="pt-2 border-t border-slate-200">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Discount (OMR)</label>
                    <NumericInput
                      min="0"
                      placeholder="0.000"
                      value={quoteDiscount}
                      onValueChange={val => setQuoteDiscount(val)}
                      className="w-full bg-white border border-slate-300 text-slate-900 rounded-md px-3 py-1.5 text-xs font-bold outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* 4. Documents Required Checklist */}
              <div className="space-y-3 bg-slate-50 p-4 rounded-lg border border-slate-200">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <FileText size={15} /> Documents Required Checklist
                </h4>

                <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                  {quoteDocsRequired.map((doc, idx) => (
                    <div key={idx} className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-md border border-slate-200">
                      <label className="flex items-center gap-2 cursor-pointer text-[11px] text-slate-800 font-medium">
                        <span className="text-slate-400">•</span>
                        <span>{doc}</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setQuoteDocsRequired(prev => prev.filter(d => d !== doc))}
                        className="text-slate-400 hover:text-red-600 p-1 cursor-pointer"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    placeholder="Add custom required document..."
                    value={customDocInput}
                    onChange={e => setCustomDocInput(e.target.value)}
                    className="flex-1 bg-white border border-slate-300 text-slate-900 rounded-md px-3 py-1.5 text-xs outline-none focus:border-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!customDocInput.trim()) return;
                      setQuoteDocsRequired(prev => [...prev, customDocInput.trim().toUpperCase()]);
                      setCustomDocInput('');
                    }}
                    className="bg-slate-900 hover:bg-black text-white text-xs font-semibold px-3 py-1.5 rounded-md cursor-pointer"
                  >
                    + Add
                  </button>
                </div>
              </div>

              {/* Important Notes (add, edit, remove) */}
              <div className="space-y-3 bg-slate-50 p-4 rounded-lg border border-slate-200">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <FileText size={15} /> Important Notes
                </h4>

                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {quoteImportantNotes.length === 0 && (
                    <p className="text-[11px] text-slate-500 italic">No notes. The section is hidden on the quotation.</p>
                  )}
                  {quoteImportantNotes.map((note, idx) => (
                    <div key={idx} className="flex items-start gap-2">
                      <textarea
                        rows={2}
                        value={note}
                        onChange={e => setQuoteImportantNotes(prev => prev.map((n, i) => (i === idx ? e.target.value : n)))}
                        className="flex-1 bg-white border border-slate-300 text-slate-900 rounded-md px-3 py-1.5 text-xs outline-none focus:border-slate-700 resize-none"
                      />
                      <button
                        type="button"
                        onClick={() => setQuoteImportantNotes(prev => prev.filter((_, i) => i !== idx))}
                        className="text-slate-400 hover:text-red-600 p-1.5 cursor-pointer"
                        title="Remove note"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    placeholder="Add a note..."
                    value={newNote}
                    onChange={e => setNewNote(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (!newNote.trim()) return;
                        setQuoteImportantNotes(prev => [...prev, newNote.trim()]);
                        setNewNote('');
                      }
                    }}
                    className="flex-1 bg-white border border-slate-300 text-slate-900 rounded-md px-3 py-1.5 text-xs outline-none focus:border-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newNote.trim()) return;
                      setQuoteImportantNotes(prev => [...prev, newNote.trim()]);
                      setNewNote('');
                    }}
                    className="bg-slate-900 hover:bg-black text-white text-xs font-semibold px-3 py-1.5 rounded-md cursor-pointer"
                  >
                    + Add
                  </button>
                </div>
              </div>

              {/* 5. Payment Schedule Terms */}
              <div className="space-y-3 bg-slate-50 p-4 rounded-lg border border-slate-200">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <ShieldCheck size={15} /> Payment Schedule Terms
                </h4>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Payment Schedule Option</label>
                  <select
                    value={quotePaymentSchedule.preset}
                    onChange={(e) => {
                      const val = e.target.value as '50_50' | 'full_advance' | 'completion' | 'custom';
                      if (val === '50_50') {
                        setQuotePaymentSchedule({
                          preset: '50_50',
                          advanceTerms: 'Upon signing the quotation: 50%',
                          balanceTerms: 'Upon completion of Visa / Service: 50%'
                        });
                      } else if (val === 'full_advance') {
                        setQuotePaymentSchedule({
                          preset: 'full_advance',
                          advanceTerms: '100% Full Payment upon signing the quotation',
                          balanceTerms: 'Nil (Fully Paid in Advance)'
                        });
                      } else if (val === 'completion') {
                        setQuotePaymentSchedule({
                          preset: 'completion',
                          advanceTerms: 'Nil (0% Advance)',
                          balanceTerms: '100% Full Payment upon completion of service'
                        });
                      } else {
                        setQuotePaymentSchedule(p => ({ ...p, preset: 'custom' }));
                      }
                    }}
                    className="w-full bg-white border border-slate-300 text-slate-900 rounded-md px-3 py-2 text-xs font-bold outline-none focus:border-slate-700"
                  >
                    <option value="50_50">50% Advance / 50% Balance</option>
                    <option value="full_advance">100% Full Advance Payment</option>
                    <option value="completion">100% Payment upon Completion</option>
                    <option value="custom">Custom Terms (Free Text)</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Advance Payment Terms</label>
                    <input
                      type="text"
                      value={quotePaymentSchedule.advanceTerms}
                      onChange={e => setQuotePaymentSchedule(p => ({ ...p, preset: 'custom', advanceTerms: e.target.value }))}
                      className="w-full bg-white border border-slate-300 text-slate-900 rounded-md px-3 py-1.5 text-xs outline-none focus:border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Balance Payment Terms</label>
                    <input
                      type="text"
                      value={quotePaymentSchedule.balanceTerms}
                      onChange={e => setQuotePaymentSchedule(p => ({ ...p, preset: 'custom', balanceTerms: e.target.value }))}
                      className="w-full bg-white border border-slate-300 text-slate-900 rounded-md px-3 py-1.5 text-xs outline-none focus:border-slate-700"
                    />
                  </div>
                </div>
              </div>

            </div>

            {/* RIGHT PANEL: Live Document Preview Studio (A4 Styled Printable Sheet) */}
            <div className="w-full md:w-1/2 bg-slate-200 p-4 sm:p-8 overflow-y-auto flex justify-center items-start">

              {/* A4 Paper Document Container */}
              <div
                id="printable-quotation-studio"
                className="bg-white text-slate-900 shadow-2xl rounded-sm p-6 sm:p-8 w-full max-w-[210mm] min-h-[297mm] flex flex-col justify-between text-[11px] font-sans border border-slate-200 relative select-text"
              >

                {/* DOCUMENT HEADER */}
                <div className="space-y-4">

                  {/* Top Branding Bar */}
                  <div className="flex justify-between items-start border-b-2 border-brand-dark pb-4">
                    <div className="space-y-1">
                      <img src="/logo1.png" alt="Maisarah Logo" className="h-10 object-contain" />
                      <h2 className="text-lg font-black text-brand-dark tracking-tight leading-tight">
                        Maisarah Auditing and Financial Consultant
                      </h2>
                      <p className="text-[10px] text-slate-500 font-bold">
                        C.R No: 1475532 &bull; P.O Box No: 2723, P.C: 130, Ghala Heights, Bousher, Muscat
                      </p>
                    </div>
                    <div className="text-end text-[10px] text-slate-600 font-medium space-y-0.5">
                      <p className="font-bold text-brand-dark">Maisarah Auditing & Financial Consultant</p>
                      <p>Contact: +968 72596534</p>
                      <p>Email: info@maisarah.net</p>
                      <p className="text-brand-dark font-bold">https://maisarah.net/</p>
                    </div>
                  </div>

                  {/* Quotation Title Banner */}
                  <div className="bg-brand-dark text-white p-2.5 text-center rounded-sm">
                    <h1 className="text-base font-black uppercase tracking-wider">QUOTATION</h1>
                  </div>

                  {/* Metadata Header Box */}
                  <div className="grid grid-cols-2 border border-slate-200 text-[10px]">
                    <div className="p-2 border-r border-b border-slate-200">
                      <span className="font-black text-brand-dark uppercase block">CLIENT NAME</span>
                      <span className="font-bold text-slate-800 text-xs">{quoteForm.clientName || '—'}</span>
                    </div>
                    <div className="p-2 border-b border-slate-200">
                      <span className="font-black text-brand-dark uppercase block">COMPANY NAME</span>
                      <span className="font-bold text-slate-800 text-xs">{quoteForm.companyName || (quoteForm.clientType === 'B2B' ? quoteForm.clientName : '—')}</span>
                    </div>
                    <div className="p-2 border-r border-b border-slate-200">
                      <span className="font-black text-brand-dark uppercase block">CONTACT</span>
                      <span className="font-bold text-slate-800 text-xs">{quoteForm.phone || '—'}</span>
                    </div>
                    <div className="p-2 border-b border-slate-200">
                      <span className="font-black text-brand-dark uppercase block">EMAIL</span>
                      <span className="font-bold text-slate-800">{quoteForm.email || '—'}</span>
                    </div>
                    <div className="p-2 border-r border-slate-200">
                      <span className="font-black text-brand-dark uppercase block">PREPARED BY</span>
                      <span className="font-bold text-slate-800">{quoteForm.preparedBy || 'Maisarah Corporate Team'}</span>
                    </div>
                    <div className="p-2">
                      <span className="font-black text-brand-dark uppercase block">ACTIVITY</span>
                      <span className="font-bold text-slate-800">{quoteForm.activity || (quoteForm.clientType === 'B2B' ? 'Corporate Business Advisory' : 'Individual Financial Services')}</span>
                    </div>
                  </div>

                  {/* Itemized Fee Table */}
                  <div className="space-y-2">
                    <div className="bg-brand-dark text-white font-black text-[10px] uppercase px-3 py-1.5 tracking-wider">
                      PACKAGE INCLUDES & FEE BREAKDOWN
                    </div>

                    <table className="w-full border-collapse border border-slate-200 text-[10px]">
                      <thead>
                        <tr className="bg-slate-100 font-black text-slate-700 uppercase border-b border-slate-200">
                          <th className="p-2 text-center w-10">Sl No.</th>
                          <th className="p-2 text-start">Particulars / Service Description</th>
                          {quoteShowQty && <th className="p-2 text-center w-16">Qty</th>}
                          <th className="p-2 text-end w-24">Rate (OMR)</th>
                          <th className="p-2 text-end w-24">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {quoteLineItems.map((line, idx) => (
                          <tr key={line.id} className="hover:bg-slate-50">
                            <td className="p-2 text-center font-bold text-slate-500">{idx + 1}</td>
                            <td className="p-2 font-bold text-slate-800">
                              {line.description}
                              {(line.subs || []).some(x => x.trim()) && (
                                <ul className="mt-1 ms-4 list-disc space-y-0.5 text-[10px] font-medium text-slate-500">
                                  {(line.subs || []).filter(x => x.trim()).map((x, xi) => <li key={xi}>{x}</li>)}
                                </ul>
                              )}
                            </td>
                            {quoteShowQty && <td className="p-2 text-center font-medium">{line.qty}</td>}
                            <td className="p-2 text-end font-medium">{line.rate.toFixed(3)}</td>
                            <td className="p-2 text-end font-black text-slate-900">{(line.qty * line.rate).toFixed(3)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    {/* Totals Summary Box */}
                    {(() => {
                      const lineSub = quoteLineItems.reduce((acc, i) => acc + (i.qty * i.rate), 0);
                      const baseAmt = Math.max(0, lineSub - quoteDiscount);
                      const totalBudget = +baseAmt.toFixed(3);
                      return (
                        <div className="bg-slate-50 border border-slate-200 p-3 space-y-1 text-end">
                          {quoteDiscount > 0 && (
                            <p className="text-[10px] text-slate-500 font-medium">
                              Subtotal: OMR {lineSub.toFixed(3)} &bull; Discount: -OMR {quoteDiscount.toFixed(3)}
                            </p>
                          )}
                          <div className="flex justify-between items-center pt-1 border-t border-slate-200">
                            <div className="text-start">
                              <span className="text-[9px] text-slate-400 font-bold uppercase block">Amount Chargeable (in words)</span>
                              <span className="text-[11px] font-black text-brand-dark italic">
                                {convertNumberToWords(totalBudget)}
                              </span>
                            </div>
                            <div className="text-end">
                              <span className="text-[9px] font-black text-slate-500 uppercase block">TOTAL PACKAGE VALUE</span>
                              <span className="text-base font-black text-brand-dark">OMR {totalBudget.toFixed(3)}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Documents Required Grid */}
                  {quoteDocsRequired.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="bg-brand-dark text-white font-black text-[10px] uppercase px-3 py-1 tracking-wider">
                        DOCUMENTS REQUIRED
                      </div>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[9.5px] text-slate-700 font-medium pl-1">
                        {quoteDocsRequired.map((doc, idx) => (
                          <p key={idx} className="flex items-start gap-1">
                            <span className="font-bold text-brand-dark">{idx + 1}.</span> {doc}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}


                  {/* Payment Schedule Terms */}
                  <div className="space-y-1.5">
                    <div className="bg-brand-dark text-white font-black text-[10px] uppercase px-3 py-1 tracking-wider">
                      PAYMENT SCHEDULE
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-[10px] border border-slate-200 p-2.5">
                      <div>
                        <span className="font-black text-slate-700 block uppercase">ADVANCE PAYMENT</span>
                        <span className="text-slate-600 font-medium">{quotePaymentSchedule.advanceTerms}</span>
                      </div>
                      <div>
                        <span className="font-black text-slate-700 block uppercase">BALANCE PAYMENT</span>
                        <span className="text-slate-600 font-medium">{quotePaymentSchedule.balanceTerms}</span>
                      </div>
                    </div>
                  </div>

                  {/* Important Notes */}
                  {quoteImportantNotes.filter(n => n.trim()).length > 0 && (
                  <div className="space-y-1">
                    <span className="font-black text-[10px] text-slate-700 uppercase block">IMPORTANT NOTES</span>
                    <ul className="list-disc pl-4 text-[9px] text-slate-500 font-medium space-y-0.5">
                      {quoteImportantNotes.filter(n => n.trim()).map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  </div>
                  )}

                </div>

                {/* DOCUMENT FOOTER & BANK DETAILS */}
                <div className="pt-4 border-t-2 border-slate-200 space-y-3 mt-6">

                  {/* Bank Details Box */}
                  <div className="border border-slate-300 p-2.5 rounded-sm bg-slate-50/80 grid grid-cols-2 gap-2 text-[9.5px]">
                    <div className="col-span-2 border-b border-slate-200 pb-1">
                      <span className="font-black text-brand-dark uppercase">MAISARAH BANK DETAILS &bull; BANK MUSCAT</span>
                    </div>
                    <div>
                      <span className="text-slate-500 font-bold block">A/c Holder's Name:</span>
                      <span className="font-black text-slate-800">Maisarah Auditing and Financial Consultant</span>
                    </div>
                    <div>
                      <span className="text-slate-500 font-bold block">Bank Name:</span>
                      <span className="font-black text-slate-800">Bank Muscat</span>
                    </div>
                    <div>
                      <span className="text-slate-500 font-bold block">A/c No:</span>
                      <span className="font-black text-slate-900 font-mono">0328074833720016</span>
                    </div>
                    <div>
                      <span className="text-slate-500 font-bold block">IBAN:</span>
                      <span className="font-black text-slate-900 font-mono">OM640270328074833720016</span>
                    </div>
                    <div className="col-span-2 border-t border-slate-200 pt-1 flex justify-between items-center">
                      <span className="text-slate-500 font-bold">Branch & SWIFT Code:</span>
                      <span className="font-black text-slate-800 font-mono">Ghala Industrial & BMUSOMRXTBG</span>
                    </div>
                  </div>

                  {/* Signatory & Computer Generated Notice */}
                  <div className="flex justify-between items-end pt-2 text-[10px]">
                    <div>
                      <p className="text-[9px] text-slate-400 italic">This is a Computer Generated Quotation</p>
                    </div>
                    <div className="text-end space-y-8">
                      <p className="font-black text-slate-800">for Maisarah Auditing and Financial Consultant</p>
                      <p className="border-t border-slate-400 pt-1 font-bold text-slate-600 inline-block px-4">Authorised Signatory</p>
                    </div>
                  </div>

                </div>

              </div>

            </div>

          </div>

        </div>
      </div>,
    document.body
  );
}
