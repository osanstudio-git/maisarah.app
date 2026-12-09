import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, ShieldCheck, FileCheck, Building2, Check, Download, Sparkles } from 'lucide-react';
import NumericInput from '../common/NumericInput';

interface PaymentReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  clientData?: {
    clientName?: string;
    companyName?: string;
    registrationNumber?: string;
    contactPhone?: string;
    totalAmount?: number;
    subtotal?: number;
    quoteNumber?: string;
    receiptNumber?: string;
    serviceName?: string;
    paymentMode?: string;
    paymentDate?: string;
    narration?: string;
  };
}

export default function PaymentReceiptModal({
  isOpen,
  onClose,
  clientData
}: PaymentReceiptModalProps) {
  const [receiptType, setReceiptType] = useState<'Payment Receipt' | 'Payment Out'>('Payment Receipt');
  const [receiptNo, setReceiptNo] = useState('REC-2026-8801');
  const [receiptDate, setReceiptDate] = useState(new Date().toISOString().split('T')[0]);
  const [dateOfSupply, setDateOfSupply] = useState(new Date().toISOString().split('T')[0]);
  const [paidToName, setPaidToName] = useState('Client Company LLC');
  const [crNumber, setCrNumber] = useState('1527047');
  const [contactPhone, setContactPhone] = useState('+968 72596534');
  const [poBoxAddress] = useState('Ghala Heights, Bousher, Muscat');
  const [amountPaid, setAmountPaid] = useState<number>(30);
  const [paymentMode, setPaymentMode] = useState('Mobile Payment (Bank Muscat / BenefitPay)');
  const [transDateTime, setTransDateTime] = useState('');
  const [narrationRef, setNarrationRef] = useState('VAT Return Filing & Tax Clearance Q2 2026');
  const [orderTakerSignatory, setOrderTakerSignatory] = useState('Maisarah Authorized Accountant');

  useEffect(() => {
    if (clientData) {
      if (clientData.clientName || clientData.companyName) {
        setPaidToName(clientData.companyName || clientData.clientName || 'Client');
      }
      if (clientData.registrationNumber) {
        setCrNumber(clientData.registrationNumber);
      }
      if (clientData.contactPhone) {
        setContactPhone(clientData.contactPhone);
      }
      if (clientData.totalAmount !== undefined && clientData.totalAmount > 0) {
        setAmountPaid(clientData.totalAmount);
      }
      if (clientData.receiptNumber || clientData.quoteNumber) {
        setReceiptNo(clientData.receiptNumber || `REC-${clientData.quoteNumber}`);
      }
      if (clientData.serviceName) {
        setNarrationRef(clientData.serviceName);
      }
      if (clientData.paymentMode) {
        setPaymentMode(clientData.paymentMode);
      }
      if (clientData.paymentDate) {
        setReceiptDate(clientData.paymentDate);
        setDateOfSupply(clientData.paymentDate);
      }
    }
    const now = new Date();
    setTransDateTime(now.toLocaleDateString() + ' ' + now.toLocaleTimeString());
  }, [clientData, isOpen]);

  if (!isOpen) return null;

  // Amount in words helper
  const convertNumberToWords = (num: number): string => {
    const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

    const inWords = (n: number): string => {
      if (n === 0) return 'Zero';
      if (n < 20) return a[n];
      if (n < 100) return b[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + a[n % 10] : '');
      if (n < 1000) return a[Math.floor(n / 100)] + ' Hundred' + (n % 100 !== 0 ? ' and ' + inWords(n % 100) : '');
      if (n < 100000) return inWords(Math.floor(n / 1000)) + ' Thousand' + (n % 1000 !== 0 ? ' ' + inWords(n % 1000) : '');
      return n.toString();
    };

    const whole = Math.floor(num);
    const baisa = Math.round((num - whole) * 1000);
    let result = inWords(whole) + ' Omani Rial';
    if (whole !== 1) result += 's';
    if (baisa > 0) {
      result += ' and ' + inWords(baisa) + ' Baisa';
    }
    result += ' only';
    return result;
  };

  return createPortal(
    <div dir="ltr" className="pr-print-portal fixed inset-0 z-[100] bg-black/80 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 overflow-hidden">
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 0; }
          html, body { background: white !important; height: auto !important; overflow: visible !important; }
          body > *:not(.pr-print-portal) { display: none !important; }
          .pr-print-portal,
          .pr-print-portal div:has(#printable-payment-receipt) {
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
          #printable-payment-receipt {
            position: relative !important;
            width: 210mm !important;
            max-width: none !important;
            min-height: 296mm !important;
            margin: 0 !important;
            box-shadow: none !important;
            background: white !important;
          }
          #printable-payment-receipt, #printable-payment-receipt * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>

      <div className="bg-slate-950 rounded-3xl w-full max-w-7xl h-[94vh] shadow-2xl flex flex-col overflow-hidden border border-slate-800 animate-in fade-in zoom-in duration-200 text-white">
        
        {/* Top Action Bar */}
        <div className="px-6 py-4 bg-slate-900 border-b border-slate-800 flex justify-between items-center flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-[#A11212]/20 border border-red-500/30 text-red-400 rounded-xl">
              <ShieldCheck size={22} />
            </div>
            <div>
              <h3 className="font-black text-white text-base tracking-wide flex items-center gap-2">
                Official Payment & Receipt Voucher Studio (سند مالي رسمي)
              </h3>
              <p className="text-[11px] text-slate-400">
                Official Proof of Payment &bull; Maisarah Auditing & Financial Services
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="bg-[#A11212] hover:bg-red-800 text-white text-xs font-black uppercase tracking-wider px-4 py-2 rounded-xl transition-all flex items-center gap-1.5 shadow-md shadow-red-900/30 cursor-pointer"
            >
              <Printer size={15} /> Print / Save PDF
            </button>

            <button 
              onClick={onClose} 
              className="p-2 hover:bg-slate-800 text-slate-400 hover:text-white rounded-xl transition-colors cursor-pointer"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Studio Body: Left Controls + Right Live Voucher */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
          
          {/* Left Parameter Controls */}
          <div className="w-full md:w-1/3 p-6 overflow-y-auto space-y-4 bg-slate-900 border-r border-slate-800 text-xs">
            <h4 className="text-xs font-black uppercase tracking-widest text-red-400 border-b border-slate-800 pb-2">
              Voucher Parameters
            </h4>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Voucher Type</label>
                <select
                  value={receiptType}
                  onChange={e => setReceiptType(e.target.value as any)}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl px-2.5 py-2 text-xs font-bold outline-none focus:border-red-500"
                >
                  <option value="Payment Receipt">Payment Receipt (سند قبض)</option>
                  <option value="Payment Out">Payment Out (سند صرف)</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Voucher No.</label>
                <input
                  type="text"
                  value={receiptNo}
                  onChange={e => setReceiptNo(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl px-2.5 py-2 text-xs font-bold outline-none focus:border-red-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Date</label>
                <input
                  type="date"
                  value={receiptDate}
                  onChange={e => setReceiptDate(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl px-2.5 py-2 text-xs font-bold outline-none focus:border-red-500"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Date of Supply</label>
                <input
                  type="date"
                  value={dateOfSupply}
                  onChange={e => setDateOfSupply(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl px-2.5 py-2 text-xs font-bold outline-none focus:border-red-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                {receiptType === 'Payment Receipt' ? 'Received From (Customer / Client)' : 'Paid To (Recipient)'}
              </label>
              <input
                type="text"
                value={paidToName}
                onChange={e => setPaidToName(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-red-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">C.R No (7-Digits)</label>
                <input
                  type="text"
                  maxLength={7}
                  value={crNumber}
                  onChange={e => setCrNumber(e.target.value.replace(/[^0-9]/g, ''))}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl px-2.5 py-2 text-xs font-mono font-bold outline-none focus:border-red-500"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Contact Phone</label>
                <input
                  type="text"
                  value={contactPhone}
                  onChange={e => setContactPhone(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl px-2.5 py-2 text-xs font-bold outline-none focus:border-red-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Paid Amount (OMR)</label>
              <NumericInput
                step="0.001"
                min="0"
                value={amountPaid}
                onValueChange={val => setAmountPaid(val)}
                placeholder="0.000"
                className="w-full bg-slate-950 border border-slate-700 text-red-400 font-black rounded-xl px-3 py-2 text-sm outline-none focus:border-red-500"
              />
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Payment Method</label>
              <input
                type="text"
                value={paymentMode}
                onChange={e => setPaymentMode(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl px-3 py-2 text-xs outline-none focus:border-red-500"
              />
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Service Narration / Purpose</label>
              <textarea
                rows={2}
                value={narrationRef}
                onChange={e => setNarrationRef(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl px-3 py-2 text-xs outline-none focus:border-red-500 resize-none"
              />
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Authorized Signatory Title</label>
              <input
                type="text"
                value={orderTakerSignatory}
                onChange={e => setOrderTakerSignatory(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl px-3 py-2 text-xs outline-none focus:border-red-500"
              />
            </div>
          </div>

          {/* Right Live Document Preview Studio (Sleek Minimalist Voucher) */}
          <div className="w-full md:w-2/3 bg-slate-850 p-4 sm:p-8 overflow-y-auto flex justify-center items-start scrollbar-thin scrollbar-thumb-slate-600">
            
            <div
              id="printable-payment-receipt"
              className="bg-white text-slate-900 shadow-2xl w-full max-w-[210mm] min-h-[290mm] font-sans flex flex-col select-text relative overflow-hidden"
              style={{ fontFamily: "'Inter', 'Segoe UI', Arial, sans-serif" }}
            >
              {/* Top brand band */}
              <div className="h-3 bg-[#A11212]" />
              <div className="h-1 bg-slate-900" />

              {/* Watermark */}
              <div
                className="pointer-events-none absolute inset-0 flex items-center justify-center select-none"
                style={{ opacity: 0.035 }}
              >
                <span className="font-black text-[#A11212]" style={{ fontSize: '300px', lineHeight: 1 }}>M</span>
              </div>

              <div className="relative flex-1 flex flex-col px-10 pt-8 pb-6">
                {/* ── Header ── */}
                <div className="flex items-start justify-between gap-6">
                  <div className="flex items-start gap-3.5">
                    <div className="w-14 h-14 rounded-xl bg-[#A11212] flex items-center justify-center text-white font-black text-2xl shrink-0">M</div>
                    <div>
                      <h2 className="text-[17px] font-black text-slate-900 tracking-tight leading-tight">MAISARAH AUDITING &amp; FINANCIAL CONSULTANT</h2>
                      <p className="text-[12px] font-bold text-[#A11212] mt-0.5" dir="rtl">ميسرة لتدقيق الحسابات والاستشارات المالية</p>
                      <div className="text-[10px] text-slate-500 mt-2 leading-relaxed">
                        <p>Ghala Heights, Al-Jami Al-Akbar St, Muscat, Sultanate of Oman</p>
                        <p>Tel: +968 72596534 / 79995571 &nbsp;|&nbsp; accounts@maisarah.om</p>
                        <p>CR No: <b className="text-slate-800">1475532</b> &nbsp;|&nbsp; VAT Reg: <b className="text-slate-800">OM1100244153</b></p>
                      </div>
                    </div>
                  </div>

                  <div className="text-end shrink-0">
                    <p className="text-[26px] font-black tracking-tight text-slate-900 leading-none">
                      {receiptType === 'Payment Receipt' ? 'RECEIPT' : 'PAYMENT VOUCHER'}
                    </p>
                    <p className="text-[15px] font-black text-[#A11212] mt-1" dir="rtl">
                      {receiptType === 'Payment Receipt' ? 'سند قبض' : 'سند صرف'}
                    </p>
                  </div>
                </div>

                <div className="mt-6 h-px bg-slate-300" />

                {/* ── Voucher meta strip ── */}
                <div className="grid grid-cols-3 mt-0 border-b border-slate-300 text-[11px]">
                  <div className="py-3 pe-4">
                    <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Voucher No. / رقم السند</p>
                    <p className="font-mono font-black text-[13px] text-slate-900 mt-0.5">{receiptNo}</p>
                  </div>
                  <div className="py-3 px-4 border-s border-slate-200">
                    <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Date / التاريخ</p>
                    <p className="font-mono font-black text-[13px] text-slate-900 mt-0.5">{receiptDate}</p>
                  </div>
                  <div className="py-3 ps-4 border-s border-slate-200">
                    <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Date of Supply / تاريخ التوريد</p>
                    <p className="font-mono font-black text-[13px] text-slate-900 mt-0.5">{dateOfSupply}</p>
                  </div>
                </div>

                {/* ── Parties ── */}
                <div className="grid grid-cols-2 gap-6 mt-6">
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-widest text-[#A11212] border-b border-slate-200 pb-1 mb-2">
                      {receiptType === 'Payment Receipt' ? 'Received From / استلمنا من' : 'Paid To / صرف إلى'}
                    </p>
                    <p className="text-[15px] font-black text-slate-900 leading-snug">{paidToName}</p>
                    <div className="text-[11px] text-slate-600 mt-1.5 space-y-0.5">
                      <p>C.R No: <b className="font-mono text-slate-900">{crNumber || '—'}</b></p>
                      {contactPhone && <p>Phone: <b className="font-mono text-slate-900">{contactPhone}</b></p>}
                    </div>
                  </div>
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-widest text-[#A11212] border-b border-slate-200 pb-1 mb-2">Payment Details / بيانات الدفع</p>
                    <table className="w-full text-[11px]">
                      <tbody>
                        <tr><td className="text-slate-500 py-0.5 pe-3 whitespace-nowrap">Method</td><td className="font-bold text-slate-900 py-0.5">{paymentMode}</td></tr>
                        <tr><td className="text-slate-500 py-0.5 pe-3 whitespace-nowrap">Status</td><td className="py-0.5"><span className="inline-block px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-black text-[10px]">PAID / مدفوع</span></td></tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* ── Particulars table ── */}
                <table className="w-full mt-7 text-[11px] border border-slate-300">
                  <thead>
                    <tr className="bg-slate-900 text-white">
                      <th className="text-start font-black uppercase tracking-wider text-[10px] px-3 py-2 w-10">#</th>
                      <th className="text-start font-black uppercase tracking-wider text-[10px] px-3 py-2">Description / البيان</th>
                      <th className="text-end font-black uppercase tracking-wider text-[10px] px-3 py-2 w-36">Amount (OMR)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="align-top">
                      <td className="px-3 py-4 text-slate-500">1</td>
                      <td className="px-3 py-4">
                        <p className="font-bold text-[12px] text-slate-900 whitespace-pre-line">{narrationRef}</p>
                        <p className="text-[10px] text-slate-500 mt-1">Settlement recorded in the Maisarah Financial Ledger &amp; DSR Daily Register.</p>
                      </td>
                      <td className="px-3 py-4 text-end font-mono font-bold text-slate-900">{Number(amountPaid || 0).toFixed(3)}</td>
                    </tr>
                    <tr className="bg-slate-50 border-t-2 border-slate-900">
                      <td />
                      <td className="px-3 py-2.5 text-end font-black uppercase tracking-wider text-[10px] text-slate-700">
                        {receiptType === 'Payment Receipt' ? 'Total Received / إجمالي المستلم' : 'Total Paid / إجمالي المصروف'}
                      </td>
                      <td className="px-3 py-2.5 text-end font-mono font-black text-[15px] text-[#A11212]">OMR {Number(amountPaid || 0).toFixed(3)}</td>
                    </tr>
                  </tbody>
                </table>

                {/* ── Amount in words ── */}
                <div className="mt-4 px-4 py-3 border-s-4 border-[#A11212] bg-slate-50">
                  <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Amount in words / المبلغ كتابةً</p>
                  <p className="text-[12px] font-bold italic text-slate-800 mt-0.5">{convertNumberToWords(Number(amountPaid || 0))}</p>
                </div>

                <div className="flex-1 min-h-6" />

                {/* ── Signatures ── */}
                <div className="grid grid-cols-2 gap-12 mt-10">
                  <div className="text-center">
                    <div className="h-20 border-b border-slate-700" />
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-700 mt-1.5">
                      {receiptType === 'Payment Receipt' ? "Payer's Signature / توقيع الدافع" : "Recipient's Signature / توقيع المستلم"}
                    </p>
                  </div>
                  <div className="text-center relative">
                    <div className="h-20 border-b border-slate-700 flex items-center justify-center">
                      <div className="border-2 border-[#A11212] rounded-md px-4 py-1.5 text-[#A11212] -rotate-3" style={{ opacity: 0.85 }}>
                        <p className="text-[11px] font-black tracking-widest leading-tight">MAISARAH AUDIT</p>
                        <p className="text-[7px] font-bold tracking-[0.25em] leading-tight">OFFICIALLY VERIFIED</p>
                      </div>
                    </div>
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-700 mt-1.5">{orderTakerSignatory}</p>
                    <p className="text-[9px] text-slate-400">For Maisarah Auditing &amp; Financial Consultant</p>
                  </div>
                </div>

                {/* ── Footer ── */}
                <div className="mt-8 pt-3 border-t border-slate-300 flex flex-wrap justify-between gap-x-4 gap-y-1 text-[9px] text-slate-400 font-medium">
                  <span>Computer-generated voucher &bull; Ref: {transDateTime}</span>
                  <span>Bank Muscat A/C: 0328074833720016</span>
                </div>
              </div>

              <div className="h-1.5 bg-[#A11212]" />
            </div>

          </div>

        </div>

      </div>
    </div>,
    document.body
  );
}
