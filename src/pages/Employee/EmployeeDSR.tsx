import TaxPeriodFields from '../../components/common/TaxPeriodFields';
import { taxServiceKind, taxPeriodSuffix, defaultTaxYear } from '../../utils/taxPeriod';
import { ServiceSelect } from '../../components/common/ServicePicker';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { ensureWorkForDSR, serviceFilterOptions, workKey } from '../../utils/dsrWorks';
import WorkLinkSelect from '../../components/common/WorkLinkSelect';
import { afterSaleLinked, mayAddUnpaidSale, offerToRemoveUnpaidLine } from '../../utils/workPayment';
import { useTranslation } from 'react-i18next';
import {
  FileSpreadsheet, Plus, Search, Filter, Download, CheckCircle2,
  AlertCircle, Clock, Edit2, Trash2, Check, X, ShieldCheck, Printer,
  Building2, DollarSign, Wallet, ArrowUpRight, TrendingUp, RefreshCw,
  CheckSquare, Eye, CreditCard, Send, Calendar
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabaseClient';
import { debounce } from '../../utils/debounce';
import {
  getDSREntries, saveDSREntries, addDSREntry, updateDSREntry, updateDSREntryAsync, deleteDSREntry, syncDSRToCloud, fetchCloudDSREntries,
  getLocalTodayDate, getLocalDateFromTimestamp, getDSRDateRange, generateUUID, type DSREntry
} from '../../utils/dsrSync';
import { dsrCollectedAmount, dsrCollectedDate, dsrCollectedProfit } from '../../utils/dsrSync';
import { DSRExcelImportModal } from '../../components/dsr/DSRExcelImportModal';
import {
  isClientRelevantToDepartment,
  getDepartmentClientIdsFromDSR
} from '../../utils/departmentScoping';
import { getAllDepartments } from '../../config/departments';
import NumericInput from '../../components/common/NumericInput';
import { DateDMYInput, formatDateDMY } from '../../components/common/DateDMYInput';
import { handleFormEnterKeyDown } from '../../utils/formNavigation';
import { useFormDraft } from '../../hooks/useFormDraft';
import { DraftBanner } from '../../components/common/DraftBanner';
import { PartnerFields } from '../../components/dsr/PartnerFields';
import { CrOnlyHint } from '../../components/dsr/CrOnlyHint';
import ExtraServices from '../../components/dsr/ExtraServices';
import { applyToGroup, extraServicesError, groupRows, groupTermsError, partsOf, saveExtraServiceLines, type ExtraService, type GroupedEntry } from '../../utils/dsrGroup';
import { usePartnerFromClient } from '../../hooks/usePartnerFromClient';
import { ClientNameInput } from '../../components/dsr/ClientNameInput';
import { askReplaceClientCr, saveClientCr, crHint, crOfEntry, syncCrAfterEdit, type ClientLite, createClientFromDSR, crConflicts, findClientMatches, findExactClient, findOnlyClientByName } from '../../utils/clientMatch';

// Department-specific service catalogs (custom pricing per client scope & timeline)

export default function EmployeeDSR() {
  const { t, i18n } = useTranslation();
  const { user, role, departmentId } = useAuth();
  const isAr = i18n.language === 'ar';

  const [profileName, setProfileName] = useState<string>('');

  useEffect(() => {
    if (!user?.id) return;
    supabase
      .from('profiles')
      .select('full_name')
      .eq('id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data?.full_name) setProfileName(data.full_name);
      });
  }, [user?.id]);

  const rawCleanEmail = user?.email ? user.email.split('@')[0].replace(/[._-]/g, ' ') : '';
  const formattedEmailName = rawCleanEmail ? rawCleanEmail.replace(/\b\w/g, l => l.toUpperCase()) : '';
  const employeeName = profileName || user?.user_metadata?.full_name || formattedEmailName || 'Ajan';

  // Determine employee's effective department
  const effectiveDeptId = useMemo(() => {
    const raw = departmentId || user?.user_metadata?.department_id || 'bookkeeping';
    const clean = raw.toLowerCase().trim();
    if (clean === 'accounting') return 'bookkeeping';
    if (clean === 'tax' || clean === 'vat') return 'tax_vat';
    if (clean === 'legal') return 'liquidation';
    if (clean === 'advisory' || clean === 'business_advisory') return 'consultancy';
    return clean;
  }, [departmentId, user?.user_metadata?.department_id]);

  const [entries, setEntries] = useState<DSREntry[]>([]);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [workStatusFilter, setWorkStatusFilter] = useState('all');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState('all');
  const [verificationFilter, setVerificationFilter] = useState('all');
  const [serviceFilter, setServiceFilter] = useState('all');
  const [moreFilters, setMoreFilters] = useState(false);

  // Monthly & Date Range Filters
  const [datePreset, setDatePreset] = useState<'all' | 'today' | 'yesterday' | 'this_week' | 'this_month' | 'last_month' | 'specific_month' | 'this_quarter' | 'this_year' | 'custom'>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getLocalTodayDate().slice(0, 7));
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [dateFieldTarget, setDateFieldTarget] = useState<'date' | 'payment_date'>('payment_date');

  // Client database from CRM for 1-click autocomplete
  const [clientsList, setClientsList] = useState<Array<{ id: string; company_name: string; cr_number?: string }>>([]);
  // Every client the user can see (not department-scoped) — used to detect duplicates / typos
  const [allClients, setAllClients] = useState<ClientLite[]>([]);

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<DSREntry | null>(null);
  const [deletingDsr, setDeletingDsr] = useState<DSREntry | null>(null);
  const [isDeletingDsr, setIsDeletingDsr] = useState(false);
  const [isSubmittingAdd, setIsSubmittingAdd] = useState(false);
  // Set when a payment is being logged as new work while the same work is still unpaid
  const [unpaidMatch, setUnpaidMatch] = useState<DSREntry | null>(null);
  const confirmedNewWork = React.useRef(false);
  const addFormRef = React.useRef<HTMLFormElement>(null);
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);
  const [addFormErrors, setAddFormErrors] = useState<Record<string, string>>({});
  // "Also create a task" on the new DSR form: always starts unticked
  const [alsoCreateTask, setAlsoCreateTask] = useState(false);
  const [workId, setWorkId] = useState('');
  useEffect(() => { if (!isAddModalOpen) setWorkId(''); }, [isAddModalOpen]);
  useEffect(() => { if (!isAddModalOpen) setAlsoCreateTask(false); }, [isAddModalOpen]);
  // Other services paid in the same payment (one register line each, shown together)
  const [extraServices, setExtraServices] = useState<ExtraService[]>([]);
  useEffect(() => { if (!isAddModalOpen) setExtraServices([]); }, [isAddModalOpen]);
  const [editFormErrors, setEditFormErrors] = useState<Record<string, string>>({});

  // Local YYYY-MM-DD (Oman local timezone rather than UTC)
  const todayStr = getLocalTodayDate();

  // New Entry Form State
  const [newForm, setNewForm] = useState({
    date: getLocalTodayDate(),
    service: '',
    tax_year: '',
    tax_quarters: [] as string[],
    company_name: '',
    cr_number: '',
    b2b_partner_id: '',
    b2b_partner_name: '',
    partner_contact: '',
    total_agreed_amount: 0,
    amount: 0,
    gov_fee: 0,
    status: 'Paid' as 'Paid' | 'Unpaid' | 'Partial',
    work_status: 'In Progress' as 'Pending' | 'In Progress' | 'Completed',
    payment_terms: 'Full Upfront' as 'Full Upfront' | 'Advance Payment' | 'Milestone (3-Parts)' | 'Quarterly' | 'Post-Work',
    remaining_balance: 0,
    installment_number: '',
    payment_date: getLocalTodayDate(),
    payment_method: 'Mobile Payment' as DSREntry['payment_method'],
    payment_reference: '',
    accountant_note: '',
    invoice_issued: false,
  });

  // Fetch client list from Supabase for instant CR autofill (Scoped to department)
  useEffect(() => {
    async function fetchClients() {
      try {
        const [clientsRes, servicesRes] = await Promise.all([
          supabase.from('clients').select('*').order('company_name'),
          supabase.from('services').select('client_id, title, employee_id, department_id')
        ]);
        const all = (clientsRes.data || []);
        setAllClients(all as ClientLite[]);
        if (role === 'manager') {
          setClientsList(all);
        } else {
          const clientDsrSet = getDepartmentClientIdsFromDSR(user?.id, effectiveDeptId);
          const svcList = (servicesRes.data as any[]) || [];
          const clientServicesMap = new Map<string, Array<{ title: string; employee_id?: string | null; department_id?: string | null }>>();
          for (const s of svcList) {
            if (!s.client_id) continue;
            if (!clientServicesMap.has(s.client_id)) clientServicesMap.set(s.client_id, []);
            clientServicesMap.get(s.client_id)!.push(s);
          }
          const scoped = all.filter(c =>
            isClientRelevantToDepartment(c, user?.id, effectiveDeptId, clientServicesMap, clientDsrSet)
          );
          setClientsList(scoped);
        }
      } catch (err) {
        console.warn('Clients fetch note:', err);
      }
    }
    fetchClients();
  }, [role, user?.id, effectiveDeptId]);

  // Helper to scope entries strictly to this employee's own DSRs (Managers see all)
  const scopeEntries = useCallback((all: DSREntry[]) => {
    if (role === 'manager') {
      return all;
    }
    const normalizedEmpName = (employeeName || '').trim().toLowerCase();
    return all.filter(e => {
      if (user?.id && (e.created_by === user.id || e.employee_id === user.id)) return true;
      if (normalizedEmpName && e.employee_name && e.employee_name.trim().toLowerCase() === normalizedEmpName) return true;
      return false;
    });
  }, [role, user?.id, employeeName]);

  const dsrDraft = useFormDraft(
    `draft_dsr_${user?.id || 'anon'}`,
    newForm,
    isAddModalOpen,
    v => Boolean(v.company_name?.trim() || Number(v.amount) > 0 || v.accountant_note?.trim()),
  );

  const retrySync = async (entry: DSREntry) => {
    const res = await syncDSRToCloud(entry);
    if (res.error) alert(isAr ? `تعذرت المزامنة: ${res.error}` : `Still not synced: ${res.error}`);
    else loadData();
  };

  // Load DSR entries scoped to the current employee (or all for Manager)
  const loadData = useCallback(async () => {
    const allLocal = getDSREntries();
    setEntries(scopeEntries(allLocal));

    try {
      const allCloud = await fetchCloudDSREntries();
      setEntries(scopeEntries(allCloud));
    } catch (err) {
      console.warn('Cloud DSR sync notice in EmployeeDSR:', err);
    }
  }, [scopeEntries]);

  useEffect(() => {
    loadData();
    const handleUpdate = () => {
      const fresh = getDSREntries();
      setEntries(scopeEntries(fresh));
    };
    window.addEventListener('maisarah_dsr_updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);

    // Live Supabase Postgres Realtime sync: one save fires several events, so reload once
    const reloadSoon = debounce(() => { void loadData(); }, 700);
    const channel = supabase
      .channel('dsr_employee_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dsr_entries' }, reloadSoon)
      .subscribe();

    return () => {
      window.removeEventListener('maisarah_dsr_updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
      reloadSoon.cancel();
      supabase.removeChannel(channel);
    };
  }, [loadData, scopeEntries]);

  // Unique service titles for filter
  // one choice per service, whatever the letter case or period of each line
  const uniqueServices = useMemo(() => serviceFilterOptions(entries.map(e => e.service).filter(Boolean)), [entries]);

  // Filtered entries
  const filteredEntries = useMemo(() => {
    let start = '';
    let end = '';

    if (datePreset === 'custom') {
      start = customStartDate;
      end = customEndDate;
    } else if (datePreset !== 'all') {
      const range = getDSRDateRange(datePreset, selectedMonth);
      start = range.start;
      end = range.end;
    }

    return entries.filter(e => {
      const q = searchTerm.toLowerCase();
      const matchSearch =
        !q ||
        e.company_name.toLowerCase().includes(q) ||
        crOfEntry(e, allClients).includes(q) ||
        `${e.b2b_partner_name || ''} ${e.partner_contact || ''}`.toLowerCase().includes(q) ||
        e.service.toLowerCase().includes(q) ||
        (e.accountant_note && e.accountant_note.toLowerCase().includes(q));

      const matchStatus = statusFilter === 'all' || e.status === statusFilter;
      const effectiveWorkStatus = e.work_status || 'In Progress';
      const matchWorkStatus = workStatusFilter === 'all' || effectiveWorkStatus === workStatusFilter;
      const matchMethod = paymentMethodFilter === 'all' || (e.payment_method || '') === paymentMethodFilter;
      const matchVerification =
        verificationFilter === 'all' ||
        (verificationFilter === 'verified' && Boolean(e.verified_by_accountant)) ||
        (verificationFilter === 'pending' && !e.verified_by_accountant);
      const matchSvc = serviceFilter === 'all' || workKey(e.service) === serviceFilter;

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

      return matchSearch && matchStatus && matchWorkStatus && matchMethod && matchVerification && matchSvc && matchDate;
    });
  }, [
    entries,
    allClients,
    searchTerm,
    statusFilter,
    workStatusFilter,
    paymentMethodFilter,
    verificationFilter,
    serviceFilter,
    datePreset,
    selectedMonth,
    customStartDate,
    customEndDate,
    dateFieldTarget,
  ]);

  // Tasks auto-assigned awaiting employee payment logging
  const pendingPaymentTasks = useMemo(() => {
    return entries.filter(e => e.status === 'Unpaid' || Number(e.amount || 0) === 0);
  }, [entries]);

  // Financial KPIs Overview
  const kpis = useMemo(() => {
    let totalGross = 0;
    let totalGov = 0;
    let totalProfit = 0;
    // margin still to come from the unpaid part of each line (after its government fee)
    let unpaidProfit = 0;
    let totalPaidAmt = 0;
    let totalReceivables = 0;
    let unpaidCount = 0;
    let verifiedCount = 0;

    filteredEntries.forEach(e => {
      const contractAmt = e.total_agreed_amount || e.amount || 0;
      totalGross += contractAmt;
      totalGov += e.gov_fee || 0;
      totalProfit += dsrCollectedProfit(e);
      totalPaidAmt += dsrCollectedAmount(e);
      const bal = e.remaining_balance !== undefined ? e.remaining_balance : (e.status === 'Paid' ? 0 : e.amount);
      totalReceivables += bal;
      if (e.status !== 'Paid') unpaidProfit += Math.max(0, bal - (e.status === 'Unpaid' ? Number(e.gov_fee || 0) : 0));
      if (e.status === 'Unpaid' || (e.remaining_balance && e.remaining_balance > 0)) unpaidCount += 1;
      if (e.verified_by_accountant) verifiedCount += 1;
    });

    return {
      count: filteredEntries.length,
      totalGross,
      totalGov,
      totalProfit,
      unpaidProfit,
      totalPaidAmt,
      totalReceivables,
      unpaidCount,
      verifiedCount,
    };
  }, [filteredEntries]);

  // When client is selected in the form, auto-fill standard CR
  // Remembers a CR we filled in ourselves, so only that one may be replaced
  const autoFilledCr = React.useRef('');
  const nextCr = (typed: string, fromClient?: string | null) => {
    if (typed && typed !== autoFilledCr.current) return typed;
    const filled = (fromClient || '').replace(/\D/g, '').slice(0, 7);
    autoFilledCr.current = filled;
    return filled;
  };

  const referredBy = usePartnerFromClient(newForm, setNewForm, allClients);

  const handleClientSelect = (clientName: string) => {
    const matched = findOnlyClientByName(clientName, allClients);
    setNewForm(prev => ({ ...prev, company_name: clientName, cr_number: nextCr(prev.cr_number, matched?.cr_number) }));
  };

  const handleClientPick = (c: ClientLite) => {
    setAddFormErrors(prev => ({ ...prev, company_name: '' }));
    setNewForm(prev => ({ ...prev, company_name: c.company_name, cr_number: nextCr(prev.cr_number, c.cr_number) }));
  };

  // Focus first invalid field inside a modal form
  const focusFirstErrorField = (formEl: HTMLFormElement, errors: Record<string, string>) => {
    const firstKey = Object.keys(errors)[0];
    if (!firstKey) return;
    const el = formEl.querySelector<HTMLElement>(`[data-field="${firstKey}"]`);
    if (el) el.focus();
  };

  // Submit New DSR Entry
  const handleAddSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmittingAdd) return;

    const errors: Record<string, string> = {};
    if (!newForm.date) {
      errors.date = isAr ? 'يرجى تحديد تاريخ الخدمة' : 'Service date is required';
    }
    if (!newForm.company_name.trim() && !(newForm.b2b_partner_name && newForm.cr_number.replace(/\D/g, '').length === 7)) {
      errors.company_name = isAr ? 'يرجى إدخال اسم العميل / الشركة' : 'Client / Company name is required';
    }
    if (!newForm.service.trim() || newForm.service === '__custom__') {
      errors.service = isAr ? 'يرجى اختيار نوع الخدمة' : 'Please choose a service';
    } else {
      const kind = taxServiceKind(newForm.service);
      if (kind && !newForm.tax_year) errors.service = isAr ? 'يرجى اختيار السنة' : 'Please choose the year';
      else if (kind === 'vat' && newForm.tax_quarters.length === 0) errors.service = isAr ? 'يرجى اختيار ربع واحد على الأقل' : 'Please choose at least one quarter';
    }

    const rawCrDigits = newForm.cr_number.trim().replace(/\D/g, '');
    if (newForm.cr_number.trim() && rawCrDigits.length !== 7) {
      errors.cr_number = isAr ? 'السجل التجاري يجب أن يكون 7 أرقام بالضبط' : 'CR Number must be exactly 7 digits';
    }

    const amtNum = Number(newForm.amount);
    if (isNaN(amtNum) || amtNum < 0) {
      errors.amount = isAr ? 'يرجى إدخال مبلغ صحيح' : 'Please enter a valid non-negative amount';
    } else if ((newForm.status === 'Paid' || newForm.status === 'Partial') && amtNum <= 0) {
      errors.amount = isAr ? 'يرجى إدخال المبلغ المحصل (أكبر من 0)' : 'Please enter collected amount (> 0 OMR) for Paid / Partial status';
    }

    if (newForm.payment_terms !== 'Full Upfront' && newForm.status === 'Partial' && Number(newForm.total_agreed_amount) <= 0) {
      errors.total_agreed_amount = isAr ? 'يرجى إدخال إجمالي قيمة العقد' : 'Please enter total contract value';
    }

    if ((newForm.status === 'Paid' || newForm.status === 'Partial') && !newForm.payment_date) {
      errors.payment_date = isAr ? 'يرجى تحديد تاريخ الدفع' : 'Payment date is required when Paid or Partial';
    }

    if (extraServices.length) {
      const extraError = extraServicesError(extraServices, isAr) || groupTermsError(newForm.status, newForm.payment_terms, isAr);
      if (extraError) errors.extra_services = extraError;
    }

    if (Object.keys(errors).length > 0) {
      setAddFormErrors(errors);
      focusFirstErrorField(e.currentTarget, errors);
      return;
    }

    setAddFormErrors({});

    // A payment for several services is always new lines, never the earlier unpaid line of one of them
    if (newForm.status !== 'Unpaid' && !confirmedNewWork.current && !extraServices.length) {
      const norm = (v?: string) => (v || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const company = norm(newForm.company_name);
      const service = norm(newForm.service + taxPeriodSuffix(newForm.service, newForm.tax_year, newForm.tax_quarters));
      const openEntry = entries
        .filter(x =>
          x.status === 'Unpaid' &&
          !x.verified_by_accountant &&
          norm(x.service) === service &&
          (rawCrDigits || x.cr_number
            ? x.cr_number === rawCrDigits
            : norm(x.company_name) === company))
        .sort((x, y) => String(x.date).localeCompare(String(y.date)))[0];
      if (openEntry) {
        setUnpaidMatch(openEntry);
        return;
      }
    }
    confirmedNewWork.current = false;
    setUnpaidMatch(null);
    setIsSubmittingAdd(true);

    try {
      if (newForm.status === 'Unpaid' && workId && !(await mayAddUnpaidSale(workId, amount => window.confirm(isAr
          ? `لهذا العمل قيد "غير مدفوع" بالفعل بمبلغ ${amount.toFixed(3)} ر.ع. هل تضيف قيداً آخر؟`
          : `This work already has an unpaid line of OMR ${amount.toFixed(3)}. Add another one?`)))) return;

      const finalServiceName = newForm.service.trim() + taxPeriodSuffix(newForm.service, newForm.tax_year, newForm.tax_quarters);

      const cleanCR = rawCrDigits.slice(0, 7);

      // Look up client ID if available
      let finalCompanyName =
        newForm.company_name.trim() || `${newForm.b2b_partner_name} - CR ${cleanCR}`;
      const replaceTarget = askReplaceClientCr(finalCompanyName, cleanCR, allClients, isAr);
      let matchedClient: ClientLite | null = replaceTarget || findExactClient(finalCompanyName, cleanCR, allClients);

      if (!matchedClient) {
        // Possible typo of an existing client? Ask before creating a duplicate.
        const near = findClientMatches(finalCompanyName, allClients, 1)[0];
        if (near && near.score >= 0.8 && !crConflicts(cleanCR, near.client)) {
          const useExisting = window.confirm(
            isAr
              ? `يوجد عميل مشابه: "${near.client.company_name}". هل تريد استخدامه بدلاً من إنشاء عميل جديد؟`
              : `A similar client already exists: "${near.client.company_name}".

OK = use the existing client
Cancel = add "${finalCompanyName}" as a new client`
          );
          if (useExisting) matchedClient = near.client;
        }
      }
      if (matchedClient) {
        finalCompanyName = matchedClient.company_name;
        if (cleanCR.length === 7) {
          const mc = matchedClient;
          const savedCr = await saveClientCr(mc, cleanCR, mc === replaceTarget);
          if (savedCr) {
            setAllClients(prev => prev.map(c => (c.id === mc.id ? { ...c, cr_number: savedCr } : c)));
            setClientsList(prev => prev.map(c => (c.id === mc.id ? { ...c, cr_number: savedCr } : c)));
          }
        }
      }

      // An unpaid line carries the full price as its Amount: that is what the client owes
      const owed = newForm.status === 'Unpaid'
        ? Number((newForm.payment_terms === 'Full Upfront' ? amtNum : newForm.total_agreed_amount || amtNum) || 0)
        : 0;
      const totalContract = newForm.status === 'Unpaid' ? owed : Number(newForm.total_agreed_amount || newForm.amount);
      const paidNow = newForm.status === 'Unpaid' ? 0 : Number(newForm.amount);
      const remaining = newForm.payment_terms === 'Full Upfront' && newForm.status === 'Paid'
        ? 0
        : Math.max(0, Number((totalContract - paidNow).toFixed(3)));

      const paymentGroup = extraServices.length ? generateUUID() : undefined;
      const extrasToSave = extraServices;
      const added = addDSREntry(
        {
          payment_group: paymentGroup,
          date: newForm.date,
          employee_name: employeeName,
          employee_id: user?.id,
          created_by: user?.id,
          department_id: effectiveDeptId,
          service: finalServiceName,
          company_name: finalCompanyName,
          client_id: matchedClient?.id,
          cr_number: cleanCR,
          b2b_partner_id: referredBy ? undefined : newForm.b2b_partner_id || undefined,
          b2b_partner_name: referredBy ? undefined : newForm.b2b_partner_name || undefined,
          partner_contact: referredBy ? undefined : newForm.partner_contact.trim() || undefined,
          amount: newForm.status === 'Unpaid' ? owed : Number(newForm.amount),
          gov_fee: Number(newForm.gov_fee),
          status: newForm.status,
          work_status: newForm.work_status,
          payment_terms: newForm.payment_terms,
          total_agreed_amount: totalContract,
          paid_amount: paidNow,
          remaining_balance: remaining,
          installment_number: newForm.installment_number,
          payment_date: newForm.status === 'Paid' || newForm.status === 'Partial' ? (newForm.payment_date || newForm.date) : '',
          payment_method: newForm.status === 'Paid' || newForm.status === 'Partial' ? newForm.payment_method : '',
          payment_reference: newForm.payment_reference,
          accountant_note: newForm.accountant_note,
          invoice_issued: newForm.invoice_issued,
          // money goes onto the work's unpaid line; an unpaid sale is linked after saving
          service_id: newForm.status === 'Unpaid' ? undefined : workId || undefined,
        },
        { skipCloudSync: true }
      );

      // The entry is now stored on this device: close the form and finish in the background
      dsrDraft.clear();
      setIsAddModalOpen(false);
      setIsSubmittingAdd(false);
      setNewForm({
        date: getLocalTodayDate(),
        service: '',
        tax_year: '',
        tax_quarters: [],
        company_name: '',
        cr_number: '',
        b2b_partner_id: '',
        b2b_partner_name: '',
        partner_contact: '',
        total_agreed_amount: 0,
        amount: 0,
        gov_fee: 0,
        status: 'Paid',
        work_status: 'In Progress',
        payment_terms: 'Full Upfront',
        remaining_balance: 0,
        installment_number: '',
        payment_date: getLocalTodayDate(),
        payment_method: 'Mobile Payment',
        payment_reference: '',
        accountant_note: '',
        invoice_issued: false,
      });

      // Like a Tally ledger: first use of a name creates the client so it appears in Clients.
      if (!matchedClient && finalCompanyName) {
        const created = await createClientFromDSR(finalCompanyName, cleanCR, user?.id, { id: added.b2b_partner_id, name: added.b2b_partner_name });
        if (created) {
          matchedClient = created;
          setAllClients(prev => [...prev, created]);
          setClientsList(prev => [...prev, { id: created.id, company_name: created.company_name, cr_number: created.cr_number || undefined }]);
          saveDSREntries(getDSREntries().map(x => (x.id === added.id ? { ...x, client_id: created.id } : x)));
        }
      }

      // Cloud sync with Supabase dsr_entries
      const syncRes = await syncDSRToCloud(added, matchedClient?.id);
      if (syncRes.error) {
        console.error('DSR cloud sync failed:', syncRes.error);
        alert(
          isAr
            ? `تم الحفظ محلياً، لكن تعذرت المزامنة مع السحابة: ${syncRes.error}`
            : `Saved locally, but cloud sync to Accounts failed: ${syncRes.error}`
        );
      } else {
        loadData();
      }

      let linkId = workId;
      // Money still owed: the rest will be paid later and must land on the same work, so it always needs one
      const owesMore = added.status === 'Unpaid' || Number(added.remaining_balance) > 0;
      if (alsoCreateTask || (owesMore && !workId)) {
        const work = await ensureWorkForDSR({ ...added, client_id: matchedClient?.id });
        if (!work.id) {
          if (alsoCreateTask || matchedClient?.id) alert(isAr ? 'تم حفظ قيد DSR، لكن تعذر إنشاء المهمة.' : 'The DSR entry was saved, but the task could not be created.');
        } else if (!work.created && !workId && alsoCreateTask) {
          alert(isAr ? 'لدى هذا العميل مهمة لنفس الخدمة، لذلك لم تُنشأ مهمة جديدة.' : 'This client already has a task for this service, so no new task was created.');
        }
        linkId = linkId || work.id || '';
      }
      if (linkId && !syncRes.error) {
        const lineId = syncRes.dsrId || added.id;
        if (added.status === 'Unpaid' || !workId) await updateDSREntryAsync(lineId, { service_id: linkId });
        await afterSaleLinked(linkId, lineId, { status: added.status, amount: added.amount });
      }

      // The other services of this payment, each its own line (and work) in the same group
      if (extrasToSave.length && !syncRes.error) {
        const notSaved = await saveExtraServiceLines(added, extrasToSave, { clientId: matchedClient?.id, createWorks: alsoCreateTask, fallbackDept: effectiveDeptId });
        if (notSaved.length) alert(isAr ? `لم تُحفظ هذه الخدمات: ${notSaved.join('، ')}. أضفها مرة أخرى.` : `These services were not saved: ${notSaved.join(', ')}. Please add them again.`);
        loadData();
      }

      // Notify Accounts Portal via Supabase Realtime (non-blocking)
      try {
        await supabase.from('notifications').insert([{
          sender_id: user?.id || null,
          recipient_role: 'accountant',
          title: isAr ? 'قيد خدمة جديد في سجل DSR' : 'New DSR Entry Logged',
          message: isAr
            ? `قام ${employeeName} بتسجيل خدمة "${finalServiceName}" لشركة ${added.company_name} بمبلغ ${added.amount} ر.ع (${added.status === 'Paid' ? 'مدفوع' : 'معلق'}).`
            : `${employeeName} logged "${finalServiceName}" for ${added.company_name} (OMR ${added.amount}) - [${added.status}].`,
          type: 'payment_logged'
        }]);
      } catch (notifErr) {
        console.warn('Accounts notification notice:', notifErr);
      }
    } finally {
      setIsSubmittingAdd(false);
    }
  };

  // Save Edit Modal
  // Open the existing unpaid entry in the edit form, pre-filled with the payment just typed
  const recordPaymentOnExisting = () => {
    if (!unpaidMatch) return;
    const paidNow = Number(newForm.amount);
    const agreed = Number(unpaidMatch.total_agreed_amount || unpaidMatch.amount || paidNow);
    setEditingEntry({
      ...unpaidMatch,
      status: newForm.status,
      amount: paidNow,
      paid_amount: paidNow,
      total_agreed_amount: agreed,
      remaining_balance: newForm.status === 'Paid' ? 0 : Math.max(0, Number((agreed - paidNow).toFixed(3))),
      payment_date: newForm.payment_date || getLocalTodayDate(),
      payment_method: newForm.payment_method,
      payment_reference: newForm.payment_reference || unpaidMatch.payment_reference,
      accountant_note: newForm.accountant_note || unpaidMatch.accountant_note,
      service_id: unpaidMatch.service_id || workId || undefined,
    });
    dsrDraft.clear();
    setUnpaidMatch(null);
    setIsAddModalOpen(false);
    setNewForm(prev => ({ ...prev, company_name: '', cr_number: '', amount: 0, gov_fee: 0, total_agreed_amount: 0, payment_reference: '', accountant_note: '' }));
  };

  const saveAsNewWork = () => {
    confirmedNewWork.current = true;
    setUnpaidMatch(null);
    addFormRef.current?.requestSubmit();
  };

  // The question no longer applies once the client, service or status changes, or the form closes
  useEffect(() => {
    setUnpaidMatch(null);
  }, [newForm.company_name, newForm.service, newForm.status, isAddModalOpen]);

  const handleSaveEdit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingEntry || isSubmittingEdit) return;

    const errors: Record<string, string> = {};
    if (!editingEntry.date) {
      errors.date = isAr ? 'تاريخ الخدمة مطلوب' : 'Service date is required';
    }
    if (!editingEntry.service?.trim()) {
      errors.service = isAr ? 'اسم الخدمة مطلوب' : 'Service deliverable name is required';
    }
    const rawCrDigits = (editingEntry.cr_number || '').trim().replace(/\D/g, '');
    if ((editingEntry.cr_number || '').trim() && rawCrDigits.length !== 7) {
      errors.cr_number = isAr ? 'السجل التجاري يجب أن يكون 7 أرقام' : 'CR Number must be 7 digits';
    }
    const editAmt = Number(editingEntry.amount);
    if (isNaN(editAmt) || editAmt < 0) {
      errors.amount = isAr ? 'يرجى إدخال مبلغ صحيح' : 'Please enter a valid amount';
    } else if ((editingEntry.status === 'Paid' || editingEntry.status === 'Partial') && editAmt <= 0) {
      errors.amount = isAr ? 'يرجى إدخال المبلغ المحصل (> 0)' : 'Collected amount must be > 0 OMR for Paid / Partial status';
    }
    if ((editingEntry.status === 'Paid' || editingEntry.status === 'Partial') && !editingEntry.payment_date) {
      errors.payment_date = isAr ? 'تاريخ الدفع مطلوب' : 'Payment date is required when Paid or Partial';
    }

    if (Object.keys(errors).length > 0) {
      setEditFormErrors(errors);
      focusFirstErrorField(e.currentTarget, errors);
      return;
    }

    setEditFormErrors({});
    setIsSubmittingEdit(true);

    try {
      const cleanCR = rawCrDigits.slice(0, 7);
      const { date: editedDate, ...editableRest } = editingEntry;
      const unpaid = editingEntry.status === 'Unpaid';
      const amount = Number(editingEntry.amount) || (unpaid ? Number(editingEntry.total_agreed_amount) || 0 : 0);
      const collected = unpaid ? 0 : amount;
      const total = Math.max(Number(editingEntry.total_agreed_amount) || 0, amount);
      const settled = editingEntry.status === 'Paid' && (editingEntry.payment_terms || 'Full Upfront') === 'Full Upfront';
      const patch: Partial<DSREntry> = {
        ...editableRest,
        ...(editingEntry.verified_by_accountant ? {} : { date: editedDate }),
        cr_number: cleanCR,
        amount,
        gov_fee: Number(editingEntry.gov_fee),
        total_agreed_amount: total,
        paid_amount: collected,
        remaining_balance: unpaid ? amount : settled ? 0 : Math.max(0, Number((total - collected).toFixed(3))),
      };

      const workBefore = entries.find(x => x.id === editingEntry.id)?.service_id || '';
      const { error: syncErr } = await updateDSREntryAsync(editingEntry.id, patch);
      // The other services of the same payment get the same payment details
      const groupErr = syncErr ? undefined : await applyToGroup(editingEntry, entries, patch);
      if (groupErr) alert(isAr ? `لم تُحدَّث بقية خدمات هذه الدفعة: ${groupErr}` : `The other services of this payment were not updated: ${groupErr}`);
      const linkedTo = editingEntry.service_id || '';
      if (!syncErr && linkedTo && linkedTo !== workBefore && editingEntry.status !== 'Unpaid') {
        await afterSaleLinked(linkedTo, editingEntry.id, { status: editingEntry.status, amount });
        await offerToRemoveUnpaidLine(linkedTo, editingEntry.id, amount => window.confirm(isAr
          ? `لهذا العمل قيد "غير مدفوع" بمبلغ ${amount.toFixed(3)} ر.ع. هل تحذفه لأن هذه الدفعة تغطيه؟`
          : `This work also has an unpaid line of OMR ${amount.toFixed(3)}. Remove it, because this payment covers it?`));
      }

      // A CR added later: save it on the client and offer to fill the client's other entries
      const crSaved = await syncCrAfterEdit({
        entry: editingEntry,
        cr: cleanCR,
        clients: allClients,
        entries,
        isAr,
        fillEntry: (id, cr) => { updateDSREntry(id, { cr_number: cr }); },
      });
      if (crSaved) {
        setAllClients(prev => prev.map(c => (c.id === crSaved.clientId ? { ...c, cr_number: crSaved.cr } : c)));
        setClientsList(prev => prev.map(c => (c.id === crSaved.clientId ? { ...c, cr_number: crSaved.cr } : c)));
      }
      if (syncErr) {
        console.error('DSR edit cloud sync failed:', syncErr);
        alert(
          isAr
            ? `تم التحديث محلياً، لكن تعذرت المزامنة مع السحابة: ${syncErr}`
            : `Updated locally, but cloud sync failed: ${syncErr}`
        );
      }

      setEditingEntry(null);
      loadData();
    } finally {
      setIsSubmittingEdit(false);
    }
  };

  // Delete DSR Entry Handler (Instantly removes from Employee & Accounts portals)
  const handleConfirmDeleteDSR = async () => {
    if (!deletingDsr) return;
    // a line the accountant has verified is a closed money record
    if (deletingDsr.verified_by_accountant) { setDeletingDsr(null); return; }
    setIsDeletingDsr(true);
    // A payment for several services is removed as a whole
    const targetIds = partsOf(deletingDsr).map(p => p.id);
    try {
      // 1. Instant optimistic UI removal
      setEntries(prev => prev.filter(item => !targetIds.includes(item.id)));

      // 2. Perform comprehensive deletion across local storage & Supabase
      for (const id of targetIds) await deleteDSREntry(id);

      // 3. Close confirmation modal
      setDeletingDsr(null);

      // 4. Background sync
      loadData();
    } catch (err) {
      console.error('Failed to delete DSR entry:', err);
    } finally {
      setIsDeletingDsr(false);
    }
  };

  // Export to Excel
  const exportToExcel = () => {
    const dataToExport = groupRows(filteredEntries).map(e => ({
      'Date': e.date,
      'Employee': e.employee_name,
      'Service': e.service,
      'Company (Customer)': e.company_name,
      'CR (7-Digits)': crOfEntry(e, allClients),
      'Work Status': e.work_status || 'In Progress',
      'Amount (OMR)': e.amount.toFixed(3),
      'Gov (OMR)': e.gov_fee.toFixed(3),
      'Net Profit (OMR)': e.profit.toFixed(3),
      'Status': e.status,
      'Payment Date': e.payment_date,
      'Payment Method': e.payment_method,
      'Accountant Note': e.accountant_note,
      'Accountant Audit': e.verified_by_accountant ? 'Verified' : 'Pending',
    }));

    const worksheet = XLSX.utils.json_to_sheet(dataToExport);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'My_DSR_Register');
    XLSX.writeFile(workbook, `My_DSR_Register_${employeeName}_${getLocalTodayDate()}.xlsx`);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1600px] mx-auto min-h-screen" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-gray-900">
            {isAr ? 'سجل العمليات والخدمات اليومي' : 'My Daily Service Register'}
          </h1>
          <p className="mt-0.5 text-sm text-gray-500">
            {isAr
              ? `${employeeName} · سجّل خدماتك ومدفوعات العملاء برقم السجل التجاري المكون من 7 أرقام.`
              : `${employeeName} · Log your services and client payments with the 7-digit CR number.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={exportToExcel}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
          >
            <Download size={16} />
            {isAr ? 'تصدير إكسل' : 'Export Excel'}
          </button>
          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-[#A11212] px-4 py-2 text-sm font-medium text-white hover:bg-[#860e0e] cursor-pointer"
          >
            <Plus size={16} />
            {isAr ? 'تسجيل خدمة جديدة' : 'Log New Service'}
          </button>
        </div>
      </div>

      {/* Financial KPIs Overview */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3 sm:gap-4">
        <div className="bg-white p-4 rounded-xl border border-gray-200">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{isAr ? 'خدماتي المنفذة' : 'My Deliverables'}</p>
          <p className="text-xl font-bold text-gray-900 mt-1">{kpis.count}</p>
          <span className="text-xs text-gray-400">{isAr ? 'عملية مسجلة' : 'Recorded entries'}</span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-gray-200">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{isAr ? 'إجمالي المبيعات' : 'Gross Amount'}</p>
          <p className="text-xl font-bold text-blue-600 mt-1">OMR {kpis.totalGross.toFixed(3)}</p>
          <span className="text-xs text-blue-400">{isAr ? 'القيمة الشاملة' : 'Total value'}</span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-gray-200">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{isAr ? 'المحصل (المدفوع)' : 'Collected / Paid'}</p>
          <p className="text-xl font-bold text-emerald-600 mt-1">OMR {kpis.totalPaidAmt.toFixed(3)}</p>
          <span className="text-xs text-emerald-500">{isAr ? 'تم التحصيل' : 'Received'}</span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-amber-200 bg-amber-50/30">
          <p className="text-xs font-medium uppercase tracking-wide text-amber-800">{isAr ? 'المتبقي للتحصيل' : 'Receivables / Due'}</p>
          <p className="text-xl font-bold text-amber-700 mt-1">OMR {kpis.totalReceivables.toFixed(3)}</p>
          <span className="text-xs text-amber-600 font-bold">{isAr ? 'أقساط ومستحقات معلقة' : 'Outstanding balance'}</span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-gray-200">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{isAr ? 'الرسوم الحكومية' : 'Gov Fees'}</p>
          <p className="text-xl font-bold text-amber-600 mt-1">OMR {kpis.totalGov.toFixed(3)}</p>
          <span className="text-xs text-amber-500">{isAr ? 'رسوم الجهات' : 'Official fees'}</span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-gray-200">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{isAr ? 'صافي أرباح ميسرة' : 'Net Margin'}</p>
          <p className="text-xl font-bold text-purple-600 mt-1">
            OMR {(statusFilter === 'all' || statusFilter === 'Unpaid' ? kpis.totalProfit + kpis.unpaidProfit : kpis.totalProfit).toFixed(3)}
          </p>
          <span className="text-xs text-purple-500">
            {(statusFilter === 'all' || statusFilter === 'Unpaid') && kpis.unpaidProfit > 0
              ? (isAr ? `شامل غير المدفوع. المحصل: ${kpis.totalProfit.toFixed(3)}` : `Including unpaid. Collected: ${kpis.totalProfit.toFixed(3)}`)
              : (isAr ? 'بعد الرسوم الحكومية' : 'After government fees')}
          </span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-gray-200">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{isAr ? 'الاعتماد المحاسبي' : 'Accountant Audit'}</p>
          <p className="text-xl font-bold text-red-700 mt-1">{kpis.verifiedCount} / {kpis.count}</p>
          <span className="text-xs text-gray-500">
            {kpis.count - kpis.verifiedCount > 0
              ? `${kpis.count - kpis.verifiedCount} ${isAr ? 'بانتظار المراجعة' : 'awaiting audit'}`
              : isAr ? 'الكل معتمد ومقفل' : 'All verified'}
          </span>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="bg-white p-4 rounded-xl border border-gray-200 flex flex-wrap items-center gap-2.5">
        {/* Search */}
        <div className="flex-1 min-w-[220px] relative">
          <Search size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder={isAr ? 'بحث بالشركة، السجل التجاري (7 أرقام)، الخدمة، الملاحظات...' : 'Search by company, 7-digit CR, service, note...'}
            className="w-full ps-9 pe-4 py-2 bg-gray-50 hover:bg-gray-100/70 focus:bg-white border border-gray-200 rounded-xl text-sm outline-none focus:border-red-700 transition-all"
          />
        </div>

        {/* Monthly & Date Period Filter */}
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
            <option value="this_week">{isAr ? 'هذا الأسبوع (7 أيام)' : 'This Week'}</option>
            <option value="this_month">{isAr ? 'هذا الشهر (This Month)' : 'This Month'}</option>
            <option value="last_month">{isAr ? 'الشهر السابق (Last Month)' : 'Last Month'}</option>
            <option value="specific_month">{isAr ? 'اختر شهراً محدداً...' : 'Select Month...'}</option>
            <option value="this_quarter">{isAr ? 'الربع الحالي (VAT)' : 'This Quarter (VAT)'}</option>
            <option value="this_year">{isAr ? 'العام الحالي (This Year)' : 'This Year'}</option>
            <option value="custom">{isAr ? 'نطاق مخصص...' : 'Custom Range...'}</option>
          </select>
        </div>

        {/* Specific Month Picker */}
        {datePreset === 'specific_month' && (
          <input
            type="month"
            value={selectedMonth}
            onChange={e => setSelectedMonth(e.target.value)}
            className="px-3 py-2 bg-white border border-gray-200 rounded-xl text-sm font-semibold text-gray-700 outline-none focus:border-red-700"
          />
        )}

        {/* Custom Date Range Pickers */}
        {datePreset === 'custom' && (
          <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs">
            <span className="text-[11px] font-bold text-gray-500">{isAr ? 'من:' : 'From:'}</span>
            <input
              type="date"
              value={customStartDate}
              onChange={e => setCustomStartDate(e.target.value)}
              className="bg-white border border-gray-200 rounded-lg px-2 py-1 text-xs font-semibold outline-none focus:border-red-700"
            />
            <span className="text-gray-400 text-xs font-bold">→</span>
            <span className="text-[11px] font-bold text-gray-500">{isAr ? 'إلى:' : 'To:'}</span>
            <input
              type="date"
              value={customEndDate}
              onChange={e => setCustomEndDate(e.target.value)}
              className="bg-white border border-gray-200 rounded-lg px-2 py-1 text-xs font-semibold outline-none focus:border-red-700"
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
              {isAr ? 'تاريخ السداد' : 'Payment Date'}
            </button>
          </div>
        )}

        {/* Service Filter */}
        <select
          value={serviceFilter}
          onChange={e => setServiceFilter(e.target.value)}
          className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 outline-none focus:border-red-700 cursor-pointer max-w-[200px]"
        >
          <option value="all">{isAr ? 'جميع الخدمات' : 'All Services'}</option>
          {uniqueServices.map(svc => (
            <option key={svc.key} value={svc.key}>{svc.label}</option>
          ))}
        </select>

        {/* Payment Status Filter */}
        <select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
          className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 outline-none focus:border-red-700 cursor-pointer"
        >
          <option value="all">{isAr ? 'حالة الدفع: الكل' : 'All Payment Status'}</option>
          <option value="Paid">{isAr ? 'مدفوع (Paid)' : 'Paid'}</option>
          <option value="Unpaid">{isAr ? 'غير مدفوع (Unpaid)' : 'Unpaid'}</option>
          <option value="Partial">{isAr ? 'جزئي (Partial)' : 'Partial'}</option>
        </select>

        {/* The less-used filters sit behind one button */}
        {moreFilters && (<>
        {/* Work Execution Status Filter */}
        <select
          value={workStatusFilter}
          onChange={e => setWorkStatusFilter(e.target.value)}
          className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 outline-none focus:border-red-700 cursor-pointer"
        >
          <option value="all">{isAr ? 'حالة العمل: الكل' : 'All Work Status'}</option>
          <option value="Pending">{isAr ? 'معلق (Pending)' : 'Pending'}</option>
          <option value="In Progress">{isAr ? 'قيد التنفيذ (In Progress)' : 'In Progress'}</option>
          <option value="Completed">{isAr ? 'مكتمل (Delivered)' : 'Completed / Delivered'}</option>
        </select>

        {/* Payment Method Filter */}
        <select
          value={paymentMethodFilter}
          onChange={e => setPaymentMethodFilter(e.target.value)}
          className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 outline-none focus:border-red-700 cursor-pointer"
        >
          <option value="all">{isAr ? 'طريقة الدفع: الكل' : 'All Methods'}</option>
          <option value="Mobile Payment">{isAr ? 'دفع بالهاتف' : 'Mobile Payment'}</option>
          <option value="POS">{isAr ? 'نقاط البيع (POS)' : 'POS'}</option>
          <option value="Bank transfer">{isAr ? 'تحويل بنكي' : 'Bank transfer'}</option>
          <option value="Cash">{isAr ? 'نقداً' : 'Cash'}</option>
        </select>

        {/* Accountant Audit Status Filter */}
        <select
          value={verificationFilter}
          onChange={e => setVerificationFilter(e.target.value)}
          className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 outline-none focus:border-red-700 cursor-pointer"
        >
          <option value="all">{isAr ? 'الاعتماد: الكل' : 'Audit: All'}</option>
          <option value="verified">{isAr ? 'معتمد من المحاسب' : 'Verified by Accounts'}</option>
          <option value="pending">{isAr ? 'بانتظار الاعتماد' : 'Pending Audit'}</option>
        </select>
        </>)}

        <button
          type="button"
          onClick={() => setMoreFilters(v => !v)}
          aria-expanded={moreFilters}
          className="cursor-pointer rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
        >
          {moreFilters ? (isAr ? 'إخفاء الفلاتر' : 'Fewer filters') : (isAr ? 'فلاتر أخرى' : 'More filters')}
          {!moreFilters && [workStatusFilter, paymentMethodFilter, verificationFilter].filter(v => v !== 'all').length > 0 && (
            <span className="ms-1.5 rounded-full bg-[#A11212] px-1.5 py-0.5 text-[10px] font-bold text-white">{[workStatusFilter, paymentMethodFilter, verificationFilter].filter(v => v !== 'all').length}</span>
          )}
        </button>

        <button
          onClick={() => {
            setSearchTerm('');
            setStatusFilter('all');
            setWorkStatusFilter('all');
            setPaymentMethodFilter('all');
            setVerificationFilter('all');
            setServiceFilter('all');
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

      {/* ── Auto-Assigned Tasks Awaiting Payment Settlement (Classic Executive Design) ── */}
      {pendingPaymentTasks.length > 0 && (
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 bg-gray-50/80 border-b border-gray-200 flex flex-wrap justify-between items-center gap-2">
            <div className="flex items-center gap-2.5">
              <Wallet size={16} className="text-red-800 shrink-0" />
              <h3 className="text-sm font-bold text-gray-900 tracking-tight">
                {isAr ? 'مهام ومشاريع بانتظار تسجيل التحصيل المالي' : 'Pending Tasks Awaiting Payment Entry'}
              </h3>
              <span className="px-2 py-0.5 bg-white border border-gray-200 text-gray-700 rounded text-[11px] font-semibold">
                {pendingPaymentTasks.length} {isAr ? 'قيد' : pendingPaymentTasks.length === 1 ? 'Item' : 'Items'}
              </span>
            </div>
            <p className="text-[11px] text-gray-500">
              {isAr ? 'سجّل المبلغ وطريقة الدفع مباشرة' : 'Record the amount and payment method directly'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 p-4 bg-white">
            {pendingPaymentTasks.slice(0, 6).map(task => (
              <div
                key={task.id}
                className="bg-white border border-gray-200 hover:border-gray-300 rounded-lg p-3.5 transition-colors flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-[11px] text-gray-500 font-mono">
                    <span className="bg-gray-100 text-gray-700 px-1.5 py-0.5 rounded border border-gray-200 font-semibold">
                      CR {task.cr_number || '—'}
                    </span>
                    <span>•</span>
                    <span>{task.date}</span>
                  </div>
                  <p className="font-semibold text-xs text-gray-900 truncate" title={task.service}>
                    {task.service}
                  </p>
                  <p className="text-[11px] text-gray-500 truncate" title={task.company_name}>
                    {task.company_name}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setEditingEntry({
                      ...task,
                      amount: task.amount || 0,
                      status: 'Paid',
                      payment_date: getLocalTodayDate(),
                      payment_method: task.payment_method || 'Mobile Payment'
                    });
                  }}
                  className="shrink-0 px-3 py-1.5 bg-white border border-red-800/30 text-red-800 hover:bg-red-800 hover:text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <DollarSign size={13} />
                  <span>{isAr ? 'تسجيل السداد' : 'Record Payment'}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* DSR Data Table */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="table-scroll max-h-[70vh] overflow-auto">
          <table className="w-full text-start text-xs border-collapse min-w-[760px] xl:min-w-[1080px]">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-gray-500 uppercase font-semibold text-[11px] tracking-wider">
                <th className="sticky top-0 start-0 z-30 bg-gray-50 px-3 py-3.5 text-start">{isAr ? 'التاريخ' : 'Date'}</th>
                <th className="sticky top-0 z-10 bg-gray-50 px-3 py-3.5 text-start">{isAr ? 'الخدمة المنفذة' : 'Service'}</th>
                <th className="sticky top-0 z-10 bg-gray-50 px-3 py-3.5 text-start">{isAr ? 'العميل' : 'Client'}</th>
                <th className="sticky top-0 z-10 bg-gray-50 px-3 py-3.5 text-center">{isAr ? 'حالة العمل' : 'Work Status'}</th>
                <th className="sticky top-0 z-10 bg-gray-50 px-3 py-3.5 text-end">{isAr ? 'المبلغ' : 'Amount'}</th>
                <th className="sticky top-0 z-10 bg-gray-50 hidden xl:table-cell px-3 py-3.5 text-end">{isAr ? 'الحكومي' : 'Gov Fee'}</th>
                <th className="sticky top-0 z-10 bg-gray-50 px-3 py-3.5 text-end">{isAr ? 'هامش الربح' : 'Net Margin'}</th>
                <th className="sticky top-0 z-10 bg-gray-50 px-3 py-3.5 text-center">{isAr ? 'حالة السداد' : 'Payment'}</th>
                <th className="sticky top-0 z-10 bg-gray-50 hidden xl:table-cell px-3 py-3.5 text-start">{isAr ? 'ملاحظة' : 'Note'}</th>
                <th className="sticky top-0 z-10 bg-gray-50 px-3 py-3.5 text-center">{isAr ? 'الاعتماد المحاسبي' : 'Audit Status'}</th>
                <th className="sticky top-0 z-10 bg-gray-50 hidden xl:table-cell px-3 py-3.5 text-center">{isAr ? 'فاتورة Tally' : 'Tally Invoice'}</th>
                <th className="sticky top-0 end-0 z-30 bg-gray-50 px-3 py-3.5 text-center">{isAr ? 'الإجراءات' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {groupRows(filteredEntries).map((e: GroupedEntry) => (
                <tr
                  key={e.id}
                  className={`hover:bg-amber-50/40 transition-colors ${
                    e.status === 'Unpaid' ? 'bg-red-50/20' : e.status === 'Partial' ? 'bg-amber-50/20' : ''
                  }`}
                >
                  {/* Date */}
                  <td className="sticky start-0 z-[5] bg-white px-3 py-2.5 font-medium text-gray-600 whitespace-nowrap">
                    <div className="font-mono">{formatDateDMY(e.date)}</div>
                    {e.created_at && getLocalDateFromTimestamp(e.created_at) > e.date && (
                      <span
                        className="inline-block mt-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200"
                        title={isAr ? `تم الإدخال بتاريخ ${formatDateDMY(getLocalDateFromTimestamp(e.created_at))}` : `Logged on ${formatDateDMY(getLocalDateFromTimestamp(e.created_at))}`}
                      >
                        {isAr ? `أُدخل ${formatDateDMY(getLocalDateFromTimestamp(e.created_at))}` : `Logged ${formatDateDMY(getLocalDateFromTimestamp(e.created_at))}`}
                      </span>
                    )}
                  </td>

                  {/* Service */}
                  <td className="px-3 py-2.5 font-bold text-gray-900">
                    {e.parts ? (
                      <div className="space-y-1">
                        <span className="inline-block rounded bg-gray-100 px-1.5 py-0.5 text-[9px] font-bold text-gray-600">{isAr ? `${e.parts.length} خدمات · دفعة واحدة` : `${e.parts.length} services · one payment`}</span>
                        {e.parts.map(p => (
                          <div key={p.id} className="flex items-center gap-1.5 text-[11px]">
                            <span className="min-w-0 flex-1">{p.service}</span>
                            <span className="whitespace-nowrap font-mono text-[10px] text-gray-500">{p.amount.toFixed(3)}</span>
                            <button type="button" onClick={() => setEditingEntry({ ...p })} aria-label={isAr ? `تعديل ${p.service}` : `Edit ${p.service}`} className="rounded p-0.5 text-gray-400 hover:bg-blue-50 hover:text-blue-600 cursor-pointer"><Edit2 size={11} /></button>
                          </div>
                        ))}
                      </div>
                    ) : <div>{e.service}</div>}
                    {e.payment_terms && e.payment_terms !== 'Full Upfront' && (
                      <span className="text-[9px] font-semibold text-brand-dark bg-brand-dark/10 px-1.5 py-0.5 rounded inline-block mt-0.5">
                        {e.payment_terms}
                      </span>
                    )}
                  </td>

                  {/* Company Name */}
                  <td className="px-3 py-2.5 font-bold text-gray-900">
                    {e.company_name}
                    {crOfEntry(e, allClients) && (
                      <span className="block font-mono text-[10px] font-medium text-gray-500">CR {crOfEntry(e, allClients)}</span>
                    )}
                    {e.b2b_partner_name && (
                      <span className="block text-[10px] font-semibold text-purple-700">
                        via {e.b2b_partner_name}{e.partner_contact ? ` · ${e.partner_contact}` : ''}
                      </span>
                    )}
                    {e.pending_sync && (
                      <button
                        type="button"
                        onClick={() => retrySync(e)}
                        className="mt-1 block rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                      >
                        {isAr ? 'لم تتم المزامنة · إعادة المحاولة' : 'Not synced · Retry'}
                      </button>
                    )}
                  </td>

                  {/* Work Status */}
                  <td className="px-3 py-2.5 text-center whitespace-nowrap">
                    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold text-[10px] ${
                      e.work_status === 'Completed'
                        ? 'bg-blue-100 text-blue-800'
                        : e.work_status === 'Pending'
                        ? 'bg-gray-50 text-gray-700'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}>
                      {e.work_status === 'Completed' 
                        ? (isAr ? 'تم الإنجاز' : 'Delivered') 
                        : e.work_status === 'Pending' 
                        ? (isAr ? 'معلق' : 'Pending') 
                        : (isAr ? 'قيد التنفيذ' : 'In Progress')}
                    </span>
                  </td>

                  {/* Amount & Remaining Balance */}
                  <td className="px-3 py-2.5 text-end font-bold text-gray-900 whitespace-nowrap">
                    <div>OMR {e.amount.toFixed(3)}</div>
                    {e.remaining_balance && e.remaining_balance > 0 ? (
                      <div className="text-[10px] text-amber-700 font-bold bg-amber-50 rounded px-1 mt-0.5">
                        {isAr ? `متبقي: ${e.remaining_balance.toFixed(3)}` : `Bal: ${e.remaining_balance.toFixed(3)}`}
                      </div>
                    ) : null}
                  </td>

                  {/* Gov Fee */}
                  <td className="hidden xl:table-cell px-3 py-2.5 text-end text-amber-700 font-semibold whitespace-nowrap">
                    OMR {e.gov_fee.toFixed(3)}
                  </td>

                  {/* Profit */}
                  <td className="px-3 py-2.5 text-end font-bold text-emerald-600 whitespace-nowrap">
                    OMR {e.profit.toFixed(3)}
                  </td>

                  {/* Status */}
                  <td className="px-3 py-2.5 text-center">
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-full font-bold text-[10px] ${
                        e.status === 'Paid'
                          ? 'bg-emerald-500 text-white'
                          : e.status === 'Unpaid'
                            ? 'bg-red-600 text-white'
                            : 'bg-amber-400 text-gray-900'
                      }`}
                    >
                      {e.status === 'Paid' ? (isAr ? 'مدفوع' : 'Paid') : e.status === 'Unpaid' ? (isAr ? 'غير مدفوع' : 'Unpaid') : (isAr ? 'جزئي' : 'Partial')}
                    </span>
                    {e.payment_date && (
                      <div className="mt-1 font-mono text-[10px] text-gray-500">{formatDateDMY(e.payment_date)}</div>
                    )}
                    {e.payment_method && e.status !== 'Unpaid' && (
                      <div className="text-[10px] text-gray-500">{e.payment_method}</div>
                    )}
                  </td>

                  {/* Accountant Note */}
                  <td className="hidden xl:table-cell px-3 py-2.5 text-gray-600 max-w-[200px]">
                    <span className="truncate block font-serif text-[11px] text-gray-500 italic">
                      {e.accountant_note || <span className="text-gray-300 italic">—</span>}
                    </span>
                  </td>

                  {/* Accountant Audit Status (Read-only visibility from Accounts) */}
                  <td className="px-3 py-2.5 text-center whitespace-nowrap">
                    {e.verified_by_accountant ? (
                      <span className="font-mono font-bold text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded text-[11px] inline-flex items-center gap-1">
                        <ShieldCheck size={12} /> {isAr ? 'معتمد ومقفل' : 'Verified'}
                      </span>
                    ) : (
                      <span className="font-mono font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded text-[10px] inline-flex items-center gap-1">
                        <Clock size={11} /> {isAr ? 'بانتظار المحاسب' : 'Pending Audit'}
                      </span>
                    )}
                  </td>

                  {/* Tally Invoice Status (Created / Not Created) */}
                  <td className="hidden xl:table-cell px-3 py-2.5 text-center whitespace-nowrap">
                    <button
                      type="button"
                      onClick={async () => {
                        const nextVal = !e.invoice_issued;
                        const ids = partsOf(e).map(p => p.id);
                        setEntries(prev => prev.map(item => ids.includes(item.id) ? { ...item, invoice_issued: nextVal } : item));
                        for (const id of ids) await updateDSREntryAsync(id, { invoice_issued: nextVal });
                        loadData();
                      }}
                      title={isAr ? 'انقر لتحديث حالة فاتورة Tally' : 'Click to toggle Tally invoice status'}
                      className={`font-bold px-2.5 py-1 rounded-lg text-[10px] border transition cursor-pointer ${
                        e.invoice_issued
                          ? 'text-emerald-700 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                          : 'text-gray-600 bg-gray-50 border-gray-200 hover:bg-gray-200'
                      }`}
                    >
                      {e.invoice_issued
                        ? (isAr ? '✓ تم الإنشاء' : '✓ Created')
                        : (isAr ? 'لم تُنشأ' : 'Not Created')}
                    </button>
                  </td>

                  {/* Actions (Edit & Delete only) */}
                  <td className="sticky end-0 z-[5] bg-white px-3 py-2.5 text-center whitespace-nowrap">
                    <div className="flex items-center justify-center gap-1.5">
                      <button
                        onClick={() => setEditingEntry({ ...partsOf(e)[0] })}
                        className="p-1.5 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition cursor-pointer"
                        title={isAr ? 'تعديل وتخصيص البيانات' : 'Edit DSR Details'}
                      >
                        <Edit2 size={14} />
                      </button>

                      <button
                        onClick={() => setDeletingDsr(e)}
                        disabled={Boolean(e.verified_by_accountant)}
                        className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-400"
                        title={e.verified_by_accountant
                          ? (isAr ? 'اعتمده المحاسب، لا يمكن حذفه' : 'Verified by Accounts: it cannot be deleted')
                          : (isAr ? 'حذف هذا السجل نهائياً من سجلات DSR وبوابة المحاسبة' : 'Delete DSR Record (Sync with Accounts)')}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── MODAL: ADD NEW DSR ENTRY ──────────────────────────────────── */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden border border-gray-100" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="shrink-0 px-6 py-4 bg-gradient-to-r from-red-900 to-rose-900 text-white flex justify-between items-center">
              <div>
                <h3 className="text-lg font-bold">
                  {isAr ? 'تسجيل خدمة جديدة في سجل DSR' : 'Log New DSR Service'}
                </h3>
                <p className="text-xs text-rose-200 font-light">
                  {isAr ? 'العملاء الجدد يُضافون تلقائياً إلى قائمة العملاء' : 'New clients are added to the Clients list automatically'}
                </p>
              </div>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="p-2 text-rose-200 hover:text-white hover:bg-white/10 rounded-xl transition"
              >
                <X size={20} />
              </button>
            </div>

            <form ref={addFormRef} noValidate onSubmit={handleAddSubmit} onKeyDown={handleFormEnterKeyDown} className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {dsrDraft.draft && (
                <DraftBanner
                  isAr={isAr}
                  label={dsrDraft.draft.company_name}
                  onRestore={() => { setNewForm(dsrDraft.draft!); dsrDraft.dismiss(); }}
                  onDiscard={dsrDraft.clear}
                />
              )}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="col-span-2 mt-2 flex items-center gap-2 border-b border-gray-100 pb-1.5 first:mt-0">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-red-800 text-[10px] font-bold text-white">1</span>
                  <span className="text-[11px] font-bold uppercase tracking-wide text-gray-600">{isAr ? 'العميل' : 'Client'}</span>
                </div>
                {/* Company / Client Auto-fill */}
                <div className="col-span-2">
                  <label className="font-semibold text-gray-700 block mb-1">
                    {isAr ? 'اسم الشركة / العميل *' : 'Company / Client Name *'}
                  </label>
                  <ClientNameInput
                    value={newForm.company_name}
                    cr={newForm.cr_number}
                    clients={allClients}
                    isAr={isAr}
                    error={addFormErrors.company_name}
                    onChange={name => {
                      setAddFormErrors(prev => ({ ...prev, company_name: '' }));
                      handleClientSelect(name);
                    }}
                    onPick={handleClientPick}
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
                {/* Fixed 7-digit CR Box */}
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    {isAr ? 'السجل التجاري (7 أرقام ثابتة)' : 'CR Number (Fixed 7-Digits)'}
                  </label>
                  <input
                    type="text"
                    data-field="cr_number"
                    pattern="[0-9]{7}"
                    maxLength={7}
                    value={newForm.cr_number}
                    onChange={e => {
                      setAddFormErrors(prev => ({ ...prev, cr_number: '' }));
                      setNewForm({ ...newForm, cr_number: e.target.value.replace(/\D/g, '') });
                    }}
                    placeholder="1454255"
                    className={`w-full p-2.5 bg-gray-50 border rounded-xl outline-none focus:border-red-700 font-mono font-bold tracking-widest ${addFormErrors.cr_number ? 'border-red-500 ring-1 ring-red-400' : 'border-gray-200'}`}
                  />
                  {addFormErrors.cr_number ? (
                    <p className="text-[11px] font-bold text-red-600 mt-1">{addFormErrors.cr_number}</p>
                  ) : (
                    <span className="text-[10px] text-gray-400 mt-0.5 block">
                      {isAr ? 'أدخل 7 أرقام (مثال: 1475532)' : '7 numeric digits (e.g. 1475532)'}
                    </span>
                  )}
                  {(() => {
                    const h = crHint(newForm.company_name, newForm.cr_number, allClients, isAr);
                    return h ? <span className={`text-[10px] font-bold mt-0.5 block ${h.tone === 'green' ? 'text-emerald-600' : h.tone === 'amber' ? 'text-amber-600' : 'text-blue-600'}`}>{h.text}</span> : null;
                  })()}
                </div>

                {/* Service Date */}
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'تاريخ الخدمة' : 'Service Date'}</label>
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
                    className={`w-full p-2.5 bg-gray-50 border rounded-xl outline-none focus:border-red-700 font-medium ${addFormErrors.date ? 'border-red-500 ring-1 ring-red-400' : 'border-gray-200'}`}
                    required
                  />
                  {addFormErrors.date && <p className="text-[11px] font-bold text-red-600 mt-1">{addFormErrors.date}</p>}
                  {newForm.date && newForm.date < todayStr && (
                    <span className="text-[10px] font-semibold text-amber-700 mt-1 block">
                      {isAr ? 'تسجيل بتاريخ سابق (متأخر)' : 'Backdated service date'}
                    </span>
                  )}
                </div>

                {/* Assigned Staff */}
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'الموظف المنفذ' : 'Assigned Staff'}</label>
                  <input
                    type="text"
                    disabled
                    value={employeeName}
                    className="w-full p-2.5 bg-gray-100 border border-gray-200 rounded-xl font-bold text-gray-700 cursor-not-allowed"
                  />
                </div>

                <div className="col-span-2 mt-2 flex items-center gap-2 border-b border-gray-100 pb-1.5 first:mt-0">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-red-800 text-[10px] font-bold text-white">2</span>
                  <span className="text-[11px] font-bold uppercase tracking-wide text-gray-600">{isAr ? 'الخدمة' : 'Service'}</span>
                </div>
                {/* Service */}
                <div className="col-span-2">
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'نوع الخدمة / الإنجاز *' : 'Service *'}</label>
                  <ServiceSelect
                    isAr={isAr}
                    preferDept={effectiveDeptId}
                    value={newForm.service === '__custom__' ? '' : newForm.service}
                    invalid={Boolean(addFormErrors.service)}
                    onChange={service => {
                      setAddFormErrors(prev => ({ ...prev, service: '' }));
                      setNewForm(prev => ({ ...prev, service, tax_year: taxServiceKind(service) ? (prev.tax_year || defaultTaxYear(taxServiceKind(service))) : '', tax_quarters: taxServiceKind(service) === 'vat' ? prev.tax_quarters : [] }));
                    }}
                  />
                  {addFormErrors.service && <p className="text-[11px] font-bold text-red-600 mt-1">{addFormErrors.service}</p>}
                </div>

                <TaxPeriodFields
                  isAr={isAr}
                  service={newForm.service}
                  year={newForm.tax_year}
                  quarters={newForm.tax_quarters}
                  onChange={v => { setAddFormErrors(prev => ({ ...prev, service: '' })); setNewForm(prev => ({ ...prev, ...v })); }}
                />

                <WorkLinkSelect
                  isAr={isAr}
                  className="col-span-2"
                  clientId={(findExactClient(newForm.company_name, newForm.cr_number, allClients) || findOnlyClientByName(newForm.company_name, allClients))?.id}
                  service={newForm.service}
                  value={workId}
                  onChange={setWorkId}
                  suggest
                />

                <ExtraServices
                  isAr={isAr}
                  preferDept={effectiveDeptId}
                  extras={extraServices}
                  onChange={next => { setAddFormErrors(prev => ({ ...prev, extra_services: '' })); setExtraServices(next); }}
                  firstAmount={Number(newForm.amount) || 0}
                  error={addFormErrors.extra_services}
                />

                {/* Work Execution Status */}
                <div className="col-span-2">
                  <label className="font-semibold text-gray-700 block mb-1">
                    {isAr ? 'حالة إنجاز العمل' : 'Work Execution Status'}
                  </label>
                  <select
                    value={newForm.work_status}
                    onChange={e => setNewForm({ ...newForm, work_status: e.target.value as any })}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700 font-medium"
                  >
                    <option value="Pending">{isAr ? 'معلق / بانتظار العقد (Pending)' : 'Work Pending'}</option>
                    <option value="In Progress">{isAr ? 'قيد التنفيذ (In Progress)' : 'In Progress'}</option>
                    <option value="Completed">{isAr ? 'تم الإنجاز والتسليم (Completed)' : 'Completed & Delivered'}</option>
                  </select>
                </div>

                <div className="col-span-2 mt-2 flex items-center gap-2 border-b border-gray-100 pb-1.5 first:mt-0">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-red-800 text-[10px] font-bold text-white">3</span>
                  <span className="text-[11px] font-bold uppercase tracking-wide text-gray-600">{isAr ? 'المبلغ وشروط السداد' : 'Amount & payment terms'}</span>
                </div>
                {/* Payment Schedule & Terms */}
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    {isAr ? 'جدول وطريقة السداد' : 'Payment Terms & Schedule'}
                  </label>
                  <select
                    value={newForm.payment_terms}
                    onChange={e => {
                      const terms = e.target.value as any;
                      setNewForm(prev => {
                        let newStatus = prev.status;
                        let newAmt = prev.amount;
                        if (terms === 'Post-Work') {
                          newStatus = 'Unpaid';
                          newAmt = 0;
                        } else if (terms === 'Advance Payment') {
                          newStatus = 'Partial';
                          newAmt = Number((prev.total_agreed_amount / 2).toFixed(3));
                        } else if (terms === 'Full Upfront') {
                          newStatus = 'Paid';
                          newAmt = prev.total_agreed_amount;
                        }
                        return { ...prev, payment_terms: terms, status: newStatus, amount: newAmt };
                      });
                    }}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700 font-medium"
                  >
                    <option value="Full Upfront">{isAr ? 'دفع كامل مقدماً (Full Upfront)' : 'Full Upfront'}</option>
                    <option value="Advance Payment">{isAr ? 'دفعة مقدمة + الباقي بعد العمل (Advance)' : 'Advance Payment'}</option>
                    <option value="Milestone (3-Parts)">{isAr ? 'أقساط على 3 دفعات (3-Stage Milestones)' : '3-Stage Milestones'}</option>
                    <option value="Quarterly">{isAr ? 'سداد ربع سنوي (Quarterly Retainer)' : 'Quarterly Retainer'}</option>
                    <option value="Post-Work">{isAr ? 'الدفع بعد إنجاز وتسليم العمل (Post-Work)' : 'Post-Delivery (After Work)'}</option>
                  </select>
                </div>

                {/* Status */}
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'حالة السداد' : 'Payment Status'}</label>
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-gray-100 p-1">
                    {([
                      ['Paid', isAr ? 'مدفوع' : 'Paid', 'text-emerald-700'],
                      ['Partial', isAr ? 'جزئي' : 'Partial', 'text-amber-700'],
                      ['Unpaid', isAr ? 'غير مدفوع' : 'Unpaid', 'text-red-700'],
                    ] as const).map(([val, label, tone]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setNewForm(prev => ({ ...prev, status: val }))}
                        className={`rounded-lg px-2 py-1.5 text-[11px] font-bold transition cursor-pointer ${newForm.status === val ? `bg-white shadow-sm ${tone}` : 'text-gray-500 hover:text-gray-800'}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Milestone / Installment details if applicable */}
                {newForm.payment_terms !== 'Full Upfront' && (
                  <div className="col-span-2 grid grid-cols-3 gap-2 p-3 bg-amber-50/70 rounded-xl border border-amber-200">
                    <div>
                      <label className="text-[10px] font-bold text-gray-600 block mb-0.5">
                        {isAr ? 'إجمالي قيمة العقد (ر.ع)' : 'Contract Value (OMR)'}
                      </label>
                      <NumericInput
                        data-field="total_agreed_amount"
                        step="0.001"
                        min="0"
                        value={newForm.total_agreed_amount}
                        onValueChange={val => {
                          setAddFormErrors(prev => ({ ...prev, total_agreed_amount: '' }));
                          setNewForm(prev => ({
                            ...prev,
                            total_agreed_amount: val,
                            remaining_balance: Math.max(0, val - prev.amount)
                          }));
                        }}
                        placeholder="0.000"
                        className={`w-full p-2 bg-white border rounded-lg text-xs font-bold text-gray-900 ${addFormErrors.total_agreed_amount ? 'border-red-500 ring-1 ring-red-400' : 'border-gray-200'}`}
                      />
                      {addFormErrors.total_agreed_amount && <p className="text-[10px] font-bold text-red-600 mt-0.5">{addFormErrors.total_agreed_amount}</p>}
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-gray-600 block mb-0.5">
                        {isAr ? 'المدفوع حالياً (ر.ع)' : 'Paid Now (OMR)'}
                      </label>
                      <NumericInput
                        step="0.001"
                        min="0"
                        value={newForm.amount}
                        onValueChange={val => {
                          setAddFormErrors(prev => ({ ...prev, amount: '' }));
                          setNewForm(prev => ({
                            ...prev,
                            amount: val,
                            remaining_balance: Math.max(0, prev.total_agreed_amount - val)
                          }));
                        }}
                        placeholder="0.000"
                        className="w-full p-2 bg-white border border-gray-200 rounded-lg text-xs font-bold text-emerald-700"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-gray-600 block mb-0.5">
                        {isAr ? 'المتبقي المستحق (ر.ع)' : 'Remaining Balance'}
                      </label>
                      <div className="w-full p-2 bg-amber-100/60 border border-amber-200 rounded-lg text-xs font-black text-amber-800">
                        OMR {Math.max(0, newForm.total_agreed_amount - (newForm.status === 'Paid' ? newForm.amount : (newForm.status === 'Partial' ? newForm.amount : 0))).toFixed(3)}
                      </div>
                    </div>
                  </div>
                )}

                {/* Amount */}
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    {extraServices.length
                      ? (isAr ? 'مبلغ الخدمة الأولى (ر.ع) *' : 'Amount of the first service (OMR) *')
                      : newForm.payment_terms === 'Full Upfront' 
                      ? (isAr ? 'المبلغ الإجمالي (ر.ع) *' : 'Total Amount (OMR) *')
                      : (isAr ? 'المبلغ المحصل الآن (ر.ع) *' : 'Collected Now (OMR) *')}
                  </label>
                  <NumericInput
                    data-field="amount"
                    step="0.001"
                    min="0"
                    value={newForm.amount}
                    onValueChange={val => {
                      setAddFormErrors(prev => ({ ...prev, amount: '' }));
                      setNewForm(prev => ({
                        ...prev,
                        amount: val,
                        total_agreed_amount: prev.payment_terms === 'Full Upfront' ? val : prev.total_agreed_amount
                      }));
                    }}
                    placeholder="0.000"
                    className={`w-full p-2.5 bg-gray-50 border rounded-xl outline-none focus:border-red-700 font-bold text-blue-700 ${addFormErrors.amount ? 'border-red-500 ring-1 ring-red-400' : 'border-gray-200'}`}
                    required
                  />
                  {addFormErrors.amount && <p className="text-[11px] font-bold text-red-600 mt-1">{addFormErrors.amount}</p>}
                </div>

                {/* Gov Fee */}
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'الرسوم الحكومية (ر.ع)' : 'Government Fee (OMR)'}</label>
                  <NumericInput
                    step="0.001"
                    min="0"
                    value={newForm.gov_fee}
                    onValueChange={val => setNewForm(prev => ({ ...prev, gov_fee: val }))}
                    placeholder="0.000"
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700 font-bold text-amber-700"
                  />
                </div>

                {/* Live summary */}
                {(() => {
                  const collected = newForm.status === 'Unpaid' ? 0 : Number(newForm.amount) || 0;
                  const contract = Number(newForm.total_agreed_amount) || Number(newForm.amount) || 0;
                  const balance = newForm.payment_terms === 'Full Upfront' && newForm.status === 'Paid' ? 0 : Math.max(0, contract - collected);
                  const net = (newForm.status === 'Unpaid' ? balance : Number(newForm.amount) || 0) - (Number(newForm.gov_fee) || 0);
                  const cell = (label: string, val: number, tone: string) => (
                    <div className="rounded-xl bg-white px-3 py-2 border border-gray-100">
                      <div className="text-[10px] font-semibold text-gray-500">{label}</div>
                      <div className={`text-sm font-black ${tone}`}>{val.toFixed(3)}</div>
                    </div>
                  );
                  return (
                    <div className="col-span-2 rounded-2xl border border-gray-200 bg-gray-50 p-2">
                      <div className="grid grid-cols-4 gap-2">
                        {cell(isAr ? 'المحصّل' : 'Collected', collected, 'text-blue-700')}
                        {cell(isAr ? 'رسوم حكومية' : 'Gov. fee', Number(newForm.gov_fee) || 0, 'text-amber-700')}
                        {cell(isAr ? 'صافي الربح' : 'Net profit', net, net < 0 ? 'text-red-700' : 'text-emerald-700')}
                        {cell(isAr ? 'المتبقي' : 'Balance due', balance, balance > 0 ? 'text-red-700' : 'text-gray-700')}
                      </div>
                      <p className="mt-1.5 px-1 text-[10px] text-gray-400">{isAr ? 'بالريال العماني — تُحسب تلقائياً' : 'OMR — calculated automatically'}</p>
                    </div>
                  );
                })()}

                {newForm.status !== 'Unpaid' && (<>
                <div className="col-span-2 mt-2 flex items-center gap-2 border-b border-gray-100 pb-1.5 first:mt-0">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-red-800 text-[10px] font-bold text-white">4</span>
                  <span className="text-[11px] font-bold uppercase tracking-wide text-gray-600">{isAr ? 'تفاصيل الدفع' : 'Payment details'}</span>
                </div>
                {/* Payment Method */}
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'طريقة الدفع' : 'Payment Method'}</label>
                  <select
                    value={newForm.payment_method}
                    onChange={e => setNewForm({ ...newForm, payment_method: e.target.value as any })}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700 font-medium"
                  >
                    <option value="Mobile Payment">{isAr ? 'دفع بالهاتف (Mobile Payment)' : 'Mobile Payment'}</option>
                    <option value="POS">{isAr ? 'جهاز نقاط البيع (POS Terminal)' : 'POS Terminal'}</option>
                    <option value="Bank transfer">{isAr ? 'تحويل بنكي (Bank Transfer)' : 'Bank transfer'}</option>
                    <option value="Cash">{isAr ? 'نقداً (Cash)' : 'Cash'}</option>
                  </select>
                </div>

                {/* Payment Date */}
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    {isAr ? 'تاريخ السداد / التحويل' : 'Payment Date'}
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

                {/* Payment Reference */}
                <div className="col-span-2">
                  <label className="font-semibold text-gray-700 block mb-1">
                    {isAr ? 'مرجع التحويل / الإيصال' : 'Payment Reference / Ref'}
                  </label>
                  <input
                    type="text"
                    value={newForm.payment_reference || ''}
                    onChange={e => setNewForm({ ...newForm, payment_reference: e.target.value })}
                    placeholder={isAr ? 'رقم الإيصال أو مرجع التحويل...' : 'Receipt # or TXN ref...'}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700 font-mono text-xs"
                  />
                </div>

                </>)}
                <div className="col-span-2 mt-2 flex items-center gap-2 border-b border-gray-100 pb-1.5 first:mt-0">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-red-800 text-[10px] font-bold text-white">5</span>
                  <span className="text-[11px] font-bold uppercase tracking-wide text-gray-600">{isAr ? 'ملاحظات والفاتورة' : 'Notes & invoicing'}</span>
                </div>
                {/* Note */}
                <div className="col-span-2">
                  <label className="font-semibold text-gray-700 block mb-1">
                    {isAr ? 'ملاحظة للمحاسب' : 'Note for Accountant'}
                  </label>
                  <input
                    type="text"
                    value={newForm.accountant_note}
                    onChange={e => setNewForm({ ...newForm, accountant_note: e.target.value })}
                    placeholder={isAr ? 'أي ملاحظات خاصة أو رقم مرجع الإيصال...' : 'Any special notes or transaction ref...'}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700"
                  />
                </div>

                {/* Tally Invoice Issued Option */}
                <div className="col-span-2">
                  <label className="flex items-center justify-between gap-3 p-3 bg-gray-50 hover:bg-gray-100/70 border border-gray-200 rounded-xl cursor-pointer select-none transition">
                    <div>
                      <span className="text-xs font-bold text-gray-900 block">
                        {isAr ? 'هل تم إصدار فاتورة Tally؟' : 'Tally Invoice Issued?'}
                      </span>
                      <span className="text-[10px] text-gray-500">
                        {isAr ? 'حدد هذا الخيار إذا تم إنشاء الفاتورة في برنامج Tally' : 'Tick if invoice has already been created in Tally'}
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={newForm.invoice_issued}
                      onChange={e => setNewForm({ ...newForm, invoice_issued: e.target.checked })}
                      className="w-4 h-4 accent-red-800 rounded cursor-pointer"
                    />
                  </label>
                </div>
              </div>

              {Object.values(addFormErrors).some(Boolean) && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-bold text-red-700">
                  {Object.values(addFormErrors).find(Boolean)}
                </div>
              )}
              </div>

              {unpaidMatch && (
                <div className="shrink-0 border-t border-amber-200 bg-amber-50 px-6 py-3 text-xs text-amber-900">
                  <p className="font-semibold">
                    {isAr
                      ? `يوجد قيد غير مدفوع لـ ${unpaidMatch.company_name} (${unpaidMatch.service}) بتاريخ ${unpaidMatch.date} بمبلغ ${Number(unpaidMatch.amount || 0).toFixed(3)} ر.ع`
                      : `${unpaidMatch.company_name} has an unpaid ${unpaidMatch.service} entry dated ${unpaidMatch.date} (OMR ${Number(unpaidMatch.amount || 0).toFixed(3)}).`}
                  </p>
                  <p className="mt-0.5">{isAr ? 'هل هذا سداد لذلك القيد أم عمل جديد؟' : 'Is this the payment for that entry, or new work?'}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" onClick={recordPaymentOnExisting} className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700 cursor-pointer">
                      {isAr ? 'سجّل السداد على ذلك القيد' : 'Record payment on that entry'}
                    </button>
                    <button type="button" onClick={saveAsNewWork} className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold hover:bg-amber-100 cursor-pointer">
                      {isAr ? 'هذا عمل جديد' : 'This is new work'}
                    </button>
                  </div>
                </div>
              )}

              <div className="shrink-0 flex items-center justify-end gap-3 px-6 py-3 border-t border-gray-100 bg-white">
                <label className="me-auto flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer select-none">
                  <input type="checkbox" checked={alsoCreateTask} onChange={e => setAlsoCreateTask(e.target.checked)} className="w-4 h-4 accent-[#A11212] cursor-pointer" />
                  {isAr ? 'إنشاء مهمة أيضاً' : 'Also create a task'}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setAddFormErrors({});
                    setIsAddModalOpen(false);
                  }}
                  className="px-4 py-2.5 text-gray-600 hover:bg-gray-100 rounded-xl text-xs font-semibold"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingAdd}
                  className="px-6 py-2.5 bg-red-800 hover:bg-red-900 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-lg transition flex items-center gap-2 cursor-pointer"
                >
                  <Send size={15} />
                  {isSubmittingAdd
                    ? (isAr ? 'جاري الحفظ...' : 'Saving...')
                    : (isAr ? 'تسجيل وإرسال للمحاسبة' : 'Submit & Sync with Accounts')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL: 1-CLICK CUSTOM EDIT DSR ENTRY ───────────────────────── */}
      {editingEntry && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl overflow-hidden border border-gray-100" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="p-6 bg-gradient-to-r from-red-900 to-rose-900 text-white flex justify-between items-center">
              <div>
                <h3 className="text-lg font-bold">
                  {isAr ? 'تعديل وتخصيص قيد DSR' : 'Edit & Customize DSR Entry'}
                </h3>
                <p className="text-xs text-rose-200 font-light">
                  {editingEntry.service} • {editingEntry.company_name}
                </p>
              </div>
              <button
                onClick={() => setEditingEntry(null)}
                className="p-2 text-rose-200 hover:text-white hover:bg-white/10 rounded-xl transition"
              >
                <X size={20} />
              </button>
            </div>

            <form noValidate onSubmit={handleSaveEdit} onKeyDown={handleFormEnterKeyDown} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3 text-xs">
                {/* Service Date (Editable unless already verified & locked by Accountant) */}
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    {isAr ? 'تاريخ الخدمة' : 'Service Date'}
                  </label>
                  <DateDMYInput
                    data-field="date"
                    max={todayStr}
                    disabled={Boolean(editingEntry.verified_by_accountant)}
                    value={editingEntry.date}
                    onChange={d => {
                      setEditFormErrors(prev => ({ ...prev, date: '' }));
                      setEditingEntry(prev => prev ? ({
                        ...prev,
                        date: d,
                        payment_date: prev.payment_date === prev.date ? d : prev.payment_date
                      }) : prev);
                    }}
                    className={`w-full p-2.5 border rounded-xl outline-none focus:border-red-700 font-medium ${
                      editingEntry.verified_by_accountant ? 'bg-gray-100 text-gray-500 cursor-not-allowed border-gray-200' : (editFormErrors.date ? 'bg-gray-50 border-red-500 ring-1 ring-red-400' : 'bg-gray-50 border-gray-200')
                    }`}
                    required
                  />
                  {editFormErrors.date && <p className="text-[11px] font-bold text-red-600 mt-1">{editFormErrors.date}</p>}
                  {editingEntry.verified_by_accountant && (
                    <span className="text-[10px] font-semibold text-emerald-700 mt-1 block">
                      {isAr ? 'مقفل بعد اعتماد المحاسب' : 'Locked after Accountant verification'}
                    </span>
                  )}
                </div>

                {/* Service Name (Editable / Custom) */}
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    {isAr ? 'اسم الخدمة (يمكن تعديلها وتخصيصها)' : 'Service Deliverable Name (Customizable)'}
                  </label>
                  <ServiceSelect
                    isAr={isAr}
                    preferDept={effectiveDeptId}
                    value={editingEntry.service}
                    invalid={Boolean(editFormErrors.service)}
                    onChange={service => {
                      setEditFormErrors(prev => ({ ...prev, service: '' }));
                      setEditingEntry(prev => (prev ? { ...prev, service } : null));
                    }}
                  />
                  {editFormErrors.service && <p className="text-[11px] font-bold text-red-600 mt-1">{editFormErrors.service}</p>}
                </div>

                <WorkLinkSelect
                  isAr={isAr}
                  clientId={editingEntry.client_id || findOnlyClientByName(editingEntry.company_name, allClients)?.id}
                  service={editingEntry.service}
                  value={editingEntry.service_id || ''}
                  onChange={id => setEditingEntry(prev => (prev ? { ...prev, service_id: id } : null))}
                />

                {/* Work Execution Status */}
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    {isAr ? 'حالة إنجاز العمل' : 'Work Execution Status'}
                  </label>
                  <select
                    value={editingEntry.work_status || 'In Progress'}
                    onChange={e => setEditingEntry({ ...editingEntry, work_status: e.target.value as any })}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700 font-medium"
                  >
                    <option value="Pending">{isAr ? 'معلق / بانتظار العقد' : 'Work Pending'}</option>
                    <option value="In Progress">{isAr ? 'قيد التنفيذ' : 'In Progress'}</option>
                    <option value="Completed">{isAr ? 'تم الإنجاز والتسليم' : 'Completed & Delivered'}</option>
                  </select>
                </div>

                {/* Payment Schedule & Terms */}
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    {isAr ? 'جدول وطريقة السداد' : 'Payment Terms & Schedule'}
                  </label>
                  <select
                    value={editingEntry.payment_terms || 'Full Upfront'}
                    onChange={e => setEditingEntry({ ...editingEntry, payment_terms: e.target.value as any })}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700 font-medium"
                  >
                    <option value="Full Upfront">{isAr ? 'دفع كامل مقدماً' : 'Full Upfront'}</option>
                    <option value="Advance Payment">{isAr ? 'دفعة مقدمة + الباقي بعد العمل' : 'Advance Payment'}</option>
                    <option value="Milestone (3-Parts)">{isAr ? 'أقساط على 3 دفعات' : '3-Stage Milestones'}</option>
                    <option value="Quarterly">{isAr ? 'سداد ربع سنوي' : 'Quarterly Retainer'}</option>
                    <option value="Post-Work">{isAr ? 'الدفع بعد إنجاز العمل' : 'Post-Delivery (After Work)'}</option>
                  </select>
                </div>

                {/* Contract Value & Remaining Balance */}
                <div className="col-span-2 grid grid-cols-2 gap-2 p-3 bg-amber-50/70 rounded-xl border border-amber-200">
                  <div>
                    <label className="text-[10px] font-bold text-gray-600 block mb-0.5">
                      {isAr ? 'إجمالي قيمة العقد (ر.ع)' : 'Contract Value (OMR)'}
                    </label>
                    <NumericInput
                      step="0.001"
                      min="0"
                      value={editingEntry.total_agreed_amount ?? editingEntry.amount}
                      onValueChange={val => {
                        setEditingEntry({
                          ...editingEntry,
                          total_agreed_amount: val,
                          ...(editingEntry.status === 'Unpaid' ? { amount: val } : {}),
                          remaining_balance: editingEntry.status === 'Unpaid' ? val : Math.max(0, val - editingEntry.amount)
                        });
                      }}
                      placeholder="0.000"
                      className="w-full p-2 bg-white border border-gray-200 rounded-lg text-xs font-bold text-gray-900"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-gray-600 block mb-0.5">
                      {isAr ? 'المتبقي المستحق (ر.ع)' : 'Remaining Balance'}
                    </label>
                    <div className="w-full p-2 bg-amber-100/60 border border-amber-200 rounded-lg text-xs font-black text-amber-800">
                      OMR {Math.max(0, (editingEntry.total_agreed_amount || editingEntry.amount) - (editingEntry.status === 'Paid' ? editingEntry.amount : (editingEntry.status === 'Partial' ? editingEntry.amount : 0))).toFixed(3)}
                    </div>
                  </div>
                </div>

                <PartnerFields
                  isAr={isAr}
                  disabled={Boolean(editingEntry.verified_by_accountant)}
                  partnerId={editingEntry.b2b_partner_id || ''}
                  partnerName={editingEntry.b2b_partner_name || ''}
                  contact={editingEntry.partner_contact || ''}
                  onChange={value => setEditingEntry(prev => prev ? { ...prev, ...value } : null)}
                />

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    {isAr ? 'السجل التجاري (7 أرقام)' : 'CR Number (7 Digits)'}
                  </label>
                  <input
                    type="text"
                    data-field="cr_number"
                    maxLength={7}
                    value={editingEntry.cr_number}
                    onChange={e => {
                      setEditFormErrors(prev => ({ ...prev, cr_number: '' }));
                      setEditingEntry({ ...editingEntry, cr_number: e.target.value.replace(/\D/g, '') });
                    }}
                    className={`w-full p-2.5 bg-gray-50 border rounded-xl outline-none focus:border-red-700 font-mono font-bold ${editFormErrors.cr_number ? 'border-red-500 ring-1 ring-red-400' : 'border-gray-200'}`}
                  />
                  {editFormErrors.cr_number && <p className="text-[11px] font-bold text-red-600 mt-1">{editFormErrors.cr_number}</p>}
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    {editingEntry.status === 'Unpaid'
                      ? (isAr ? 'المبلغ المستحق (ر.ع)' : 'Amount Due (OMR)')
                      : (isAr ? 'المبلغ المحصل الآن (ر.ع)' : 'Collected Now (OMR)')}
                  </label>
                  <NumericInput
                    data-field="amount"
                    step="0.001"
                    min="0"
                    value={editingEntry.amount}
                    onValueChange={val => {
                      setEditFormErrors(prev => ({ ...prev, amount: '' }));
                      setEditingEntry({ ...editingEntry, amount: val });
                    }}
                    placeholder="0.000"
                    className={`w-full p-2.5 bg-gray-50 border rounded-xl outline-none focus:border-red-700 font-bold text-blue-700 ${editFormErrors.amount ? 'border-red-500 ring-1 ring-red-400' : 'border-gray-200'}`}
                    required
                  />
                  {editFormErrors.amount && <p className="text-[11px] font-bold text-red-600 mt-1">{editFormErrors.amount}</p>}
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'الرسوم الحكومية (ر.ع)' : 'Gov Fee (OMR)'}</label>
                  <NumericInput
                    step="0.001"
                    min="0"
                    value={editingEntry.gov_fee}
                    onValueChange={val => setEditingEntry({ ...editingEntry, gov_fee: val })}
                    placeholder="0.000"
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700 font-bold text-amber-700"
                  />
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'صافي الربح' : 'Net Margin'}</label>
                  <div className="w-full p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl font-bold text-emerald-700">
                    OMR {(editingEntry.amount - editingEntry.gov_fee).toFixed(3)}
                  </div>
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'حالة السداد' : 'Payment Status'}</label>
                  <select
                    value={editingEntry.status}
                    onChange={e => {
                      const status = e.target.value as DSREntry['status'];
                      const saved = entries.find(x => x.id === editingEntry.id);
                      const owed = Number(saved?.remaining_balance) || 0;
                      // Part-paid to Paid: show the full amount as collected, and undo it if changed back
                      let amount = editingEntry.amount;
                      if (saved?.status === 'Partial' && owed > 0) {
                        const full = Number((Number(saved.amount) + owed).toFixed(3));
                        if (status === 'Paid' && amount === saved.amount) amount = full;
                        else if (status !== 'Paid' && amount === full) amount = saved.amount;
                      }
                      setEditingEntry({ ...editingEntry, status, amount });
                    }}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700 font-medium"
                  >
                    <option value="Paid">{isAr ? 'مدفوع (Paid)' : 'Paid'}</option>
                    <option value="Partial">{isAr ? 'جزئي / دفعة (Partial)' : 'Partial / Advance'}</option>
                    <option value="Unpaid">{isAr ? 'غير مدفوع (Unpaid)' : 'Unpaid'}</option>
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'طريقة الدفع' : 'Payment Method'}</label>
                  <select
                    value={editingEntry.payment_method}
                    onChange={e => setEditingEntry({ ...editingEntry, payment_method: e.target.value as any })}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700 font-medium"
                  >
                    <option value="Mobile Payment">{isAr ? 'دفع بالهاتف' : 'Mobile Payment'}</option>
                    <option value="POS">{isAr ? 'جهاز نقاط البيع (POS)' : 'POS Terminal'}</option>
                    <option value="Bank transfer">{isAr ? 'تحويل بنكي' : 'Bank transfer'}</option>
                    <option value="Cash">{isAr ? 'نقداً' : 'Cash'}</option>
                  </select>
                </div>

                {/* Payment Date */}
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    {isAr ? 'تاريخ السداد / التحويل' : 'Payment Date'}
                  </label>
                  <DateDMYInput
                    data-field="payment_date"
                    value={editingEntry.payment_date || ''}
                    onChange={d => {
                      setEditFormErrors(prev => ({ ...prev, payment_date: '' }));
                      setEditingEntry({ ...editingEntry, payment_date: d });
                    }}
                    className={`w-full p-2.5 bg-gray-50 border rounded-xl outline-none focus:border-red-700 font-medium ${editFormErrors.payment_date ? 'border-red-500 ring-1 ring-red-400' : 'border-gray-200'}`}
                  />
                  {editFormErrors.payment_date && <p className="text-[11px] font-bold text-red-600 mt-1">{editFormErrors.payment_date}</p>}
                </div>

                {/* Payment Reference */}
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    {isAr ? 'مرجع التحويل / الإيصال' : 'Payment Reference / Ref'}
                  </label>
                  <input
                    type="text"
                    value={editingEntry.payment_reference || ''}
                    onChange={e => setEditingEntry({ ...editingEntry, payment_reference: e.target.value })}
                    placeholder={isAr ? 'رقم الإيصال أو مرجع التحويل...' : 'Receipt # or TXN ref...'}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700 font-mono text-xs"
                  />
                </div>

                <div className="col-span-2">
                  <label className="font-semibold text-gray-700 block mb-1">{isAr ? 'الملاحظة' : 'Note'}</label>
                  <input
                    type="text"
                    value={editingEntry.accountant_note || ''}
                    onChange={e => setEditingEntry({ ...editingEntry, accountant_note: e.target.value })}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-red-700"
                  />
                </div>
              </div>

              {Object.values(editFormErrors).some(Boolean) && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-bold text-red-700">
                  {Object.values(editFormErrors).find(Boolean)}
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => {
                    setEditFormErrors({});
                    setEditingEntry(null);
                  }}
                  className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-xl text-xs font-semibold"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingEdit}
                  className="px-6 py-2.5 bg-red-800 hover:bg-red-900 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-lg transition cursor-pointer"
                >
                  {isSubmittingEdit
                    ? (isAr ? 'جاري الحفظ...' : 'Saving...')
                    : (isAr ? 'حفظ التعديلات' : 'Save Changes')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL: CONFIRM DELETE DSR RECORD ───────────────────────────── */}
      {deletingDsr && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-md z-[70] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-red-100 text-center space-y-5 animate-in fade-in duration-200" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="w-16 h-16 rounded-2xl bg-red-50 text-red-700 flex items-center justify-center mx-auto border border-red-100">
              <Trash2 size={32} />
            </div>

            <div className="space-y-1">
              <h3 className="text-lg font-black text-gray-900">
                {isAr ? 'تأكيد حذف سجل DSR' : 'Delete DSR Record'}
              </h3>
              <p className="text-xs text-gray-500 font-medium">
                {isAr
                  ? 'سيتم حذف هذا السجل نهائياً ومزامنته فوراً للإزالة من بوابة الموظف وبوابة المحاسب.'
                  : 'This record will be permanently deleted and immediately removed from both the Employee & Accounts portals.'}
              </p>
            </div>

            <div className="p-3.5 bg-gray-50 rounded-2xl border border-gray-150 text-xs text-start space-y-1.5">
              <div className="flex justify-between">
                <span className="text-gray-400 font-medium">{isAr ? 'الخدمة:' : 'Service:'}</span>
                <span className="font-bold text-gray-800">{deletingDsr.service}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400 font-medium">{isAr ? 'الشركة / العميل:' : 'Company:'}</span>
                <span className="font-bold text-gray-800">{deletingDsr.company_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400 font-medium">{isAr ? 'المبلغ:' : 'Amount:'}</span>
                <span className="font-bold text-[#A11212]">OMR {deletingDsr.amount}</span>
              </div>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeletingDsr(null)}
                className="flex-1 py-3 text-xs font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl transition"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteDSR}
                disabled={isDeletingDsr}
                className="flex-1 py-3 text-xs font-black text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-md transition flex items-center justify-center gap-1.5"
              >
                {isDeletingDsr ? (
                  <>
                    <RefreshCw size={14} className="animate-spin" />
                    <span>{isAr ? 'جاري الحذف...' : 'Deleting...'}</span>
                  </>
                ) : (
                  <>
                    <Trash2 size={14} />
                    <span>{isAr ? 'تأكيد الحذف' : 'Confirm Delete'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Excel Import Modal */}
      <DSRExcelImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImported={loadData}
        existingEntries={entries}
        isAr={isAr}
        defaultEmployeeName={employeeName}
        defaultEmployeeId={user?.id}
        defaultDepartmentId={effectiveDeptId}
        lockEmployeeToCurrent={role !== 'manager'}
      />

    </div>
  );
}
