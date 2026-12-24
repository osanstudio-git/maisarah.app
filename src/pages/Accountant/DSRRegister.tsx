import { hrConfirm } from '../../components/common/confirm';
import { MessageBar } from '../../components/common/uiParts';
import { ServiceSelect } from '../../components/common/ServicePicker';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { ensureWorkForDSR, serviceFilterOptions, workKey } from '../../utils/dsrWorks';
import WorkLinkSelect from '../../components/common/WorkLinkSelect';
import { afterSaleLinked, mayAddUnpaidSale, offerToRemoveUnpaidLine } from '../../utils/workPayment';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import {
  FileSpreadsheet, Plus, Search, Filter, Download, CheckCircle2,
  AlertCircle, Clock, Edit2, Trash2, Check, X, ShieldCheck, Printer,
  Building2, DollarSign, Wallet, ArrowUpRight, TrendingUp, RefreshCw,
  FileText, Receipt, CheckSquare, Eye, Sparkles, Calendar, Loader2,
  Users, Layers, BarChart3, Upload
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  getDSREntries, addDSREntry, updateDSREntryAsync, deleteDSREntry, syncDSRToCloud, fetchCloudDSREntries,
  getLocalTodayDate, getLocalDateFromTimestamp, getDSRDateRange, generateUUID, type DSREntry
} from '../../utils/dsrSync';
import ExtraServices from '../../components/dsr/ExtraServices';
import PeriodGrid from '../../components/common/PeriodGrid';
import { keepPeriod, nameWithPeriod, needsPeriod, periodMissing } from '../../utils/workPeriod';
import { applyToGroup, extraServicesError, groupRows, groupTermsError, partsOf, saveExtraServiceLines, type ExtraService, type GroupedEntry } from '../../utils/dsrGroup';
import { dsrCollectedAmount, dsrCollectedDate, dsrCollectedProfit, dsrLineValue, dsrOwedAmount, dsrOwedProfit } from '../../utils/dsrSync';
import PaymentReceiptModal from '../../components/crm/PaymentReceiptModal';
import TallyInvoiceDialog from '../../components/accounts/TallyInvoiceDialog';
import { DSRExcelImportModal } from '../../components/dsr/DSRExcelImportModal';
import NumericInput from '../../components/common/NumericInput';
import { DateDMYInput, formatDateDMY } from '../../components/common/DateDMYInput';
import { handleFormEnterKeyDown } from '../../utils/formNavigation';
import { PartnerFields } from '../../components/dsr/PartnerFields';
import { CrOnlyHint } from '../../components/dsr/CrOnlyHint';
import { usePartnerFromClient } from '../../hooks/usePartnerFromClient';
import { ClientNameInput } from '../../components/dsr/ClientNameInput';
import { getAllDepartments, getDepartmentById } from '../../config/departments';
import { normalizeDepartmentId } from '../../utils/departmentScoping';
import { SERVICE_DEPARTMENT_IDS } from '../../utils/serviceCatalog';
import { matchStaff, useStaffList, type StaffMember } from '../../utils/staffList';
import { MatrixTable } from '../../components/dsr/MatrixTable';
import { departmentOfSale, guessDepartmentFromService } from '../../utils/dsrDepartment';
import { askReplaceClientCr, saveClientCr, crHint, crOfEntry, type ClientLite, createClientFromDSR, crConflicts, findClientMatches, findExactClient, findOnlyClientByName } from '../../utils/clientMatch';
import { daysSince, OLD_DAYS } from '../../utils/workAge';

const PAGE_SIZE = 50;
/** Stops the partner of a saved client being filled into a record that is only being edited */
const NO_CLIENTS: ClientLite[] = [];
const MONTHS_KEYS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** How the receipt form names each payment method */
const RECEIPT_MODE: Record<string, string> = {
  'Cash': 'Cash',
  'Bank transfer': 'Bank transfer',
  'Mobile Payment': 'Mobile Payment (Bank Muscat / BenefitPay)',
  'POS': 'POS / Card',
};
const round3 = (v: number) => Number(v.toFixed(3));

const emptyForm = () => ({
  date: getLocalTodayDate(),
  employee_id: '',
  employee_name: '',
  service: '',
  department_id: '',
  b2b_partner_id: '',
  b2b_partner_name: '',
  partner_contact: '',
  company_name: '',
  cr_number: '',
  amount: 0,
  contract: 0,
  gov_fee: 0,
  status: 'Paid' as 'Paid' | 'Unpaid' | 'Partial',
  payment_date: getLocalTodayDate(),
  payment_method: 'Bank transfer' as DSREntry['payment_method'],
  payment_reference: '',
  accountant_note: '',
});

const formOf = (e: DSREntry, staff: StaffMember[]): ReturnType<typeof emptyForm> => {
  const received = dsrCollectedAmount(e);
  const owed = Number(e.remaining_balance) || 0;
  return {
    date: e.date || getLocalTodayDate(),
    employee_id: matchStaff(e, staff)?.id || (e.employee_name ? 'keep' : ''),
    employee_name: e.employee_name || '',
    service: e.service || '',
    department_id: e.department_id ? normalizeDepartmentId(e.department_id) : '',
    b2b_partner_id: e.b2b_partner_id || '',
    b2b_partner_name: e.b2b_partner_name || '',
    partner_contact: e.partner_contact || '',
    company_name: e.company_name || '',
    cr_number: e.cr_number || '',
    amount: e.status === 'Partial' ? received : Number(e.amount) || 0,
    contract: e.status === 'Partial' && owed > 0 ? round3(received + owed) : 0,
    gov_fee: Number(e.gov_fee) || 0,
    status: e.status,
    payment_date: e.status === 'Unpaid' ? '' : e.payment_date || e.date || '',
    payment_method: e.payment_method || '',
    payment_reference: e.payment_reference || '',
    accountant_note: e.accountant_note || '',
  };
};

