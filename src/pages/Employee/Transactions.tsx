import PeriodPicker from '../../components/common/PeriodPicker';
import { periodSuffix, taxServiceKind, defaultTaxYear } from '../../utils/taxPeriod';
import { ServiceSelect } from '../../components/common/ServicePicker';
import React, { useState, useEffect, useCallback, useMemo, useDeferredValue, useRef } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import {
  Briefcase,
  Clock,
  CheckCircle2,
  AlertTriangle,
  PlayCircle,
  Calendar,
  ChevronDown,
  Search,
  DollarSign,
  PlusCircle,
  CreditCard,
  X,
  FileText,
  Send,
  Sparkles,
  ArrowRight,
  Receipt,
  Filter,
  Check,
  List,
  Edit,
  Ban,
  Plus,
  RotateCcw,
  Undo2,
  Hourglass
} from 'lucide-react';
import { linkLooseDSRLines, type LooseLine } from '../../utils/dsrWorks';
import { addDSREntry, autoCreateDSREntryFromTask, getLocalTodayDate, getDSREntries, recordWorkPayment, updateDSREntry, dsrCollectedAmount } from '../../utils/dsrSync';
import { normalizeDepartmentId, isServiceMatchingDepartment, getDepartmentServicesList } from '../../utils/departmentScoping';
import { loadStaff, sendWorkNotices, type StaffMember } from '../../utils/assignWork';
import { WAIT_REASONS, FOLLOW_UP_DAYS, clientAnswered, needsFollowUp, reasonOf, endWaiting, isWaiting, reasonText, signedDraftMessage, startWaiting, waitingDays } from '../../utils/workWaiting';
import { waLink } from '../../utils/whatsapp';
import { completeWork, headsOf, reviewersOf, sendBack, sendForReview, saveWork } from '../../utils/workReview';
import { getAllDepartments } from '../../config/departments';
import NumericInput from '../../components/common/NumericInput';
import { debounce } from '../../utils/debounce';
import { canSeeWork } from '../../utils/myWorks';
import { handleFormEnterKeyDown } from '../../utils/formNavigation';
import BillingCycleOptions from '../../components/common/BillingCycleOptions';
import { cycleLabel, dsrPayment, paymentInfo } from '../../utils/billing';
import { RowMenu, type MenuItem } from '../../components/crm/LeadParts';
import WorkClientPanel from '../../components/work/WorkClientPanel';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface ServiceTask {
  id: string;
  title: string;
  status: 'pending' | 'started' | 'ongoing' | 'under_review' | 'completed' | 'delayed' | 'cancelled';
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  description: string | null;
  budget: number;
  charge_amount?: number | null;
  gov_fee?: number | null;
  duration_type?: string | null;
  quarterly_status?: { q1: string; q2: string; q3: string; q4: string } | null;
  payment_status?: string | null;
  invoice_issued?: boolean | null;
  activities?: { id: string; title: string; completed: boolean }[] | null;
  due_date: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  request_date?: string | null;
  client_id: string | null;
  employee_id: string | null;
  department_id?: string | null;
  clients?: {
    id?: string;
    company_name: string;
    email?: string | null;
    phone?: string | null;
  } | null;
  /** money already received for this work, from the Sales Register */
  paid_amount?: number;
  /** the work already has a line in the Sales Register */
  has_dsr?: boolean;
  /** Expected date shown to the client */
  estimated_date?: string | null;
  /** Files asked from the client: still missing, and sent but not checked */
  files_missing?: number;
  files_to_check?: number;
}

// ---------------------------------------------------------------------------
// Kanban Columns
// ---------------------------------------------------------------------------
const COLUMNS = [
  {
    key: 'pending',
    label_ar: 'قيد الانتظار (جديدة)',
    label_en: 'Pending Start',
    color: 'bg-amber-500',
    borderAccent: 'border-s-amber-500',
    badgeCls: 'bg-amber-100 text-amber-800'
  },
  {
    key: 'started',
    label_ar: 'قيد التنفيذ',
    label_en: 'In Progress',
    color: 'bg-blue-600',
    borderAccent: 'border-s-blue-600',
    badgeCls: 'bg-blue-100 text-blue-800'
  },
  {
    key: 'under_review',
    label_ar: 'قيد المراجعة والاعتماد',
    label_en: 'Under Review',
    color: 'bg-purple-600',
    borderAccent: 'border-s-purple-600',
    badgeCls: 'bg-purple-100 text-purple-800'
  },
  {
    key: 'completed',
    label_ar: 'مكتملة',
    label_en: 'Completed',
    color: 'bg-emerald-600',
    borderAccent: 'border-s-emerald-600',
    badgeCls: 'bg-emerald-100 text-emerald-800'
  }
];

