import React, { useState, useRef } from 'react';
import {
  FileSpreadsheet,
  UploadCloud,
  X,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  CheckSquare,
  Square,
} from 'lucide-react';
import { addDSREntry, syncDSRToCloud, type DSREntry } from '../../utils/dsrSync';
import { parseDSRExcelFile, type ParsedDSRImportRow } from '../../utils/dsrExcelImport';

interface DSRExcelImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImported: () => void;
  /** Shown on the page when some rows could not be saved to the cloud */
  onWarning?: (text: string) => void;
  existingEntries: DSREntry[];
  isAr: boolean;
  defaultEmployeeName?: string;
  defaultEmployeeId?: string;
  defaultDepartmentId?: string;
  lockEmployeeToCurrent?: boolean;
}

export const DSRExcelImportModal: React.FC<DSRExcelImportModalProps> = ({
  isOpen,
  onClose,
  onImported,
  onWarning,
  existingEntries,
  isAr,
  defaultEmployeeName = 'Staff Member',
  defaultEmployeeId,
  defaultDepartmentId,
  lockEmployeeToCurrent = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<ParsedDSRImportRow[]>([]);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [skippedBlankCount, setSkippedBlankCount] = useState(0);
  const [duplicateCount, setDuplicateCount] = useState(0);
  const [parseError, setParseError] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState({ done: 0, total: 0 });
  // set at once on the first click, so a quick double click cannot import every row twice
  const importingNow = useRef(false);

  if (!isOpen) return null;

  const resetState = () => {
    setFileName('');
    setRows([]);
    setSelectedIndices(new Set());
    setSkippedBlankCount(0);
    setDuplicateCount(0);
    setParseError('');
    setImportProgress({ done: 0, total: 0 });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleClose = () => {
    if (isImporting) return;
    resetState();
    onClose();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsParsing(true);
    setParseError('');
    setFileName(file.name);

    try {
      const result = await parseDSRExcelFile(file, existingEntries, defaultEmployeeName);
      if (result.error) {
        setParseError(result.error);
        setRows([]);
        setSelectedIndices(new Set());
      } else {
        setRows(result.rows);
        setSkippedBlankCount(result.skippedBlankCount);
        setDuplicateCount(result.duplicateCount);
        // Auto-select all non-duplicate rows
        const initialSelected = new Set<number>();
        result.rows.forEach((r, idx) => {
          if (!r.isDuplicate) initialSelected.add(idx);
        });
        setSelectedIndices(initialSelected);
      }
    } catch (err: any) {
      setParseError(err?.message || 'Failed to read Excel file');
      setRows([]);
    } finally {
      setIsParsing(false);
    }
  };

  const toggleRow = (idx: number) => {
    setSelectedIndices(prev => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const toggleAll = () => {
    if (selectedIndices.size === rows.length) {
      setSelectedIndices(new Set());
    } else {
      setSelectedIndices(new Set(rows.map((_, idx) => idx)));
    }
  };

  const handleConfirmImport = async () => {
    const chosen = rows.filter((_, idx) => selectedIndices.has(idx));
    if (chosen.length === 0 || isImporting || importingNow.current) return;
    importingNow.current = true;

    setIsImporting(true);
    setImportProgress({ done: 0, total: chosen.length });
    const errors: string[] = [];

    for (let i = 0; i < chosen.length; i++) {
      const row = chosen[i];
      const empName = lockEmployeeToCurrent ? defaultEmployeeName : row.employee_name;

      const added = addDSREntry(
        {
          date: row.date,
          employee_name: empName,
          employee_id: lockEmployeeToCurrent ? defaultEmployeeId : undefined,
          created_by: defaultEmployeeId,
          department_id: defaultDepartmentId,
          service: row.service,
          company_name: row.company_name,
          cr_number: row.cr_number,
          amount: row.amount,
          gov_fee: row.gov_fee,
          status: row.status,
          work_status: row.status === 'Paid' ? 'Completed' : 'In Progress',
          payment_date: row.payment_date,
          payment_method: row.payment_method,
          accountant_note: row.accountant_note,
          invoice_issued: row.invoice_issued,
        },
        { skipCloudSync: true }
      );

      const syncRes = await syncDSRToCloud(added);
      if (syncRes.error) {
        errors.push(`Row ${row.rowIndex} (${row.company_name}): ${syncRes.error}`);
      }
      setImportProgress({ done: i + 1, total: chosen.length });
    }

    setIsImporting(false);
    importingNow.current = false;
    onImported();

    if (errors.length > 0) {
      onWarning?.(
        isAr
          ? `تم استيراد ${chosen.length} قيد، لكن تعذر مزامنة ${errors.length} قيد مع السحابة:\n${errors[0]}`
          : `Imported ${chosen.length} row(s), but ${errors.length} failed cloud sync:\n${errors[0]}`
      );
    }

    resetState();
    onClose();
  };

  const selectedTotalOMR = rows
    .filter((_, idx) => selectedIndices.has(idx))
    .reduce((sum, r) => sum + r.amount, 0);

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div
        className="bg-white rounded-3xl max-w-5xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden border border-gray-100"
        dir={isAr ? 'rtl' : 'ltr'}
      >
        {/* Header */}
        <div className="px-6 py-5 bg-gradient-to-r from-red-900 to-rose-900 text-white flex justify-between items-center shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-white/10 rounded-xl">
              <FileSpreadsheet size={20} />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold">
                {isAr ? 'استيراد سجل DSR من ملف Excel (.xlsx)' : 'Import DSR from Excel Sheet (.xlsx)'}
              </h3>
              <p className="text-xs text-rose-100 font-light">
                {isAr
                  ? 'يدعم جدول DSR الأسبوعي/الشهري مع كشف الصفوف الفارغة والمكررة تلقائياً'
                  : 'Automatically reads your Excel DSR columns, skips blank template rows, and detects duplicates'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={isImporting}
            className="p-2 text-rose-200 hover:text-white hover:bg-white/10 rounded-xl transition cursor-pointer disabled:opacity-50"
          >
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          {/* File Upload Box */}
          <div className="border-2 border-dashed border-gray-200 hover:border-red-700/50 rounded-2xl p-6 bg-gray-50/70 text-center transition">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
              className="hidden"
            />
            <UploadCloud size={30} className="mx-auto text-red-800 mb-2" />
            <p className="text-sm font-bold text-gray-800">
              {fileName || (isAr ? 'اختر ملف Excel (.xlsx) الخاص بـ DSR' : 'Select your DSR Excel (.xlsx) file')}
            </p>
            <p className="text-xs text-gray-500 mt-1">
              {isAr
                ? 'الأعمدة المدعومة: Date, Employee, Service, Company, CR, Amount, Gov, Profit, Status, Payment Date, Payment Method, Note, Invoice Issued'
                : 'Columns: Date, Employee, Service, Company, CR, Amount, Gov, Profit, Status, Payment Date, Payment Method, Accountant Note, Invoice Issued'}
            </p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isParsing || isImporting}
              className="mt-4 px-5 py-2 bg-red-800 hover:bg-red-900 text-white text-xs font-bold rounded-xl transition cursor-pointer disabled:opacity-50"
            >
              {isParsing
                ? (isAr ? 'جاري قراءة الملف...' : 'Reading Excel...')
                : fileName
                ? (isAr ? 'اختيار ملف آخر' : 'Choose Another File')
                : (isAr ? 'استعراض ملف Excel' : 'Browse Excel File')}
            </button>
          </div>

          {parseError && (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center gap-2">
              <AlertTriangle size={16} className="shrink-0" />
              <span>{parseError}</span>
            </div>
          )}

          {/* Summary Pills & Preview Table */}
          {rows.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                  <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {rows.length} {isAr ? 'سجل مقروء' : 'Parsed Rows'}
                  </span>
                  <span className="px-3 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                    {selectedIndices.size} {isAr ? 'محدد للاستيراد' : 'Selected'}
                  </span>
                  {skippedBlankCount > 0 && (
                    <span className="px-3 py-1 rounded-full bg-gray-100 text-gray-600 border border-gray-200">
                      {skippedBlankCount} {isAr ? 'صف فارغ متجاهل' : 'Blank Rows Skipped'}
                    </span>
                  )}
                  {duplicateCount > 0 && (
                    <span className="px-3 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                      {duplicateCount} {isAr ? 'مكرر محتمل (غير محدد)' : 'Potential Duplicates (Unchecked)'}
                    </span>
                  )}
                </div>

                <div className="text-xs font-black text-red-900">
                  {isAr ? 'الإجمالي المحدد:' : 'Selected Total:'} OMR {selectedTotalOMR.toFixed(3)}
                </div>
              </div>

              <div className="border border-gray-200 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto max-h-80">
                  <table className="w-full text-xs text-start border-collapse">
                    <thead className="bg-gray-100 text-gray-600 font-bold uppercase text-xs sticky top-0 z-10 border-b border-gray-200">
                      <tr>
                        <th className="p-2.5 text-center w-10">
                          <button type="button" onClick={toggleAll} className="cursor-pointer">
                            {selectedIndices.size === rows.length ? (
                              <CheckSquare size={15} className="text-red-800" />
                            ) : (
                              <Square size={15} className="text-gray-400" />
                            )}
                          </button>
                        </th>
                        <th className="p-2.5 text-start">{isAr ? 'التاريخ' : 'Date'}</th>
                        <th className="p-2.5 text-start">{isAr ? 'الموظف' : 'Employee'}</th>
                        <th className="p-2.5 text-start">{isAr ? 'الخدمة' : 'Service'}</th>
                        <th className="p-2.5 text-start">{isAr ? 'الشركة' : 'Company'}</th>
                        <th className="p-2.5 text-end">{isAr ? 'المبلغ' : 'Amount'}</th>
                        <th className="p-2.5 text-center">{isAr ? 'الحالة' : 'Status'}</th>
                        <th className="p-2.5 text-start">{isAr ? 'تاريخ الدفع' : 'Pay Date'}</th>
                        <th className="p-2.5 text-start">{isAr ? 'الطريقة' : 'Method'}</th>
                        <th className="p-2.5 text-center">Tally</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {rows.map((r, idx) => {
                        const checked = selectedIndices.has(idx);
                        return (
                          <tr
                            key={`${r.rowIndex}-${idx}`}
                            onClick={() => toggleRow(idx)}
                            className={`cursor-pointer transition-colors ${
                              r.isDuplicate
                                ? 'bg-amber-50/40 hover:bg-amber-50'
                                : checked
                                ? 'bg-white hover:bg-gray-50'
                                : 'bg-gray-50/50 text-gray-400 hover:bg-gray-100/50'
                            }`}
                          >
                            <td className="p-2.5 text-center">
                              {checked ? (
                                <CheckSquare size={15} className="text-red-800 mx-auto" />
                              ) : (
                                <Square size={15} className="text-gray-400 mx-auto" />
                              )}
                            </td>
                            <td className="p-2.5 font-mono whitespace-nowrap">{r.date}</td>
                            <td className="p-2.5 font-semibold whitespace-nowrap">
                              {lockEmployeeToCurrent ? defaultEmployeeName : r.employee_name}
                            </td>
                            <td className="p-2.5">{r.service}</td>
                            <td className="p-2.5 font-bold text-gray-900">
                              <span>{r.company_name}</span>
                              {r.isDuplicate && (
                                <span className="ms-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-xs font-bold">
                                  {r.duplicateOf === 'file'
                                    ? (isAr ? 'مكرر في هذا الملف' : 'Twice in this file')
                                    : (isAr ? 'موجود في السجل' : 'Already in the register')}
                                </span>
                              )}
                            </td>
                            <td className="p-2.5 text-end font-mono font-bold whitespace-nowrap">
                              {r.amount.toFixed(3)}
                            </td>
                            <td className="p-2.5 text-center">
                              <span
                                className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                                  r.status === 'Paid'
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : r.status === 'Partial'
                                    ? 'bg-amber-100 text-amber-700'
                                    : 'bg-red-100 text-red-700'
                                }`}
                              >
                                {r.status}
                              </span>
                            </td>
                            <td className="p-2.5 font-mono whitespace-nowrap">{r.payment_date || '—'}</td>
                            <td className="p-2.5 whitespace-nowrap">{r.payment_method || '—'}</td>
                            <td className="p-2.5 text-center">
                              <span
                                className={`px-2 py-0.5 rounded text-xs font-bold ${
                                  r.invoice_issued
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-gray-100 text-gray-500'
                                }`}
                              >
                                {r.invoice_issued ? 'TRUE' : 'FALSE'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-gray-50 border-t border-gray-200 flex items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-gray-500 font-medium">
            {isImporting && (
              <span className="inline-flex items-center gap-2 text-red-800 font-bold">
                <Loader2 size={14} className="animate-spin" />
                {isAr
                  ? `جاري استيراد ${importProgress.done} من ${importProgress.total}...`
                  : `Importing ${importProgress.done} of ${importProgress.total}...`}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              disabled={isImporting}
              className="px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-200 rounded-xl transition cursor-pointer disabled:opacity-50"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={selectedIndices.size === 0 || isImporting}
              className="px-5 py-2.5 bg-red-800 hover:bg-red-900 disabled:opacity-50 text-white text-xs font-bold rounded-xl shadow-sm transition flex items-center gap-2 cursor-pointer"
            >
              <CheckCircle2 size={15} />
              <span>
                {isAr
                  ? `استيراد ${selectedIndices.size} قيد إلى DSR`
                  : `Import ${selectedIndices.size} Entries to DSR`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
