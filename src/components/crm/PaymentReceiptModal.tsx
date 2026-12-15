import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, Receipt } from 'lucide-react';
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

const PAYMENT_METHODS = ['Cash', 'Bank transfer', 'Cheque', 'Mobile Payment (Bank Muscat / BenefitPay)', 'POS / Card'];

const LABEL = 'block text-[11px] font-semibold text-slate-600 mb-1';
const FIELD = 'w-full bg-white border border-slate-300 text-slate-900 rounded-md px-2.5 py-2 text-xs outline-none focus:border-slate-700 focus:ring-1 focus:ring-slate-700';

function convertNumberToWords(num: number): string {
  const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const inWords = (n: number): string => {
    if (n === 0) return 'Zero';
    if (n < 20) return a[n];
    if (n < 100) return b[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + a[n % 10] : '');
    if (n < 1000) return a[Math.floor(n / 100)] + ' Hundred' + (n % 100 !== 0 ? ' and ' + inWords(n % 100) : '');
    if (n < 1000000) return inWords(Math.floor(n / 1000)) + ' Thousand' + (n % 1000 !== 0 ? ' ' + inWords(n % 1000) : '');
    return n.toString();
  };
  const whole = Math.floor(num);
  const baisa = Math.round((num - whole) * 1000);
  let result = inWords(whole) + ' Omani Rial' + (whole !== 1 ? 's' : '');
  if (baisa > 0) result += ' and ' + inWords(baisa) + ' Baisa';
  return result + ' only';
}

