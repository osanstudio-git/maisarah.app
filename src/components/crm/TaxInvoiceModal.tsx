import React, { useState } from 'react';
import { X, Printer, FileCheck } from 'lucide-react';
import NumericInput from '../common/NumericInput';

interface TaxInvoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  clientData?: {
    clientName?: string;
    companyName?: string;
    crNumber?: string;
    registrationNumber?: string;
    email?: string;
    phone?: string;
    serviceType?: string;
    serviceName?: string;
    totalAmount?: number;
    subtotal?: number;
    vatAmount?: number;
    quoteNumber?: string;
  };
}

export default function TaxInvoiceModal({ isOpen, onClose, clientData }: TaxInvoiceModalProps) {
  if (!isOpen) return null;

  const todayStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' }).replace(/ /g, '-');
  const invoiceNumDefault = `FS/305/${Math.floor(10 + Math.random() * 89)}/26`;

  const [invoiceNo, setInvoiceNo] = useState(invoiceNumDefault);
  const [invoiceDate, setInvoiceDate] = useState(todayStr);
  const [buyerName, setBuyerName] = useState(clientData?.companyName || clientData?.clientName || 'Amjaad');
  const [buyerCountry, setBuyerCountry] = useState('Sultanate of Oman');
  const [serviceParticulars, setServiceParticulars] = useState(clientData?.serviceType || clientData?.serviceName || 'Feasibility Study / Accounting Retainer');
  const [lineAmount, setLineAmount] = useState<number>(clientData?.subtotal || clientData?.totalAmount || 30.0);

  const subtotalAmt = lineAmount;
  const grandTotal = +subtotalAmt.toFixed(3);

  const convertNumberToWords = (num: number): string => {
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

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 overflow-hidden">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #printable-tax-invoice, #printable-tax-invoice * { visibility: visible !important; }
          #printable-tax-invoice {
            position: fixed !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 20px !important;
            box-shadow: none !important;
            border: none !important;
            background: white !important;
            color: black !important;
            z-index: 999999 !important;
          }
        }
      `}</style>

      <div className="bg-slate-100 rounded-xl w-full max-w-6xl h-[94dvh] shadow-2xl flex flex-col overflow-hidden border border-slate-300 animate-in fade-in zoom-in duration-200">
        
        {/* Header Bar */}
        <div className="no-print px-5 py-3 bg-white border-b border-slate-300 flex justify-between items-center shrink-0">
          <div className="flex items-center gap-3">
            <div className="text-slate-700">
              <FileCheck size={22} />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm leading-tight flex items-center gap-2">
                Official Invoice Generator (فاتورة رسمية)
              </h3>
              <p className="text-[11px] text-slate-500">
                Official Invoice with CR No. 1475532 & Bank Muscat Details
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="bg-slate-900 hover:bg-black text-white text-xs font-semibold px-4 py-2 rounded-md transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Printer size={15} /> Print / Save PDF
            </button>

            <button 
              onClick={onClose} 
              className="p-2 hover:bg-slate-100 text-slate-500 hover:text-slate-900 rounded-md transition-colors cursor-pointer"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Studio Body */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0">
          
          {/* Left Controls */}
          <div className="no-print w-full md:w-[340px] shrink-0 p-4 overflow-y-auto bg-white border-b md:border-b-0 md:border-e border-slate-300 space-y-5 text-xs">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1">
              Invoice details
            </h4>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Invoice Number</label>
              <input
                type="text"
                value={invoiceNo}
                onChange={e => setInvoiceNo(e.target.value)}
                className="w-full bg-white border border-slate-300 text-slate-900 rounded-md px-2.5 py-2 text-xs outline-none focus:border-slate-700 focus:ring-1 focus:ring-slate-700"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Dated</label>
              <input
                type="text"
                value={invoiceDate}
                onChange={e => setInvoiceDate(e.target.value)}
                className="w-full bg-white border border-slate-300 text-slate-900 rounded-md px-2.5 py-2 text-xs outline-none focus:border-slate-700 focus:ring-1 focus:ring-slate-700"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Buyer / Client Name</label>
              <input
                type="text"
                value={buyerName}
                onChange={e => setBuyerName(e.target.value)}
                className="w-full bg-white border border-slate-300 text-slate-900 rounded-md px-2.5 py-2 text-xs outline-none focus:border-slate-700 focus:ring-1 focus:ring-slate-700"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Country</label>
              <input
                type="text"
                value={buyerCountry}
                onChange={e => setBuyerCountry(e.target.value)}
                className="w-full bg-white border border-slate-300 text-slate-900 rounded-md px-2.5 py-2 text-xs outline-none focus:border-slate-700 focus:ring-1 focus:ring-slate-700"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Particulars / Service</label>
              <input
                type="text"
                value={serviceParticulars}
                onChange={e => setServiceParticulars(e.target.value)}
                className="w-full bg-white border border-slate-300 text-slate-900 rounded-md px-2.5 py-2 text-xs outline-none focus:border-slate-700 focus:ring-1 focus:ring-slate-700"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Amount (OMR)</label>
              <NumericInput
                step="0.001"
                min="0"
                value={lineAmount}
                onValueChange={val => setLineAmount(val)}
                placeholder="0.000"
                className="w-full bg-white border border-slate-300 text-slate-900 rounded-md px-2.5 py-2 text-xs outline-none focus:border-slate-700 focus:ring-1 focus:ring-slate-700 font-semibold"
              />
              <p className="mt-1 text-[11px] text-slate-500">{convertNumberToWords(lineAmount)}</p>
            </div>

          </div>

          {/* Right Live Document Preview Studio (A4 Sheet Format) */}
          <div className="flex-1 min-w-0 bg-slate-200 p-4 sm:p-8 overflow-y-auto flex justify-center items-start">
            
            <div 
              id="printable-tax-invoice" 
              className="bg-white text-slate-900 shadow-2xl rounded-sm p-6 sm:p-8 w-full max-w-[210mm] min-h-[297mm] text-[11px] font-sans border border-slate-200 flex flex-col justify-between select-text"
            >
              <div className="space-y-4">
                
                {/* Title */}
                <h1 className="text-center text-lg font-black uppercase tracking-widest border-b border-slate-300 pb-2">
                  INVOICE
                </h1>

                {/* Header Grid */}
                <table className="w-full border-collapse border border-slate-400 text-[11px]">
                  <tbody>
                    <tr>
                      <td className="p-3 border border-slate-400 w-1/2 align-top space-y-1">
                        <img src="/logo1.png" alt="Maisarah Logo" className="h-8 object-contain mb-1" />
                        <p className="font-black text-slate-900">Maisarah Auditing and Financial Consultant</p>
                        <p className="text-[10px]">C.R No: 1475532</p>
                        <p className="text-[10px]">P.O Box No: 2723, P.C, 130</p>
                        <p className="text-[10px]">Ghala Heights, Bousher, Muscat</p>
                        <p className="text-[10px]">Contact : +968-72596534</p>
                        <p className="text-[10px]">E-Mail : info@mafcfinance.com</p>
                        <p className="text-[10px] font-bold text-red-900">https://maisarah.net/</p>
                      </td>
                      <td className="p-0 border border-slate-400 w-1/2 align-top">
                        <table className="w-full text-[10px] border-collapse">
                          <tbody>
                            <tr className="border-b border-slate-300">
                              <td className="p-2 border-r border-slate-300 font-bold bg-slate-50 w-1/2">Invoice No.<br/><span className="text-xs font-black text-slate-900">{invoiceNo}</span></td>
                              <td className="p-2 font-bold bg-slate-50 w-1/2">Dated<br/><span className="text-xs font-black text-slate-900">{invoiceDate}</span></td>
                            </tr>
                            <tr className="border-b border-slate-300">
                              <td className="p-2 border-r border-slate-300 font-medium">Supplier's Ref.</td>
                              <td className="p-2 font-medium">Mode/Terms of Payment</td>
                            </tr>
                            <tr>
                              <td className="p-2 border-r border-slate-300 font-medium">Terms of Delivery</td>
                              <td className="p-2 font-medium">Other Reference(s)</td>
                            </tr>
                          </tbody>
                        </table>
                      </td>
                    </tr>

                    <tr>
                      <td colSpan={2} className="p-3 border border-slate-400 font-bold bg-slate-50/50">
                        <span className="text-[9px] uppercase text-slate-500 font-black block">Buyer</span>
                        <span className="text-sm font-black text-slate-900">{buyerName}</span>
                        <p className="text-xs font-normal text-slate-700">Country : {buyerCountry}</p>
                      </td>
                    </tr>
                  </tbody>
                </table>

                {/* Line Items Table */}
                <table className="w-full border-collapse border border-slate-400 text-[11px]">
                  <thead>
                    <tr className="bg-slate-100 font-black text-slate-900 border-b border-slate-400">
                      <th className="p-2 border-r border-slate-400 text-center w-12">Sl No.</th>
                      <th className="p-2 border-r border-slate-400 text-start">Particulars</th>
                      <th className="p-2 border-r border-slate-400 text-center w-16">Quantity</th>
                      <th className="p-2 border-r border-slate-400 text-end w-20">Rate</th>
                      <th className="p-2 text-end w-28">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="h-48 align-top">
                      <td className="p-2 border-r border-slate-400 text-center font-bold">1</td>
                      <td className="p-2 border-r border-slate-400 font-bold text-slate-900">
                        {serviceParticulars}
                        <p className="text-[10px] font-normal italic text-slate-600 mt-1">{buyerName} Ref#{clientData?.quoteNumber || '1455827'}</p>
                      </td>
                      <td className="p-2 border-r border-slate-400 text-center font-medium">1</td>
                      <td className="p-2 border-r border-slate-400 text-end font-medium">{subtotalAmt.toFixed(3)}</td>
                      <td className="p-2 text-end font-black text-slate-900">{subtotalAmt.toFixed(3)}</td>
                    </tr>
                    <tr className="border-t-2 border-slate-400 font-black bg-slate-100 text-sm">
                      <td colSpan={4} className="p-2 text-end border-r border-slate-400 uppercase">Total</td>
                      <td className="p-2 text-end text-red-900">OMR {grandTotal.toFixed(3)}</td>
                    </tr>
                  </tbody>
                </table>

                {/* Amount in words */}
                <div className="border border-slate-400 p-2.5 bg-slate-50 flex justify-between items-center text-xs">
                  <div>
                    <span className="text-[9px] uppercase font-black text-slate-500 block">Amount Chargeable (in words)</span>
                    <span className="font-black text-slate-900 italic">{convertNumberToWords(grandTotal)}</span>
                  </div>
                  <span className="text-[10px] font-bold text-slate-400">E. & O.E</span>
                </div>

              </div>

              {/* Bank Details & Signature */}
              <div className="space-y-4 pt-4 border-t border-slate-300 mt-6">
                
                <div className="border border-slate-400 p-3 bg-slate-50 grid grid-cols-2 gap-2 text-[10px]">
                  <div className="col-span-2 border-b border-slate-300 pb-1">
                    <span className="font-black text-slate-900 uppercase">Company's Bank Details</span>
                  </div>
                  <div>
                    <span className="text-slate-500 font-bold block">A/c Holder's Name:</span>
                    <span className="font-black text-slate-900">Maisarah Auditing and Financial Consultant</span>
                  </div>
                  <div>
                    <span className="text-slate-500 font-bold block">Bank Name:</span>
                    <span className="font-black text-slate-900">Bank Muscat</span>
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
                    <span className="font-black text-slate-900 font-mono">Ghala Industrial & BMUSOMRXTBG</span>
                  </div>
                </div>

                <div className="flex justify-between items-end text-[10px] pt-4">
                  <p className="text-[9px] text-slate-400 italic">This is a Computer Generated Invoice</p>
                  <div className="text-end space-y-6">
                    <p className="font-bold text-slate-900">for Maisarah Auditing and Financial Consultant</p>
                    <p className="border-t border-slate-400 pt-1 font-bold text-slate-600 inline-block px-4">Authorised Signatory</p>
                  </div>
                </div>

              </div>

            </div>

          </div>

        </div>

      </div>
    </div>
  );
}