export default function DSRRegister() {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const { user } = useAuth();
  const [allClients, setAllClients] = useState<ClientLite[]>([]);
  useEffect(() => {
    supabase.from('clients').select('*').order('company_name')
      .then(({ data }) => setAllClients((data as ClientLite[]) || []));
  }, []);

  const [entries, setEntries] = useState<DSREntry[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [invoiceFilter, setInvoiceFilter] = useState('all');
  const [verificationFilter, setVerificationFilter] = useState('all');
  const [serviceFilter, setServiceFilter] = useState('all');
  const [partnerFilter, setPartnerFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState('all');
  const [overdueOnly, setOverdueOnly] = useState(false);

  // Date Filter State
  const [datePreset, setDatePreset] = useState<'all' | 'today' | 'yesterday' | 'this_week' | 'this_month' | 'last_month' | 'this_quarter' | 'this_year' | 'custom'>('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [dateFieldTarget, setDateFieldTarget] = useState<'date' | 'payment_date'>('payment_date');

  // View mode switcher: standard table vs employee matrix heatmap vs service matrix
  const [activeDSRView, setActiveDSRView] = useState<'table' | 'employee_matrix' | 'service_matrix'>('table');
  const [matrixYear, setMatrixYear] = useState<number>(() => new Date().getFullYear());
  const [page, setPage] = useState(1);
  /** Messages shown on the page itself, in place of the browser's alert box */
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const notifyError = (text: string) => setNotice({ tone: 'error', text });
  const staff = useStaffList();

  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  // The line whose Tally invoice is being added or changed
  const [invoiceFor, setInvoiceFor] = useState<DSREntry | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Modals
  const [editing, setEditing] = useState<{ entry: DSREntry; initial: ReturnType<typeof emptyForm> } | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isSubmittingAdd, setIsSubmittingAdd] = useState(false);
  const [addFormErrors, setAddFormErrors] = useState<Record<string, string>>({});
  // "Also create a task" on the new DSR form: always starts unticked
  const [alsoCreateTask, setAlsoCreateTask] = useState(false);
  // Other services paid in the same payment (new lines only)
  const [extraServices, setExtraServices] = useState<ExtraService[]>([]);
  /** Quarters / years of a filing or return, for a new line only (an old line keeps the period in its name) */
  const [servicePeriod, setServicePeriod] = useState<string[]>([]);
  const [workId, setWorkId] = useState('');
  useEffect(() => { if (!isAddModalOpen) setAlsoCreateTask(false); }, [isAddModalOpen]);
  // Receipt
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [modalClientData, setModalClientData] = useState<any>(null);

  const todayStr = getLocalTodayDate();

  // New and edited record form
  const [newForm, setNewForm] = useState(emptyForm);

  // Load live DSR entries directly from cloud and synchronize with local cache
  const loadData = useCallback(async () => {
    try {
      const cloud = await fetchCloudDSREntries();
      setEntries(cloud);
    } catch (err) {
      console.warn('Could not fetch cloud DSR entries:', err);
      const local = getDSREntries();
      setEntries(local);
    }
  }, []);

  // Dedicated Delete Handler with instant optimistic UI removal and awaited Supabase sync
  const handleDeleteEntry = async (entry: GroupedEntry) => {
    const ids = partsOf(entry).map(p => p.id);
    const what = ids.length > 1 ? (isAr ? ` (${ids.length} خدمات)` : ` (${ids.length} services)`) : '';
    if (!(await hrConfirm({ message: isAr ? `حذف قيد المبيعات للعميل "${entry.company_name}"${what} بمبلغ ${Number(entry.amount || 0).toFixed(3)} ر.ع نهائياً؟ لا يمكن التراجع.` : `Delete the sale of "${entry.company_name}"${what} (OMR ${Number(entry.amount || 0).toFixed(3)}) for good? This cannot be undone.`, confirmText: isAr ? 'حذف' : 'Delete', tone: 'danger' }))) {
      return;
    }
    setDeletingId(entry.id);
    try {
      // 1. Instant optimistic update so the UI immediately feels responsive
      setEntries(prev => prev.filter(item => !ids.includes(item.id)));

      // 2. Await both local and Supabase deletion completely (every line of one payment)
      for (const id of ids) await deleteDSREntry(id);

      // 3. Clean background re-sync
      const cloud = await fetchCloudDSREntries();
      setEntries(cloud);
    } catch (err) {
      console.error('Delete DSR error:', err);
    } finally {
      setDeletingId(null);
    }
  };

  useEffect(() => {
    loadData();
    const handleUpdate = () => {
      const fresh = getDSREntries();
      setEntries(fresh);
    };
    window.addEventListener('maisarah_dsr_updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);

    // Live Postgres Realtime channel for DSR entries.
    // One save can fire several events and each reload reads the whole register, so wait a moment and
    // reload once. While the tab is hidden nothing is read; the page catches up when it is shown again.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let missed = false;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (document.hidden) { missed = true; return; }
        void loadData();
      }, 600);
    };
    const onVisible = () => { if (!document.hidden && missed) { missed = false; void loadData(); } };
    document.addEventListener('visibilitychange', onVisible);
    const channel = supabase
      .channel('dsr_accountant_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dsr_entries' }, refresh)
      .subscribe();

    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('maisarah_dsr_updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
      supabase.removeChannel(channel);
    };
  }, [loadData]);

  // Quick 1-Click Verification Handler
  const handleQuickVerify = async (entry: GroupedEntry) => {
    setVerifyingId(entry.id);
    try {
      // One payment for several services is verified as a whole
      let verifyErr: string | undefined;
      for (const part of partsOf(entry)) {
        const { error } = await updateDSREntryAsync(part.id, { verified_by_accountant: true });
        verifyErr = verifyErr || error;
      }
      if (verifyErr) {
        notifyError(isAr ? `تعذر اعتماد القيد في السحابة: ${verifyErr}` : `Failed to verify DSR in cloud: ${verifyErr}`);
        return;
      }

      // Notify Manager of Verified DSR Record
      await supabase.from('notifications').insert([{
        recipient_role: 'manager',
        title: isAr ? 'اعتماد ومطابقة قيد DSR' : 'DSR Record Verified & Audited',
        message: isAr
          ? `اعتمد المحاسب قيد DSR للعميل "${entry.company_name}" بقيمة OMR ${entry.amount.toFixed(3)} المنفذ بواسطة (${entry.employee_name}).`
          : `Accountant verified & locked DSR record for "${entry.company_name}" (OMR ${entry.amount.toFixed(3)}) by ${entry.employee_name}.`,
        type: 'dsr_verified'
      }]);
    } catch (err: any) {
      console.warn('Verification sync notice:', err?.message);
    } finally {
      setVerifyingId(null);
      loadData();
    }
  };

  // Quick Unverify / Re-open Handler
  const handleQuickUnverify = async (entry: GroupedEntry) => {
    let unverifyErr: string | undefined;
    for (const part of partsOf(entry)) {
      const { error } = await updateDSREntryAsync(part.id, { verified_by_accountant: false });
      unverifyErr = unverifyErr || error;
    }
    if (unverifyErr) {
      notifyError(isAr ? `تعذر إلغاء الاعتماد في السحابة: ${unverifyErr}` : `Failed to unverify DSR in cloud: ${unverifyErr}`);
    }
    loadData();
  };

  // Bulk Verify All Pending
  const handleBulkVerifyPending = async (pendingItems: DSREntry[]) => {
    if (pendingItems.length === 0) return;
    if (!(await hrConfirm({ message: isAr ? `هل تريد اعتماد وتدقيق ${pendingItems.length} سجل مالي دفعة واحدة؟` : `Verify and lock all ${pendingItems.length} pending DSR records?`, confirmText: isAr ? 'اعتماد الكل' : 'Verify all' }))) {
      return;
    }

    const results = await Promise.all(
      pendingItems.map(item => updateDSREntryAsync(item.id, { verified_by_accountant: true }))
    );
    const failed = results.filter(r => r.error);
    if (failed.length > 0) {
      notifyError(
        isAr
          ? `تعذر اعتماد ${failed.length} سجل في السحابة: ${failed[0].error}`
          : `Failed to verify ${failed.length} record(s) in cloud: ${failed[0].error}`
      );
    }

    try {
      await supabase.from('notifications').insert([{
        recipient_role: 'manager',
        title: isAr ? 'اعتماد جماعي لقيود DSR' : 'Bulk DSR Records Verified',
        message: isAr
          ? `قام المحاسب باعتماد وتدقيق ${pendingItems.length} سجل DSR بنجاح.`
          : `Accountant bulk-verified ${pendingItems.length} DSR records in audit queue.`,
        type: 'dsr_verified'
      }]);
    } catch (err) {
      // ignore
    }
    loadData();
  };

  // Unique lists for filters
  const uniqueEmployees = useMemo(() => {
    const set = new Set(entries.map(e => e.employee_name).filter(Boolean));
    return Array.from(set);
  }, [entries]);

  // one choice per service, whatever the letter case or period of each line
  const uniqueServices = useMemo(() => serviceFilterOptions(entries.map(e => e.service).filter(Boolean)), [entries]);

  // Filtered entries
  // Everything except the payment method, so the method totals can be compared with each other
  const beforeMethod = useMemo(() => {
    let start = '';
    let end = '';

    if (datePreset === 'custom') {
      start = customStartDate;
      end = customEndDate;
    } else if (datePreset !== 'all') {
      const range = getDSRDateRange(datePreset);
      start = range.start;
      end = range.end;
    }

    return entries.filter(e => {
      const q = searchTerm.toLowerCase();
      const matchSearch =
        !q ||
        (e.company_name || '').toLowerCase().includes(q) ||
        crOfEntry(e, allClients).includes(q) ||
        `${e.b2b_partner_name || ''} ${e.partner_contact || ''}`.toLowerCase().includes(q) ||
        (e.service || '').toLowerCase().includes(q) ||
        (e.employee_name || '').toLowerCase().includes(q) ||
        (e.accountant_note || '').toLowerCase().includes(q);

      const matchEmp = employeeFilter === 'all' || e.employee_name === employeeFilter;
      const matchStatus = statusFilter === 'all' || e.status === statusFilter;
      const matchInvoice =
        invoiceFilter === 'all' ||
        (invoiceFilter === 'true' && e.invoice_issued) ||
        (invoiceFilter === 'false' && !e.invoice_issued);
      const matchVerification =
        verificationFilter === 'all' ||
        (verificationFilter === 'verified' && e.verified_by_accountant) ||
        (verificationFilter === 'unverified' && !e.verified_by_accountant);
      const matchSvc = serviceFilter === 'all' || workKey(e.service) === serviceFilter;
      const matchPartner =
        partnerFilter === 'all' ||
        (partnerFilter === 'direct' ? !e.b2b_partner_name : e.b2b_partner_name === partnerFilter);

      // Date check
      let matchDate = true;
      if (datePreset !== 'all') {
        const targetDate = dateFieldTarget === 'payment_date' ? (dsrCollectedDate(e) || e.date || '') : (e.date || '');
        if (!targetDate) {
          matchDate = false;
        } else {
          if (start && targetDate < start) matchDate = false;
          if (end && targetDate > end) matchDate = false;
        }
      }

      // Not fully paid and more than 30 days old
      const matchOverdue = !overdueOnly || (e.status !== 'Paid' && daysSince(e.date) > OLD_DAYS);

      return matchSearch && matchEmp && matchStatus && matchInvoice && matchVerification && matchSvc && matchPartner && matchDate && matchOverdue;
    });
  }, [
    entries,
    allClients,
    partnerFilter,
    searchTerm,
    employeeFilter,
    statusFilter,
    invoiceFilter,
    verificationFilter,
    serviceFilter,
    overdueOnly,
    datePreset,
    customStartDate,
    customEndDate,
    dateFieldTarget
  ]);

  /** How the money came in. Empty for unpaid lines. */
  const methodOf = (e: DSREntry) => (e.status === 'Unpaid' ? '' : e.payment_method || 'none');

  const methodTotals = useMemo(() => {
    const totals = new Map<string, { count: number; amount: number }>(
      ['Bank transfer', 'Mobile Payment', 'POS', 'Cash'].map(m => [m, { count: 0, amount: 0 }]),
    );
    beforeMethod.forEach(e => {
      const method = methodOf(e);
      if (!method) return;
      const now = totals.get(method) || { count: 0, amount: 0 };
      totals.set(method, { count: now.count + 1, amount: now.amount + dsrCollectedAmount(e) });
    });
    return Array.from(totals, ([method, v]) => ({ method, ...v })).sort((a, b) => b.count - a.count || b.amount - a.amount);
  }, [beforeMethod]);

  const filteredEntries = useMemo(
    () => (methodFilter === 'all' ? beforeMethod : beforeMethod.filter(e => methodOf(e) === methodFilter)),
    [beforeMethod, methodFilter],
  );

  const methodName = (m: string) => {
    const names: Record<string, string> = { 'Bank transfer': 'تحويل بنكي', 'Mobile Payment': 'دفع بالهاتف', POS: 'نقاط البيع', Cash: 'نقداً', none: 'غير مسجلة' };
    if (isAr) return names[m] || m;
    return m === 'none' ? 'Not recorded' : m;
  };

  // Financial KPIs
  const kpis = useMemo(() => {
    let totalGross = 0;
    let totalGov = 0;
    let totalProfit = 0;
    let unpaidProfit = 0;
    let totalPaidAmt = 0;
    let unpaidCount = 0;
    let totalInvoicesIssued = 0;
    let unverifiedCount = 0;
    let verifiedCount = 0;

    filteredEntries.forEach(e => {
      // collected + still owed: a work paid in parts counts its price once, not once per payment line
      totalGross += dsrLineValue(e);
      unpaidProfit += dsrOwedProfit(e);
      totalGov += e.gov_fee || 0;
      // Profit and collected are counted on the money received (Unpaid work adds nothing yet)
      totalProfit += dsrCollectedProfit(e);
      totalPaidAmt += dsrCollectedAmount(e);
      if (e.status === 'Unpaid') unpaidCount += 1;
      if (e.invoice_issued) totalInvoicesIssued += 1;
      if (e.verified_by_accountant) {
        verifiedCount += 1;
      } else {
        unverifiedCount += 1;
      }
    });

    return {
      count: filteredEntries.length,
      totalGross,
      totalGov,
      totalProfit,
      unpaidProfit,
      totalPaidAmt,
      unpaidCount,
      totalInvoicesIssued,
      unverifiedCount,
      verifiedCount
    };
  }, [filteredEntries]);

  // Toggle Tally Invoice Status (Created / Not Created)
  // The Tally invoice of a line: its number and PDF, which the client sees on the Payments page
  const handleToggleTallyInvoice = (entry: DSREntry) => setInvoiceFor(entry);
  const tallyLabel = (entry: DSREntry, short = false) => entry.invoice_issued
    ? `✓ ${entry.invoice_number || (short ? (isAr ? 'تم الإنشاء' : 'Created') : (isAr ? 'فاتورة Tally' : 'Tally invoice'))}${entry.invoice_file_path ? ' · PDF' : ''}`
    : (short ? (isAr ? 'لم تُنشأ' : 'Not Created') : (isAr ? 'فاتورة Tally: لم تُنشأ' : 'Tally invoice: not created'));

  // Work referred by a B2B partner is billed to the partner, naming the company it was done for
  const billTo = (x: DSREntry) =>
    x.b2b_partner_name
      ? { clientName: x.b2b_partner_name, companyName: x.b2b_partner_name, registrationNumber: '' }
      : { clientName: x.company_name, companyName: x.company_name, registrationNumber: x.cr_number };
  const describeService = (x: DSREntry) =>
    x.b2b_partner_name ? `${x.service} - ${x.company_name}${x.cr_number ? ` (CR ${x.cr_number})` : ''}` : x.service;

  // A receipt exists only for money that has been received
  const handleViewReceipt = (entry: DSREntry) => {
    const received = dsrCollectedAmount(entry);
    if (!(received > 0)) return;
    setModalClientData({
      ...billTo(entry),
      registrationNumber: entry.b2b_partner_name ? '' : crOfEntry(entry, allClients),
      totalAmount: received,
      receiptNumber: entry.receipt_number || `REC-${(entry.date || '').slice(0, 4)}-${entry.id.replace(/[^a-z0-9]/gi, '').slice(-6).toUpperCase()}`,
      paymentDate: dsrCollectedDate(entry),
      paymentMode: RECEIPT_MODE[entry.payment_method],
      serviceName: describeService(entry),
    });
    setShowReceiptModal(true);
  };

  const openAdd = () => {
    setEditing(null);
    setWorkId('');
    setNewForm(emptyForm());
    setAddFormErrors({});
    setExtraServices([]);
    setServicePeriod([]);
    setIsAddModalOpen(true);
  };

  const openEdit = (row: GroupedEntry) => {
    // A payment for several services: its first line; the others have their own pencil
    const entry = partsOf(row)[0];
    const initial = formOf(entry, staff);
    setExtraServices([]);
    setEditing({ entry, initial });
    setWorkId(entry.service_id || '');
    setNewForm(initial);
    setAddFormErrors({});
    setIsAddModalOpen(true);
  };

  const referredBy = usePartnerFromClient(
    newForm,
    setNewForm,
    editing && newForm.company_name === editing.initial.company_name ? NO_CLIENTS : allClients,
  );

  /** The saved client for the typed name; a new one is created when there is none */
  const resolveClient = async (typedName: string, cr: string) => {
    let name = typedName;
    const replaceTarget = askReplaceClientCr(name, cr, allClients, isAr);
    let client: ClientLite | null = replaceTarget || findExactClient(name, cr, allClients);
    if (!client) {
      const near = findClientMatches(name, allClients, 1)[0];
      if (near && near.score >= 0.8 && !crConflicts(cr, near.client)) {
        const useExisting = (await hrConfirm({ message: isAr ? `يوجد عميل مشابه: "${near.client.company_name}". هل تريد استخدامه بدلاً من إنشاء عميل جديد؟` : `A similar client already exists: "${near.client.company_name}". Use it, or add "${name}" as a new client?`, confirmText: isAr ? 'استخدام العميل الموجود' : 'Use existing client', cancelText: isAr ? 'إضافة كعميل جديد' : 'Add as new client' }));
        if (useExisting) client = near.client;
      }
    }
    if (client) {
      name = client.company_name;
      if (cr.length === 7) {
        const mc = client;
        const savedCr = await saveClientCr(mc, cr, mc === replaceTarget);
        if (savedCr) setAllClients(prev => prev.map(c => (c.id === mc.id ? { ...c, cr_number: savedCr } : c)));
      }
    } else if (name) {
      const created = await createClientFromDSR(name, cr, user?.id, { id: newForm.b2b_partner_id, name: newForm.b2b_partner_name });
      if (created) {
        client = created;
        setAllClients(prev => [...prev, created]);
      }
    }
    return { name, client };
  };

  const handleAddSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmittingAdd) return;

    const initial = editing?.initial;
    const changed = (key: keyof ReturnType<typeof emptyForm>) => !initial || newForm[key] !== initial[key];
    const status = newForm.status;
    const amtNum = Number(newForm.amount);
    const contract = Number(newForm.contract);
    const moneyChanged = changed('status') || changed('amount') || (status === 'Partial' && changed('contract'));
    const rawCrDigits = newForm.cr_number.trim().replace(/\D/g, '');

    const errors: Record<string, string> = {};
    if (!newForm.date) {
      errors.date = isAr ? 'يرجى تحديد تاريخ الخدمة' : 'Service date is required';
    }
    if (!editing && !newForm.employee_name.trim()) {
      errors.employee_name = isAr ? 'يرجى اختيار الموظف المنفذ' : 'Please select an employee';
    }
    if (!newForm.company_name.trim() && !(newForm.b2b_partner_name && rawCrDigits.length === 7)) {
      errors.company_name = isAr ? 'يرجى إدخال اسم الشركة / العميل' : 'Company / Customer name is required';
    }
    if (!newForm.service.trim()) {
      errors.service = isAr ? 'يرجى إدخال نوع الخدمة' : 'Service description is required';
    } else if (!editing && periodMissing(newForm.service, servicePeriod, isAr)) {
      errors.service = periodMissing(newForm.service, servicePeriod, isAr);
    }
    if (!editing && !newForm.department_id) {
      errors.department_id = isAr ? 'يرجى اختيار القسم' : 'Please select the department';
    }
    if (changed('cr_number') && newForm.cr_number.trim() && rawCrDigits.length !== 7) {
      errors.cr_number = isAr ? 'السجل التجاري يجب أن يكون 7 أرقام بالضبط' : 'CR Number must be 7 numeric digits';
    }
    if (moneyChanged) {
      if (isNaN(amtNum) || amtNum < 0) {
        errors.amount = isAr ? 'يرجى إدخال مبلغ صحيح' : 'Please enter a valid non-negative amount';
      } else if (status !== 'Unpaid' && amtNum <= 0) {
        errors.amount = isAr ? 'يرجى إدخال المبلغ (أكبر من 0 ر.ع)' : 'Amount must be greater than 0 OMR for Paid / Partial status';
      }
      if (status === 'Partial' && !(contract > amtNum)) {
        errors.contract = isAr ? 'قيمة العقد يجب أن تكون أكبر من المبلغ المستلم' : 'Contract value must be more than the amount received';
      }
    }
    if (status !== 'Unpaid' && !newForm.payment_date && (changed('status') || changed('payment_date'))) {
      errors.payment_date = isAr ? 'يرجى تحديد تاريخ الدفع' : 'Payment date is required when Paid or Partial';
    }
    if (!editing && extraServices.length) {
      const extraError = extraServicesError(extraServices, isAr) || groupTermsError(status, undefined, isAr);
      if (extraError) errors.extra_services = extraError;
    }

    if (Object.keys(errors).length > 0) {
      setAddFormErrors(errors);
      const firstKey = Object.keys(errors)[0];
      const firstEl = e.currentTarget.querySelector<HTMLElement>(`[data-field="${firstKey}"]`);
      if (firstEl) firstEl.focus();
      return;
    }

    setAddFormErrors({});
    setIsSubmittingAdd(true);

    const money = {
      amount: amtNum,
      paid_amount: status === 'Unpaid' ? 0 : amtNum,
      total_agreed_amount: status === 'Partial' ? contract : amtNum,
      remaining_balance: status === 'Paid' ? 0 : status === 'Unpaid' ? amtNum : round3(contract - amtNum),
    };

    try {
      const cleanCR = rawCrDigits ? rawCrDigits.slice(0, 7) : '';
      const typedName = newForm.company_name.trim() || `${newForm.b2b_partner_name} - CR ${cleanCR}`;

      if (editing) {
        // Only what was changed is saved, so nothing else on the record is overwritten
        const patch: Partial<DSREntry> = {};
        if (changed('date')) patch.date = newForm.date;
        if (changed('employee_id') && newForm.employee_id !== 'keep' && newForm.employee_id) {
          patch.employee_id = newForm.employee_id;
          patch.employee_name = newForm.employee_name;
        }
        if (changed('service')) patch.service = newForm.service.trim();
        if (changed('department_id')) patch.department_id = newForm.department_id;
        if (changed('company_name') || changed('cr_number')) {
          const { name, client } = await resolveClient(typedName, cleanCR);
          patch.company_name = name;
          patch.cr_number = cleanCR || newForm.cr_number;
          patch.client_id = client?.id || '';
        }
        if (changed('b2b_partner_id') || changed('b2b_partner_name') || changed('partner_contact')) {
          patch.b2b_partner_id = newForm.b2b_partner_id;
          patch.b2b_partner_name = newForm.b2b_partner_name;
          patch.partner_contact = newForm.partner_contact.trim();
        }
        if (changed('gov_fee')) patch.gov_fee = Number(newForm.gov_fee);
        if (moneyChanged) Object.assign(patch, money, { status });
        if (changed('payment_date') || changed('status')) patch.payment_date = status === 'Unpaid' ? '' : newForm.payment_date;
        if (changed('payment_method')) patch.payment_method = newForm.payment_method;
        if (changed('payment_reference')) patch.payment_reference = newForm.payment_reference;
        if (changed('accountant_note')) patch.accountant_note = newForm.accountant_note;
        const workChanged = workId !== (editing.entry.service_id || '');
        if (workChanged) patch.service_id = workId;

        if (Object.keys(patch).length) {
          const { error } = await updateDSREntryAsync(editing.entry.id, patch);
          // The other services of the same payment get the same payment details
          const groupErr = error ? undefined : await applyToGroup(editing.entry, entries, patch);
          if (groupErr) notifyError(isAr ? `لم تُحدَّث بقية خدمات هذه الدفعة: ${groupErr}` : `The other services of this payment were not updated: ${groupErr}`);
          if (error) {
            notifyError(isAr ? `تعذر حفظ التعديل في السحابة: ${error}` : `Could not save the change in the cloud: ${error}`);
          } else if (workChanged && workId && status !== 'Unpaid') {
            await afterSaleLinked(workId, editing.entry.id, { status, amount: amtNum });
            await offerToRemoveUnpaidLine(workId, editing.entry.id, amount => hrConfirm({ message: isAr
              ? `لهذا العمل قيد "غير مدفوع" بمبلغ ${amount.toFixed(3)} ر.ع. هل تحذفه لأن هذه الدفعة تغطيه؟`
              : `This work also has an unpaid line of OMR ${amount.toFixed(3)}. Remove it, because this payment covers it?`, confirmText: isAr ? 'حذف القيد' : 'Remove it', tone: 'danger' }));
          }
        }
        setIsAddModalOpen(false);
        await loadData();
        return;
      }

      if (status === 'Unpaid' && workId && !(await mayAddUnpaidSale(workId, amount => hrConfirm({ message: isAr
          ? `لهذا العمل قيد "غير مدفوع" بالفعل بمبلغ ${amount.toFixed(3)} ر.ع. هل تضيف قيداً آخر؟`
          : `This work already has an unpaid line of OMR ${amount.toFixed(3)}. Add another one?`, confirmText: isAr ? 'إضافة قيد آخر' : 'Add another' })))) return;

      const { name: finalCompanyName, client: matchedClient } = await resolveClient(typedName, cleanCR);

      const extrasToSave = extraServices;
      const added = addDSREntry(
        {
          payment_group: extrasToSave.length ? generateUUID() : undefined,
          date: newForm.date,
          employee_name: newForm.employee_name,
          employee_id: newForm.employee_id,
          service: nameWithPeriod(newForm.service, servicePeriod),
          department_id: newForm.department_id,
          company_name: finalCompanyName,
          client_id: matchedClient?.id,
          cr_number: cleanCR,
          b2b_partner_id: referredBy ? undefined : newForm.b2b_partner_id || undefined,
          b2b_partner_name: referredBy ? undefined : newForm.b2b_partner_name || undefined,
          partner_contact: referredBy ? undefined : newForm.partner_contact.trim() || undefined,
          ...money,
          gov_fee: Number(newForm.gov_fee),
          status,
          payment_date: status === 'Unpaid' ? '' : newForm.payment_date || newForm.date,
          payment_method: newForm.payment_method,
          payment_reference: newForm.payment_reference,
          accountant_note: newForm.accountant_note,
          invoice_issued: false,
          // money goes onto the work's unpaid line; an unpaid sale is linked after saving
          service_id: status === 'Unpaid' ? undefined : workId || undefined,
        },
        { skipCloudSync: true }
      );

      const syncRes = await syncDSRToCloud(added, matchedClient?.id);
      if (syncRes.error) {
        console.error('Accountant DSR cloud sync failed:', syncRes.error);
        notifyError(
          isAr
            ? `تم الحفظ محلياً، لكن تعذرت المزامنة مع السحابة: ${syncRes.error}`
            : `Saved locally, but cloud sync failed: ${syncRes.error}`
        );
      }

      let linkId = workId;
      // Money still owed: the rest will be paid later and must land on the same work, so it always needs one
      const owesMore = status === 'Unpaid' || Number(added.remaining_balance) > 0;
      if (alsoCreateTask || (owesMore && !workId)) {
        const work = await ensureWorkForDSR({ ...added, client_id: matchedClient?.id });
        if (!work.id) {
          if (alsoCreateTask || matchedClient?.id) notifyError(isAr ? 'تم حفظ قيد DSR، لكن تعذر إنشاء المهمة.' : 'The DSR entry was saved, but the task could not be created.');
        } else if (!work.created && !workId && alsoCreateTask) {
          notifyError(isAr ? 'لدى هذا العميل مهمة لنفس الخدمة، لذلك لم تُنشأ مهمة جديدة.' : 'This client already has a task for this service, so no new task was created.');
        }
        linkId = linkId || work.id || '';
      }
      if (linkId && !syncRes.error) {
        const lineId = syncRes.dsrId || added.id;
        if (status === 'Unpaid' || !workId) await updateDSREntryAsync(lineId, { service_id: linkId });
        await afterSaleLinked(linkId, lineId, { status, amount: amtNum });
      }

      // The other services of this payment, each its own line (and work) in the same group
      if (extrasToSave.length && !syncRes.error) {
        const notSaved = await saveExtraServiceLines(added, extrasToSave, { clientId: matchedClient?.id, createWorks: alsoCreateTask, fallbackDept: newForm.department_id });
        if (notSaved.length) notifyError(isAr ? `لم تُحفظ هذه الخدمات: ${notSaved.join('، ')}. أضفها مرة أخرى.` : `These services were not saved: ${notSaved.join(', ')}. Please add them again.`);
      }

      setIsAddModalOpen(false);
      await loadData();
    } finally {
      setIsSubmittingAdd(false);
    }
  };

  /* ── Pages ── */
  useEffect(() => {
    setPage(1);
  }, [searchTerm, employeeFilter, statusFilter, invoiceFilter, verificationFilter, serviceFilter, partnerFilter, methodFilter, overdueOnly, datePreset, customStartDate, customEndDate, dateFieldTarget]);
  // A payment for several services is one row
  const rows = useMemo(() => groupRows(filteredEntries), [filteredEntries]);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageRows = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  /* ── Sales by employee and by department ── */
  const thisYear = new Date().getFullYear();
  const years = useMemo(
    () => Array.from(new Set([thisYear, ...entries.map(e => Number(String(e.date || '').slice(0, 4))).filter(Boolean)])).sort((a, b) => b - a),
    [entries, thisYear],
  );
  const yearEntries = useMemo(() => entries.filter(e => String(e.date || '').startsWith(`${matrixYear}-`)), [entries, matrixYear]);

  const buildMatrix = useCallback((keyOf: (e: DSREntry) => string) => {
    const rows = MONTHS_KEYS.map(month => ({ month, cells: {} as Record<string, number>, total: 0 }));
    const totals: Record<string, number> = {};
    let grandTotal = 0;
    yearEntries.forEach(e => {
      const row = rows[Number(e.date.slice(5, 7)) - 1];
      if (!row) return;
      const key = keyOf(e);
      const value = Number(e.amount) || 0;
      row.cells[key] = (row.cells[key] || 0) + value;
      row.total += value;
      totals[key] = (totals[key] || 0) + value;
      grandTotal += value;
    });
    return { rows, totals, grandTotal };
  }, [yearEntries]);

  const employeeMatrix = useMemo(() => buildMatrix(e => matchStaff(e, staff)?.id || 'others'), [buildMatrix, staff]);
  const employeeColumns = [
    ...staff.map(s => ({ key: s.id, label: s.name })),
    ...(employeeMatrix.totals.others ? [{ key: 'others', label: isAr ? 'آخرون' : 'Others' }] : []),
  ];
  const otherNames = Array.from(new Set(yearEntries.filter(e => !matchStaff(e, staff)).map(e => e.employee_name || 'Unknown')));

  const departmentName = (id: string) => {
    const d = id === 'other' ? undefined : getDepartmentById(id);
    if (!d) return isAr ? 'أخرى' : 'Other';
    return isAr ? d.name_ar || d.name : d.name;
  };
  const departmentMatrix = useMemo(() => buildMatrix(departmentOfSale), [buildMatrix]);
  const departmentColumns = [...SERVICE_DEPARTMENT_IDS, ...(departmentMatrix.totals.other ? ['other'] : [])]
    .map(id => ({ key: id, label: departmentName(id) }));

  const serviceTotals = departmentColumns.map(column => {
    const services = new Map<string, { count: number; value: number }>();
    yearEntries.filter(e => departmentOfSale(e) === column.key).forEach(e => {
      const name = e.service || 'General Service';
      const current = services.get(name) || { count: 0, value: 0 };
      services.set(name, { count: current.count + 1, value: current.value + (Number(e.amount) || 0) });
    });
    return { ...column, services: Array.from(services).sort((a, b) => b[1].value - a[1].value) };
  }).filter(d => d.services.length);

  // Heatmap helper for cell colors
  const getHeatmapColor = (val: number) => {
    if (!val || val === 0) return 'text-slate-300 bg-white';
    if (val >= 1000) return 'bg-emerald-600 text-white font-black shadow-2xs';
    if (val >= 700) return 'bg-emerald-200 text-emerald-950 font-extrabold';
    if (val >= 450) return 'bg-emerald-100 text-emerald-900 font-bold';
    if (val >= 300) return 'bg-emerald-50 text-emerald-800 font-semibold';
    return 'bg-rose-200 text-rose-950 font-bold'; // under 300 = warning (soft red in user image)
  };

  // Export to Multi-Tab Excel Workbook
  const exportToExcel = () => {
    const workbook = XLSX.utils.book_new();

    // 1. Raw DSR Register Sheet
    const dataToExport = groupRows(filteredEntries).map(e => ({
      'Date': e.date,
      'Employee': e.employee_name,
      'Service': e.service,
      'Company (customer)': e.company_name,
      'CR': crOfEntry(e, allClients),
      'B2B partner': e.b2b_partner_name || '',
      'Partner contact': e.partner_contact || '',
      'Amount (OMR)': Number(e.amount || 0).toFixed(3),
      'Gov (OMR)': Number(e.gov_fee || 0).toFixed(3),
      'Profit (OMR)': Number(e.profit || 0).toFixed(3),
      'Status': e.status,
      'Payment Date': e.payment_date || '',
      'Payment Method': e.payment_method || '',
      'Accountant Note': e.accountant_note || '',
      'Invoice Issued': e.invoice_issued ? 'TRUE' : 'FALSE',
      'Invoice Number': e.invoice_number || '',
      'Receipt Number': e.receipt_number || '',
    }));
    const worksheet = XLSX.utils.json_to_sheet(dataToExport);
    XLSX.utils.book_append_sheet(workbook, worksheet, 'DSR_Raw_Register');

    const matrixSheet = (columns: { key: string; label: string }[], matrix: typeof employeeMatrix) => {
      const line = (month: string, cells: Record<string, number>, total: number) => {
        const row: Record<string, string | number> = { 'Month': month };
        columns.forEach(c => { row[c.label] = cells[c.key] ? round3(cells[c.key]) : ''; });
        row['Total (OMR)'] = round3(total);
        return row;
      };
      return XLSX.utils.json_to_sheet([
        ...matrix.rows.map(r => line(r.month, r.cells, r.total)),
        line('TOTAL', matrix.totals, matrix.grandTotal),
      ]);
    };
    XLSX.utils.book_append_sheet(workbook, matrixSheet(employeeColumns, employeeMatrix), 'Sales_By_Employee');
    XLSX.utils.book_append_sheet(workbook, matrixSheet(departmentColumns, departmentMatrix), 'Sales_By_Department');
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(serviceTotals.flatMap(d =>
      d.services.map(([service, s]) => ({ 'Department': d.label, 'Service': service, 'Sales': s.count, 'Amount (OMR)': round3(s.value) }))
    )), 'Services');

    XLSX.writeFile(workbook, `Maisarah_DSR_Financial_Report_${matrixYear}_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1600px] mx-auto min-h-screen" dir={isAr ? 'rtl' : 'ltr'}>
      {notice && <MessageBar tone={notice.tone} onClose={() => setNotice(null)} closeLabel={isAr ? 'إغلاق' : 'Close'}>{notice.text}</MessageBar>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500">{isAr ? 'كل خدمة تم بيعها وما تم دفعه.' : 'Every service sold and what has been paid.'}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setIsImportModalOpen(true)} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            <Upload size={15} />
            {isAr ? 'استيراد إكسل' : 'Import Excel'}
          </button>
          <button type="button" onClick={exportToExcel} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            <Download size={15} />
            {isAr ? 'تصدير إكسل' : 'Export Excel'}
          </button>
          <button type="button" onClick={openAdd} className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#A11212] px-4 py-2 text-sm font-bold text-white hover:bg-red-900">
            <Plus size={15} />
            {isAr ? 'إضافة قيد جديد' : 'New DSR Record'}
          </button>
        </div>
      </div>

      {/* Financial KPIs Overview */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
        <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm">
          <p className="text-xs text-gray-500 font-medium">{isAr ? 'إجمالي الخدمات' : 'Total Deliverables'}</p>
          <p className="text-xl font-bold text-gray-900 mt-1">{kpis.count}</p>
          <span className="text-xs text-gray-400">{isAr ? 'عملية مسجلة' : 'Recorded entries'}</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm">
          <p className="text-xs text-gray-500 font-medium">{isAr ? 'إجمالي المبيعات' : 'Gross Amount'}</p>
          <p className="text-xl font-bold text-blue-600 mt-1">OMR {kpis.totalGross.toFixed(3)}</p>
          <span className="text-xs text-blue-400">{isAr ? 'شامل الرسوم' : 'Total value'}</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm">
          <p className="text-xs text-gray-500 font-medium">{isAr ? 'المحصل (المدفوع)' : 'Collected / Paid'}</p>
          <p className="text-xl font-bold text-emerald-600 mt-1">OMR {kpis.totalPaidAmt.toFixed(3)}</p>
          <span className="text-xs text-emerald-500">{isAr ? 'تم التحصيل' : 'Received'}</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm">
          <p className="text-xs text-gray-500 font-medium">{isAr ? 'الرسوم الحكومية' : 'Gov Fees'}</p>
          <p className="text-xl font-bold text-amber-600 mt-1">OMR {kpis.totalGov.toFixed(3)}</p>
          <span className="text-xs text-amber-500">{isAr ? 'تكاليف الجهات' : 'Official fees'}</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm">
          <p className="text-xs text-gray-500 font-medium">{isAr ? 'صافي الأرباح' : 'Net Profit'}</p>
          <p className="text-xl font-bold text-purple-600 mt-1">OMR {kpis.totalProfit.toFixed(3)}</p>
          <span className="text-xs text-purple-500">
            {kpis.unpaidProfit > 0
              ? (isAr ? `المحصل. المتوقع مع غير المدفوع: ${(kpis.totalProfit + kpis.unpaidProfit).toFixed(3)}` : `Collected. Expected with unpaid: ${(kpis.totalProfit + kpis.unpaidProfit).toFixed(3)}`)
              : (isAr ? 'هامش ميسرة المحصل' : 'Collected margin')}
          </span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm">
          <p className="text-xs text-gray-500 font-medium">{isAr ? 'حالة التدقيق والاعتماد' : 'Audit & Verification'}</p>
          <p className="text-xl font-bold text-red-700 mt-1">
            {kpis.verifiedCount} <span className="text-xs font-normal text-gray-400">/ {kpis.count}</span>
          </p>
          <span className="text-xs text-amber-600 font-medium">
            {kpis.unverifiedCount > 0 ? `${kpis.unverifiedCount} ${isAr ? 'بانتظار الاعتماد' : 'awaiting audit'}` : isAr ? '✓ تم اعتماد الكل' : '✓ All Audited'}
          </span>
        </div>
      </div>

      {kpis.unverifiedCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5">
          <p className="flex items-center gap-2 text-sm text-amber-900">
            <ShieldCheck size={16} />
            {isAr ? `قيود بانتظار اعتماد المحاسب: ${kpis.unverifiedCount}` : `Records waiting for the accountant to verify: ${kpis.unverifiedCount}`}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setVerificationFilter(verificationFilter === 'unverified' ? 'all' : 'unverified')}
              className="cursor-pointer rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
            >
              {verificationFilter === 'unverified' ? (isAr ? 'عرض الكل' : 'Show all') : (isAr ? 'عرض المعلقة' : 'Show waiting')}
            </button>
            <button
              type="button"
              onClick={() => handleBulkVerifyPending(filteredEntries.filter(e => !e.verified_by_accountant))}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-red-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-900"
            >
              <CheckSquare size={14} />
              {isAr ? `اعتماد الكل (${kpis.unverifiedCount})` : `Verify all ${kpis.unverifiedCount}`}
            </button>
          </div>
        </div>
      )}

      {/* ── View Switcher: Table vs Sales by Employee Heatmap vs Sales by Service Matrix ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-2.5 rounded-2xl border border-gray-100 shadow-sm">
        <div className="flex items-center gap-1.5 bg-gray-100/80 p-1 rounded-xl">
          <button
            onClick={() => setActiveDSRView('table')}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeDSRView === 'table'
                ? 'bg-white text-red-900 shadow-xs'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <FileSpreadsheet size={14} />
            <span>{isAr ? 'سجل العمليات (DSR تفصيلي)' : 'Detailed DSR Register'}</span>
          </button>

          <button
            onClick={() => setActiveDSRView('employee_matrix')}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeDSRView === 'employee_matrix'
                ? 'bg-white text-red-900 shadow-xs'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <Users size={14} />
            <span>{isAr ? 'المبيعات حسب الموظف' : 'Sales by Employee'}</span>
          </button>

          <button
            onClick={() => setActiveDSRView('service_matrix')}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeDSRView === 'service_matrix'
                ? 'bg-white text-red-900 shadow-xs'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <Layers size={14} />
            <span>{isAr ? 'المبيعات حسب القسم' : 'Sales by Department'}</span>
          </button>
        </div>

        {activeDSRView !== 'table' && (
          <label className="flex items-center gap-1.5 rounded-xl border border-gray-200 px-3 py-1.5 text-xs font-bold text-gray-700">
            {isAr ? 'السنة:' : 'Year:'}
            <select value={matrixYear} onChange={e => setMatrixYear(Number(e.target.value))} className="cursor-pointer bg-transparent font-black outline-none">
              {years.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
        )}
      </div>

      {/* ── VIEW 1: DETAILED DSR REGISTRAR TABLE ── */}
      {activeDSRView === 'table' && (
        <>
          {/* Quick filters: one tap for the lists an accountant checks every day */}
          {(() => {
            const none = { status: 'all', verification: 'all', invoice: 'all', overdue: false };
            const quick: { id: string; label: string; set: typeof none; count: number }[] = [
              { id: 'all', label: isAr ? 'الكل' : 'All', set: none, count: entries.length },
              { id: 'unpaid', label: isAr ? 'غير مدفوع' : 'Unpaid', set: { ...none, status: 'Unpaid' }, count: entries.filter(e => e.status === 'Unpaid').length },
              { id: 'partial', label: isAr ? 'مدفوع جزئياً' : 'Partly paid', set: { ...none, status: 'Partial' }, count: entries.filter(e => e.status === 'Partial').length },
              { id: 'overdue', label: isAr ? `متأخر أكثر من ${OLD_DAYS} يوماً` : `Overdue over ${OLD_DAYS} days`, set: { ...none, overdue: true }, count: entries.filter(e => e.status !== 'Paid' && daysSince(e.date) > OLD_DAYS).length },
              { id: 'unverified', label: isAr ? 'بانتظار الاعتماد' : 'Not verified', set: { ...none, verification: 'unverified' }, count: entries.filter(e => !e.verified_by_accountant).length },
              { id: 'noinvoice', label: isAr ? 'مدفوع بلا فاتورة Tally' : 'Paid, no Tally invoice', set: { ...none, status: 'Paid', invoice: 'false' }, count: entries.filter(e => e.status === 'Paid' && !e.invoice_issued).length },
            ];
            const current = { status: statusFilter, verification: verificationFilter, invoice: invoiceFilter, overdue: overdueOnly };
            const isOn = (q: (typeof quick)[number]) => JSON.stringify(q.set) === JSON.stringify(current);
            const anyFilter = searchTerm || employeeFilter !== 'all' || statusFilter !== 'all' || invoiceFilter !== 'all' || verificationFilter !== 'all' || serviceFilter !== 'all' || partnerFilter !== 'all' || methodFilter !== 'all' || overdueOnly || datePreset !== 'all';
            const clearAll = () => {
              setSearchTerm(''); setEmployeeFilter('all'); setStatusFilter('all'); setInvoiceFilter('all'); setVerificationFilter('all');
              setServiceFilter('all'); setPartnerFilter('all'); setMethodFilter('all'); setOverdueOnly(false); setDatePreset('all'); setCustomStartDate(''); setCustomEndDate(''); setDateFieldTarget('date');
            };
            return (
              <div className="flex flex-wrap items-center gap-2">
                {quick.map(q => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => { setStatusFilter(q.set.status); setVerificationFilter(q.set.verification); setInvoiceFilter(q.set.invoice); setOverdueOnly(q.set.overdue); }}
                    className={`inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition sm:min-h-8 ${isOn(q) ? 'border-[#A11212] bg-[#A11212] text-white' : 'border-gray-200 bg-white text-gray-700 hover:border-[#A11212] hover:text-[#A11212]'}`}
                  >
                    {q.label}
                    <span className={`rounded-full px-1.5 text-xs ${isOn(q) ? 'bg-white/20' : 'bg-gray-100 text-gray-500'}`}>{q.count}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setDatePreset(datePreset === 'this_month' ? 'all' : 'this_month')}
                  className={`inline-flex min-h-10 cursor-pointer items-center rounded-full border px-3.5 text-xs font-bold transition sm:min-h-8 ${datePreset === 'this_month' ? 'border-[#A11212] bg-[#A11212] text-white' : 'border-gray-200 bg-white text-gray-700 hover:border-[#A11212] hover:text-[#A11212]'}`}
                >
                  {isAr ? 'هذا الشهر' : 'This month'}
                </button>
                <span className="ms-auto flex items-center gap-3 text-xs text-gray-500">
                  {isAr ? `يعرض ${filteredEntries.length} من ${entries.length}` : `Showing ${filteredEntries.length} of ${entries.length}`}
                  {anyFilter && <button type="button" onClick={clearAll} className="min-h-10 cursor-pointer font-bold text-[#A11212] sm:min-h-0">{isAr ? 'مسح الفلاتر' : 'Clear filters'}</button>}
                </span>
              </div>
            );
          })()}

          {/* Filters Bar */}
          <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm flex flex-wrap items-center gap-3">
        {/* Search */}
        <div className="flex-1 min-w-[240px] relative">
          <Search size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder={isAr ? 'بحث بالشركة، السجل التجاري، الخدمة، الموظف، الملاحظة...' : 'Search by company, CR, service, employee, note...'}
            className="w-full ps-9 pe-4 py-2 bg-gray-50 hover:bg-gray-100/70 focus:bg-white border border-gray-200 rounded-xl text-sm outline-none focus:border-red-700 transition-all"
          />
        </div>

        {/* Date Filter Preset */}
        <div className="flex items-center gap-1.5 bg-gray-50 hover:bg-gray-100/70 border border-gray-200 rounded-xl px-3 py-2 text-sm transition-all">
          <Calendar size={15} className="text-red-800 shrink-0" />
          <select
            value={datePreset}
            onChange={e => setDatePreset(e.target.value as any)}
            className="bg-transparent text-sm font-semibold text-gray-700 outline-none cursor-pointer"
          >
            <option value="all">{isAr ? 'كافة التواريخ' : 'All Dates'}</option>
            <option value="today">{isAr ? 'اليوم (Today)' : 'Today'}</option>
            <option value="yesterday">{isAr ? 'أمس (Yesterday)' : 'Yesterday'}</option>
            <option value="this_week">{isAr ? 'هذا الأسبوع (This Week)' : 'This Week'}</option>
            <option value="this_month">{isAr ? 'هذا الشهر (This Month)' : 'This Month'}</option>
            <option value="last_month">{isAr ? 'الشهر السابق (Last Month)' : 'Last Month'}</option>
            <option value="this_quarter">{isAr ? 'الربع الحالي (VAT Q)' : 'This Quarter (VAT)'}</option>
            <option value="this_year">{isAr ? 'العام الحالي (This Year)' : 'This Year'}</option>
            <option value="custom">{isAr ? 'نطاق مخصص... (Custom)' : 'Custom Range...'}</option>
          </select>
        </div>

        {/* Custom Date Pickers */}
        {datePreset === 'custom' && (
          <div className="flex items-center gap-1.5 bg-rose-50/60 border border-rose-200 rounded-xl px-2.5 py-1 text-xs animate-fade-in">
            <span className="text-[11px] font-bold text-gray-500">{isAr ? 'من:' : 'From:'}</span>
            <input
              type="date"
              value={customStartDate}
              onChange={e => setCustomStartDate(e.target.value)}
              className="bg-white border border-gray-200 rounded-lg px-2 py-1 text-xs font-bold outline-none focus:border-red-700"
            />
            <span className="text-gray-400 text-xs font-bold">→</span>
            <span className="text-[11px] font-bold text-gray-500">{isAr ? 'إلى:' : 'To:'}</span>
            <input
              type="date"
              value={customEndDate}
              onChange={e => setCustomEndDate(e.target.value)}
              className="bg-white border border-gray-200 rounded-lg px-2 py-1 text-xs font-bold outline-none focus:border-red-700"
            />
          </div>
        )}

        {/* Date Field Target Toggle (Service Date vs Payment Date) */}
        {datePreset !== 'all' && (
          <div className="flex items-center bg-gray-100 rounded-xl p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setDateFieldTarget('date')}
              className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                dateFieldTarget === 'date' ? 'bg-white text-red-900 shadow-xs' : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              {isAr ? 'تاريخ الخدمة' : 'Service Date'}
            </button>
            <button
              type="button"
              onClick={() => setDateFieldTarget('payment_date')}
              className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                dateFieldTarget === 'payment_date' ? 'bg-white text-red-900 shadow-xs' : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              {isAr ? 'تاريخ التحصيل' : 'Payment Date'}
            </button>
          </div>
        )}

        {/* Employee Filter */}
        <select
          value={employeeFilter}
          onChange={e => setEmployeeFilter(e.target.value)}
          className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 outline-none focus:border-red-700 cursor-pointer"
        >
          <option value="all">{isAr ? 'جميع الموظفين' : 'All Employees'}</option>
          {uniqueEmployees.map(emp => (
            <option key={emp} value={emp}>{emp}</option>
          ))}
        </select>

        {/* Service Filter */}
        <select
          value={serviceFilter}
          onChange={e => setServiceFilter(e.target.value)}
          className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 outline-none focus:border-red-700 cursor-pointer"
        >
          <option value="all">{isAr ? 'جميع الخدمات' : 'All Services'}</option>
          {uniqueServices.map(svc => (
            <option key={svc.key} value={svc.key}>{svc.label}</option>
          ))}
        </select>

        {/* B2B Partner Filter */}
        <select
          value={partnerFilter}
          onChange={e => setPartnerFilter(e.target.value)}
          className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 outline-none focus:border-red-700 cursor-pointer"
        >
          <option value="all">{isAr ? 'جميع الشركاء' : 'All partners'}</option>
          <option value="direct">{isAr ? 'عملاء مباشرون' : 'Direct clients'}</option>
          {Array.from(new Set(entries.map(x => x.b2b_partner_name).filter(Boolean))).map(name => (
            <option key={name} value={name}>{name}</option>
          ))}
        </select>

        {/* Payment Status Filter */}
        <select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
          className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 outline-none focus:border-red-700 cursor-pointer"
        >
          <option value="all">{isAr ? 'جميع حالات الدفع' : 'All Payment Status'}</option>
          <option value="Paid">{isAr ? 'مدفوع (Paid)' : 'Paid'}</option>
          <option value="Unpaid">{isAr ? 'غير مدفوع (Unpaid)' : 'Unpaid'}</option>
          <option value="Partial">{isAr ? 'جزئي (Partial)' : 'Partial'}</option>
        </select>

        {/* Payment Method Filter */}
        <select
          value={methodFilter}
          onChange={e => setMethodFilter(e.target.value)}
          aria-label={isAr ? 'طريقة الدفع' : 'Payment method'}
          className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 outline-none focus:border-red-700 cursor-pointer"
        >
          <option value="all">{isAr ? 'جميع طرق الدفع' : 'All Payment Methods'}</option>
          {methodTotals.map(m => <option key={m.method} value={m.method}>{methodName(m.method)}</option>)}
        </select>

        {/* Verification Audit Filter */}
        <select
          value={verificationFilter}
          onChange={e => setVerificationFilter(e.target.value)}
          className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 outline-none focus:border-red-700 cursor-pointer"
        >
          <option value="all">{isAr ? 'حالة الاعتماد: الكل' : 'Verification: All'}</option>
          <option value="verified">{isAr ? '✓ معتمد ومقفل' : '✓ Verified & Locked'}</option>
          <option value="unverified">{isAr ? '⏳ بانتظار الاعتماد' : '⏳ Pending Audit'}</option>
        </select>

        {/* Invoice Issued Filter */}
        <select
          value={invoiceFilter}
          onChange={e => setInvoiceFilter(e.target.value)}
          className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 outline-none focus:border-red-700 cursor-pointer"
        >
          <option value="all">{isAr ? 'حالة الفاتورة: الكل' : 'Invoice: All'}</option>
          <option value="true">{isAr ? 'تم إصدار الفاتورة (TRUE)' : 'Invoice Issued (TRUE)'}</option>
          <option value="false">{isAr ? 'لم تصدر الفاتورة (FALSE)' : 'No Invoice (FALSE)'}</option>
        </select>

        <button
          onClick={() => {
            setSearchTerm('');
            setEmployeeFilter('all');
            setStatusFilter('all');
            setInvoiceFilter('all');
            setVerificationFilter('all');
            setServiceFilter('all');
            setPartnerFilter('all');
            setMethodFilter('all');
            setOverdueOnly(false);
            setDatePreset('all');
            setCustomStartDate('');
            setCustomEndDate('');
            setDateFieldTarget('date');
          }}
          className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-xl transition cursor-pointer"
          title={isAr ? 'إعادة ضبط الفلاتر' : 'Reset Filters'}
        >
          <RefreshCw size={16} />
        </button>
      </div>


          {/* Which payment method brings the most */}
          {(() => {
            const count = methodTotals.reduce((sum, m) => sum + m.count, 0);
            if (!count) return null;
            const amount = methodTotals.reduce((sum, m) => sum + m.amount, 0);
            return (
              <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-xs font-bold text-gray-700">{isAr ? 'المقبوضات حسب طريقة الدفع' : 'Money received by payment method'}</p>
                  <p className="text-xs text-gray-500">{isAr ? `${count} عملية · ${amount.toFixed(3)} ر.ع` : `${count} payments · OMR ${amount.toFixed(3)}`}</p>
                </div>
                <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                  {methodTotals.map((m, i) => {
                    const share = Math.round((m.count / count) * 100);
                    const on = methodFilter === m.method;
                    return (
                      <button key={m.method} type="button" aria-pressed={on} onClick={() => setMethodFilter(on ? 'all' : m.method)}
                        className={`cursor-pointer rounded-xl border p-3 text-start transition ${on ? 'border-[#A11212] bg-red-50' : 'border-gray-200 hover:border-[#A11212]'}`}>
                        <span className="flex items-center justify-between gap-2 text-xs font-bold text-gray-700">
                          {methodName(m.method)}
                          {i === 0 && <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-800">{isAr ? 'الأكثر' : 'Most used'}</span>}
                        </span>
                        <span className="mt-1 block text-lg font-black text-gray-900">{m.count} <span className="text-xs font-semibold text-gray-500">({share}%)</span></span>
                        <span className="block text-xs font-semibold text-gray-600">OMR {m.amount.toFixed(3)}</span>
                        <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-gray-100"><span className="block h-full bg-[#A11212]" style={{ width: `${share}%` }} /></span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}
      {/* DSR Data Table (Matching User Excel Screenshot) */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <ul className="divide-y divide-gray-100 md:hidden">
          {pageRows.map(e => {
            const isVerifying = verifyingId === e.id;
            return (
              <li key={e.id} className={`space-y-2.5 px-4 py-3.5 ${e.status === 'Unpaid' ? 'bg-red-50/20' : e.status === 'Partial' ? 'bg-amber-50/20' : ''}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-gray-900">{e.company_name}</p>
                    {e.b2b_partner_name && <p className="text-xs font-semibold text-purple-700">via {e.b2b_partner_name}</p>}
                    <p className="text-xs text-gray-600">{e.parts ? e.parts.map(p => `${p.service} (${p.amount.toFixed(3)})`).join(' + ') : e.service}</p>
                    <p className="text-xs text-gray-400">{formatDateDMY(e.date)} · {e.employee_name || 'Staff Member'}</p>
                  </div>
                  <span className={`shrink-0 rounded px-2 py-0.5 text-xs font-bold ${e.status === 'Paid' ? 'bg-emerald-500 text-white' : e.status === 'Unpaid' ? 'bg-red-600 text-white' : 'bg-amber-400 text-gray-900'}`}>
                    {e.status === 'Paid' ? (isAr ? 'مدفوع' : 'Paid') : e.status === 'Unpaid' ? (isAr ? 'غير مدفوع' : 'Unpaid') : (isAr ? 'جزئي' : 'Partial')}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-gray-50 px-3 py-2 text-xs">
                  <span><span className="block text-gray-400">{isAr ? 'المبلغ' : 'Amount'}</span><b className="text-gray-900">{e.amount.toFixed(3)}</b>{e.status === 'Partial' && dsrOwedAmount(e) > 0 && <span className="block text-[10px] font-bold text-amber-700">{isAr ? `من ${dsrLineValue(e).toFixed(3)}` : `of ${dsrLineValue(e).toFixed(3)}`}</span>}</span>
                  <span><span className="block text-gray-400">{isAr ? 'الحكومي' : 'Gov'}</span><b className="text-gray-700">{e.gov_fee.toFixed(3)}</b></span>
                  <span><span className="block text-gray-400">{isAr ? 'الربح' : 'Profit'}</span><b className="text-emerald-600">{e.profit.toFixed(3)}</b></span>
                </div>
                {(e.payment_method || (e.status !== 'Unpaid' && e.payment_date)) && (
                  <p className="text-xs text-gray-500">{[e.status !== 'Unpaid' && e.payment_date ? formatDateDMY(e.payment_date) : '', e.payment_method].filter(Boolean).join(' · ')}</p>
                )}
                {e.accountant_note && <p className="text-xs italic text-gray-500">{e.accountant_note}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  {e.verified_by_accountant ? (
                    <button type="button" onClick={() => handleQuickUnverify(e)} className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-100 px-3 text-xs font-bold text-emerald-800">
                      <ShieldCheck size={13} />{isAr ? 'معتمد ومقفل' : 'Verified'}
                    </button>
                  ) : (
                    <button type="button" onClick={() => handleQuickVerify(e)} disabled={isVerifying} className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-bold text-amber-900 disabled:opacity-50">
                      {isVerifying ? <RefreshCw size={12} className="animate-spin" /> : <Clock size={12} />}{isAr ? 'اعتماد وقفل' : 'Verify & Lock'}
                    </button>
                  )}
                  <button type="button" onClick={() => handleToggleTallyInvoice(e)} className={`inline-flex min-h-10 cursor-pointer items-center rounded-lg border px-3 text-xs font-bold ${e.invoice_issued ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-gray-200 bg-gray-100 text-gray-600'}`}>
                    {tallyLabel(e)}
                  </button>
                  <span className="ms-auto flex items-center gap-1">
                    {dsrCollectedAmount(e) > 0 && (
                      <button type="button" onClick={() => handleViewReceipt(e)} aria-label={isAr ? 'عرض سند القبض' : 'View Receipt'} className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-gray-200 text-emerald-600"><Receipt size={16} /></button>
                    )}
                    <button type="button" onClick={() => openEdit(e)} aria-label={isAr ? 'تعديل' : 'Edit'} className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-gray-200 text-gray-600"><Edit2 size={15} /></button>
                    <button type="button" onClick={() => handleDeleteEntry(e)} disabled={deletingId === e.id} aria-label={isAr ? 'حذف السجل' : 'Delete'} className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-gray-200 text-red-600 disabled:opacity-50">
                      {deletingId === e.id ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                    </button>
                  </span>
                </div>
              </li>
            );
          })}
          {filteredEntries.length === 0 && <li className="px-4 py-10 text-center text-sm text-gray-500">{isAr ? 'لا توجد سجلات.' : 'No records found.'}</li>}
        </ul>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-start text-xs border-collapse min-w-[1300px]">
            <thead>
              <tr className="bg-gray-100/80 border-b border-gray-200 text-gray-700 uppercase font-bold text-[11px] tracking-wider">
                <th className="px-3 py-3.5 text-start border-e border-gray-200">{isAr ? 'التاريخ' : 'Date'}</th>
                <th className="px-3 py-3.5 text-start border-e border-gray-200">{isAr ? 'الموظف' : 'Employee'}</th>
                <th className="px-3 py-3.5 text-start border-e border-gray-200">{isAr ? 'الخدمة' : 'Service'}</th>
                <th className="px-3 py-3.5 text-start border-e border-gray-200">{isAr ? 'الشركة (العميل)' : 'Company (customer)'}</th>
                <th className="px-3 py-3.5 text-start border-e border-gray-200">{isAr ? 'السجل التجاري' : 'CR'}</th>
                <th className="px-3 py-3.5 text-end border-e border-gray-200">{isAr ? 'المبلغ' : 'Amount'}</th>
                <th className="px-3 py-3.5 text-end border-e border-gray-200">{isAr ? 'الحكومي' : 'Gov'}</th>
                <th className="px-3 py-3.5 text-end border-e border-gray-200">{isAr ? 'الربح' : 'Profit'}</th>
                <th className="px-3 py-3.5 text-center border-e border-gray-200">{isAr ? 'الحالة' : 'Status'}</th>
                <th className="px-3 py-3.5 text-center border-e border-gray-200">{isAr ? 'الاعتماد المحاسبي' : 'Audit Status'}</th>
                <th className="px-3 py-3.5 text-start border-e border-gray-200">{isAr ? 'تاريخ الدفع' : 'Payment Date'}</th>
                <th className="px-3 py-3.5 text-start border-e border-gray-200">{isAr ? 'طريقة الدفع' : 'Payment Method'}</th>
                <th className="px-3 py-3.5 text-start border-e border-gray-200">{isAr ? 'ملاحظة المحاسب' : 'Accountant Note'}</th>
                <th className="px-3 py-3.5 text-center border-e border-gray-200">{isAr ? 'فاتورة Tally' : 'Tally Invoice'}</th>
                <th className="px-3 py-3.5 text-center">{isAr ? 'الإجراءات' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {pageRows.map(e => {
                const isVerifying = verifyingId === e.id;

                return (
                  <tr
                    key={e.id}
                    className={`hover:bg-amber-50/40 transition-colors ${
                      !e.verified_by_accountant ? 'bg-amber-50/15' : ''
                    } ${e.status === 'Unpaid' ? 'bg-red-50/20' : e.status === 'Partial' ? 'bg-amber-50/20' : ''}`}
                  >
                    {/* Date */}
                    <td className="px-3 py-2.5 font-medium text-gray-600 border-e border-gray-200 whitespace-nowrap">
                      <div className="font-mono">{formatDateDMY(e.date)}</div>
                      {e.created_at && getLocalDateFromTimestamp(e.created_at) > e.date && (
                        <span
                          className="inline-block mt-0.5 text-xs font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200"
                          title={isAr ? `تم الإدخال بتاريخ ${formatDateDMY(getLocalDateFromTimestamp(e.created_at))}` : `Submitted on ${formatDateDMY(getLocalDateFromTimestamp(e.created_at))}`}
                        >
                          {isAr ? `أُدخل ${formatDateDMY(getLocalDateFromTimestamp(e.created_at))}` : `Logged ${formatDateDMY(getLocalDateFromTimestamp(e.created_at))}`}
                        </span>
                      )}
                    </td>

                    {/* Employee */}
                    <td className="px-3 py-2.5 font-semibold text-gray-900 border-e border-gray-200 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="w-6 h-6 rounded-full bg-red-100 text-red-800 text-xs font-bold flex items-center justify-center">
                          {(e.employee_name || 'S').charAt(0).toUpperCase()}
                        </span>
                        <span>{e.employee_name || 'Staff Member'}</span>
                        {e.department_id && (
                          <span className="text-xs font-bold uppercase px-1.5 py-0.5 rounded bg-gray-100 text-gray-500 border border-gray-200">
                            {e.department_id.replace('_', ' ')}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Service */}
                    <td className="px-3 py-2.5 font-medium text-gray-800 border-e border-gray-200">
                      {e.parts ? (
                        <div className="space-y-1">
                          <span className="inline-block rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold text-gray-600">{isAr ? `${e.parts.length} خدمات · دفعة واحدة` : `${e.parts.length} services · one payment`}</span>
                          {e.parts.map(p => (
                            <div key={p.id} className="flex items-center gap-1.5">
                              <span className="min-w-0 flex-1">{p.service}</span>
                              <span className="whitespace-nowrap font-mono text-[11px] text-gray-500">{p.amount.toFixed(3)}</span>
                              <button type="button" onClick={() => openEdit(p)} aria-label={isAr ? `تعديل ${p.service}` : `Edit ${p.service}`} className="cursor-pointer rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"><Edit2 size={11} /></button>
                            </div>
                          ))}
                        </div>
                      ) : e.service}
                    </td>

                    {/* Company Name */}
                    <td className="px-3 py-2.5 font-bold text-gray-900 border-e border-gray-200">
                      {e.company_name}
                      {e.b2b_partner_name && (
                        <span className="block text-xs font-semibold text-purple-700">
                          via {e.b2b_partner_name}{e.partner_contact ? ` · ${e.partner_contact}` : ''}
                        </span>
                      )}
                    </td>

                    {/* CR */}
                    <td className="px-3 py-2.5 font-mono text-gray-600 border-e border-gray-200">
                      {crOfEntry(e, allClients) || <span className="text-gray-300">—</span>}
                    </td>

                    {/* Amount */}
                    <td className="px-3 py-2.5 text-end font-bold text-gray-900 border-e border-gray-200 whitespace-nowrap">
                      OMR {e.amount.toFixed(3)}
                      {e.status === 'Partial' && dsrOwedAmount(e) > 0 && (
                        <div className="mt-0.5 rounded bg-amber-50 px-1 text-[10px] font-bold text-amber-700">
                          {isAr ? `الإجمالي ${dsrLineValue(e).toFixed(3)} · متبقي ${dsrOwedAmount(e).toFixed(3)}` : `Total ${dsrLineValue(e).toFixed(3)} · Bal ${dsrOwedAmount(e).toFixed(3)}`}
                        </div>
                      )}
                    </td>

                    {/* Gov Fee */}
                    <td className="px-3 py-2.5 text-end text-gray-600 border-e border-gray-200 whitespace-nowrap">
                      OMR {e.gov_fee.toFixed(3)}
                    </td>

                    {/* Profit */}
                    <td className="px-3 py-2.5 text-end font-bold text-emerald-600 border-e border-gray-200 whitespace-nowrap">
                      OMR {e.profit.toFixed(3)}
                    </td>

                    {/* Status */}
                    <td className="px-3 py-2.5 text-center border-e border-gray-200">
                      <span
                        className={`inline-block px-2 py-0.5 rounded font-bold text-xs ${e.status === 'Paid'
                          ? 'bg-emerald-500 text-white'
                          : e.status === 'Unpaid'
                            ? 'bg-red-600 text-white'
                            : 'bg-amber-400 text-gray-900'
                          }`}
                      >
                        {e.status === 'Paid' ? (isAr ? 'مدفوع' : 'Paid') : e.status === 'Unpaid' ? (isAr ? 'غير مدفوع' : 'Unpaid') : (isAr ? 'جزئي' : 'Partial')}
                      </span>
                    </td>

                    {/* Accountant Verification Status */}
                    <td className="px-3 py-2.5 text-center border-e border-gray-200 whitespace-nowrap">
                      {e.verified_by_accountant ? (
                        <div className="flex flex-col items-center gap-1">
                          <button
                            onClick={() => handleQuickUnverify(e)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 hover:bg-emerald-200 border border-emerald-300 font-bold text-xs transition"
                            title={isAr ? 'معتمد ومقفل (انقر لإلغاء القفل)' : 'Verified & Locked (Click to unlock)'}
                          >
                            <ShieldCheck size={12} className="text-emerald-600" />
                            {isAr ? 'معتمد ومقفل' : 'Verified'}
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center gap-1">
                          <button
                            onClick={() => handleQuickVerify(e)}
                            disabled={isVerifying}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold text-xs transition shadow-xs hover:shadow"
                            title={isAr ? 'اعتماد ومطابقة القيد الآن' : 'Verify and lock this DSR record now'}
                          >
                            {isVerifying ? (
                              <RefreshCw size={11} className="animate-spin" />
                            ) : (
                              <Clock size={11} className="text-amber-700" />
                            )}
                            {isAr ? 'اعتماد وقفل' : 'Verify & Lock'}
                          </button>
                        </div>
                      )}
                    </td>

                    {/* Payment Date */}
                    <td className="px-3 py-2.5 text-gray-600 border-e border-gray-200 whitespace-nowrap">
                      <span className="font-mono">{e.status !== 'Unpaid' && e.payment_date ? formatDateDMY(e.payment_date) : <span className="text-gray-300">—</span>}</span>
                    </td>

                    {/* Payment Method */}
                    <td className="px-3 py-2.5 text-gray-700 border-e border-gray-200 whitespace-nowrap font-medium">
                      {e.payment_method || <span className="text-gray-300">—</span>}
                    </td>

                    {/* Accountant Note */}
                    <td className="px-3 py-2.5 text-gray-600 border-e border-gray-200 max-w-[220px]">
                      <span className="truncate block font-serif text-[11px] text-gray-500 italic" title={e.accountant_note || undefined}>
                        {e.accountant_note || <span className="text-gray-300 italic">—</span>}
                      </span>
                    </td>

                    {/* Tally Invoice Status (Created / Not Created) */}
                    <td className="px-3 py-2.5 text-center border-e border-gray-200 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleToggleTallyInvoice(e)}
                        title={isAr ? 'رقم فاتورة Tally وملف PDF' : 'Tally invoice number and PDF'}
                        className={`font-bold px-2.5 py-1 rounded-lg text-xs border transition cursor-pointer ${
                          e.invoice_issued
                            ? 'text-emerald-700 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                            : 'text-gray-600 bg-gray-100 border-gray-200 hover:bg-gray-200'
                        }`}
                      >
                        {tallyLabel(e, true)}
                      </button>
                    </td>

                    {/* Actions */}
                    <td className="px-3 py-2.5 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1">
                        {dsrCollectedAmount(e) > 0 && (
                          <button
                            onClick={() => handleViewReceipt(e)}
                            className="p-1 text-emerald-600 hover:bg-emerald-50 rounded cursor-pointer"
                            title={isAr ? 'عرض سند القبض' : 'View Receipt'}
                          >
                            <Receipt size={14} />
                          </button>
                        )}
                        <button
                          onClick={() => openEdit(e)}
                          className="p-1 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded cursor-pointer"
                          title={isAr ? 'تعديل' : 'Edit'}
                        >
                          <Edit2 size={13} />
                        </button>
                        <button
                          onClick={() => handleDeleteEntry(e)}
                          disabled={deletingId === e.id}
                          className="p-1 text-gray-300 hover:text-red-600 hover:bg-red-50 rounded transition disabled:opacity-50 cursor-pointer"
                          title={isAr ? 'حذف السجل' : 'Delete'}
                        >
                          {deletingId === e.id ? (
                            <Loader2 size={13} className="animate-spin text-red-600" />
                          ) : (
                            <Trash2 size={13} />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredEntries.length === 0 && (
                <tr><td colSpan={15} className="px-4 py-10 text-center text-gray-500">{isAr ? 'لا توجد سجلات.' : 'No records found.'}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {filteredEntries.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-4 py-3 text-sm text-gray-600">
            <span>
              {(currentPage - 1) * PAGE_SIZE + 1}–{(currentPage - 1) * PAGE_SIZE + pageRows.length} {isAr ? 'من' : 'of'} {rows.length}
            </span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} className="cursor-pointer rounded-lg border border-gray-200 px-3 py-1.5 font-medium hover:bg-gray-50 disabled:cursor-default disabled:opacity-40">
                {isAr ? 'السابق' : 'Previous'}
              </button>
              <span>{isAr ? 'صفحة' : 'Page'} {currentPage} / {pageCount}</span>
              <button type="button" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)} className="cursor-pointer rounded-lg border border-gray-200 px-3 py-1.5 font-medium hover:bg-gray-50 disabled:cursor-default disabled:opacity-40">
                {isAr ? 'التالي' : 'Next'}
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  )}

  {activeDSRView === 'employee_matrix' && (
    <div className="space-y-3 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
      <div>
        <h3 className="text-base font-bold text-gray-900">{isAr ? `المبيعات حسب الموظف ${matrixYear}` : `Sales by employee, ${matrixYear}`}</h3>
        <p className="text-xs text-gray-500">{isAr ? 'المبيعات المسجلة، وتشمل غير المدفوعة (ر.ع).' : 'Sales recorded, including unpaid ones (OMR).'}</p>
      </div>
      <MatrixTable isAr={isAr} columns={employeeColumns} {...employeeMatrix} cellClass={getHeatmapColor} />
      {otherNames.length > 0 && (
        <p className="text-xs text-gray-500">
          {isAr ? 'آخرون (المدير أو الموارد البشرية أو اسم لا يطابق أي موظف): ' : 'Others (manager, HR, or a name that matches no employee): '}{otherNames.join(', ')}
        </p>
      )}
    </div>
  )}

  {activeDSRView === 'service_matrix' && (
    <div className="space-y-4 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
      <div>
        <h3 className="text-base font-bold text-gray-900">{isAr ? `المبيعات حسب القسم ${matrixYear}` : `Sales by department, ${matrixYear}`}</h3>
        <p className="text-xs text-gray-500">{isAr ? 'المبيعات المسجلة، وتشمل غير المدفوعة (ر.ع).' : 'Sales recorded, including unpaid ones (OMR).'}</p>
      </div>
      <MatrixTable isAr={isAr} columns={departmentColumns} {...departmentMatrix} />
      {serviceTotals.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {serviceTotals.map(d => (
            <section key={d.key} className="rounded-xl border border-gray-200 p-3">
              <h4 className="flex justify-between gap-2 text-sm font-bold text-gray-900">
                <span>{d.label}</span>
                <span className="tabular-nums">{(departmentMatrix.totals[d.key] || 0).toFixed(3)}</span>
              </h4>
              <ul className="mt-2 space-y-1 text-xs text-gray-600">
                {d.services.map(([service, s]) => (
                  <li key={service} className="flex justify-between gap-2">
                    <span>{service} <span className="text-gray-400">× {s.count}</span></span>
                    <span className="tabular-nums">{s.value.toFixed(3)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )}

      {/* Add New DSR Record Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-xl w-full max-h-[92vh] shadow-2xl overflow-y-auto border border-gray-100" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="p-6 bg-gradient-to-r from-red-900 to-rose-900 text-white flex justify-between items-center">
              <div>
                <h3 className="text-lg font-bold">
                  {editing ? (isAr ? 'تعديل القيد' : 'Edit DSR Entry') : (isAr ? 'إضافة قيد جديد في سجل DSR' : 'Add New DSR Entry')}
                </h3>
                <p className="text-xs text-rose-200 font-light">
                  {editing ? (isAr ? 'صحح أي تفاصيل ثم احفظ' : 'Correct any detail, then save') : (isAr ? 'تسجيل خدمة ومطالبة مالية جديدة' : 'Record ad-hoc or direct client service')}
                </p>
              </div>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="p-2 text-rose-200 hover:text-white hover:bg-white/10 rounded-xl transition"
              >
                <X size={20} />
              </button>
            </div>

            <form noValidate onSubmit={handleAddSubmit} onKeyDown={handleFormEnterKeyDown} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'التاريخ' : 'Date'}</label>
                  <DateDMYInput
                    data-field="date"
                    max={todayStr}
                    value={newForm.date}
                    onChange={d => {
                      setAddFormErrors(prev => ({ ...prev, date: '' }));
                      setNewForm(prev => ({
                        ...prev,
                        date: d,
                        payment_date: prev.payment_date === prev.date ? d : prev.payment_date
                      }));
                    }}
                    className={`w-full p-2.5 bg-gray-50 border rounded-xl outline-none focus:border-red-700 ${addFormErrors.date ? 'border-red-500 ring-1 ring-red-400' : 'border-gray-200'}`}
                    required
                  />
                  {addFormErrors.date && <p className="text-[11px] font-bold text-red-600 mt-1">{addFormErrors.date}</p>}
                  {newForm.date && newForm.date < todayStr && (
                    <span className="text-xs font-semibold text-amber-700 mt-1 block">
                      {isAr ? 'تسجيل بتاريخ سابق (متأخر)' : 'Backdated service date'}
                    </span>
                  )}
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'الموظف' : 'Employee'}</label>
                  <select
                    data-field="employee_name"
                    value={newForm.employee_id}
                    onChange={e => {
                      const id = e.target.value;
                      const name = id === 'keep' ? editing?.initial.employee_name || '' : staff.find(s => s.id === id)?.name || '';
                      setAddFormErrors(prev => ({ ...prev, employee_name: '' }));
                      setNewForm(prev => ({ ...prev, employee_id: id, employee_name: name }));
                    }}
                    className={`w-full p-2.5 bg-gray-50 border rounded-xl outline-none focus:border-red-700 ${addFormErrors.employee_name ? 'border-red-500 ring-1 ring-red-400' : 'border-gray-200'}`}
                  >
                    <option value="">{isAr ? '-- اختر الموظف --' : '-- Select Employee --'}</option>
                    {editing?.initial.employee_id === 'keep' && (
                      <option value="keep">{editing.initial.employee_name} {isAr ? '(ليس في قائمة الموظفين)' : '(not in staff list)'}</option>
                    )}
                    {staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  {addFormErrors.employee_name && <p className="text-[11px] font-bold text-red-600 mt-1">{addFormErrors.employee_name}</p>}
                </div>

                <div className="col-span-2">
                  <label className="font-semibold text-gray-700 block mb-1">
                    {isAr ? 'الشركة / العميل' : 'Company (Customer)'} *
                  </label>
                  <ClientNameInput
                    value={newForm.company_name}
                    cr={newForm.cr_number}
                    clients={allClients}
                    isAr={isAr}
                    error={addFormErrors.company_name}
                    onChange={name => {
                      setAddFormErrors(prev => ({ ...prev, company_name: '' }));
                      setNewForm(prev => {
                        const m = findOnlyClientByName(name, allClients);
                        return { ...prev, company_name: name, cr_number: prev.cr_number || (m?.cr_number || '').replace(/\D/g, '').slice(0, 7) };
                      });
                    }}
                    onPick={c => {
                      setAddFormErrors(prev => ({ ...prev, company_name: '' }));
                      setNewForm(prev => ({ ...prev, company_name: c.company_name, cr_number: prev.cr_number || (c.cr_number || '').replace(/\D/g, '').slice(0, 7) }));
                    }}
                  />
                  {!referredBy && <CrOnlyHint name={newForm.company_name} cr={newForm.cr_number} partnerName={newForm.b2b_partner_name} clients={allClients} isAr={isAr} />}
                </div>

                {referredBy ? (
                  <p className="sm:col-span-2 self-center rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600">
                    {isAr ? `عميل محال من ${referredBy}` : `Referred by ${referredBy}. Listed under their Referrals.`}
                  </p>
                ) : (
                  <PartnerFields
                    isAr={isAr}
                    partnerId={newForm.b2b_partner_id}
                    partnerName={newForm.b2b_partner_name}
                    contact={newForm.partner_contact}
                    onChange={value => {
                      setAddFormErrors(prev => ({ ...prev, company_name: '' }));
                      setNewForm(prev => ({ ...prev, ...value }));
                    }}
                  />
                )}

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'الخدمة' : 'Service'}</label>
                  <ServiceSelect
                    isAr={isAr}
                    preferDept={newForm.department_id}
                    value={newForm.service}
                    invalid={Boolean(addFormErrors.service)}
                    onChange={(service, dept) => {
                      setAddFormErrors(prev => ({ ...prev, service: '' }));
                      if (!editing) setServicePeriod(keys => keepPeriod(newForm.service, service, keys));
                      setNewForm(prev => ({ ...prev, service, department_id: dept || prev.department_id || guessDepartmentFromService(service) }));
                    }}
                  />
                  {addFormErrors.service && <p className="text-[11px] font-bold text-red-600 mt-1">{addFormErrors.service}</p>}
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'القسم' : 'Department'} *</label>
                  <select
                    data-field="department_id"
                    value={newForm.department_id}
                    onChange={e => {
                      setAddFormErrors(prev => ({ ...prev, department_id: '' }));
                      setNewForm(prev => ({ ...prev, department_id: e.target.value }));
                    }}
                    className={`w-full p-2.5 bg-gray-50 border rounded-xl outline-none focus:border-red-700 ${addFormErrors.department_id ? 'border-red-500 ring-1 ring-red-400' : 'border-gray-200'}`}
                  >
                    <option value="">{isAr ? '-- اختر القسم --' : '-- Select Department --'}</option>
                    {getAllDepartments().map(d => (
                      <option key={d.id} value={d.id}>{isAr ? (d.name_ar || d.nameAr || d.name) : d.name}</option>
                    ))}
                  </select>
                  {addFormErrors.department_id && <p className="text-[11px] font-bold text-red-600 mt-1">{addFormErrors.department_id}</p>}
                </div>

                {!editing && needsPeriod(newForm.service) && (
                  <div className="col-span-2">
                    <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'الفترة *' : 'Period *'}</label>
                    <PeriodGrid isAr={isAr} service={newForm.service} value={servicePeriod} onChange={keys => { setAddFormErrors(prev => ({ ...prev, service: '' })); setServicePeriod(keys); }} />
                  </div>
                )}

                <WorkLinkSelect
                  isAr={isAr}
                  className="col-span-2"
                  clientId={(editing && newForm.company_name === editing.initial.company_name && editing.entry.client_id)
                    || (findExactClient(newForm.company_name, newForm.cr_number, allClients) || findOnlyClientByName(newForm.company_name, allClients))?.id}
                  service={newForm.service}
                  value={workId}
                  onChange={setWorkId}
                  suggest={!editing}
                />

                {editing ? (() => {
                  const others = editing.entry.payment_group ? entries.filter(x => x.payment_group === editing.entry.payment_group && x.id !== editing.entry.id) : [];
                  return others.length > 0 && (
                    <p className="col-span-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
                      {isAr
                        ? `هذه الخدمة جزء من دفعة واحدة مع: ${others.map(o => o.service).join('، ')}. تغيير التاريخ أو حالة الدفع أو طريقته أو المرجع أو العميل يُطبّق عليها كلها. الخدمة والمبلغ لهذه الخدمة فقط.`
                        : `This service is part of one payment with: ${others.map(o => o.service).join(', ')}. A change to the date, payment status, method, reference or client is made on all of them. Service and amount are for this one only.`}
                    </p>
                  );
                })() : (
                  <ExtraServices
                    isAr={isAr}
                    preferDept={newForm.department_id}
                    extras={extraServices}
                    onChange={next => { setAddFormErrors(prev => ({ ...prev, extra_services: '' })); setExtraServices(next); }}
                    firstAmount={Number(newForm.amount) || 0}
                    error={addFormErrors.extra_services}
                  />
                )}

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'السجل التجاري' : 'CR Number'}</label>
                  <input
                    type="text"
                    data-field="cr_number"
                    maxLength={7}
                    value={newForm.cr_number}
                    onChange={e => {
                      setAddFormErrors(prev => ({ ...prev, cr_number: '' }));
                      setNewForm({ ...newForm, cr_number: e.target.value.replace(/\D/g, '') });
                    }}
                    placeholder="e.g. 1454255"
                    className={`w-full p-2.5 bg-gray-50 border rounded-xl outline-none focus:border-red-700 font-mono ${addFormErrors.cr_number ? 'border-red-500 ring-1 ring-red-400' : 'border-gray-200'}`}
                  />
                  {addFormErrors.cr_number && <p className="text-[11px] font-bold text-red-600 mt-1">{addFormErrors.cr_number}</p>}
                  {(() => {
                    const h = crHint(newForm.company_name, newForm.cr_number, allClients, isAr);
                    return h ? <span className={`text-xs font-bold mt-0.5 block ${h.tone === 'green' ? 'text-emerald-600' : h.tone === 'amber' ? 'text-amber-600' : 'text-blue-600'}`}>{h.text}</span> : null;
                  })()}
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    {!editing && extraServices.length ? (isAr ? 'مبلغ الخدمة الأولى (OMR)' : 'Amount of the first service (OMR)') : newForm.status === 'Partial' ? (isAr ? 'المبلغ المستلم (OMR)' : 'Received (OMR)') : (isAr ? 'المبلغ (OMR)' : 'Amount (OMR)')}
                  </label>
                  <NumericInput
                    data-field="amount"
                    step="0.001"
                    min="0"
                    value={newForm.amount}
                    onValueChange={val => {
                      setAddFormErrors(prev => ({ ...prev, amount: '' }));
                      setNewForm({ ...newForm, amount: val });
                    }}
                    placeholder="0.000"
                    className={`w-full p-2.5 bg-gray-50 border rounded-xl outline-none focus:border-red-700 font-bold ${addFormErrors.amount ? 'border-red-500 ring-1 ring-red-400' : 'border-gray-200'}`}
                    required
                  />
                  {addFormErrors.amount && <p className="text-[11px] font-bold text-red-600 mt-1">{addFormErrors.amount}</p>}
                </div>

                {newForm.status === 'Partial' && (
                  <div>
                    <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'قيمة العقد (OMR)' : 'Contract value (OMR)'}</label>
                    <NumericInput
                      data-field="contract"
                      step="0.001"
                      min="0"
                      value={newForm.contract}
                      onValueChange={val => {
                        setAddFormErrors(prev => ({ ...prev, contract: '' }));
                        setNewForm(prev => ({ ...prev, contract: val }));
                      }}
                      placeholder="0.000"
                      className={`w-full p-2.5 bg-gray-50 border rounded-xl outline-none focus:border-red-700 font-bold ${addFormErrors.contract ? 'border-red-500 ring-1 ring-red-400' : 'border-gray-200'}`}
                    />
                    {addFormErrors.contract && <p className="text-[11px] font-bold text-red-600 mt-1">{addFormErrors.contract}</p>}
                    {newForm.contract > newForm.amount && (
                      <span className="text-xs font-semibold text-amber-700 mt-1 block">
                        {isAr ? 'المتبقي' : 'Balance'} {round3(newForm.contract - newForm.amount).toFixed(3)} OMR
                      </span>
                    )}
                  </div>
                )}

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'الرسوم الحكومية' : 'Gov Fee (OMR)'}</label>
                  <NumericInput
                    step="0.001"
                    min="0"
                    value={newForm.gov_fee}
                    onValueChange={val => setNewForm({ ...newForm, gov_fee: val })}
                    placeholder="0.000"
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700"
                  />
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'حالة الدفع' : 'Payment Status'}</label>
                  <select
                    value={newForm.status}
                    onChange={e => {
                      const nextStatus = e.target.value as any;
                      setAddFormErrors(prev => ({ ...prev, amount: '', contract: '', payment_date: '' }));
                      setNewForm(prev => {
                        // Settling a part payment means the whole contract value; starting one asks what arrived
                        const amount = prev.status === 'Partial' && nextStatus !== 'Partial' && prev.contract > prev.amount ? prev.contract : prev.amount;
                        const contract = nextStatus === 'Partial' && !prev.contract ? prev.amount : prev.contract;
                        return {
                          ...prev,
                          status: nextStatus,
                          amount,
                          contract,
                          payment_date: nextStatus !== 'Unpaid' && !prev.payment_date
                            ? (editing ? getLocalTodayDate() : prev.date || getLocalTodayDate())
                            : prev.payment_date
                        };
                      });
                    }}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700 font-medium"
                  >
                    <option value="Paid">{isAr ? 'مدفوع (Paid)' : 'Paid'}</option>
                    <option value="Unpaid">{isAr ? 'غير مدفوع (Unpaid)' : 'Unpaid'}</option>
                    <option value="Partial">{isAr ? 'جزئي (Partial)' : 'Partial'}</option>
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'طريقة الدفع' : 'Payment Method'}</label>
                  <select
                    value={newForm.payment_method}
                    onChange={e => setNewForm({ ...newForm, payment_method: e.target.value as any })}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700"
                  >
                    <option value="">{isAr ? '-- غير محدد --' : '-- None --'}</option>
                    <option value="Mobile Payment">{isAr ? 'دفع بالهاتف' : 'Mobile Payment'}</option>
                    <option value="POS">{isAr ? 'جهاز نقاط البيع (POS)' : 'POS Terminal'}</option>
                    <option value="Bank transfer">{isAr ? 'تحويل بنكي' : 'Bank transfer'}</option>
                    <option value="Cash">{isAr ? 'نقداً' : 'Cash'}</option>
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    {isAr ? 'تاريخ الدفع' : 'Payment Date'}
                  </label>
                  <DateDMYInput
                    data-field="payment_date"
                    value={newForm.payment_date}
                    onChange={d => {
                      setAddFormErrors(prev => ({ ...prev, payment_date: '' }));
                      setNewForm({ ...newForm, payment_date: d });
                    }}
                    className={`w-full p-2.5 bg-gray-50 border rounded-xl outline-none focus:border-red-700 font-medium ${addFormErrors.payment_date ? 'border-red-500 ring-1 ring-red-400' : 'border-gray-200'}`}
                  />
                  {addFormErrors.payment_date && <p className="text-[11px] font-bold text-red-600 mt-1">{addFormErrors.payment_date}</p>}
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    {isAr ? 'مرجع التحويل / الإيصال' : 'Payment Reference / Ref'}
                  </label>
                  <input
                    type="text"
                    value={newForm.payment_reference || ''}
                    onChange={e => setNewForm({ ...newForm, payment_reference: e.target.value })}
                    placeholder={isAr ? 'مثال: TXN-9841 أو رقم الإيصال' : 'e.g. TXN-9841 or Receipt #'}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700 font-mono text-xs"
                  />
                </div>

                <div className="col-span-2">
                  <label className="font-semibold text-gray-700 block mb-1">
                    {isAr ? 'ملاحظة المحاسب' : 'Accountant Note'}
                  </label>
                  <input
                    type="text"
                    value={newForm.accountant_note}
                    onChange={e => setNewForm({ ...newForm, accountant_note: e.target.value })}
                    placeholder={isAr ? 'أي ملاحظات خاصة...' : 'Any special remarks...'}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700"
                  />
                </div>
              </div>

              {Object.values(addFormErrors).some(Boolean) && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-bold text-red-700">
                  {Object.values(addFormErrors).find(Boolean)}
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-3">
                {!editing && (
                  <label className="me-auto flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer select-none">
                    <input type="checkbox" checked={alsoCreateTask} onChange={e => setAlsoCreateTask(e.target.checked)} className="w-4 h-4 accent-[#A11212] cursor-pointer" />
                    {isAr ? 'إنشاء مهمة أيضاً' : 'Also create a task'}
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setAddFormErrors({});
                    setIsAddModalOpen(false);
                  }}
                  className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-xl text-xs font-semibold"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingAdd}
                  className="px-6 py-2.5 bg-red-800 hover:bg-red-900 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-lg transition flex items-center gap-2 cursor-pointer"
                >
                  {editing ? <Check size={16} /> : <Plus size={16} />}
                  {isSubmittingAdd
                    ? (isAr ? 'جاري الحفظ...' : 'Saving...')
                    : editing ? (isAr ? 'حفظ التعديل' : 'Save changes') : (isAr ? 'حفظ وإضافة' : 'Save Record')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Payment Receipt Modal */}
      {invoiceFor && (
        <TallyInvoiceDialog
          line={{ id: invoiceFor.id, lineIds: partsOf(invoiceFor).map(p => p.id), client_id: invoiceFor.client_id, company_name: invoiceFor.company_name, service: invoiceFor.service, invoice_issued: invoiceFor.invoice_issued, invoice_number: invoiceFor.invoice_number, invoice_file_path: invoiceFor.invoice_file_path, b2b_partner_name: invoiceFor.b2b_partner_name }}
          isAr={isAr}
          onClose={() => setInvoiceFor(null)}
          onSaved={() => void loadData()}
        />
      )}
      {showReceiptModal && modalClientData && (
        <PaymentReceiptModal
          isOpen={showReceiptModal}
          onClose={() => setShowReceiptModal(false)}
          clientData={modalClientData}
        />
      )}

      {/* Excel Import Modal */}
      <DSRExcelImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImported={loadData}
        onWarning={notifyError}
        existingEntries={entries}
        isAr={isAr}
        defaultEmployeeId={user?.id}
      />
    </div>
  );
}
