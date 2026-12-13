/**
 * The Departments page: one month, side by side. Every job and every sale is counted under
 * exactly one department, so the columns add up to the company totals.
 */
import { DEPARTMENTS } from '../config/departments';
import type { Person } from '../pages/Manager/employees/data';
import { serviceDepartment } from './assignWork';
import { departmentOfSale } from './dsrDepartment';
import { dsrCollectedAmount, dsrCollectedDate, getLocalTodayDate, type DSREntry } from './dsrSync';
import { dayOf, jobsByDepartment, lastDay, owedOn, receivedIn, type DepartmentJobs } from './officeReport';
import type { Column, Sheet } from './reportRecords';
import { SERVICE_DEPARTMENT_IDS } from './serviceCatalog';

export interface DepartmentRow extends DepartmentJobs {
  /** A service department, or 'other' */
  id: string;
  staff: Person[];
  paid: DSREntry[];
  owing: DSREntry[];
  received: number;
  govFees: number;
  toCollect: number;
}

export const departmentName = (id: string, isAr: boolean) => {
  const found = DEPARTMENTS[id];
  if (id === 'other' || !found) return isAr ? 'أخرى أو غير محدد' : 'Other or not set';
  return isAr ? found.name_ar || found.name : found.name;
};

const sum = <T,>(rows: T[], of: (row: T) => number) => Number(rows.reduce((total, row) => total + of(row), 0).toFixed(3));

export function departmentRows(sales: DSREntry[], people: Person[], works: any[], month: string): DepartmentRow[] {
  const end = lastDay(month);
  const jobs = jobsByDepartment(works, month);
  // Managers and HR do not do client work
  const staff = people.filter(p => p.active && p.role !== 'manager' && p.role !== 'hr'
    && String(p.hr?.joined_date || '').slice(0, 10) <= end);
  const paid = receivedIn(sales, month);
  const owing = sales.filter(d => String(d.date || '').slice(0, 10) <= end && owedOn(d) > 0);

  return [...SERVICE_DEPARTMENT_IDS, 'other'].map(id => {
    const mine = paid.filter(d => departmentOfSale(d) === id);
    const due = owing.filter(d => departmentOfSale(d) === id);
    return {
      id,
      ...(jobs.get(id) || { done: [], open: [], old: [] }),
      staff: staff.filter(p => (serviceDepartment(p.departmentId) || 'other') === id),
      paid: mine,
      owing: due,
      received: sum(mine, dsrCollectedAmount),
      govFees: sum(mine, d => Number(d.gov_fee || 0)),
      toCollect: sum(due, owedOn),
    };
  });
}

const col = (key: string, ar: string, money = false): Column => ({ key, ar, money });
const statusOf = (status: string) => (status === 'completed' ? 'Completed' : status === 'pending' ? 'Not started' : 'In progress');

/** The records behind one department's line, shown full screen and saved to Excel */
export function departmentSheets(row: DepartmentRow, people: Person[], month: string): Sheet[] {
  const nameOf = (id?: string | null) => (id && people.find(p => p.id === id || p.hrIds.includes(id))?.name) || '';
  const end = lastDay(month);
  const today = getLocalTodayDate();
  const countFrom = new Date(end < today ? end : today).getTime();
  const assignedTo = (p: Person, list: any[]) => list.filter(w => w.employee_id === p.id || p.hrIds.includes(w.employee_id)).length;

  return [
    {
      name: 'Open_jobs',
      label: ['Open jobs', 'الأعمال المفتوحة'],
      columns: [col('Assigned on', 'تاريخ الإسناد'), col('Job', 'العمل'), col('Client', 'العميل'), col('Staff', 'الموظف'), col('Days open', 'أيام مفتوحة'), col('Status', 'الحالة')],
      rows: row.open
        .map(w => ({
          'Assigned on': dayOf(w.created_at),
          Job: w.title || '',
          Client: w.clients?.company_name || '',
          Staff: nameOf(w.employee_id),
          'Days open': Math.max(0, Math.floor((countFrom - new Date(dayOf(w.created_at)).getTime()) / 86_400_000)),
          // A job finished after this month was still in progress at its end
          Status: w.status === 'completed' ? 'In progress' : statusOf(w.status),
        }))
        .sort((a, b) => b['Days open'] - a['Days open']),
    },
    {
      name: 'Completed_jobs',
      label: ['Completed jobs', 'الأعمال المنجزة'],
      columns: [col('Completed on', 'تاريخ الإنجاز'), col('Job', 'العمل'), col('Client', 'العميل'), col('Staff', 'الموظف')],
      rows: row.done
        .map(w => ({ 'Completed on': dayOf(w.completed_at), Job: w.title || '', Client: w.clients?.company_name || '', Staff: nameOf(w.employee_id) }))
        .sort((a, b) => b['Completed on'].localeCompare(a['Completed on'])),
    },
    {
      name: 'Money_received',
      label: ['Money received', 'المبالغ المستلمة'],
      columns: [col('Payment date', 'تاريخ الدفع'), col('Sale date', 'تاريخ البيع'), col('Client', 'العميل'), col('Service', 'الخدمة'), col('Employee', 'الموظف'), col('Paid (OMR)', 'المدفوع (ر.ع)', true), col('Gov fee (OMR)', 'الرسوم الحكومية (ر.ع)', true)],
      rows: row.paid
        .map(d => ({
          'Payment date': dsrCollectedDate(d),
          'Sale date': d.date || '',
          Client: d.company_name || '',
          Service: d.service || '',
          Employee: d.employee_name || '',
          'Paid (OMR)': dsrCollectedAmount(d),
          'Gov fee (OMR)': Number(d.gov_fee || 0),
        }))
        .sort((a, b) => b['Payment date'].localeCompare(a['Payment date'])),
    },
    {
      name: 'To_collect',
      label: ['To collect', 'المبالغ المتبقية'],
      columns: [col('Sale date', 'تاريخ البيع'), col('Client', 'العميل'), col('Service', 'الخدمة'), col('Employee', 'الموظف'), col('Status', 'الحالة'), col('Owed (OMR)', 'المتبقي (ر.ع)', true)],
      rows: row.owing
        .map(d => ({ 'Sale date': d.date || '', Client: d.company_name || '', Service: d.service || '', Employee: d.employee_name || '', Status: d.status || '', 'Owed (OMR)': owedOn(d) }))
        .sort((a, b) => a['Sale date'].localeCompare(b['Sale date'])),
    },
    {
      name: 'Staff',
      label: ['Staff', 'الموظفون'],
      columns: [col('Name', 'الاسم'), col('Job title', 'المسمى الوظيفي'), col('Open jobs', 'أعمال مفتوحة'), col('Completed', 'منجزة')],
      rows: row.staff.map(p => ({ Name: p.name, 'Job title': p.jobTitle, 'Open jobs': assignedTo(p, row.open), Completed: assignedTo(p, row.done) })),
    },
  ];
}
