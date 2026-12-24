import * as XLSX from 'xlsx';
import type { DSREntry } from './dsrSync';
import { supabase } from '../lib/supabaseClient';

export interface ParsedDSRImportRow {
  rowIndex: number; // 1-based Excel row number
  date: string;
  employee_name: string;
  service: string;
  company_name: string;
  cr_number: string;
  amount: number;
  gov_fee: number;
  profit: number;
  status: 'Paid' | 'Unpaid' | 'Partial';
  payment_date: string;
  payment_method: DSREntry['payment_method'];
  accountant_note: string;
  invoice_issued: boolean;
  isDuplicate: boolean;
  /** where the same line already is: the register, or an earlier row of this file */
  duplicateOf?: 'register' | 'file';
}

export interface ParsedDSRExcelResult {
  sheetName: string;
  rows: ParsedDSRImportRow[];
  skippedBlankCount: number;
  duplicateCount: number;
  error?: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Normalize Excel serial numbers, Date objects, DD/MM/YYYY, or YYYY-MM-DD into YYYY-MM-DD.
 */
export function normalizeExcelDate(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${parsed.y}-${pad2(parsed.m)}-${pad2(parsed.d)}`;
    }
  }

  if (raw instanceof Date && !isNaN(raw.getTime())) {
    return `${raw.getFullYear()}-${pad2(raw.getMonth() + 1)}-${pad2(raw.getDate())}`;
  }

  const str = String(raw).trim();
  if (!str) return '';

  // Already YYYY-MM-DD
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    return `${isoMatch[1]}-${pad2(Number(isoMatch[2]))}-${pad2(Number(isoMatch[3]))}`;
  }

  // DD/MM/YYYY or D-M-YY (standard in Oman / Excel DSR sheets)
  const dmyMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (year < 100) year += 2000;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  return '';
}

function parseOMRAmount(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Number(raw.toFixed(3));
  }
  const cleaned = String(raw ?? '')
    .replace(/OMR/gi, '')
    .replace(/[^\d.-]/g, '');
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? Number(num.toFixed(3)) : 0;
}

function parseBooleanFlag(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw === 1;
  const val = String(raw ?? '').trim().toLowerCase();
  return val === 'true' || val === 'yes' || val === '1' || val === 'created' || val === 'نعم';
}

function normalizeStatus(raw: unknown): 'Paid' | 'Unpaid' | 'Partial' {
  const val = String(raw ?? '').trim().toLowerCase();
  if (val.includes('paid') && !val.includes('unpaid')) return 'Paid';
  if (val.includes('partial')) return 'Partial';
  return 'Unpaid';
}

function normalizePaymentMethod(raw: unknown): DSREntry['payment_method'] {
  const val = String(raw ?? '').trim().toLowerCase();
  if (!val) return '';
  if (val.includes('bank') || val.includes('transfer')) return 'Bank transfer';
  if (val.includes('mobile') || val.includes('thawani') || val.includes('benefit')) return 'Mobile Payment';
  if (val.includes('pos') || val.includes('card')) return 'POS';
  if (val.includes('cash')) return 'Cash';
  return String(raw).trim();
}

const squash = (v: string) => (v || '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * The same sale: same date, service and amount, for the same company. The company is matched by
 * its CR when the line has one, and also by name, so a line typed with or without the CR is found.
 */
function duplicateKeys(date: string, company: string, service: string, amount: number, cr?: string | null): string[] {
  const base = `${(date || '').trim().slice(0, 10)}|${squash(service)}|${Number(amount || 0).toFixed(3)}`;
  const digits = (cr || '').replace(/\D/g, '');
  return [`${base}|name:${squash(company)}`, ...(digits.length === 7 ? [`${base}|cr:${digits}`] : [])];
}

/** Lines already saved in the register for these dates (any staff member), so a sheet imported twice is caught */
async function savedKeys(dates: string[]): Promise<string[]> {
  if (!dates.length) return [];
  const sorted = [...dates].sort();
  const keys: string[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('dsr_entries')
      .select('date, company_name, service_name, amount, cr_number')
      .gte('date', sorted[0]).lte('date', sorted[sorted.length - 1])
      .range(from, from + 999);
    if (error || !data) return keys;
    data.forEach((d: any) => keys.push(...duplicateKeys(d.date, d.company_name, d.service_name, Number(d.amount), d.cr_number)));
    if (data.length < 1000) return keys;
  }
}

/**
 * Parse an uploaded Excel (.xlsx / .xls / .csv) DSR sheet, auto-detecting the header row
 * (even when Row 1 has a title banner like "DSR WEEK 4-10-26 to 8-10-26"), skipping blank
 * template rows, and flagging duplicates against existing DSR entries.
 */
export async function parseDSRExcelFile(
  file: File,
  existingEntries: DSREntry[],
  defaultEmployeeName = 'Staff Member'
): Promise<ParsedDSRExcelResult> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
  if (workbook.SheetNames.length === 0) {
    return { sheetName: '', rows: [], skippedBlankCount: 0, duplicateCount: 0, error: 'No worksheets found in file.' };
  }

  // Clean a header cell: remove hidden characters (non-breaking spaces, zero-width marks), extra spaces, case
  const cleanHeader = (c: unknown) =>
    String(c ?? '').replace(new RegExp('['+'\u200B-\u200F'+'\u202A-\u202E'+'\u2060'+'\uFEFF'+']','g'), '').replace(new RegExp('[\\s\\u00A0]+','g'), ' ').trim().toLowerCase();

  const looksLikeHeader = (row: any[]) => {
    const cells = row.map(cleanHeader);
    const hasDate = cells.some(h => h === 'date' || h.includes('service date') || h === 'التاريخ');
    const hasService = cells.some(h => h.includes('service') || h === 'الخدمة');
    const hasCompany = cells.some(h => h.includes('company') || h.includes('customer') || h.includes('client') || h.includes('الشركة'));
    return (hasDate && hasService) || (hasService && hasCompany) || (hasDate && hasCompany);
  };

  // The header can be on any sheet (not only the first) and up to row 30
  let sheetName = workbook.SheetNames[0];
  let matrix: any[][] = [];
  let headerRowIdx = -1;
  const colMap: Record<string, number> = {};
  let normalizedCells: string[] = [];

  for (const name of workbook.SheetNames) {
    const m = XLSX.utils.sheet_to_json<any[]>(workbook.Sheets[name], { header: 1, raw: true, defval: '' });
    for (let r = 0; r < Math.min(m.length, 30); r++) {
      if (looksLikeHeader(m[r] || [])) { sheetName = name; matrix = m; headerRowIdx = r; break; }
    }
    if (headerRowIdx !== -1) break;
  }

  if (headerRowIdx !== -1) {
    const row = matrix[headerRowIdx] || [];
    normalizedCells = row.map(cleanHeader);
      normalizedCells.forEach((h, idx) => {
        if (!h) return;
        if (colMap.date === undefined && (h === 'date' || h === 'service date' || h === 'التاريخ')) colMap.date = idx;
        else if (colMap.employee === undefined && (h.includes('employee') || h.includes('staff') || h.includes('الموظف'))) colMap.employee = idx;
        else if (colMap.service === undefined && (h === 'service' || h.includes('service') || h.includes('الخدمة'))) colMap.service = idx;
        else if (colMap.company === undefined && (h.includes('company') || h.includes('customer') || h.includes('client') || h.includes('الشركة'))) colMap.company = idx;
        else if (colMap.cr === undefined && (h === 'cr' || h.includes('cr number') || h.includes('السجل'))) colMap.cr = idx;
        else if (colMap.amount === undefined && (h === 'amount' || h.includes('amount') || h.includes('المبلغ'))) colMap.amount = idx;
        else if (colMap.gov === undefined && (h === 'gov' || h.includes('gov') || h.includes('الحكومي'))) colMap.gov = idx;
        else if (colMap.profit === undefined && (h === 'profit' || h.includes('profit') || h.includes('الربح'))) colMap.profit = idx;
        else if (colMap.status === undefined && (h === 'status' || h.includes('payment status') || h === 'الحالة')) colMap.status = idx;
        else if (colMap.payment_date === undefined && (h.includes('payment date') || h.includes('تاريخ الدفع'))) colMap.payment_date = idx;
        else if (colMap.payment_method === undefined && (h.includes('payment method') || h.includes('طريقة الدفع'))) colMap.payment_method = idx;
        else if (colMap.note === undefined && (h.includes('note') || h.includes('ملاحظ'))) colMap.note = idx;
        else if (colMap.invoice_issued === undefined && (h.includes('invoice') || h.includes('inovice') || h.includes('tally') || h.includes('فاتورة'))) {
          colMap.invoice_issued = idx;
        }
      });
  }

  if (headerRowIdx === -1) {
    return {
      sheetName,
      rows: [],
      skippedBlankCount: 0,
      duplicateCount: 0,
      error: `Could not detect DSR column headers (Date, Service, Company) in any sheet (${workbook.SheetNames.join(', ')}).`,
    };
  }

  const existingKeys = new Set(
    existingEntries.flatMap(e => duplicateKeys(e.date || '', e.company_name || '', e.service || '', Number(e.amount || 0), e.cr_number))
  );
  // rows already met in this file
  const fileKeys = new Set<string>();

  const parsedRows: ParsedDSRImportRow[] = [];
  let skippedBlankCount = 0;
  let duplicateCount = 0;

  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const company = String(colMap.company !== undefined ? row[colMap.company] ?? '' : '').trim();
    const service = String(colMap.service !== undefined ? row[colMap.service] ?? '' : '').trim();
    const rawDate = colMap.date !== undefined ? row[colMap.date] : '';
    const amount = colMap.amount !== undefined ? parseOMRAmount(row[colMap.amount]) : 0;

    // Skip blank template rows (like rows 11-15 with OMR 0.000 & FALSE)
    if (!company && !service && !rawDate && amount === 0) {
      skippedBlankCount++;
      continue;
    }
    if (!company && !service) {
      skippedBlankCount++;
      continue;
    }

    const normalizedDate = normalizeExcelDate(rawDate) || new Date().toISOString().split('T')[0];
    const employeeName = String(colMap.employee !== undefined ? row[colMap.employee] ?? '' : '').trim() || defaultEmployeeName;
    const rawCr = String(colMap.cr !== undefined ? row[colMap.cr] ?? '' : '').replace(/\D/g, '').slice(0, 7);
    const govFee = colMap.gov !== undefined ? parseOMRAmount(row[colMap.gov]) : 0;
    const profit = Number((amount - govFee).toFixed(3));
    const status = colMap.status !== undefined ? normalizeStatus(row[colMap.status]) : (amount > 0 ? 'Paid' : 'Unpaid');
    const paymentDate = colMap.payment_date !== undefined ? normalizeExcelDate(row[colMap.payment_date]) : '';
    const paymentMethod = colMap.payment_method !== undefined ? normalizePaymentMethod(row[colMap.payment_method]) : '';
    const note = String(colMap.note !== undefined ? row[colMap.note] ?? '' : '').trim();
    const invoiceIssued = colMap.invoice_issued !== undefined ? parseBooleanFlag(row[colMap.invoice_issued]) : false;

    const keys = duplicateKeys(normalizedDate, company || 'Valued Client', service || 'General Service', amount, rawCr);
    const duplicateOf = keys.some(k => existingKeys.has(k)) ? 'register' as const : keys.some(k => fileKeys.has(k)) ? 'file' as const : undefined;
    keys.forEach(k => fileKeys.add(k));
    const isDuplicate = !!duplicateOf;
    if (isDuplicate) duplicateCount++;

    parsedRows.push({
      rowIndex: r + 1,
      date: normalizedDate,
      employee_name: employeeName,
      service: service || 'General Service',
      company_name: company || 'Valued Client',
      cr_number: rawCr,
      amount,
      gov_fee: govFee,
      profit,
      status,
      payment_date: paymentDate || (status === 'Paid' ? normalizedDate : ''),
      payment_method: paymentMethod,
      accountant_note: note,
      invoice_issued: invoiceIssued,
      isDuplicate,
      duplicateOf,
    });
  }

  // The list on screen may be only this person's lines: check the saved register too
  const saved = new Set(await savedKeys(Array.from(new Set(parsedRows.map(r => r.date)))));
  if (saved.size) {
    parsedRows.forEach(r => {
      if (r.duplicateOf === 'register') return;
      if (duplicateKeys(r.date, r.company_name, r.service, r.amount, r.cr_number).some(k => saved.has(k))) {
        if (!r.isDuplicate) duplicateCount++;
        r.isDuplicate = true;
        r.duplicateOf = 'register';
      }
    });
  }

  return {
    sheetName,
    rows: parsedRows,
    skippedBlankCount,
    duplicateCount,
  };
}
