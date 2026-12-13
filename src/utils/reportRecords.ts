/**
 * The records behind the Reports page. The same rows are shown on screen and
 * saved to Excel, chosen by the same rules as the figures in the monthly report.
 */
import * as XLSX from 'xlsx';
import { getDepartmentById } from '../config/departments';
import { supabase } from '../lib/supabaseClient';
import { departmentOfJob } from './assignWork';
import { dsrCollectedAmount, dsrCollectedDate } from './dsrSync';
import { leaveState } from './leave';
import { dayOf, receivedIn, type Source } from './officeReport';

export type RecordKind = 'sales' | 'payroll' | 'attendance' | 'leave' | 'jobs' | 'clients';

export interface Column {
  /** English heading, also used in the Excel file */
  key: string;
  ar: string;
  /** Shown with three decimals and added up in the totals row */
  money?: boolean;
}

export interface Sheet {
  /** Excel sheet name */
  name: string;
  label: [string, string];
  columns: Column[];
  rows: Record<string, string | number>[];
}

const col = (key: string, ar: string, money = false): Column => ({ key, ar, money });

export const recordTitles: Record<RecordKind, [string, string]> = {
  sales: ['Sales', 'المبيعات'],
  payroll: ['Payroll', 'الرواتب'],
  attendance: ['Attendance', 'الحضور'],
  leave: ['Leave', 'الإجازات'],
  jobs: ['Completed jobs', 'الأعمال المنجزة'],
  clients: ['New clients', 'العملاء الجدد'],
};

export const recordFileNames: Record<RecordKind, string> = {
  sales: 'Sales', payroll: 'Payroll', attendance: 'Attendance_records', leave: 'Leave', jobs: 'Completed_jobs', clients: 'New_clients',
};

const nameIn = (source: Source) => (id?: string | null) =>
  (id && source.people.find(p => p.id === id || p.hrIds.includes(id))?.name) || '';

/** Payroll is not part of the report's data, so it is read when asked for */
export async function loadPayroll(month: string): Promise<{ rows: any[]; error: string }> {
  const [y, m] = month.split('-').map(Number);
  // Payroll is saved under the month's English name, for example "December 2026"
  const key = new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
  const { data, error } = await supabase.from('hr_payroll_runs').select('*').eq('month', key);
  return { rows: data || [], error: error?.message || '' };
}