export default function Transactions() {
  const { t, i18n } = useTranslation();
  const { user, role, departmentId, extraDepartments } = useAuth();
  const isAr = i18n.language === 'ar';

  const effectiveDeptId = React.useMemo(() => {
    return normalizeDepartmentId(departmentId || user?.user_metadata?.department_id);
  }, [departmentId, user?.user_metadata?.department_id]);

  /** Main department and the ones they also work in */
  const myDepartments = React.useMemo(
    () => [effectiveDeptId, ...(extraDepartments ?? []).map(d => normalizeDepartmentId(d))],
    [effectiveDeptId, extraDepartments],
  );
  /** CRM, sales and department heads see only their own tasks here */
  const ownOnly = role === 'crm' || role === 'sales' || role === 'department_head';

  const [team, setTeam] = useState<StaffMember[]>([]);
  useEffect(() => {
    loadStaff().then(setTeam).catch(err => console.warn('Could not load staff:', err));
  }, []);

  const [tasks, setTasks] = useState<ServiceTask[]>([]);
  const [clientsList, setClientsList] = useState<Array<{ id: string; company_name: string; cr_number?: string | null }>>([]);
  const [loading, setLoading] = useState(true);
  // a client that is not in the list yet can be added while creating a work
  const [newClient, setNewClient] = useState<{ name: string; cr: string; phone: string } | null>(null);
  const [savingClient, setSavingClient] = useState(false);
  const [clientMessage, setClientMessage] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const deferredSearch = useDeferredValue(searchTerm);
  const [statusFilter, setStatusFilter] = useState('all');
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban');
  // long lists show 50 at a time
  const PAGE_SIZE = 50;
  const [limit, setLimit] = useState(PAGE_SIZE);

  // Opened from a notification: show that task
  const [searchParams] = useSearchParams();
  const linkedTaskId = searchParams.get('task');
  useEffect(() => {
    if (!linkedTaskId) return;
    setStatusFilter('all');
  }, [linkedTaskId]);

  // Create / Edit Task & Service Modal State
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<ServiceTask | null>(null);
  const [isSavingTask, setIsSavingTask] = useState(false);
  const [taskForm, setTaskForm] = useState({
    title: '',
    useCustomTitle: false,
    period_year: '',
    period_quarters: [] as string[],
    period_custom: '',
    client_id: '',
    department_id: effectiveDeptId || 'bookkeeping',
    charge_amount: 0,
    gov_fee: 0,
    duration_type: 'one_time' as 'one_time' | 'quarterly' | 'monthly' | 'annual',
    description: '',
  });

  // Modal States
  const [selectedTaskForPayment, setSelectedTaskForPayment] = useState<ServiceTask | null>(null);
  const [isProcessingAction, setIsProcessingAction] = useState<string | null>(null);

  // Confirmation before a status change
  interface Confirm {
    title: string;
    lines: string[];
    warn?: string;
    label: string;
    danger?: boolean;
    askNote?: boolean;
    notePlaceholder?: string;
    choices?: { id: string; label: string }[];
    /** Offers to show the reason to the client, with a message */
    askClient?: boolean;
    /** A ready client message for a reason, filled in when that reason is chosen */
    clientTemplates?: Record<string, string>;
    /** The client's phone, to send the same message on WhatsApp */
    whatsappPhone?: string | null;
    /** Offers an expected date for the client (optional) */
    askDate?: boolean;
    alt?: { label: string; run: () => void };
    run: (note: string, choice: string, clientNote: string | null, date: string) => Promise<string>;
  }
  const [confirmBox, setConfirmBox] = useState<Confirm | null>(null);
  const [confirmNote, setConfirmNote] = useState('');
  const [confirmChoice, setConfirmChoice] = useState('');
  const [tellClient, setTellClient] = useState(true);
  const [clientNote, setClientNote] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [confirmDate, setConfirmDate] = useState('');
  // The client view of one work: expected date, files needed, history
  const [clientPanel, setClientPanel] = useState<ServiceTask | null>(null);
  const [payError, setPayError] = useState('');
  const [extraOk, setExtraOk] = useState(false);

  // Payment Form State
  const [paymentData, setPaymentData] = useState({
    amount: '',
    gov_fee: '',
    payment_method: 'Bank transfer' as 'Mobile Payment' | 'POS' | 'Bank transfer' | 'Cash' | 'Cheque' | 'Online',
    payment_reference: '',
    payment_date: getLocalTodayDate(),
    notes: ''
  });

  // Notification Toast
  const [notification, setNotification] = useState<{ show: boolean; title: string; message: string; type: 'success' | 'error' }>({
    show: false,
    title: '',
    message: '',
    type: 'success'
  });

  useEffect(() => {
    if (notification.show) {
      const timer = setTimeout(() => {
        setNotification(prev => ({ ...prev, show: false }));
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [notification.show]);

  // ── Fetch Employee Tasks ──────────────────────────────────────────────────
  const fetchTasks = useCallback(async (silent = false) => {
    if (silent !== true) setLoading(true);
    try {
      // 1. Fetch services and active clients in parallel
      const [servicesRes, clientsRes] = await Promise.all([
        supabase
          .from('services')
          .select(`
            *,
            clients (
              id,
              company_name,
              email,
              phone,
              is_archived,
              assigned_employee_id
            )
          `)
          .order('created_at', { ascending: false }),
        supabase
          .from('clients')
          .select('id, company_name, cr_number')
          .eq('is_archived', false)
          .order('company_name')
      ]);

      if (clientsRes.data) {
        setClientsList(clientsRes.data as any[]);
      }

      if (servicesRes.error) {
        console.warn('Error fetching employee tasks:', servicesRes.error.message);
      }

      const rawServices = servicesRes.data || [];

      // money already received, from the Sales Register (read in small groups so the list is never cut off)
      const serviceIds = (rawServices as any[]).map(s => s.id).filter(Boolean);
      const paidMap = new Map<string, number>();
      // what the register still shows as owed, for a work saved without a fee
      const owedMap = new Map<string, number>();
      const inRegister = new Set<string>();
      for (let i = 0; i < serviceIds.length; i += 100) {
        const { data: lines, error: linesErr } = await supabase
          .from('dsr_entries')
          .select('service_id, status, amount, paid_amount, remaining_balance')
          .in('service_id', serviceIds.slice(i, i + 100));
        if (linesErr) { console.warn('Sales Register lines not read:', linesErr.message); continue; }
        (lines || []).forEach((l: any) => {
          inRegister.add(l.service_id);
          paidMap.set(l.service_id, +((paidMap.get(l.service_id) || 0) + dsrCollectedAmount(l)).toFixed(3));
          const owed = l.status === 'Unpaid' ? Number(l.amount) || 0 : l.status === 'Partial' ? Number(l.remaining_balance) || 0 : 0;
          owedMap.set(l.service_id, +((owedMap.get(l.service_id) || 0) + owed).toFixed(3));
        });
      }

      // files asked from the client (nothing is shown until work_dates_files.sql has been run)
      const fileCounts = new Map<string, { missing: number; check: number }>();
      for (let i = 0; i < serviceIds.length; i += 100) {
        const { data: lines, error: filesErr } = await supabase
          .from('work_files_needed')
          .select('work_id, status')
          .in('work_id', serviceIds.slice(i, i + 100));
        if (filesErr) break;
        (lines || []).forEach((l: any) => {
          const n = fileCounts.get(l.work_id) || { missing: 0, check: 0 };
          if (l.status === 'waiting' || l.status === 'returned') n.missing += 1;
          if (l.status === 'sent') n.check += 1;
          fileCounts.set(l.work_id, n);
        });
      }

      const formattedTasks: ServiceTask[] = (rawServices as any[])
        .filter((task: any) => {
          const clientObj = Array.isArray(task.clients) ? task.clients[0] : task.clients;
          if (task.status === 'cancelled' || clientObj?.is_archived) return false;
          // one rule for the Tasks page and the dashboard
          return canSeeWork(task, { userId: user?.id, role, departments: myDepartments, ownOnly });
        })
        .map((task: any) => {
          const budgetMatch = task.description?.match(/Contract Fee: OMR\s*(\d+(\.\d+)?)/i) || task.description?.match(/Fee: OMR\s*(\d+(\.\d+)?)/i);
          // A work started from the register has no fee of its own: the register's lines give it
          const fromRegister = +((paidMap.get(task.id) || 0) + (owedMap.get(task.id) || 0)).toFixed(3);
          const parsedBudget = Number(task.charge_amount) || Number(task.budget) || (budgetMatch ? Number(budgetMatch[1]) : 0) || fromRegister;
          return {
            ...task,
            budget: parsedBudget,
            charge_amount: Number(task.charge_amount) || parsedBudget,
            status: task.status === 'ongoing' ? 'started' : task.status,
            clients: Array.isArray(task.clients)
              ? (task.clients[0] || null)
              : (task.clients || null),
            paid_amount: paidMap.get(task.id) || 0,
            has_dsr: inRegister.has(task.id),
            files_missing: fileCounts.get(task.id)?.missing || 0,
            files_to_check: fileCounts.get(task.id)?.check || 0,
          };
        });

      setTasks(formattedTasks);
    } catch (err) {
      console.error('Fetch tasks exception:', err);
    } finally {
      setLoading(false);
    }
  }, [user?.id, role, effectiveDeptId, myDepartments, ownOnly]);

  useEffect(() => {
    fetchTasks();
    // one save fires several events: reload once, without the spinner
    const reload = debounce(() => { void fetchTasks(true); }, 700);

    // Supabase Realtime Subscription for Task Updates
    const channel = supabase
      .channel('employee-tasks-live-channel')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'services' },
        reload
      )
      // a payment changed in the Sales Register shows here too
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'dsr_entries' },
        reload
      )
      // a file sent by the client shows here too
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'work_files_needed' },
        reload
      )
      .subscribe();

    return () => {
      reload.cancel();
      supabase.removeChannel(channel);
    };
  }, [fetchTasks]);

  // Reminder: my works waiting 7+ days for a signed draft get one bell notice, then again every 7 days
  const remindedNow = useRef(new Set<string>());
  useEffect(() => {
    const me = user?.id;
    if (!me) return;
    const due = tasks.filter(t => t.employee_id === me && t.status !== 'completed' && t.status !== 'cancelled'
      && needsFollowUp(t as any) && !clientAnswered(t as any) && !remindedNow.current.has(t.id));
    if (!due.length) return;
    // marked at once, so a quick reload does not send the same reminder twice
    due.forEach(t => remindedNow.current.add(t.id));
    const title = 'Follow up: signed draft / متابعة: المسودة الموقعة';
    void (async () => {
      const since = new Date(Date.now() - (FOLLOW_UP_DAYS - 1) * 86400000).toISOString();
      const { data, error } = await supabase.from('notifications').select('ref_id')
        .eq('recipient_id', me).eq('title', title).gte('created_at', since).in('ref_id', due.map(t => t.id));
      if (error) return;
      const reminded = new Set((data || []).map((r: any) => r.ref_id));
      const fresh = due.filter(t => !reminded.has(t.id));
      if (!fresh.length) return;
      await sendWorkNotices(fresh.map(t => ({
        recipientId: me,
        serviceId: t.id,
        title,
        message: isAr
          ? `${[t.title, t.clients?.company_name].filter(Boolean).join(' — ')} · لم تصل المسودة الموقعة منذ ${waitingDays(t as any)} يوم. تابع مع العميل.`
          : `${[t.title, t.clients?.company_name].filter(Boolean).join(' — ')} · no signed draft for ${waitingDays(t as any)} days. Please follow up with the client.`,
      })));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, user?.id]);

  const linkedTaskLoaded =!!linkedTaskId && tasks.some(task => task.id === linkedTaskId);
  useEffect(() => {
    if (!linkedTaskLoaded) return;
    const timer = setTimeout(() => {
      document.querySelector(`[data-task-id="${linkedTaskId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 200);
    return () => clearTimeout(timer);
  }, [linkedTaskId, linkedTaskLoaded]);

  // ── Task Start Action & Idempotent Auto-Invoicing ──────────────────────────
  const handleStartTask = async (task: ServiceTask) => {
    setIsProcessingAction(task.id);
    if (isWaiting(task as any)) await endWaiting(task as any);
    const nowIso = new Date().toISOString();

    // 1. Optimistic UI update
    setTasks(prev => prev.map(t => t.id === task.id ? { ...t, status: 'started' } : t));

    try {
      // Step A: Update task status to ongoing in database
      const { error: serviceErr } = await supabase
        .from('services')
        .update({
          status: 'ongoing',
          updated_at: nowIso
        })
        .eq('id', task.id);

      if (serviceErr) throw serviceErr;

      // Step B: the sale line for the Sales Register (below) and a note to the accountant
      {
        const feeAmount = Number(task.charge_amount) || Number(task.budget) || 0;

        // Step C: Push Realtime Notification to Accounts Team
        const { error: notifErr } = await supabase
          .from('notifications')
          .insert([{
            sender_id: user?.id || null,
            recipient_role: 'accountant',
            service_id: task.id,
            title: isAr ? 'بدء مهمة جديدة - سطر في سجل المبيعات' : 'New work started - Sales Register line added',
            message: isAr
              ? `قام الموظف ببدء العمل على المهمة "${task.title}". تم إضافة قيد في سجل المبيعات بقيمة ${feeAmount.toFixed(3)} ر.ع.`
              : `Work started on task "${task.title}". A Sales Register line (OMR ${feeAmount.toFixed(3)}) was added.`,
            type: 'task_started'
          }]);
        if (notifErr) console.warn('Notification notice:', notifErr);

        // Step D: Auto-Register DSR Entry upon work start, unless money is already recorded for it
        const { data: inRegister } = await supabase.from('dsr_entries').select('id').eq('service_id', task.id).limit(1);
        // a line typed in the DSR before this work existed (or from an accepted quotation) is joined, not repeated
        const joined = inRegister?.length ? 0 : await joinLooseLines(task);
        if (!inRegister?.length && !joined) addDSREntry({
          id: `dsr-task-${task.id}`,
          date: new Date().toISOString().split('T')[0],
          // The employee fills in how it was paid; nothing is assumed for unpaid work
          payment_date: dsrPayment(task.payment_status, feeAmount).paid_amount > 0 ? new Date().toISOString().split('T')[0] : '',
          payment_method: '',
          employee_name: user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Staff Member',
          employee_id: user?.id,
          department_id: effectiveDeptId,
          service: task.title,
          company_name: task.clients?.company_name || 'Valued Client',
          client_id: task.client_id || undefined,
          cr_number: (task.clients as any)?.cr_number || '',
          amount: feeAmount,
          gov_fee: Number(task.gov_fee) || 0,
          ...dsrPayment(task.payment_status, feeAmount),
          payment_terms: task.duration_type === 'split_50' ? 'Advance Payment' : 'Full Upfront',
          accountant_note: `Auto-created on task start: ${task.title}`,
          invoice_issued: false,
        });
      }

      setNotification({
        show: true,
        title: isAr ? 'تم بدء المهمة ومزامنة DSR بنجاح' : 'Work Started & DSR Synced',
        message: isAr
          ? `تم تحديث حالة المهمة، وقيد المعاملة تلقائياً في سجل DSR وإرسال إشعار للمحاسبة.`
          : `Task is In Progress. A Sales Register line was added for Accounts.`,
        type: 'success'
      });
    } catch (err: any) {
      setNotification({
        show: true,
        title: isAr ? 'خطأ في التحديث' : 'Update Failed',
        message: err.message || 'Could not start task',
        type: 'error'
      });
      fetchTasks();
    } finally {
      setIsProcessingAction(null);
    }
  };

  // ── Move Task Stage (e.g. Under Review or Completed) ──────────────────────
  // ── Finishing a task: review by the department head, when there is one ────
  const reviewJob = (task: any) => {
    const client = Array.isArray(task.clients) ? task.clients[0] : task.clients;
    return { ...task, clients: client };
  };

  // ── Status changes always ask first ───────────────────────────────────────
  const L2 = (en: string, ar: string) => (isAr ? ar : en);
  const money3 = (n: number) => (Number(n) || 0).toFixed(3);
  const feeOf = (task: ServiceTask) => Number(task.charge_amount) || Number(task.budget) || 0;
  const repeatsOf = (task: ServiceTask) => ['monthly', 'quarterly', 'half_yearly', 'annual', 'yearly', 'recurring'].includes(task.duration_type || '');
  const balanceOf = (task: ServiceTask) => Math.max(0, +(feeOf(task) - (task.paid_amount || 0)).toFixed(3));
  const workLine = (task: ServiceTask) => [task.title, task.clients?.company_name].filter(Boolean).join(' — ');

  const ask = (box: Confirm) => { setConfirmDate(''); setConfirmNote(''); setClientNote(''); setTellClient(true); setConfirmChoice(box.choices?.[0]?.id || ''); setConfirmBox(box); };

  const clientBox = !!confirmBox?.askClient && reasonOf(confirmChoice)?.client === true;

  const submitConfirm = async () => {
    if (!confirmBox) return;
    setConfirming(true);
    const done = (confirmBox as any).done as string;
    const error = await confirmBox.run(confirmNote.trim(), confirmChoice, clientBox && tellClient ? clientNote.trim() : null, confirmDate);
    setConfirming(false);
    setConfirmBox(null);
    if (error) setNotification({ show: true, title: L2('Not saved', 'لم يتم الحفظ'), message: error, type: 'error' });
    else if (done) setNotification({ show: true, title: L2('Saved', 'تم الحفظ'), message: done, type: 'success' });
    void fetchTasks(true);
  };

  /** Lines of this client and service in the DSR that belong to no work: asks, then joins them to this work */
  const joinLooseLines = (task: ServiceTask) => linkLooseDSRLines(
    { id: task.id, client_id: task.client_id, title: task.title, company_name: task.clients?.company_name },
    (lines: LooseLine[]) => window.confirm(L2(
      `This client already has ${lines.length === 1 ? 'a line' : `${lines.length} lines`} in the Sales Register for "${task.title}", not linked to any work:\n\n${lines.map(l => `• ${l.date} · OMR ${money3(l.amount)} · ${l.status}`).join('\n')}\n\nOK = it is this work: link it (no new line is added)\nCancel = it is a different job: add a new line`,
      `لدى هذا العميل ${lines.length === 1 ? 'قيد' : `${lines.length} قيود`} في سجل المبيعات لـ "${task.title}" غير مرتبطة بأي عمل:\n\n${lines.map(l => `• ${l.date} · ${money3(l.amount)} ر.ع · ${l.status}`).join('\n')}\n\nموافق = هو هذا العمل: اربطه (لا يضاف قيد جديد)\nإلغاء = عمل مختلف: أضف قيداً جديداً`,
    )),
  );

  /** Makes sure the work has a line in the Sales Register. Returns true when a line was added. */
  const ensureRegisterLine = async (task: ServiceTask): Promise<boolean> => {
    if (task.has_dsr) return false;
    if (await joinLooseLines(task)) return false;
    const fee = feeOf(task);
    addDSREntry({
      id: `dsr-task-${task.id}`,
      date: new Date().toISOString().split('T')[0],
      payment_date: '',
      payment_method: '',
      employee_name: user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Staff Member',
      employee_id: user?.id,
      department_id: effectiveDeptId,
      service: task.title,
      company_name: task.clients?.company_name || 'Valued Client',
      client_id: task.client_id || undefined,
      cr_number: (task.clients as any)?.cr_number || '',
      amount: fee,
      gov_fee: Number(task.gov_fee) || 0,
      ...dsrPayment(task.payment_status, fee),
      payment_terms: task.duration_type === 'split_50' ? 'Advance Payment' : 'Full Upfront',
      accountant_note: `Added when the work was completed: ${task.title}`,
      invoice_issued: false,
    });
    void supabase.from('notifications').insert([{
      sender_id: user?.id || null,
      recipient_role: 'accountant',
      service_id: task.id,
      title: L2('Completed work added to the Sales Register', 'عمل مكتمل أضيف إلى سجل المبيعات'),
      message: L2(`"${task.title}" was completed and added to the Sales Register (OMR ${money3(fee)}).`, `تم إنجاز "${task.title}" وإضافته إلى سجل المبيعات (${money3(fee)} ر.ع).`),
      type: 'task_completed',
    }]);
    return true;
  };

  const askStart = (task: ServiceTask) => ask({
    title: L2('Start this work?', 'بدء هذا العمل؟'),
    lines: [
      workLine(task),
      L2('It moves to In Progress. An unpaid line in the Sales Register is added for the accountant, if there is none yet.', 'سينتقل إلى قيد التنفيذ. يُضاف سطر غير مدفوع في سجل المبيعات للمحاسب إن لم يكن موجوداً.'),
    ],
    askDate: !!task.client_id && !task.estimated_date,
    label: L2('Start work', 'بدء العمل'),
    run: async (_note: string, _choice: string, _client: string | null, date: string) => {
      await handleStartTask(task);
      if (!date) return '';
      const { error } = await supabase.rpc('set_work_estimate', { p_work: task.id, p_date: date });
      return error ? L2('Started, but the expected date was not saved: ', 'بدأ العمل، لكن لم يُحفظ الموعد المتوقع: ') + error.message : '';
    },
    done: '',
  } as Confirm);

  const askWaiting = (task: ServiceTask) => ask({
    title: L2('Waiting for client', 'بانتظار العميل'),
    lines: [
      workLine(task),
      L2('Tell your head why this work cannot move. Days waiting for the client do not count as late.', 'أخبر رئيسك لماذا لا يتحرك هذا العمل. الأيام التي تنتظر فيها العميل لا تُحتسب تأخيراً.'),
    ],
    choices: WAIT_REASONS.map(r => ({ id: r.id, label: isAr ? r.ar : r.en })),
    askNote: true,
    notePlaceholder: L2('Private note for the office (optional)', 'ملاحظة خاصة بالمكتب (اختياري)'),
    askClient: true,
    clientTemplates: { signed_draft: signedDraftMessage(task.title, isAr) },
    whatsappPhone: task.clients?.phone || null,
    label: L2('Save', 'حفظ'),
    run: async (note: string, reason: string, toClient: string | null) => {
      const error = await startWaiting(task.id, reason, note, toClient);
      if (error) return error;
      const heads = headsOf(task, team).filter(h => h.id !== user?.id);
      if (heads.length) {
        await sendWorkNotices(heads.map(h => ({
          recipientId: h.id,
          serviceId: task.id,
          title: L2('Work waiting', 'عمل بالانتظار'),
          message: [workLine(task), reasonText(reason, isAr), note].filter(Boolean).join(' · '),
        })));
      }
      return '';
    },
    done: L2('Saved. Your head can see the reason.', 'تم الحفظ. يستطيع رئيسك رؤية السبب.'),
  } as Confirm);

  const askResume = (task: ServiceTask) => ask({
    title: L2('Client answered?', 'ردّ العميل؟'),
    lines: [
      workLine(task),
      L2(`The ${waitingDays(task as any)} day(s) of waiting are kept as paused time and the work carries on.`, `تحفظ ${waitingDays(task as any)} يوم(أيام) الانتظار كوقت متوقف ويستمر العمل.`),
    ],
    label: L2('Yes, continue', 'نعم، متابعة'),
    run: async () => endWaiting(task as any),
    done: L2('Back to normal.', 'عاد العمل إلى مساره.'),
  } as Confirm);

  const askSendForReview = (task: ServiceTask) => ask({
    title: L2('Send for review?', 'إرسال للمراجعة؟'),
    lines: [workLine(task), L2('The department head will check it and either approve it or send it back with a note.', 'سيراجعه رئيس القسم ويعتمده أو يعيده مع ملاحظة.')],
    label: L2('Send for review', 'إرسال للمراجعة'),
    run: async () => sendForReview(reviewJob(task), team, isAr),
    done: L2('Sent to the department head.', 'أرسلت إلى رئيس القسم.'),
  } as Confirm);

  const askComplete = (task: ServiceTask, approving: boolean) => {
    const owing = balanceOf(task);
    const unpaid = owing > 0 && feeOf(task) > 0 && !repeatsOf(task);
    ask({
      title: approving ? L2('Approve and complete?', 'اعتماد وإنجاز؟') : L2('Mark as completed?', 'تأكيد الإنجاز؟'),
      lines: [
        workLine(task),
        `${L2('Fee', 'الرسوم')}: OMR ${money3(feeOf(task))}  ·  ${L2('Paid', 'المدفوع')}: OMR ${money3(task.paid_amount || 0)}  ·  ${L2('Left', 'المتبقي')}: OMR ${money3(owing)}`,
        task.has_dsr
          ? L2('It is already in the Sales Register. Nothing new is added there.', 'موجود بالفعل في سجل المبيعات. لن يضاف شيء جديد.')
          : L2('It is not in the Sales Register yet. A line is added now for the accountant.', 'غير موجود في سجل المبيعات. سيضاف سطر الآن للمحاسب.'),
      ],
      warn: unpaid ? L2(`OMR ${money3(owing)} is not paid yet. You can complete it and log the payment later.`, `لم يُدفع ${money3(owing)} ر.ع بعد. يمكنك الإنجاز وتسجيل الدفعة لاحقاً.`) : undefined,
      alt: unpaid ? { label: L2('Log payment first', 'سجّل الدفعة أولاً'), run: () => { setConfirmBox(null); openPayment(task); } } : undefined,
      label: approving ? L2('Approve and complete', 'اعتماد وإنجاز') : L2('Complete', 'إنجاز'),
      run: async () => {
        const error = await completeWork(reviewJob(task), team, isAr, user?.id);
        if (error) return error;
        await ensureRegisterLine(task);
        return '';
      },
      done: L2('Work completed.', 'تم إنجاز العمل.'),
    } as Confirm);
  };

  const askSendBack = (task: ServiceTask) => ask({
    title: L2('Send back for changes?', 'إعادة للتعديل؟'),
    lines: [workLine(task), L2('It goes back to In Progress. Add a note so the employee knows what to fix.', 'سيعود إلى قيد التنفيذ. أضف ملاحظة ليعرف الموظف ما يجب تعديله.')],
    askNote: true,
    label: L2('Send back', 'إعادة'),
    run: async (note: string) => sendBack(reviewJob(task), note, isAr),
    done: L2('Sent back to the employee.', 'أعيد إلى الموظف.'),
  } as Confirm);

  const askMoveBack = (task: ServiceTask) => ask({
    title: L2('Move back to In Progress?', 'إرجاع إلى قيد التنفيذ؟'),
    lines: [workLine(task), L2('It leaves review and goes back to In Progress.', 'سيخرج من المراجعة ويعود إلى قيد التنفيذ.')],
    label: L2('Move back', 'إرجاع'),
    run: async () => saveWork(task.id, { status: 'ongoing' }),
    done: L2('Moved back to In Progress.', 'أُعيد إلى قيد التنفيذ.'),
  } as Confirm);

  const askReopen = (task: ServiceTask) => ask({
    title: L2('Reopen this work?', 'إعادة فتح هذا العمل؟'),
    lines: [workLine(task), L2('It goes back to In Progress. Payments already logged and the Sales Register stay as they are.', 'سيعود إلى قيد التنفيذ. تبقى الدفعات وسجل المبيعات كما هي.')],
    label: L2('Reopen', 'إعادة فتح'),
    run: async () => saveWork(task.id, { status: 'ongoing', completed_at: null }),
    done: L2('Work reopened.', 'أعيد فتح العمل.'),
  } as Confirm);

  const askCancel = (task: ServiceTask) => ask({
    title: L2('Cancel this work?', 'إلغاء هذا العمل؟'),
    lines: [
      workLine(task),
      L2('The record is kept but it is removed from the board and from totals.', 'يبقى السجل محفوظاً لكنه يزال من اللوحة والإجماليات.'),
      ...((task.paid_amount || 0) > 0 ? [L2(`OMR ${money3(task.paid_amount || 0)} was already logged for this work. It stays in the Sales Register.`, `سُجل ${money3(task.paid_amount || 0)} ر.ع لهذا العمل. يبقى في سجل المبيعات.`)] : []),
    ],
    label: L2('Cancel work', 'إلغاء العمل'),
    danger: true,
    run: async () => { await handleCancelTaskService(task); return ''; },
    done: '',
  } as Confirm);

  const openPayment = (task: ServiceTask) => {
    const fee = feeOf(task);
    const owing = balanceOf(task);
    setPaymentData({
      amount: repeatsOf(task) ? (fee ? String(fee) : '') : owing > 0 ? String(owing) : '',
      gov_fee: '',
      payment_method: 'Bank transfer',
      payment_reference: '',
      payment_date: getLocalTodayDate(),
      notes: '',
    });
    setPayError('');
    setExtraOk(false);
    setSelectedTaskForPayment(task);
  };

  const finishButton = (task: ServiceTask, block = false) => {
    const reviewers = reviewersOf(task, team);
    const mine = reviewers.some(r => r.id === user?.id);
    const shape = `inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${block ? 'w-full' : ''}`;
    const approve = `${shape} border-emerald-300 bg-white text-emerald-700 hover:bg-emerald-50`;

    // A head's own work is finished by the head, not by the people under them
    const headsOwn = headsOf(reviewJob(task), team).some(h => h.id === task.employee_id);
    if (headsOwn && task.employee_id !== user?.id && role !== 'manager') return null;

    if (task.status === 'under_review') {
      if (reviewers.length && !mine) {
        return <span className={`${shape} border-purple-200 bg-purple-50 text-purple-800 cursor-default`}>{isAr ? `بانتظار ${reviewers[0].name}` : `Waiting for ${reviewers[0].name}`}</span>;
      }
      return (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {reviewers.length > 0 && (
            <button type="button" onClick={() => askSendBack(task)} className={`${shape} border-amber-300 bg-white text-amber-800 hover:bg-amber-50`}>
              <Undo2 size={13} />
              <span>{isAr ? 'إعادة للتعديل' : 'Send back'}</span>
            </button>
          )}
          <button type="button" onClick={() => askComplete(task, true)} className={approve}>
            <CheckCircle2 size={13} />
            <span>{isAr ? 'اعتماد الإنجاز' : 'Approve'}</span>
          </button>
        </div>
      );
    }
    if (!reviewers.length) {
      return (
        <button type="button" onClick={() => askComplete(task, false)} className={approve}>
          <CheckCircle2 size={13} />
          <span>{isAr ? 'إنجاز' : 'Complete'}</span>
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={() => askSendForReview(task)}
        className={`${shape} border-purple-200 bg-purple-50 text-purple-800 hover:bg-purple-100`}
      >
        <Send size={13} />
        <span>{isAr ? 'إرسال للمراجعة' : 'Send for review'}</span>
      </button>
    );
  };

  const outlineBtn = 'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50';

  /** The "..." menu of a work */
  const taskMenu = (task: ServiceTask): MenuItem[] => {
    const items: MenuItem[] = [];
    const reviewers = reviewersOf(task, team);
    const mine = reviewers.some(r => r.id === user?.id);
    items.push({ key: 'pay', label: isAr ? 'تسجيل دفعة' : 'Log payment', icon: <Receipt size={13} />, onClick: () => openPayment(task) });
    if (task.status === 'pending' || task.status === 'started' || task.status === 'ongoing') {
      items.push(isWaiting(task as any)
        ? { key: 'resume', label: isAr ? 'ردّ العميل، متابعة' : 'Client answered, continue', icon: <PlayCircle size={13} />, onClick: () => askResume(task) }
        : { key: 'wait', label: isAr ? 'بانتظار العميل / سبب التأخير' : 'Waiting for client / reason', icon: <Hourglass size={13} />, onClick: () => askWaiting(task) });
    }
    if (task.status === 'under_review' && !mine) {
      items.push({ key: 'back', label: isAr ? 'إرجاع إلى قيد التنفيذ' : 'Move back to In Progress', icon: <Undo2 size={13} />, onClick: () => askMoveBack(task) });
    }
    if (task.status === 'completed') {
      items.push({ key: 'reopen', label: isAr ? 'إعادة فتح العمل' : 'Reopen work', icon: <RotateCcw size={13} />, onClick: () => askReopen(task) });
    }
    if (task.client_id) {
      items.push({ key: 'client', label: isAr ? 'ما يراه العميل: الموعد والملفات' : 'Client view: date and files', icon: <Calendar size={13} />, onClick: () => setClientPanel(task) });
    }
    items.push({ key: 'edit', label: isAr ? 'تعديل' : 'Edit', icon: <Edit size={13} />, onClick: () => openEditTaskModal(task) });
    items.push({ key: 'cancel', label: isAr ? 'إلغاء المهمة' : 'Cancel work', icon: <Ban size={13} />, onClick: () => askCancel(task) });
    return items;
  };

  /** The one button a work needs next */
  const primaryAction = (task: ServiceTask) => {
    if (task.status === 'pending') {
      const starting = isProcessingAction === task.id;
      return (
        <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
          <button type="button" onClick={() => askStart(task)} disabled={starting} className={outlineBtn}>
            <PlayCircle size={13} />
            {starting ? (isAr ? 'جاري البدء...' : 'Starting...') : (isAr ? 'بدء العمل' : 'Start')}
          </button>
          {isWaiting(task as any) ? (
            <button type="button" onClick={() => askResume(task)} className={`${outlineBtn} border-amber-300 text-amber-800 hover:bg-amber-50`}>
              <Check size={13} />{isAr ? 'ردّ العميل' : 'Client answered'}
            </button>
          ) : (
            <button type="button" onClick={() => askWaiting(task)} className={`${outlineBtn} text-amber-800`} title={isAr ? 'لا يمكن البدء: بانتظار العميل أو ضغط عمل' : 'Cannot start: waiting for client or busy'}>
              <Hourglass size={13} />{isAr ? 'لم يبدأ؟' : 'Cannot start?'}
            </button>
          )}
        </span>
      );
    }
    if (task.status === 'started' || task.status === 'ongoing' || task.status === 'under_review') return finishButton(task);
    if (task.status === 'completed') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600">
          <CheckCircle2 size={14} />{isAr ? 'مكتملة' : 'Completed'}
        </span>
      );
    }
    return null;
  };

  /** Why a work is not moving, written by the employee */
  const waitingBadge = (task: ServiceTask) => {
    if (!isWaiting(task as any) || task.status === 'completed') return null;
    const w = task as any;
    const days = waitingDays(w);
    return (
      <p className="mt-1.5 rounded bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800">
        <Hourglass size={11} className="me-1 inline" />
        {reasonText(w.wait_reason, isAr)}{days > 0 ? (isAr ? ` · منذ ${days} يوم` : ` · ${days} day(s)`) : ''}
        {w.wait_note ? ` · ${w.wait_note}` : ''}
        {w.wait_client_note != null && <span className="block">{isAr ? 'يراه العميل' : 'Client sees this'}{w.wait_client_note ? `: ${w.wait_client_note}` : ''}</span>}
        {needsFollowUp(w) && !clientAnswered(w) && (
          <span className="mt-1 block font-semibold text-red-700">
            {isAr ? `تابع مع العميل: لم تصل المسودة الموقعة منذ ${days} يوم.` : `Follow up with the client: no signed draft for ${days} days.`}
            {task.clients?.phone && (
              <a href={waLink(task.clients.phone, signedDraftMessage(task.title, isAr))} target="_blank" rel="noreferrer" className="ms-1.5 underline">
                {isAr ? 'واتساب' : 'WhatsApp'}
              </a>
            )}
          </span>
        )}
        {clientAnswered(w) && <span className="block font-semibold text-emerald-700">{isAr ? 'ردّ العميل. راجع الرسائل والمستندات ثم تابع العمل.' : 'Client answered. Check Messages and Documents, then continue the work.'}</span>}
      </p>
    );
  };

  /** Expected date and files, as the client sees them */
  const clientBadge = (task: ServiceTask) => {
    const date = task.status !== 'completed' && task.estimated_date;
    if (!date && !task.files_missing && !task.files_to_check) return null;
    return (
      <button type="button" onClick={() => setClientPanel(task)} className="mt-1.5 flex w-full cursor-pointer flex-wrap gap-1 text-start">
        {date && <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-800">{isAr ? 'متوقع ' : 'Expected '}{new Date(date + 'T00:00:00').toLocaleDateString(isAr ? 'ar-OM-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short' })}</span>}
        {!!task.files_to_check && <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[11px] font-semibold text-white">{isAr ? `${task.files_to_check} ملف للمراجعة` : `${task.files_to_check} file(s) to check`}</span>}
        {!!task.files_missing && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">{isAr ? `${task.files_missing} ملف من العميل` : `${task.files_missing} file(s) from client`}</span>}
      </button>
    );
  };

  const quarterButtons = (task: ServiceTask) => task.duration_type !== 'quarterly' ? null : (
    <div className="mt-1.5 flex gap-1">
      {(['q1', 'q2', 'q3', 'q4'] as const).map(q => {
        const qVal = (task.quarterly_status as any)?.[q] || 'pending';
        const cls = qVal === 'completed'
          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
          : qVal === 'ongoing'
            ? 'border-blue-200 bg-blue-50 text-blue-700'
            : 'border-gray-200 bg-white text-gray-500';
        return (
          <button
            key={q}
            type="button"
            onClick={() => handleCycleQuarter(task, q)}
            className={`cursor-pointer rounded border px-2 py-1 text-[10px] font-semibold uppercase ${cls}`}
            title={isAr ? 'انقر لتبديل حالة الربع' : 'Click to cycle quarter status'}
          >
            {q.toUpperCase()}
          </button>
        );
      })}
    </div>
  );

  const paymentBadge = (task: ServiceTask) => (
    <>
      <span className={`inline-block rounded border px-1.5 py-0.5 text-[11px] font-semibold ${paymentInfo(task.payment_status).tone}`}>
        {isAr ? paymentInfo(task.payment_status).ar : paymentInfo(task.payment_status).en}
      </span>
      {(task.paid_amount || 0) > 0 && (
        <span className="text-[11px] text-gray-500">
          {isAr ? `مدفوع ${money3(task.paid_amount || 0)}` : `Paid ${money3(task.paid_amount || 0)}`}
          {balanceOf(task) > 0 && !repeatsOf(task) ? (isAr ? ` · متبقي ${money3(balanceOf(task))}` : ` · Left ${money3(balanceOf(task))}`) : ''}
        </span>
      )}
    </>
  );

  // ── Create / Edit / Delete Unified Task & Service ─────────────────────────
  const openAddTaskModal = () => {
    const defaultDept = effectiveDeptId || 'bookkeeping';
    const firstCatalogSvc = getDepartmentServicesList(defaultDept)[0] || '';
    setEditingTask(null);
    setTaskForm({
      title: firstCatalogSvc,
      useCustomTitle: !firstCatalogSvc,
      period_year: '',
      period_quarters: [],
      period_custom: '',
      client_id: clientsList[0]?.id || '',
      department_id: defaultDept,
      charge_amount: 0,
      gov_fee: 0,
      duration_type: 'one_time',
      description: '',
    });
    setIsTaskModalOpen(true);
  };

  const openEditTaskModal = (task: ServiceTask) => {
    const dept = normalizeDepartmentId(task.department_id) || effectiveDeptId || 'bookkeeping';
    const deptCatalog = getDepartmentServicesList(dept);
    const inCatalog = deptCatalog.includes(task.title);
    setEditingTask(task);
    setTaskForm({
      title: task.title,
      useCustomTitle: !inCatalog,
      period_year: '',
      period_quarters: [],
      period_custom: '',
      client_id: task.client_id || '',
      department_id: dept,
      charge_amount: Number(task.charge_amount) || Number(task.budget) || 0,
      gov_fee: Number(task.gov_fee) || 0,
      duration_type: (task.duration_type as any) || 'one_time',
      description: task.description || '',
    });
    setIsTaskModalOpen(true);
  };

  const handleSaveTaskService = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!taskForm.title.trim() || isSavingTask) return;

    setIsSavingTask(true);
    try {
      const baseTitle = taskForm.title.trim();
      const kind = taxServiceKind(baseTitle);
      if (!editingTask && kind && !taskForm.period_custom.trim() && !taskForm.period_year) {
        alert(isAr ? 'يرجى اختيار السنة' : 'Please choose the year');
        setIsSavingTask(false);
        return;
      }
      if (!editingTask && kind === 'vat' && !taskForm.period_custom.trim() && taskForm.period_quarters.length === 0) {
        alert(isAr ? 'يرجى اختيار ربع واحد على الأقل' : 'Please choose at least one quarter');
        setIsSavingTask(false);
        return;
      }
      const finalTitle = editingTask ? baseTitle : baseTitle + periodSuffix(taskForm.period_year, taskForm.period_quarters, taskForm.period_custom);
      const chargeVal = Number(taskForm.charge_amount) || 0;
      const basePayload: Record<string, any> = {
        title: finalTitle,
        client_id: taskForm.client_id || null,
        department_id: normalizeDepartmentId(taskForm.department_id),
        charge_amount: chargeVal,
        budget: chargeVal,
        gov_fee: Number(taskForm.gov_fee) || 0,
        duration_type: taskForm.duration_type,
        description: taskForm.description.trim() || null,
      };

      if (taskForm.duration_type === 'quarterly' && !editingTask?.quarterly_status) {
        basePayload.quarterly_status = { q1: 'ongoing', q2: 'pending', q3: 'pending', q4: 'pending' };
      }

      if (editingTask) {
        let { error } = await supabase.from('services').update(basePayload).eq('id', editingTask.id);
        if (error && error.message?.includes('column')) {
          delete basePayload.charge_amount;
          delete basePayload.gov_fee;
          delete basePayload.duration_type;
          delete basePayload.quarterly_status;
          const retry = await supabase.from('services').update(basePayload).eq('id', editingTask.id);
          error = retry.error;
        }
        if (error) throw error;

        // Keep the linked DSR entry's government fee in step (profit follows)
        const linkedDsr = getDSREntries().find(d => d.service_id === editingTask.id || d.id === `dsr-task-${editingTask.id}`);
        if (linkedDsr) updateDSREntry(linkedDsr.id, { gov_fee: Number(taskForm.gov_fee) || 0 });

        setNotification({
          show: true,
          title: isAr ? 'تم التحديث' : 'Updated',
          message: isAr ? 'تم تحديث بيانات المهمة والخدمة بنجاح.' : 'Task & service updated successfully.',
          type: 'success',
        });
      } else {
        basePayload.status = 'pending';
        if (user?.id) basePayload.employee_id = user.id;

        let { data: insertedSvc, error } = await supabase.from('services').insert([basePayload]).select('id').maybeSingle();
        if (error && error.message?.includes('column')) {
          delete basePayload.charge_amount;
          delete basePayload.gov_fee;
          delete basePayload.duration_type;
          delete basePayload.quarterly_status;
          const retry = await supabase.from('services').insert([basePayload]).select('id').maybeSingle();
          insertedSvc = retry.data;
          error = retry.error;
        }
        if (error) throw error;

        const matchedClient = clientsList.find(c => c.id === taskForm.client_id);
        const empName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Staff Member';
        await autoCreateDSREntryFromTask({
          serviceTitle: finalTitle,
          companyName: matchedClient?.company_name || 'General Client',
          crNumber: matchedClient?.cr_number || '',
          clientId: matchedClient?.id,
          serviceId: insertedSvc?.id,
          employeeName: empName,
          employeeId: user?.id,
          departmentId: normalizeDepartmentId(taskForm.department_id),
          amount: chargeVal,
          govFee: Number(taskForm.gov_fee) || 0,
          paymentStatus: 'Unpaid',
        });

        setNotification({
          show: true,
          title: isAr ? 'تمت الإضافة' : 'Task & Service Added',
          message: isAr ? 'تمت إضافة الخدمة ومزامنتها في مسودة DSR.' : 'Service added and synced as an Unpaid DSR draft.',
          type: 'success',
        });
      }

      setIsTaskModalOpen(false);
      setEditingTask(null);
      await fetchTasks();
    } catch (err: any) {
      setNotification({
        show: true,
        title: isAr ? 'خطأ' : 'Error',
        message: err?.message || 'Failed to save task/service',
        type: 'error',
      });
    } finally {
      setIsSavingTask(false);
    }
  };

  const handleAddClient = async () => {
    if (!newClient || savingClient) return;
    const name = newClient.name.trim();
    const cr = newClient.cr.replace(/\D/g, '').slice(0, 7);
    if (!name) { setClientMessage(isAr ? 'اكتب اسم الشركة.' : 'Write the company name.'); return; }
    setSavingClient(true);
    setClientMessage('');
    try {
      // the same client must not be added twice: use the one that exists
      const same = clientsList.find(c => (cr && c.cr_number === cr) || c.company_name.trim().toLowerCase() === name.toLowerCase());
      if (same) {
        setTaskForm(prev => ({ ...prev, client_id: same.id }));
        setNewClient(null);
        setClientMessage('');
        return;
      }
      const { data, error } = await supabase
        .from('clients')
        .insert([{ company_name: name, cr_number: cr || null, phone: newClient.phone.trim() || null, compliance_status: 'Active', assigned_employee_id: user?.id || null, source: 'direct' }])
        .select('id, company_name, cr_number')
        .maybeSingle();
      if (error || !data) throw error || new Error(isAr ? 'لم يتم حفظ العميل.' : 'The client was not saved.');
      setClientsList(prev => [...prev, data as any].sort((x, y) => x.company_name.localeCompare(y.company_name)));
      setTaskForm(prev => ({ ...prev, client_id: data.id }));
      setNewClient(null);
    } catch (err: any) {
      setClientMessage(err?.message || (isAr ? 'تعذر حفظ العميل.' : 'Could not save the client.'));
    } finally {
      setSavingClient(false);
    }
  };

  // Staff cancel a work, they do not delete it: the record stays for Accounts.
  const handleCancelTaskService = async (task: ServiceTask) => {
    try {
      const { data, error } = await supabase.from('services').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', task.id).select('id');
      if (error) throw error;
      if (!data || data.length === 0) throw new Error(isAr ? 'لا تملك صلاحية إلغاء هذه المهمة.' : 'You do not have permission to cancel this work.');
      setTasks(prev => prev.filter(t => t.id !== task.id));
      setNotification({
        show: true,
        title: isAr ? 'تم الإلغاء' : 'Cancelled',
        message: isAr ? 'تم إلغاء المهمة.' : 'The work was cancelled.',
        type: 'success',
      });
    } catch (err: any) {
      const notReady = /invalid input value for enum|cancelled/i.test(err?.message || '');
      setNotification({
        show: true,
        title: isAr ? 'خطأ' : 'Error',
        message: notReady
          ? (isAr ? 'الإلغاء غير مفعّل بعد في قاعدة البيانات. اطلب من المدير تشغيل add_work_statuses.sql.' : 'Cancelling is not switched on in the database yet. Ask the manager to run add_work_statuses.sql.')
          : (err?.message || 'Failed to cancel'),
        type: 'error',
      });
    }
  };

  const handleCycleQuarter = async (task: ServiceTask, quarter: 'q1' | 'q2' | 'q3' | 'q4') => {
    const base = task.quarterly_status || { q1: 'pending', q2: 'pending', q3: 'pending', q4: 'pending' };
    const curVal = (base as any)[quarter] || 'pending';
    const nextVal = curVal === 'pending' ? 'ongoing' : curVal === 'ongoing' ? 'completed' : 'pending';
    const updated = { ...base, [quarter]: nextVal };

    setTasks(prev => prev.map(t => (t.id === task.id ? { ...t, quarterly_status: updated } : t)));
    const { data, error } = await supabase.from('services').update({ quarterly_status: updated }).eq('id', task.id).select('id');
    if (error || !data || data.length === 0) {
      // not saved: put the old value back and say so
      setTasks(prev => prev.map(t => (t.id === task.id ? { ...t, quarterly_status: base } : t)));
      setNotification({ show: true, title: isAr ? 'لم يتم الحفظ' : 'Not saved', message: error?.message || (isAr ? 'لا تملك صلاحية التعديل.' : 'You do not have permission to change this.'), type: 'error' });
    }
  };

  // ── Payment Logging Handler (the Sales Register is the record) ───────────────
  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTaskForPayment) return;

    setPayError('');
    const amountPaid = Number(paymentData.amount);
    if (!amountPaid || amountPaid <= 0) {
      setPayError(isAr ? 'يرجى إدخال مبلغ صحيح للدفعة.' : 'Please enter a valid payment amount.');
      return;
    }
    if (!repeatsOf(selectedTaskForPayment) && feeOf(selectedTaskForPayment) > 0 && balanceOf(selectedTaskForPayment) === 0 && !extraOk) {
      setPayError(isAr ? 'هذا العمل مدفوع بالكامل. ضع علامة على إضافة دفعة أخرى للمتابعة.' : 'This work is already fully paid. Tick the box to add another payment.');
      return;
    }

    setIsProcessingAction(selectedTaskForPayment.id);
    try {
      const task = selectedTaskForPayment;
      const paidOn = paymentData.payment_date || getLocalTodayDate();
      const staffName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Staff Member';

      // 1. The Sales Register first: it is the record of money, and the accountant checks it there
      const timeout = new Promise<{ error?: string; cancelled?: boolean; remaining?: number }>(resolve => setTimeout(() => resolve({ error: isAr ? 'استغرق الحفظ وقتاً طويلاً. تحقق من سجل المبيعات قبل المحاولة مرة أخرى، فقد تكون الدفعة حُفظت.' : 'Saving is taking too long. Check the Sales Register before trying again: the payment may have been saved.' }), 30000));
      const saved = await Promise.race([timeout, recordWorkPayment({
        service_id: task.id,
        amount: amountPaid,
        gov_fee: Number(paymentData.gov_fee || 0),
        payment_date: paidOn,
        payment_method: paymentData.payment_method as any,
        payment_reference: paymentData.payment_reference || undefined,
        employee_name: staffName,
        employee_id: user?.id,
        department_id: effectiveDeptId,
        service: task.title,
        company_name: task.clients?.company_name || 'Valued Client',
        client_id: task.client_id || undefined,
        cr_number: (task.clients as any)?.cr_number || '',
        accountant_note: paymentData.notes || `Payment logged for ${task.title}`,
      }, {
        fee: Number(task.charge_amount) || Number(task.budget) || 0,
        repeats: ['monthly', 'quarterly', 'half_yearly', 'annual', 'yearly', 'recurring'].includes(task.duration_type || ''),
        confirmExtra: () => extraOk,
      })]);
      if (saved.cancelled) return;
      if (saved.error) throw new Error(saved.error);

      const { error: notifErr } = await supabase
        .from('notifications')
        .insert([{
          sender_id: user?.id || null,
          recipient_role: 'accountant',
          service_id: task.id,
          title: isAr ? 'دفعة جديدة في سجل المبيعات' : 'New payment in the Sales Register',
          message: isAr
            ? `دفعة بقيمة ${amountPaid.toFixed(3)} ر.ع للعمل "${task.title}".`
            : `OMR ${amountPaid.toFixed(3)} received for "${task.title}".`,
          type: 'payment_logged'
        }]);
      if (notifErr) console.warn('Payment notification notice:', notifErr);

      // Close modal & reset
      setSelectedTaskForPayment(null);
      setPaymentData({
        amount: '',
        gov_fee: '0',
        payment_method: 'Bank transfer',
        payment_reference: '',
        payment_date: new Date().toISOString().split('T')[0],
        notes: ''
      });

      setNotification({
        show: true,
        title: isAr ? 'تم تسجيل الدفعة' : 'Payment saved',
        message: saved.remaining
          ? (isAr ? `المتبقي ${saved.remaining.toFixed(3)} ر.ع` : `Still to collect: OMR ${saved.remaining.toFixed(3)}`)
          : (isAr ? 'مدفوع بالكامل.' : 'Fully paid.'),
        type: 'success'
      });
    } catch (err: any) {
      setPayError(err.message || (isAr ? 'تعذر تسجيل الدفعة.' : 'Could not record the payment.'));
    } finally {
      setIsProcessingAction(null);
    }
  };

  // Filter Tasks
  const filteredTasks = tasks.filter(task => {
    const matchesSearch = !deferredSearch.trim() ||
      task.title.toLowerCase().includes(deferredSearch.toLowerCase()) ||
      (task.clients?.company_name || '').toLowerCase().includes(deferredSearch.toLowerCase());

    const matchesStatus = statusFilter === 'all' || 
      (statusFilter === 'started' ? (task.status === 'started' || task.status === 'ongoing') : task.status === statusFilter);

    return matchesSearch && matchesStatus;
  });


  return (
    <div className="space-y-6 pb-12" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Toast Notification */}
      {notification.show && (
        <div className={`fixed top-6 end-6 z-50 flex items-center gap-3 px-5 py-4 rounded-2xl shadow-2xl border backdrop-blur-md transition-all duration-300 animate-in fade-in slide-in-from-top-4 ${
          notification.type === 'success'
            ? 'bg-emerald-900/95 text-emerald-100 border-emerald-500/30'
            : 'bg-red-900/95 text-red-100 border-red-500/30'
        }`}>
          {notification.type === 'success' ? <CheckCircle2 size={20} className="text-emerald-400 shrink-0" /> : <AlertTriangle size={20} className="text-red-400 shrink-0" />}
          <div>
            <p className="text-xs font-black uppercase tracking-wider">{notification.title}</p>
            <p className="text-xs font-semibold mt-0.5 text-white/90">{notification.message}</p>
          </div>
        </div>
      )}

      {/* ── Header ──────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-gray-900">{isAr ? 'المهام والخدمات' : 'Tasks & Services'}</h1>
          <p className="mt-0.5 text-sm font-medium text-gray-500">
            {isAr ? 'أعمالك ودفعاتك وحالة المراجعة في مكان واحد.' : 'Your works, payments and review status in one place.'}
          </p>
        </div>
        <button
              type="button"
              onClick={openAddTaskModal}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#A11212] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#860e0e]"
            >
              <Plus size={16} />
              <span>{isAr ? 'إضافة خدمة / مهمة' : 'Add Task / Service'}</span>
            </button>
      </div>

      {/* ── STATUS TILES: counts, and a click shows only that stage ── */}
      {!loading && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {COLUMNS.map(col => {
            const count = tasks.filter(t => (col.key === 'started' ? (t.status === 'started' || t.status === 'ongoing') : t.status === col.key)).length;
            const on = statusFilter === col.key;
            return (
              <button
                key={col.key}
                type="button"
                onClick={() => { setStatusFilter(on ? 'all' : col.key); setLimit(PAGE_SIZE); }}
                aria-pressed={on}
                className={`cursor-pointer rounded-xl border bg-white p-4 text-start transition-colors hover:bg-gray-50 ${on ? 'border-[#A11212] ring-1 ring-[#A11212]/30' : 'border-gray-200'}`}
              >
                <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                  <span className={`h-2.5 w-2.5 rounded-full ${col.color}`} />
                  {isAr ? col.label_ar : col.label_en}
                </span>
                <span className="mt-1 block text-2xl font-semibold text-gray-900">{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* ── SEARCH AND VIEW ─────────────────────────────────────── */}
      <div className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-md sm:flex-1">
          <Search size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => { setSearchTerm(e.target.value); setLimit(PAGE_SIZE); }}
            placeholder={isAr ? 'بحث في المهام أو أسماء الشركات...' : 'Search tasks or clients...'}
            className="w-full rounded-lg border border-gray-200 bg-white py-2 ps-9 pe-3 text-sm text-gray-900 outline-none focus:border-[#A11212]"
          />
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-gray-500">{filteredTasks.length} {isAr ? 'عمل' : 'works'}</span>
          <div className="flex rounded-lg bg-gray-100 p-1">
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${viewMode === 'kanban' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-900'}`}
            >
              {isAr ? 'لوحة' : 'Board'}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${viewMode === 'list' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-900'}`}
            >
              {isAr ? 'قائمة' : 'List'}
            </button>
          </div>
        </div>
      </div>

      {/* ── MAIN TASK VIEWS (KANBAN OR LIST) ─────────────────────────── */}
      {loading ? (
        <div className="flex justify-center items-center h-64 bg-white rounded-3xl border border-gray-100">
          <div className="flex flex-col items-center gap-3">
            <div className="w-10 h-10 border-4 border-[#A11212] border-t-transparent rounded-full animate-spin" />
            <p className="text-xs font-bold text-gray-400">{isAr ? 'جاري تحميل المهام...' : 'Loading tasks...'}</p>
          </div>
        </div>
      ) : viewMode === 'list' ? (
        /* ── LIST VIEW ─────────────────────────────────────────────── */
        filteredTasks.length === 0 ? (
          <div className="rounded-xl border border-gray-200 bg-white px-6 py-14 text-center">
            <Briefcase size={28} className="mx-auto mb-3 text-gray-300" />
            <p className="text-sm font-medium text-gray-700">{isAr ? 'لا توجد مهام تطابق البحث' : 'No tasks match your search'}</p>
            <p className="mt-1 text-xs text-gray-500">{isAr ? 'جرّب البحث باسم آخر أو أزل التصفية.' : 'Try another name, or clear the stage filter.'}</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] text-sm">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                    <th className="px-5 py-3 text-start">{isAr ? 'العمل' : 'Work'}</th>
                    <th className="px-5 py-3 text-start">{isAr ? 'العميل' : 'Client'}</th>
                    <th className="px-5 py-3 text-start">{isAr ? 'الدورة' : 'Cycle'}</th>
                    <th className="px-5 py-3 text-start">{isAr ? 'المرحلة' : 'Stage'}</th>
                    <th className="px-5 py-3 text-start">{isAr ? 'الرسوم (ر.ع)' : 'Fee (OMR)'}</th>
                    <th className="px-5 py-3 text-start">{isAr ? 'الدفع' : 'Payment'}</th>
                    <th className="px-5 py-3 text-end">{isAr ? 'إجراء' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredTasks.slice(0, limit).map(task => {
                    const colInfo = COLUMNS.find(c => {
                      if (c.key === 'started') return task.status === 'started' || task.status === 'ongoing';
                      return c.key === task.status;
                    }) || COLUMNS[0];
                    return (
                      <tr key={task.id} data-task-id={task.id} className={`transition-colors hover:bg-gray-50/60 ${task.id === linkedTaskId ? 'bg-red-50' : ''}`}>
                        <td className="px-5 py-4 align-top">
                          <p className="font-semibold text-gray-900">{task.title}</p>
                          {task.description && <p className="mt-0.5 max-w-xs truncate text-xs text-gray-500">{task.description}</p>}
                          {(task as any).review_note && task.status !== 'completed' && (
                            <p className="mt-1 max-w-xs rounded bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800">
                              {isAr ? 'أعيد للتعديل: ' : 'Sent back: '}{(task as any).review_note}
                            </p>
                          )}
                          {waitingBadge(task)}
{clientBadge(task)}
                        </td>
                        <td className="px-5 py-4 align-top">
                          <p className="max-w-[200px] truncate text-gray-800">{task.clients?.company_name || '—'}</p>
                          {task.request_date && (
                            <p className="mt-0.5 text-[11px] text-gray-400">{isAr ? 'تواصل العميل: ' : 'Approached: '}{String(task.request_date).split('T')[0]}</p>
                          )}
                        </td>
                        <td className="px-5 py-4 align-top">
                          <p className="text-gray-700">{task.duration_type ? cycleLabel(task.duration_type, isAr) : '—'}</p>
                          {quarterButtons(task)}
                        </td>
                        <td className="px-5 py-4 align-top">
                          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${colInfo.badgeCls}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${colInfo.color}`} />
                            {isAr ? colInfo.label_ar : colInfo.label_en}
                          </span>
                        </td>
                        <td className="px-5 py-4 align-top font-mono text-xs font-semibold text-gray-900">{(task.budget || 0).toFixed(3)}</td>
                        <td className="px-5 py-4 align-top">{paymentBadge(task)}</td>
                        <td className="px-5 py-4 align-top">
                          <div className="flex items-center justify-end gap-2">
                            {primaryAction(task)}
                            <RowMenu items={taskMenu(task)} isAr={isAr} />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {filteredTasks.length > limit && (
              <button type="button" onClick={() => setLimit(l => l + PAGE_SIZE)} className="mx-auto my-4 block cursor-pointer rounded-lg border border-gray-200 bg-white px-5 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50">
                {isAr ? 'عرض المزيد' : 'Show more'} ({filteredTasks.length - limit})
              </button>
            )}
          </div>
        )
      ) : (
        /* ── BOARD VIEW ────────────────────────────────────────────── */
        <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map(col => {
            const columnTasks = filteredTasks.filter(t => {
              if (col.key === 'started') return t.status === 'started' || t.status === 'ongoing';
              return t.status === col.key;
            });
            const columnTotal = columnTasks.reduce((sum, t) => sum + (t.budget || 0), 0);

            return (
              <div key={col.key} className="overflow-hidden rounded-xl border border-gray-200 bg-gray-50/60">
                <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className={`h-2.5 w-2.5 rounded-full ${col.color}`} />
                    <h3 className="text-sm font-semibold text-gray-900">{isAr ? col.label_ar : col.label_en}</h3>
                    <span className="text-xs text-gray-400">{columnTasks.length}</span>
                  </div>
                  <span className="text-xs font-medium text-gray-500">OMR {columnTotal.toFixed(3)}</span>
                </div>

                <div className="max-h-[650px] space-y-3 overflow-y-auto p-3">
                  {columnTasks.length === 0 ? (
                    <p className="py-10 text-center text-xs text-gray-400">{isAr ? 'لا توجد أعمال هنا' : 'No works here'}</p>
                  ) : (
                    columnTasks.slice(0, limit).map(task => (
                      <div
                        key={task.id}
                        data-task-id={task.id}
                        className={`rounded-lg border border-gray-200 bg-white p-4 ${task.id === linkedTaskId ? 'ring-2 ring-[#A11212]' : ''}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h4 className="truncate text-sm font-semibold text-gray-900" title={task.title}>{task.title}</h4>
                            <p className="mt-0.5 truncate text-xs text-gray-500">{task.clients?.company_name || '—'}</p>
                          </div>
                          <RowMenu items={taskMenu(task)} isAr={isAr} />
                        </div>

                        {(task as any).review_note && task.status !== 'completed' && (
                          <p className="mt-2 rounded bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800">
                            {isAr ? 'أعيد للتعديل: ' : 'Sent back: '}{(task as any).review_note}
                          </p>
                        )}
                        {waitingBadge(task)}
{clientBadge(task)}

                        <p className="mt-3 text-sm font-semibold text-gray-600">OMR {(task.budget || 0).toFixed(3)}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                          {paymentBadge(task)}
                          <span>{task.duration_type ? cycleLabel(task.duration_type, isAr) : ''}</span>
                        </div>
                        {quarterButtons(task)}

                        <div className="mt-3 flex items-center justify-between gap-2 border-t border-gray-100 pt-3">
                          <button
                            type="button"
                            onClick={() => openPayment(task)}
                            className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-bold text-gray-600 hover:text-[#A11212] hover:underline"
                          >
                            <Receipt size={12} />{isAr ? 'تسجيل دفعة' : 'Log payment'}
                          </button>
                          {primaryAction(task)}
                        </div>
                      </div>
                    ))
                  )}
                </div>
                {columnTasks.length > limit && (
                  <button type="button" onClick={() => setLimit(l => l + PAGE_SIZE)} className="mx-auto mb-3 block cursor-pointer rounded-lg border border-gray-200 bg-white px-5 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50">
                    {isAr ? 'عرض المزيد' : 'Show more'} ({columnTasks.length - limit})
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {clientPanel && (
        <WorkClientPanel
          work={{ id: clientPanel.id, title: clientPanel.title, status: clientPanel.status, client_id: clientPanel.client_id, company: clientPanel.clients?.company_name, estimated_date: clientPanel.estimated_date }}
          isAr={isAr}
          onClose={() => setClientPanel(null)}
          onChanged={() => void fetchTasks(true)}
        />
      )}

      {/* ── MODAL: CONFIRM A STATUS CHANGE ───────────────────────── */}
      {confirmBox && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-gray-900/60 p-4">
          <div className="w-full max-w-md space-y-4 rounded-xl bg-white p-5 shadow-2xl" dir={isAr ? 'rtl' : 'ltr'}>
            <h3 className="text-base font-semibold text-gray-900">{confirmBox.title}</h3>
            <div className="space-y-1.5 text-sm text-gray-600">
              {confirmBox.lines.map((line, i) => <p key={i} className={i === 0 ? 'font-medium text-gray-900' : ''}>{line}</p>)}
            </div>
            {confirmBox.warn && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{confirmBox.warn}</p>}
            {confirmBox.choices && (
              <select value={confirmChoice} onChange={e => {
                const next = e.target.value;
                const templates = confirmBox.clientTemplates || {};
                // Fill in the ready message, unless the employee already wrote their own
                if (!clientNote.trim() || Object.values(templates).includes(clientNote)) setClientNote(templates[next] || '');
                setConfirmChoice(next);
              }} className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]">
                {confirmBox.choices.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            )}
            {confirmBox.askNote && (
              <textarea
                rows={3}
                value={confirmNote}
                onChange={e => setConfirmNote(e.target.value)}
                placeholder={confirmBox.notePlaceholder || (isAr ? 'ما الذي يجب تعديله؟' : 'What needs to change?')}
                className="w-full resize-none rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-[#A11212]"
              />
            )}
            {confirmBox.askDate && (
              <label className="block">
                <span className="mb-1 block text-sm font-medium text-gray-700">{isAr ? 'الموعد المتوقع للعميل (اختياري)' : 'Expected date for the client (optional)'}</span>
                <input type="date" min={new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 10)} value={confirmDate} onChange={e => setConfirmDate(e.target.value)} className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]" />
                <span className="mt-1 block text-xs text-gray-500">{isAr ? 'تقدير يراه العميل، وليس موعداً نهائياً.' : 'An estimate the client sees, not a deadline.'}</span>
              </label>
            )}
            {clientBox && (
              <div className="space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-gray-900">
                  <input type="checkbox" checked={tellClient} onChange={e => setTellClient(e.target.checked)} className="h-4 w-4 accent-[#A11212]" />
                  {isAr ? 'أظهر السبب للعميل في بوابته' : 'Show this to the client in their portal'}
                </label>
                {tellClient && (
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={clientNote}
                    onChange={e => setClientNote(e.target.value)}
                    aria-label={isAr ? 'رسالة للعميل' : 'Message to the client'}
                    placeholder={isAr ? 'رسالة للعميل: ما الذي تحتاجه منه بالضبط؟' : 'Message to the client: what exactly do you need?'}
                    className="w-full resize-none rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#A11212]"
                  />
                )}
                <p className="text-xs text-gray-500">
                  {isAr ? 'يظهر فقط للعملاء الذين لديهم دخول للبوابة. للآخرين أرسله بالواتساب.' : 'Only clients with a portal login see this. For others, send it on WhatsApp.'}
                </p>
                {confirmBox.whatsappPhone && clientNote.trim() && (
                  <a
                    href={waLink(confirmBox.whatsappPhone, clientNote.trim())}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 text-sm font-medium text-emerald-700 hover:bg-emerald-50"
                  >
                    {isAr ? 'إرسال نفس الرسالة بالواتساب' : 'Send this message on WhatsApp'}
                  </a>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setConfirmBox(null)} disabled={confirming} className="flex-1 cursor-pointer rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">{isAr ? 'إلغاء' : 'Cancel'}</button>
              {confirmBox.alt && (
                <button type="button" onClick={confirmBox.alt.run} disabled={confirming} className="flex-1 cursor-pointer rounded-lg border border-[#A11212] bg-white px-3 py-2 text-sm font-medium text-[#A11212] hover:bg-red-50">{confirmBox.alt.label}</button>
              )}
              <button
                type="button"
                onClick={submitConfirm}
                disabled={confirming}
                className={`flex-1 cursor-pointer rounded-lg px-3 py-2 text-sm font-medium text-white disabled:opacity-50 ${confirmBox.danger ? 'bg-red-700 hover:bg-red-800' : 'bg-[#A11212] hover:bg-[#800e0e]'}`}
              >
                {confirming ? (isAr ? 'يرجى الانتظار...' : 'Please wait...') : confirmBox.label}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: LOG PAYMENT ───────────────────────────────────── */}
      {selectedTaskForPayment && (() => {
        const task = selectedTaskForPayment;
        const fee = feeOf(task);
        const paid = task.paid_amount || 0;
        const owing = balanceOf(task);
        const repeats = repeatsOf(task);
        const amount = parseFloat(paymentData.amount) || 0;
        const fullyPaid = !repeats && fee > 0 && owing === 0;
        const after = Math.max(0, +(owing - amount).toFixed(3));
        const busy = isProcessingAction === task.id;
        const fieldCls = 'mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-[#A11212]';
        const labelCls = 'block text-xs font-medium text-gray-600';
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/60 p-4">
            <div className="max-h-[94vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white shadow-2xl" dir={isAr ? 'rtl' : 'ltr'}>
              <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-gray-900">{isAr ? 'تسجيل دفعة' : 'Log payment'}</h3>
                  <p className="truncate text-sm text-gray-500">{workLine(task)}</p>
                </div>
                <button type="button" aria-label={isAr ? 'إغلاق' : 'Close'} onClick={() => setSelectedTaskForPayment(null)} className="cursor-pointer rounded-full p-1.5 text-gray-400 hover:bg-gray-100"><X size={18} /></button>
              </div>

              <form onSubmit={handlePaymentSubmit} className="space-y-4 px-5 py-4">
                {repeats ? (
                  <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm">
                    <p className="text-xs text-gray-500">{isAr ? 'الرسوم لكل فترة' : 'Fee for each period'}</p>
                    <p className="font-semibold text-gray-900">OMR {money3(fee)}</p>
                    <p className="mt-1 text-xs text-gray-500">{isAr ? 'العمل المتكرر تُدفع كل فترة على حدة.' : 'A repeating work is paid again each period.'}</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 divide-x divide-gray-200 rounded-lg border border-gray-200 bg-gray-50 py-3 text-center rtl:divide-x-reverse">
                    <div><p className="text-xs text-gray-500">{isAr ? 'الرسوم' : 'Fee'}</p><p className="text-sm font-semibold text-gray-900">{money3(fee)}</p></div>
                    <div><p className="text-xs text-gray-500">{isAr ? 'المدفوع' : 'Paid so far'}</p><p className="text-sm font-semibold text-gray-900">{money3(paid)}</p></div>
                    <div><p className="text-xs text-gray-500">{isAr ? 'المتبقي' : 'Left to pay'}</p><p className={`text-sm font-semibold ${owing > 0 ? 'text-[#A11212]' : 'text-emerald-700'}`}>{money3(owing)}</p></div>
                  </div>
                )}

                {fullyPaid && (
                  <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                    <input type="checkbox" checked={extraOk} onChange={e => setExtraOk(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#A11212]" />
                    <span>{isAr ? 'هذا العمل مدفوع بالكامل. أريد إضافة دفعة أخرى.' : 'This work is already fully paid. I want to add another payment.'}</span>
                  </label>
                )}

                <div>
                  <label className={labelCls}>{isAr ? 'المبلغ المستلم (ر.ع) *' : 'Amount received (OMR) *'}</label>
                  <NumericInput
                    step="0.001"
                    min="0"
                    required
                    value={amount}
                    onValueChange={val => setPaymentData({ ...paymentData, amount: val > 0 ? String(val) : '' })}
                    placeholder="0.000"
                    className={fieldCls}
                  />
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                    {!repeats && owing > 0 && amount !== owing ? (
                      <button type="button" onClick={() => setPaymentData({ ...paymentData, amount: String(owing) })} className="cursor-pointer font-medium text-[#A11212] underline">
                        {isAr ? `دفع كامل المتبقي (${money3(owing)})` : `Pay the full balance (${money3(owing)})`}
                      </button>
                    ) : <span />}
                    {!repeats && amount > 0 && owing > 0 && (
                      amount > owing
                        ? <span className="text-amber-700">{isAr ? 'أكثر من المتبقي.' : 'More than the balance.'}</span>
                        : after === 0
                          ? <span className="text-emerald-700">{isAr ? 'سيصبح مدفوعاً بالكامل.' : 'Fully paid after this.'}</span>
                          : <span className="text-gray-500">{isAr ? `المتبقي بعدها: ${money3(after)}` : `Left after this: ${money3(after)}`}</span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={labelCls}>{isAr ? 'طريقة الدفع *' : 'Payment method *'}</label>
                    <select value={paymentData.payment_method} onChange={e => setPaymentData({ ...paymentData, payment_method: e.target.value as any })} className={`${fieldCls} cursor-pointer`}>
                      <option value="Bank transfer">{isAr ? 'تحويل بنكي' : 'Bank transfer'}</option>
                      <option value="POS">{isAr ? 'نقطة بيع (POS)' : 'POS card'}</option>
                      <option value="Mobile Payment">{isAr ? 'دفع عبر الهاتف' : 'Mobile payment'}</option>
                      <option value="Cash">{isAr ? 'نقداً' : 'Cash'}</option>
                      <option value="Cheque">{isAr ? 'شيك' : 'Cheque'}</option>
                      <option value="Online">{isAr ? 'بوابة إلكترونية' : 'Online'}</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>{isAr ? 'تاريخ الدفعة' : 'Payment date'}</label>
                    <input type="date" value={paymentData.payment_date} onChange={e => setPaymentData({ ...paymentData, payment_date: e.target.value })} className={fieldCls} />
                  </div>
                </div>

                <div>
                  <label className={labelCls}>{isAr ? 'رقم الإيصال أو المرجع' : 'Slip or reference number'}</label>
                  <input type="text" value={paymentData.payment_reference} onChange={e => setPaymentData({ ...paymentData, payment_reference: e.target.value })} placeholder={isAr ? 'مثال: رقم التحويل أو الشيك' : 'e.g. transfer number, POS slip, cheque number'} className={fieldCls} />
                </div>

                <div>
                  <label className={labelCls}>{isAr ? 'الرسوم الحكومية المدفوعة (اختياري)' : 'Government fees paid (optional)'}</label>
                  <NumericInput
                    step="0.001"
                    min="0"
                    value={parseFloat(paymentData.gov_fee) || 0}
                    onValueChange={val => setPaymentData({ ...paymentData, gov_fee: val > 0 ? String(val) : '' })}
                    placeholder="0.000"
                    className={fieldCls}
                  />
                  <p className="mt-1 text-xs text-gray-400">{isAr ? 'الجزء من المبلغ الذي دُفع للجهة الحكومية. يُخصم عند حساب الربح.' : 'The part of this amount that was paid to the government. It is taken off when profit is worked out.'}</p>
                </div>

                <div>
                  <label className={labelCls}>{isAr ? 'ملاحظات (اختياري)' : 'Note (optional)'}</label>
                  <textarea rows={2} value={paymentData.notes} onChange={e => setPaymentData({ ...paymentData, notes: e.target.value })} className={`${fieldCls} resize-none`} />
                </div>

                {payError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{payError}</p>}

                <div className="flex gap-2 border-t border-gray-100 pt-4">
                  <button type="button" onClick={() => setSelectedTaskForPayment(null)} disabled={busy} className="flex-1 cursor-pointer rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">{isAr ? 'إلغاء' : 'Cancel'}</button>
                  <button type="submit" disabled={busy} className="flex-1 cursor-pointer rounded-lg bg-[#A11212] px-3 py-2 text-sm font-medium text-white hover:bg-[#800e0e] disabled:opacity-50">
                    {busy ? (isAr ? 'جارٍ الحفظ...' : 'Saving...') : (isAr ? 'حفظ الدفعة' : 'Save payment')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* ── MODAL: ADD / EDIT UNIFIED TASK & SERVICE ─────────────────────── */}
      {isTaskModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl border border-gray-100 overflow-hidden" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="p-6 border-b border-gray-100 flex items-center justify-between bg-gray-50/60">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-red-50 text-[#A11212] flex items-center justify-center">
                  <Briefcase size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-gray-900">
                    {editingTask
                      ? (isAr ? 'تعديل المهمة / الخدمة' : 'Edit Task & Service')
                      : (isAr ? 'إضافة مهمة أو خدمة جديدة' : 'Add New Task / Service')}
                  </h3>
                  <p className="text-xs text-gray-500 font-medium">
                    {isAr ? 'تسجيل خدمة جديدة للعميل ومزامنتها في سجل المهام و DSR' : 'Create a client service task and sync with DSR'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsTaskModalOpen(false);
                  setEditingTask(null);
                }}
                className="p-2 hover:bg-gray-200 rounded-full transition-colors text-gray-400 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveTaskService} onKeyDown={handleFormEnterKeyDown} autoComplete="off" className="p-6 space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-black text-gray-600 uppercase">
                    {isAr ? 'عنوان المهمة / الخدمة *' : 'Task / Service Title *'}
                  </label>
                  </div>

                <ServiceSelect
                  required
                  isAr={isAr}
                  preferDept={taskForm.department_id}
                  value={taskForm.title}
                  onChange={(title, dept) => setTaskForm(prev => ({ ...prev, title, useCustomTitle: true, department_id: dept || prev.department_id, period_year: taxServiceKind(title) ? (prev.period_year || defaultTaxYear(taxServiceKind(title))) : prev.period_year, period_quarters: taxServiceKind(title) === 'vat' || prev.period_year ? prev.period_quarters : [] }))}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                    {isAr ? 'الشركة / العميل' : 'Client Company'}
                  </label>
                  <select
                    value={taskForm.client_id}
                    onChange={e => setTaskForm({ ...taskForm, client_id: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  >
                    <option value="">{isAr ? '-- عميل عام --' : '-- General Client --'}</option>
                    {clientsList.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.company_name}{c.cr_number ? ` (CR: ${c.cr_number})` : ''}
                      </option>
                    ))}
                  </select>
                  {!editingTask && (
                    newClient ? (
                      <div className="mt-2 space-y-2 rounded-xl border border-dashed border-gray-300 bg-gray-50 p-3">
                        <input value={newClient.name} onChange={e => setNewClient({ ...newClient, name: e.target.value })} placeholder={isAr ? 'اسم الشركة *' : 'Company name *'} className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-bold focus:border-[#A11212] focus:outline-none" />
                        <div className="grid grid-cols-2 gap-2">
                          <input inputMode="numeric" dir="ltr" value={newClient.cr} onChange={e => setNewClient({ ...newClient, cr: e.target.value.replace(/\D/g, '').slice(0, 7) })} placeholder={isAr ? 'السجل التجاري (7 أرقام)' : 'CR (7 digits)'} className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-bold focus:border-[#A11212] focus:outline-none" />
                          <input type="tel" dir="ltr" value={newClient.phone} onChange={e => setNewClient({ ...newClient, phone: e.target.value })} placeholder={isAr ? 'الهاتف' : 'Phone'} className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-bold focus:border-[#A11212] focus:outline-none" />
                        </div>
                        {clientMessage && <p role="alert" className="text-[11px] font-bold text-red-700">{clientMessage}</p>}
                        <div className="flex gap-2">
                          <button type="button" disabled={savingClient} onClick={handleAddClient} className="min-h-9 flex-1 cursor-pointer rounded-lg bg-[#A11212] px-3 text-xs font-bold text-white disabled:opacity-50">{savingClient ? (isAr ? 'جارٍ الحفظ…' : 'Saving…') : (isAr ? 'حفظ العميل' : 'Save client')}</button>
                          <button type="button" disabled={savingClient} onClick={() => { setNewClient(null); setClientMessage(''); }} className="min-h-9 cursor-pointer rounded-lg border border-gray-200 bg-white px-3 text-xs font-bold text-gray-700">{isAr ? 'إلغاء' : 'Cancel'}</button>
                        </div>
                      </div>
                    ) : (
                      <button type="button" onClick={() => { setNewClient({ name: '', cr: '', phone: '' }); setClientMessage(''); }} className="mt-2 inline-flex min-h-9 cursor-pointer items-center gap-1.5 text-xs font-bold text-[#A11212] hover:underline"><Plus size={13} />{isAr ? 'عميل غير موجود؟ أضفه' : 'Client not in the list? Add it'}</button>
                    )
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                    {isAr ? 'القسم' : 'Department'}
                  </label>
                  <select
                    value={taskForm.department_id}
                    onChange={e => {
                      const nextDept = e.target.value;
                      const firstSvc = getDepartmentServicesList(nextDept)[0] || '';
                      setTaskForm(prev => ({
                        ...prev,
                        department_id: nextDept,
                        title: prev.useCustomTitle ? prev.title : firstSvc,
                      }));
                    }}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  >
                    {getAllDepartments().map(d => (
                      <option key={d.id} value={d.id}>
                        {isAr ? d.name_ar : d.name}
                      </option>
                    ))}
                  </select>
                </div>

              </div>

              {!editingTask && (
                <PeriodPicker
                  isAr={isAr}
                  service={taskForm.title}
                  year={taskForm.period_year}
                  quarters={taskForm.period_quarters}
                  custom={taskForm.period_custom}
                  onChange={v => setTaskForm(prev => ({ ...prev, ...v }))}
                />
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                    {isAr ? 'الأتعاب (ر.ع)' : 'Fee (OMR)'}
                  </label>
                  <NumericInput
                    step="0.001"
                    min="0"
                    value={taskForm.charge_amount}
                    onValueChange={val => setTaskForm({ ...taskForm, charge_amount: val })}
                    placeholder="0.000"
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                    {isAr ? 'الدورة / التكرار' : 'Duration'}
                  </label>
                  <select
                    value={taskForm.duration_type}
                    onChange={e => setTaskForm({ ...taskForm, duration_type: e.target.value as any })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  >
                    <BillingCycleOptions isAr={isAr} />
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                    {isAr ? 'الرسوم الحكومية (ر.ع)' : 'Gov. Fee (OMR)'}
                  </label>
                  <NumericInput
                    step="0.001"
                    min="0"
                    value={taskForm.gov_fee}
                    onValueChange={val => setTaskForm({ ...taskForm, gov_fee: val })}
                    placeholder="0.000"
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  />
                </div>

              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                    {isAr ? 'ملاحظات / تفاصيل' : 'Description'}
                  </label>
                  <input
                    type="text"
                    value={taskForm.description}
                    onChange={e => setTaskForm({ ...taskForm, description: e.target.value })}
                    placeholder={isAr ? 'تفاصيل مختصرة للعمل...' : 'Scope / remarks...'}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  />
                </div>
              </div>

              <div className="flex gap-3 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => {
                    setIsTaskModalOpen(false);
                    setEditingTask(null);
                  }}
                  className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 py-3 rounded-xl font-black text-xs uppercase cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSavingTask}
                  className="flex-1 bg-[#A11212] hover:bg-[#800e0e] text-white py-3 rounded-xl font-black text-xs uppercase transition-all shadow-md disabled:opacity-50 cursor-pointer"
                >
                  {isSavingTask
                    ? (isAr ? 'جاري الحفظ...' : 'Saving...')
                    : editingTask
                      ? (isAr ? 'حفظ التعديلات' : 'Save Changes')
                      : (isAr ? 'إضافة المهمة والخدمة' : 'Add Task & Service')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