export default function PaymentReceiptModal({ isOpen, onClose, clientData }: PaymentReceiptModalProps) {
  const today = new Date().toISOString().split('T')[0];
  const [receiptType, setReceiptType] = useState<'Payment Receipt' | 'Payment Out'>('Payment Receipt');
  const [receiptNo, setReceiptNo] = useState('REC-2026-8801');
  const [receiptDate, setReceiptDate] = useState(today);
  const [dateOfSupply, setDateOfSupply] = useState(today);
  const [paidToName, setPaidToName] = useState('Client Company LLC');
  const [crNumber, setCrNumber] = useState('1527047');
  const [contactPhone, setContactPhone] = useState('+968 72596534');
  const [amountPaid, setAmountPaid] = useState<number>(30);
  const [paymentMode, setPaymentMode] = useState('Mobile Payment (Bank Muscat / BenefitPay)');
  const [transDateTime, setTransDateTime] = useState('');
  const [narrationRef, setNarrationRef] = useState('VAT Return Filing & Tax Clearance Q2 2026');
  const [signatory, setSignatory] = useState('Maisarah Authorized Accountant');

  useEffect(() => {
    if (clientData) {
      if (clientData.clientName || clientData.companyName) setPaidToName(clientData.companyName || clientData.clientName || 'Client');
      if (clientData.registrationNumber) setCrNumber(clientData.registrationNumber);
      if (clientData.contactPhone) setContactPhone(clientData.contactPhone);
      if (clientData.totalAmount !== undefined && clientData.totalAmount > 0) setAmountPaid(clientData.totalAmount);
      if (clientData.receiptNumber || clientData.quoteNumber) setReceiptNo(clientData.receiptNumber || `REC-${clientData.quoteNumber}`);
      if (clientData.serviceName) setNarrationRef(clientData.serviceName);
      if (clientData.paymentMode) setPaymentMode(clientData.paymentMode);
      if (clientData.paymentDate) {
        setReceiptDate(clientData.paymentDate);
        setDateOfSupply(clientData.paymentDate);
      }
    }
    const now = new Date();
    setTransDateTime(now.toLocaleDateString() + ' ' + now.toLocaleTimeString());
  }, [clientData, isOpen]);

  if (!isOpen) return null;

  const isReceipt = receiptType === 'Payment Receipt';
  const amount = Number(amountPaid || 0);

  return createPortal(
    <div dir="ltr" className="pr-print-portal fixed inset-0 z-[100] bg-slate-900/70 flex items-center justify-center p-2 sm:p-4 overflow-hidden">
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
          .no-print { display: none !important; }
          #printable-payment-receipt {
            position: relative !important;
            width: 210mm !important;
            max-width: none !important;
            height: auto !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 12mm 14mm !important;
            box-shadow: none !important;
            border: none !important;
            background: white !important;
            break-inside: avoid;
            overflow: visible !important;
          }
          #printable-payment-receipt, #printable-payment-receipt * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>

      <div className="bg-slate-100 rounded-xl w-full max-w-6xl h-[94dvh] shadow-2xl flex flex-col overflow-hidden border border-slate-300">

        {/* Top bar */}
        <div className="no-print px-5 py-3 bg-white border-b border-slate-300 flex justify-between items-center shrink-0">
          <div className="flex items-center gap-2.5">
            <Receipt size={18} className="text-slate-700" />
            <div>
              <h3 className="font-bold text-slate-900 text-sm leading-tight">Payment Receipt / Voucher</h3>
              <p className="text-[11px] text-slate-500">Fill in the details on the left. The receipt updates as you type.</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="bg-slate-900 hover:bg-black text-white text-xs font-semibold px-4 py-2 rounded-md transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Printer size={14} /> Print / Save PDF
            </button>
            <button onClick={onClose} className="p-2 hover:bg-slate-100 text-slate-500 hover:text-slate-900 rounded-md transition-colors cursor-pointer" aria-label="Close">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0">

          {/* Form */}
          <div className="no-print w-full md:w-[340px] shrink-0 p-4 overflow-y-auto bg-white border-b md:border-b-0 md:border-e border-slate-300 space-y-5 text-xs">

            <section className="space-y-2.5">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1">1. Voucher</h4>
              <div>
                <label className={LABEL}>Type</label>
                <select value={receiptType} onChange={e => setReceiptType(e.target.value as any)} className={FIELD}>
                  <option value="Payment Receipt">Payment Receipt (سند قبض)</option>
                  <option value="Payment Out">Payment Voucher (سند صرف)</option>
                </select>
              </div>
              <div>
                <label className={LABEL}>Voucher No.</label>
                <input type="text" value={receiptNo} onChange={e => setReceiptNo(e.target.value)} className={FIELD} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={LABEL}>Date</label>
                  <input type="date" value={receiptDate} onChange={e => setReceiptDate(e.target.value)} className={FIELD} />
                </div>
                <div>
                  <label className={LABEL}>Date of supply</label>
                  <input type="date" value={dateOfSupply} onChange={e => setDateOfSupply(e.target.value)} className={FIELD} />
                </div>
              </div>
            </section>

            <section className="space-y-2.5">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1">
                2. {isReceipt ? 'Received from' : 'Paid to'}
              </h4>
              <div>
                <label className={LABEL}>Name</label>
                <input type="text" value={paidToName} onChange={e => setPaidToName(e.target.value)} className={FIELD} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={LABEL}>C.R. No.</label>
                  <input type="text" maxLength={7} value={crNumber} onChange={e => setCrNumber(e.target.value.replace(/[^0-9]/g, ''))} className={`${FIELD} font-mono`} />
                </div>
                <div>
                  <label className={LABEL}>Phone</label>
                  <input type="text" value={contactPhone} onChange={e => setContactPhone(e.target.value)} className={FIELD} />
                </div>
              </div>
            </section>

            <section className="space-y-2.5">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1">3. Payment</h4>
              <div>
                <label className={LABEL}>Amount (OMR)</label>
                <NumericInput
                  step="0.001"
                  min="0"
                  value={amountPaid}
                  onValueChange={val => setAmountPaid(val)}
                  placeholder="0.000"
                  className={`${FIELD} font-bold text-sm`}
                />
              </div>
              <div>
                <label className={LABEL}>Payment method</label>
                <input list="receipt-methods" type="text" value={paymentMode} onChange={e => setPaymentMode(e.target.value)} className={FIELD} />
                <datalist id="receipt-methods">
                  {PAYMENT_METHODS.map(m => <option key={m} value={m} />)}
                </datalist>
              </div>
              <div>
                <label className={LABEL}>Being payment for</label>
                <textarea rows={2} value={narrationRef} onChange={e => setNarrationRef(e.target.value)} className={`${FIELD} resize-none`} />
              </div>
              <div>
                <label className={LABEL}>Authorized signatory</label>
                <input type="text" value={signatory} onChange={e => setSignatory(e.target.value)} className={FIELD} />
              </div>
            </section>
          </div>

          {/* Preview */}
          <div className="flex-1 min-w-0 p-4 sm:p-6 overflow-auto flex justify-center items-start bg-slate-200">
            <div
              id="printable-payment-receipt"
              className="bg-white text-slate-900 w-full max-w-[210mm] border border-slate-300 shadow-md select-text flex flex-col"
              style={{ fontFamily: "'Segoe UI', Arial, Helvetica, sans-serif", padding: '28px 34px' }}
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-6 pb-3 border-b-2 border-slate-900">
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 bg-[#A11212] text-white flex items-center justify-center font-black text-xl shrink-0">M</div>
                  <div>
                    <h2 className="text-[14px] font-bold text-slate-900 leading-tight tracking-wide">MAISARAH AUDITING &amp; FINANCIAL CONSULTANT</h2>
                    <p className="text-[11px] text-slate-700 leading-tight" dir="rtl">ميسرة لتدقيق الحسابات والاستشارات المالية</p>
                    <p className="text-[9.5px] text-slate-500 mt-1 leading-snug">
                      Ghala Heights, Al-Jami Al-Akbar St, Muscat, Sultanate of Oman<br />
                      Tel: +968 72596534 / 79995571 &nbsp;|&nbsp; accounts@maisarah.om<br />
                      C.R. No: 1475532 &nbsp;|&nbsp; VAT Reg. No: OM1100244153
                    </p>
                  </div>
                </div>
                <div className="text-end shrink-0">
                  <p className="text-[18px] font-bold tracking-[0.12em] leading-none">{isReceipt ? 'RECEIPT' : 'PAYMENT VOUCHER'}</p>
                  <p className="text-[13px] font-semibold mt-1" dir="rtl">{isReceipt ? 'سند قبض' : 'سند صرف'}</p>
                </div>
              </div>

              {/* Number / date */}
              <table className="w-full text-[11px] mt-3 border-collapse">
                <tbody>
                  <tr>
                    <td className="border border-slate-400 px-2.5 py-1.5 w-1/3"><span className="text-slate-500">No.:</span> <b className="font-mono">{receiptNo}</b></td>
                    <td className="border border-slate-400 px-2.5 py-1.5 w-1/3"><span className="text-slate-500">Date:</span> <b className="font-mono">{receiptDate}</b></td>
                    <td className="border border-slate-400 px-2.5 py-1.5 w-1/3"><span className="text-slate-500">Date of supply:</span> <b className="font-mono">{dateOfSupply}</b></td>
                  </tr>
                </tbody>
              </table>

              {/* Body lines */}
              <table className="w-full text-[11.5px] mt-3 border-collapse">
                <tbody>
                  <tr>
                    <td className="py-1.5 pe-3 w-[28%] text-slate-600 align-top">{isReceipt ? 'Received from' : 'Paid to'} <span className="text-slate-400" dir="rtl">/ {isReceipt ? 'استلمنا من' : 'صرف إلى'}</span></td>
                    <td className="py-1.5 border-b border-dotted border-slate-500 font-bold text-[13px]">{paidToName}</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pe-3 text-slate-600">C.R. No. / Phone</td>
                    <td className="py-1.5 border-b border-dotted border-slate-500 font-mono">{crNumber || '—'}{contactPhone ? `  |  ${contactPhone}` : ''}</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pe-3 text-slate-600">Amount in words <span className="text-slate-400" dir="rtl">/ مبلغ وقدره</span></td>
                    <td className="py-1.5 border-b border-dotted border-slate-500 italic">{convertNumberToWords(amount)}</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pe-3 text-slate-600">Being payment for <span className="text-slate-400" dir="rtl">/ وذلك عن</span></td>
                    <td className="py-1.5 border-b border-dotted border-slate-500 whitespace-pre-line">{narrationRef}</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pe-3 text-slate-600">Payment method <span className="text-slate-400" dir="rtl">/ طريقة الدفع</span></td>
                    <td className="py-1.5 border-b border-dotted border-slate-500">{paymentMode}</td>
                  </tr>
                </tbody>
              </table>

              {/* Amount box + signatures */}
              <div className="flex items-end justify-between gap-6 mt-5">
                <div className="border-2 border-slate-900 px-4 py-2 min-w-[190px]">
                  <p className="text-[9px] uppercase tracking-wider text-slate-500 leading-none">{isReceipt ? 'Amount received' : 'Amount paid'} (OMR)</p>
                  <p className="text-[22px] font-bold font-mono leading-tight mt-1">{amount.toFixed(3)}</p>
                </div>

                <div className="flex gap-8 text-center text-[10px] text-slate-600">
                  <div className="w-40">
                    <div className="h-12 border-b border-slate-700" />
                    <p className="mt-1">{isReceipt ? "Payer's signature" : "Recipient's signature"}</p>
                  </div>
                  <div className="w-44">
                    <div className="h-12 border-b border-slate-700 flex items-end justify-center pb-0.5">
                      <span className="inline-block border border-[#A11212] text-[#A11212] px-2 py-0.5 text-[8px] font-bold tracking-widest -rotate-2">MAISARAH AUDIT · VERIFIED</span>
                    </div>
                    <p className="mt-1 font-semibold text-slate-800">{signatory}</p>
                    <p className="text-[9px]">For Maisarah Auditing &amp; Financial Consultant</p>
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="mt-auto pt-3">
                <div className="border-t border-slate-300 pt-1.5 flex justify-between text-[9px] text-slate-500">
                  <span>Computer-generated receipt &bull; {transDateTime}</span>
                  <span>Bank Muscat A/C: 0328074833720016</span>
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