export function buildSheets(kind: RecordKind, source: Source, month: string, isAr: boolean, payroll: any[] = []): Sheet[] {
  const nameOf = nameIn(source);

  if (kind === 'sales') {
    const columns = [
      col('Sale date', 'تاريخ البيع'), col('Client', 'العميل'), col('Service', 'الخدمة'), col('Employee', 'الموظف'), col('CR', 'السجل التجاري'),
      col('Status', 'الحالة'), col('Amount (OMR)', 'المبلغ (ر.ع)', true), col('Paid (OMR)', 'المدفوع (ر.ع)', true),
      col('Gov fee (OMR)', 'الرسوم الحكومية (ر.ع)', true), col('Payment date', 'تاريخ الدفع'), col('Payment method', 'طريقة الدفع'),
    ];
    const rows = (list: Source['sales']) => list.map(d => ({
      'Sale date': d.date || '',
      Client: d.company_name || '',
      Service: d.service || '',
      Employee: d.employee_name || '',
      CR: d.cr_number || '',
      Status: d.status || '',
      'Amount (OMR)': Number(d.amount || 0),
      'Paid (OMR)': dsrCollectedAmount(d),
      'Gov fee (OMR)': Number(d.gov_fee || 0),
      'Payment date': dsrCollectedDate(d),
      'Payment method': d.payment_method || '',
    }));
    return [
      { name: 'Money_Received', label: ['Money received', 'المبالغ المستلمة'], columns, rows: rows(receivedIn(source.sales, month)) },
      { name: 'Sales_Made', label: ['Sales made', 'المبيعات'], columns, rows: rows(source.sales.filter(d => String(d.date || '').startsWith(month))) },
    ];
  }

  if (kind === 'payroll') {
    return [{
      name: 'Payroll',
      label: ['Payroll', 'الرواتب'],
      columns: [
        col('Name', 'الاسم'), col('Basic', 'الأساسي', true), col('Housing', 'السكن', true), col('Transport', 'النقل', true), col('Other', 'أخرى', true),
        col('Overtime', 'العمل الإضافي', true), col('Bonus', 'المكافآت', true), col('Deductions', 'الخصومات', true), col('Net salary', 'صافي الراتب', true), col('Status', 'الحالة'),
      ],
      rows: payroll.map(r => ({
        Name: nameOf(r.employee_id),
        Basic: Number(r.basic_salary || 0),
        Housing: Number(r.housing_allowance || 0),
        Transport: Number(r.transport_allowance || 0),
        Other: Number(r.other_allowance || 0),
        Overtime: Number(r.overtime || 0),
        Bonus: Number(r.bonuses || 0) + Number(r.incentives || 0),
        Deductions: Number(r.deductions || 0),
        'Net salary': Number(r.net_salary || 0),
        Status: r.status || '',
      })),
    }];
  }

  if (kind === 'attendance') {
    return [{
      name: 'Records',
      label: ['Records', 'السجلات'],
      columns: [col('Date', 'التاريخ'), col('Name', 'الاسم'), col('Check in', 'الحضور'), col('Check out', 'الانصراف'), col('Status', 'الحالة')],
      rows: source.attendance
        .filter(a => String(a.work_date || '').startsWith(month))
        .map(a => ({ Date: a.work_date, Name: nameOf(a.employee_id), 'Check in': a.check_in || '', 'Check out': a.check_out || '', Status: a.status || '' }))
        .sort((a, b) => String(b.Date).localeCompare(String(a.Date)) || a.Name.localeCompare(b.Name)),
    }];
  }

  if (kind === 'leave') {
    const status = { waiting: 'Waiting for manager', with_hr: 'Waiting for HR', approved: 'Approved', rejected: 'Refused' };
    return [{
      name: 'Leave',
      label: ['Leave requests', 'طلبات الإجازة'],
      columns: [col('Name', 'الاسم'), col('Type', 'النوع'), col('From', 'من'), col('To', 'إلى'), col('Days', 'الأيام'), col('Status', 'الحالة')],
      rows: source.leaves
        .filter(l => l.start_date <= `${month}-31` && l.end_date >= `${month}-01`)
        .map(l => ({ Name: nameOf(l.employee_id), Type: l.type || '', From: l.start_date, To: l.end_date, Days: Number(l.days || 0), Status: status[leaveState(l)] })),
    }];
  }

  if (kind === 'jobs') {
    const department = (id?: string | null) => {
      const found = id ? getDepartmentById(id) : undefined;
      return found ? (isAr ? found.name_ar || found.name : found.name) : '';
    };
    return [{
      name: 'Completed_jobs',
      label: ['Completed jobs', 'الأعمال المنجزة'],
      columns: [col('Completed on', 'تاريخ الإنجاز'), col('Job', 'العمل'), col('Client', 'العميل'), col('Department', 'القسم'), col('Staff', 'الموظف')],
      rows: source.works
        .filter(w => w.status === 'completed' && !w.clients?.is_archived && dayOf(w.completed_at).startsWith(month))
        .map(w => ({
          'Completed on': dayOf(w.completed_at),
          Job: w.title || '',
          Client: w.clients?.company_name || '',
          Department: department(departmentOfJob(w)),
          Staff: nameOf(w.employee_id),
        }))
        .sort((a, b) => b['Completed on'].localeCompare(a['Completed on'])),
    }];
  }

  return [{
    name: 'New_clients',
    label: ['New clients', 'العملاء الجدد'],
    columns: [col('Added on', 'تاريخ الإضافة'), col('Client', 'العميل'), col('CR', 'السجل التجاري'), col('Phone', 'الهاتف'), col('Email', 'البريد')],
    rows: source.clients
      .filter(c => dayOf(c.created_at).startsWith(month))
      .map(c => ({
        'Added on': dayOf(c.created_at),
        Client: c.company_name || c.full_name || '',
        CR: c.cr_number || '',
        Phone: c.representative_phone || c.phone || '',
        Email: c.email || '',
      }))
      .sort((a, b) => b['Added on'].localeCompare(a['Added on'])),
  }];
}

/** Saves the sheets as one Excel file. False when there is nothing to save */
export function saveExcel(fileName: string, month: string, sheets: Sheet[]): boolean {
  if (!sheets.some(s => s.rows.length)) return false;
  const book = XLSX.utils.book_new();
  sheets.forEach(s => XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(s.rows, { header: s.columns.map(c => c.key) }), s.name));
  XLSX.writeFile(book, `${fileName}_${month}.xlsx`);
  return true;
}
