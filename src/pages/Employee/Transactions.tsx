import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import { useTranslation } from 'react-i18next';
import {
  Briefcase,
  Clock,
  CheckCircle2,
  AlertTriangle,
  PlayCircle,
  Calendar,
  Building2,
  RefreshCw,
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
  ShieldCheck,
  Receipt,
  Filter,
  Check,
  Kanban,
  LayoutList,
  List,
  Edit,
  Trash2,
  Plus
} from 'lucide-react';
import { addDSREntry, autoCreateDSREntryFromTask, deleteDSRsByTask, getLocalTodayDate } from '../../utils/dsrSync';
import { normalizeDepartmentId, isServiceMatchingDepartment, getDepartmentServicesList } from '../../utils/departmentScoping';
import { getAllDepartments } from '../../config/departments';
import NumericInput from '../../components/common/NumericInput';
import { handleFormEnterKeyDown } from '../../utils/formNavigation';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface ServiceTask {
  id: string;
  title: string;
  status: 'pending' | 'started' | 'ongoing' | 'under_review' | 'completed' | 'delayed' | 'cancelled';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  description: string | null;
  budget: number;
  charge_amount?: number | null;
  duration_type?: string | null;
  quarterly_status?: { q1: string; q2: string; q3: string; q4: string } | null;
  payment_status?: string | null;
  invoice_issued?: boolean | null;
  activities?: { id: string; title: string; completed: boolean }[] | null;
  due_date: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  client_id: string | null;
  employee_id: string | null;
  department_id?: string | null;
  clients?: {
    id?: string;
    company_name: string;
    email?: string | null;
    phone?: string | null;
  } | null;
  invoices?: Array<{
    id: string;
    invoice_number: string;
    status: string;
    amount: number;
  }>;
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
  const { user, role, departmentId } = useAuth();
  const isAr = i18n.language === 'ar';

  const effectiveDeptId = React.useMemo(() => {
    return normalizeDepartmentId(departmentId || user?.user_metadata?.department_id);
  }, [departmentId, user?.user_metadata?.department_id]);

  const [tasks, setTasks] = useState<ServiceTask[]>([]);
  const [clientsList, setClientsList] = useState<Array<{ id: string; company_name: string; cr_number?: string | null }>>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban');

  // Create / Edit Task & Service Modal State
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<ServiceTask | null>(null);
  const [isSavingTask, setIsSavingTask] = useState(false);
  const [taskForm, setTaskForm] = useState({
    title: '',
    useCustomTitle: false,
    period: '',
    client_id: '',
    department_id: effectiveDeptId || 'bookkeeping',
    charge_amount: 0,
    duration_type: 'one_time' as 'one_time' | 'quarterly' | 'monthly' | 'annual',
    priority: 'medium' as 'low' | 'medium' | 'high' | 'urgent',
    due_date: '',
    description: '',
  });

  const formatDueDate = (raw?: string | null): string => {
    if (!raw) return '';
    return String(raw).split('T')[0];
  };

  // Modal States
  const [selectedTaskForPayment, setSelectedTaskForPayment] = useState<ServiceTask | null>(null);
  const [isProcessingAction, setIsProcessingAction] = useState<string | null>(null);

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
  const fetchTasks = useCallback(async () => {
    setLoading(true);
    try {
      // 1. Fetch services, invoices, and active clients in parallel
      const [servicesRes, invoicesRes, clientsRes] = await Promise.all([
        supabase
          .from('services')
          .select(`
            *,
            clients (
              id,
              company_name,
              email,
              phone,
              is_archived
            )
          `)
          .order('created_at', { ascending: false }),
        supabase
          .from('invoices')
          .select('id, invoice_number, status, amount, service_id, client_id'),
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
      const rawInvoices = invoicesRes.data || [];

      // Map invoices by service_id
      const invoicesMap = new Map<string, any[]>();
      rawInvoices.forEach((inv: any) => {
        if (inv.service_id) {
          const list = invoicesMap.get(inv.service_id) || [];
          list.push(inv);
          invoicesMap.set(inv.service_id, list);
        }
      });

      const formattedTasks: ServiceTask[] = (rawServices as any[])
        .filter((task: any) => {
          const clientObj = Array.isArray(task.clients) ? task.clients[0] : task.clients;
          if (task.status === 'cancelled' || clientObj?.is_archived) return false;
          if (role === 'manager' || role === 'admin') return true;
          if (task.employee_id && user?.id && task.employee_id === user.id) return true;
          if (!task.employee_id) return true; // Available for staff in this department to claim/start
          if (task.department_id && normalizeDepartmentId(task.department_id) === effectiveDeptId) return true;
          if (isServiceMatchingDepartment(task.title, effectiveDeptId)) return true;
          return false;
        })
        .map((task: any) => {
          const budgetMatch = task.description?.match(/Contract Fee: OMR\s*(\d+(\.\d+)?)/i) || task.description?.match(/Fee: OMR\s*(\d+(\.\d+)?)/i);
          const parsedBudget = Number(task.charge_amount) || Number(task.budget) || (budgetMatch ? Number(budgetMatch[1]) : 0);
          return {
            ...task,
            budget: parsedBudget,
            charge_amount: Number(task.charge_amount) || parsedBudget,
            status: task.status === 'ongoing' ? 'started' : task.status,
            clients: Array.isArray(task.clients)
              ? (task.clients[0] || null)
              : (task.clients || null),
            invoices: invoicesMap.get(task.id) || []
          };
        });

      setTasks(formattedTasks);
    } catch (err) {
      console.error('Fetch tasks exception:', err);
    } finally {
      setLoading(false);
    }
  }, [user?.id, role, effectiveDeptId]);

  useEffect(() => {
    fetchTasks();

    // Supabase Realtime Subscription for Task Updates & Invoices
    const channel = supabase
      .channel('employee-tasks-live-channel')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'services' },
        () => {
          fetchTasks();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'invoices' },
        () => {
          fetchTasks();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchTasks]);

  // ── Task Start Action & Idempotent Auto-Invoicing ──────────────────────────
  const handleStartTask = async (task: ServiceTask) => {
    setIsProcessingAction(task.id);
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

      // Step B: Idempotent Draft Invoice Generation (Check if invoice exists first)
      const { data: existingInvoices } = await supabase
        .from('invoices')
        .select('id, invoice_number')
        .eq('service_id', task.id);

      let invoiceNumber = '';
      if (!existingInvoices || existingInvoices.length === 0) {
        const generatedInvNumber = `INV-${Date.now().toString().slice(-6)}`;
        invoiceNumber = generatedInvNumber;
        const invoiceBudget = Number(task.charge_amount) || Number(task.budget) || 0;
        const realVat = invoiceBudget > 0 ? Math.round(invoiceBudget * 0.05 * 1000) / 1000 : 0;
        const totalInvoice = invoiceBudget + realVat;

        const { error: invErr } = await supabase
          .from('invoices')
          .insert([{
            invoice_number: generatedInvNumber,
            service_id: task.id,
            client_id: task.client_id,
            created_by: user?.id || null,
            amount: invoiceBudget,
            tax_amount: realVat,
            total_amount: totalInvoice,
            status: 'unpaid',
            due_date: task.due_date || new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0],
            notes: `Auto-generated draft invoice upon work start for task: "${task.title}"`
          }]);

        if (invErr) console.warn('Draft invoice creation notice:', invErr.message);

        // Step C: Push Realtime Notification to Accounts Team
        const { error: notifErr } = await supabase
          .from('notifications')
          .insert([{
            sender_id: user?.id || null,
            recipient_role: 'accountant',
            service_id: task.id,
            title: isAr ? 'بدء مهمة جديدة - مسودة فاتورة وسجل DSR جاهز' : 'New Task Started - Draft Invoice & DSR Ready',
            message: isAr
              ? `قام الموظف ببدء العمل على المهمة "${task.title}". تم إنشاء مسودة فاتورة وقيد DSR بقيمة ${invoiceBudget.toFixed(3)} ر.ع.`
              : `Work started on task "${task.title}". Draft invoice ${generatedInvNumber} & DSR entry (OMR ${invoiceBudget.toFixed(3)}) synced to Accounts.`,
            type: 'task_started'
          }]);
        if (notifErr) console.warn('Notification notice:', notifErr);

        // Step D: Auto-Register DSR Entry upon work start
        addDSREntry({
          id: `dsr-task-${task.id}`,
          date: new Date().toISOString().split('T')[0],
          payment_date: new Date().toISOString().split('T')[0],
          payment_method: 'Bank transfer',
          employee_name: user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Staff Member',
          employee_id: user?.id,
          department_id: effectiveDeptId,
          service: task.title,
          company_name: task.clients?.company_name || 'Valued Client',
          client_id: task.client_id || undefined,
          cr_number: (task.clients as any)?.cr_number || '',
          amount: invoiceBudget,
          gov_fee: 0,
          status: 'Unpaid',
          accountant_note: `Auto-created on task start: ${task.title}`,
          invoice_issued: false,
          invoice_number: invoiceNumber || undefined,
        });
      }

      setNotification({
        show: true,
        title: isAr ? 'تم بدء المهمة ومزامنة DSR بنجاح' : 'Work Started & DSR Synced',
        message: isAr
          ? `تم تحديث حالة المهمة، وقيد المعاملة تلقائياً في سجل DSR وإرسال إشعار للمحاسبة.`
          : `Task is In Progress. DSR entry & draft invoice automatically created for Accounts.`,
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
  const handleUpdateStatus = async (taskId: string, newStatus: ServiceTask['status']) => {
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, status: newStatus } : t));

    try {
      const payload: any = { status: newStatus };
      if (newStatus === 'completed') {
        payload.completed_at = new Date().toISOString();
      }

      let { error } = await supabase.from('services').update(payload).eq('id', taskId);
      if (error && error.message?.includes('completed_at')) {
        delete payload.completed_at;
        const retry = await supabase.from('services').update(payload).eq('id', taskId);
        error = retry.error;
      }
      if (error) throw error;

      setNotification({
        show: true,
        title: isAr ? 'تم تحديث الحالة' : 'Status Updated',
        message: isAr ? 'تم حفظ حالة المهمة بنجاح.' : `Task moved to ${newStatus}.`,
        type: 'success'
      });
    } catch (err: any) {
      setNotification({
        show: true,
        title: isAr ? 'خطأ' : 'Error',
        message: err.message || 'Failed to update status',
        type: 'error'
      });
      fetchTasks();
    }
  };

  // ── Create / Edit / Delete Unified Task & Service ─────────────────────────
  const openAddTaskModal = () => {
    const defaultDept = effectiveDeptId || 'bookkeeping';
    const firstCatalogSvc = getDepartmentServicesList(defaultDept)[0] || '';
    setEditingTask(null);
    setTaskForm({
      title: firstCatalogSvc,
      useCustomTitle: !firstCatalogSvc,
      period: '',
      client_id: clientsList[0]?.id || '',
      department_id: defaultDept,
      charge_amount: 0,
      duration_type: 'one_time',
      priority: 'medium',
      due_date: '',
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
      period: '',
      client_id: task.client_id || '',
      department_id: dept,
      charge_amount: Number(task.charge_amount) || Number(task.budget) || 0,
      duration_type: (task.duration_type as any) || 'one_time',
      priority: task.priority || 'medium',
      due_date: formatDueDate(task.due_date),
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
      const finalTitle = taskForm.period ? `${baseTitle} (${taskForm.period})` : baseTitle;
      const chargeVal = Number(taskForm.charge_amount) || 0;
      const basePayload: Record<string, any> = {
        title: finalTitle,
        client_id: taskForm.client_id || null,
        department_id: normalizeDepartmentId(taskForm.department_id),
        charge_amount: chargeVal,
        budget: chargeVal,
        duration_type: taskForm.duration_type,
        priority: taskForm.priority,
        due_date: taskForm.due_date || null,
        description: taskForm.description.trim() || null,
      };

      if (taskForm.duration_type === 'quarterly' && !editingTask?.quarterly_status) {
        basePayload.quarterly_status = { q1: 'ongoing', q2: 'pending', q3: 'pending', q4: 'pending' };
      }

      if (editingTask) {
        let { error } = await supabase.from('services').update(basePayload).eq('id', editingTask.id);
        if (error && error.message?.includes('column')) {
          delete basePayload.charge_amount;
          delete basePayload.duration_type;
          delete basePayload.quarterly_status;
          const retry = await supabase.from('services').update(basePayload).eq('id', editingTask.id);
          error = retry.error;
        }
        if (error) throw error;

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

  const handleDeleteTaskService = async (task: ServiceTask) => {
    if (!window.confirm(isAr ? `هل أنت متأكد من حذف "${task.title}"؟` : `Are you sure you want to delete "${task.title}"?`)) {
      return;
    }
    try {
      const { error } = await supabase.from('services').delete().eq('id', task.id);
      if (error) throw error;
      await deleteDSRsByTask(task.id, task.title, task.clients?.company_name);
      setTasks(prev => prev.filter(t => t.id !== task.id));
      setNotification({
        show: true,
        title: isAr ? 'تم الحذف' : 'Deleted',
        message: isAr ? 'تم حذف المهمة بنجاح.' : 'Task/service removed successfully.',
        type: 'success',
      });
    } catch (err: any) {
      setNotification({
        show: true,
        title: isAr ? 'خطأ' : 'Error',
        message: err?.message || 'Failed to delete task/service',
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
    try {
      await supabase.from('services').update({ quarterly_status: updated }).eq('id', task.id);
    } catch (err) {
      console.warn('Quarterly status update notice:', err);
    }
  };

  // ── Payment Logging Handler (Strictly inserts draft receipt) ───────────────
  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTaskForPayment) return;

    const amountPaid = Number(paymentData.amount);
    if (!amountPaid || amountPaid <= 0) {
      setNotification({
        show: true,
        title: isAr ? 'مبلغ غير صالح' : 'Invalid Amount',
        message: isAr ? 'يرجى إدخال مبلغ صحيح للدفعة.' : 'Please enter a valid payment amount.',
        type: 'error'
      });
      return;
    }

    setIsProcessingAction(selectedTaskForPayment.id);
    try {
      const generatedReceiptNo = `REC-${Date.now().toString().slice(-6)}`;
      const linkedInvoiceId = selectedTaskForPayment.invoices && selectedTaskForPayment.invoices.length > 0
        ? selectedTaskForPayment.invoices[0].id
        : null;

      // Strictly insert into receipts with status = 'draft'
      const { error: rcpErr } = await supabase
        .from('receipts')
        .insert([{
          receipt_number: generatedReceiptNo,
          invoice_id: linkedInvoiceId,
          service_id: selectedTaskForPayment.id,
          client_id: selectedTaskForPayment.client_id,
          collected_by: user?.id || null,
          amount_paid: amountPaid,
          gov_fee: Number(paymentData.gov_fee || 0),
          payment_method: paymentData.payment_method,
          payment_reference: paymentData.payment_reference || '',
          payment_date: paymentData.payment_date,
          status: 'draft',
          notes: paymentData.notes || `Draft payment collected for ${selectedTaskForPayment.title}`
        }]);

      if (rcpErr) throw rcpErr;

      // Push Realtime notification to Accounts team for verification
      const { error: notifErr } = await supabase
        .from('notifications')
        .insert([{
          sender_id: user?.id || null,
          recipient_role: 'accountant',
          service_id: selectedTaskForPayment.id,
          receipt_id: null,
          title: isAr ? 'تسجيل دفعة جديدة للتحقق' : 'New Payment Logged for Verification',
          message: isAr
            ? `تم تسجيل دفعة نقدية/بنكية بقيمة ${amountPaid.toFixed(3)} ر.ع للمهمة "${selectedTaskForPayment.title}". بانتظار اعتماد المحاسب والمزامنة في DSR.`
            : `Draft payment of OMR ${amountPaid.toFixed(3)} logged for "${selectedTaskForPayment.title}" (${generatedReceiptNo}). Awaiting verification.`,
          type: 'payment_logged'
        }]);
      if (notifErr) console.warn('Payment notification notice:', notifErr);

      // Sync payment to DSR entry
      addDSREntry({
        id: `dsr-task-${selectedTaskForPayment.id}`,
        date: paymentData.payment_date || new Date().toISOString().split('T')[0],
        employee_name: user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Staff Member',
        employee_id: user?.id,
        department_id: effectiveDeptId,
        service: selectedTaskForPayment.title,
        company_name: selectedTaskForPayment.clients?.company_name || 'Valued Client',
        client_id: selectedTaskForPayment.client_id || undefined,
        cr_number: (selectedTaskForPayment.clients as any)?.cr_number || '',
        amount: amountPaid,
        gov_fee: Number(paymentData.gov_fee || 0),
        status: 'Paid',
        payment_date: paymentData.payment_date,
        payment_method: paymentData.payment_method as any,
        payment_reference: paymentData.payment_reference || undefined,
        accountant_note: `Payment logged (${generatedReceiptNo}) for ${selectedTaskForPayment.title}`,
        invoice_issued: false,
        receipt_number: generatedReceiptNo,
      });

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
        title: isAr ? 'تم تسجيل الدفعة وتحديث سجل DSR' : 'Payment Logged & DSR Updated',
        message: isAr
          ? `تم تسجيل الدفعة (${generatedReceiptNo}) وتحديث سجل DSR بنجاح وإرسال إشعار لفريق المحاسبة.`
          : `Receipt ${generatedReceiptNo} logged & DSR updated. Forwarded to Accounts for verification.`,
        type: 'success'
      });
    } catch (err: any) {
      setNotification({
        show: true,
        title: isAr ? 'خطأ في تسجيل الدفعة' : 'Payment Logging Error',
        message: err.message || 'Could not record receipt',
        type: 'error'
      });
    } finally {
      setIsProcessingAction(null);
    }
  };

  // Filter Tasks
  const filteredTasks = tasks.filter(task => {
    const matchesSearch = !searchTerm.trim() ||
      task.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (task.clients?.company_name || '').toLowerCase().includes(searchTerm.toLowerCase());

    const matchesPriority = priorityFilter === 'all' || task.priority === priorityFilter;
    const matchesStatus = statusFilter === 'all' || 
      (statusFilter === 'started' ? (task.status === 'started' || task.status === 'ongoing') : task.status === statusFilter);

    return matchesSearch && matchesPriority && matchesStatus;
  });

  const handleToggleTallyInvoice = async (task: ServiceTask) => {
    const nextVal = !task.invoice_issued;
    setTasks(prev => prev.map(t => t.id === task.id ? { ...t, invoice_issued: nextVal } : t));
    try {
      const { error } = await supabase.from('services').update({ invoice_issued: nextVal }).eq('id', task.id);
      if (error) console.warn('Tally invoice status update notice:', error.message);
    } catch (err) {
      console.warn('Tally invoice status update error:', err);
    }
  };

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

      {/* ── Header Banner ──────────────────────────────────────────────── */}
      <div className="bg-gradient-to-br from-white to-gray-50/80 p-6 lg:p-8 rounded-3xl border border-gray-100 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="px-3 py-1 bg-[#A11212]/10 text-[#A11212] text-[10px] font-black uppercase tracking-widest rounded-full">
                {isAr ? 'مساحة العمل والتنفيذ' : 'Task Execution & Service Delivery'}
              </span>
              <span className="flex items-center gap-1 text-[11px] font-bold text-gray-400">
                <ShieldCheck size={14} className="text-blue-500" />
                {isAr ? 'مزامنة مباشرة مع DSR' : 'DSR & Tally Tracking'}
              </span>
            </div>
            <h1 className="text-2xl lg:text-3xl font-black text-gray-900 tracking-tight">
              {isAr ? 'المهام والخدمات والتسليم' : 'Tasks & Services Workspace'}
            </h1>
            <p className="text-sm font-medium text-gray-500 mt-1 max-w-2xl">
              {isAr
                ? 'إدارة المهام والخدمات المسندة، متابعة الدورات الربعية، وتسجيل الدفعات و DSR من مكان واحد.'
                : 'Manage all assigned tasks & services, track quarterly cycles, and log payments & DSR from one unified workspace.'}
            </p>
          </div>

          <div className="flex items-center gap-3 self-start md:self-auto">
            <button
              type="button"
              onClick={openAddTaskModal}
              className="flex items-center gap-2 px-5 py-3 bg-[#A11212] hover:bg-[#800e0e] text-white rounded-2xl text-xs font-black shadow-lg shadow-red-900/15 transition-colors cursor-pointer"
            >
              <Plus size={16} />
              <span>{isAr ? 'إضافة خدمة / مهمة' : 'Add Task / Service'}</span>
            </button>
            <button
              onClick={fetchTasks}
              className="p-3 bg-white hover:bg-gray-50 text-gray-700 rounded-2xl border border-gray-200 shadow-xs transition-colors cursor-pointer"
              title={isAr ? 'تحديث' : 'Refresh'}
            >
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {/* Quick Search, Filters & View Toggle */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 mt-8 pt-6 border-t border-gray-100">
          <div className="relative w-full md:w-80">
            <Search size={16} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder={isAr ? 'بحث في المهام أو أسماء الشركات...' : 'Search tasks or clients...'}
              className="w-full bg-white border border-gray-200 rounded-2xl ps-10 pe-4 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Status Filter */}
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="bg-white border border-gray-200 rounded-2xl px-4 py-2.5 text-xs font-bold text-gray-700 focus:outline-none focus:border-[#A11212]"
            >
              <option value="all">{isAr ? 'جميع المراحل' : 'All Stages'}</option>
              <option value="pending">{isAr ? 'قيد الانتظار' : 'Pending Start'}</option>
              <option value="started">{isAr ? 'قيد التنفيذ' : 'In Progress'}</option>
              <option value="under_review">{isAr ? 'قيد المراجعة' : 'Under Review'}</option>
              <option value="completed">{isAr ? 'مكتملة' : 'Completed'}</option>
            </select>

            {/* Priority Filter */}
            <select
              value={priorityFilter}
              onChange={e => setPriorityFilter(e.target.value)}
              className="bg-white border border-gray-200 rounded-2xl px-4 py-2.5 text-xs font-bold text-gray-700 focus:outline-none focus:border-[#A11212]"
            >
              <option value="all">{isAr ? 'جميع درجات الأولوية' : 'All Priorities'}</option>
              <option value="urgent">{isAr ? 'طوارئ / عاجل' : 'Urgent'}</option>
              <option value="high">{isAr ? 'أولوية عالية' : 'High'}</option>
              <option value="medium">{isAr ? 'أولوية متوسطة' : 'Medium'}</option>
              <option value="low">{isAr ? 'أولوية منخفضة' : 'Low'}</option>
            </select>

            {/* View Mode Toggle */}
            <div className="flex bg-gray-100 p-1 rounded-2xl border border-gray-200">
              <button
                onClick={() => setViewMode('kanban')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black transition-all ${viewMode === 'kanban' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-500 hover:text-gray-900'}`}
                title={isAr ? 'عرض الأعمدة (كانبان)' : 'Kanban Board View'}
              >
                <Kanban size={14} />
                <span>{isAr ? 'كانبان' : 'Board'}</span>
              </button>
              <button
                onClick={() => setViewMode('list')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black transition-all ${viewMode === 'list' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-500 hover:text-gray-900'}`}
                title={isAr ? 'عرض القائمة / الجدول' : 'List View'}
              >
                <LayoutList size={14} />
                <span>{isAr ? 'قائمة' : 'List'}</span>
              </button>
            </div>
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
        /* ── LIST VIEW TABLE ────────────────────────────────────────── */
        <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-gray-100 flex items-center justify-between bg-gray-50/50">
            <div className="flex items-center gap-2">
              <Briefcase size={18} className="text-[#A11212]" />
              <h3 className="font-black text-sm text-gray-900">
                {isAr ? 'قائمة المهام والمعاملات المفتوحة' : 'Tasks & Deliverables Directory'}
              </h3>
            </div>
            <span className="text-xs font-bold text-gray-500">
              {filteredTasks.length} {isAr ? 'معاملة مسجلة' : 'tasks recorded'}
            </span>
          </div>

          {filteredTasks.length === 0 ? (
            <div className="h-48 flex flex-col items-center justify-center text-center p-6 text-gray-400">
              <Briefcase size={32} className="opacity-20 mb-2" />
              <p className="text-sm font-bold text-gray-600">
                {isAr ? 'لا توجد مهام تطابق معايير البحث' : 'No tasks match current search criteria'}
              </p>
              <p className="text-xs text-gray-400 mt-1">
                {isAr ? 'تأكد من اختيار المرحلة أو الأولوية المناسبة أو قم بإعادة ضبط الفلتر' : 'Try resetting your filter or searching for another client name'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="bg-gray-50/70 border-b border-gray-100 text-[11px] font-black uppercase text-gray-400 tracking-wider">
                    <th className="py-3.5 px-5 text-start">{isAr ? 'المعاملة والخدمة' : 'Task / Service'}</th>
                    <th className="py-3.5 px-5 text-start">{isAr ? 'العميل المستفيد' : 'Client Company'}</th>
                    <th className="py-3.5 px-5 text-start">{isAr ? 'المرحلة الحالية' : 'Stage / Status'}</th>
                    <th className="py-3.5 px-5 text-start">{isAr ? 'الأولوية' : 'Priority'}</th>
                    <th className="py-3.5 px-5 text-start">{isAr ? 'تاريخ التسليم' : 'Due Date'}</th>
                    <th className="py-3.5 px-5 text-start">{isAr ? 'الرسوم (ر.ع)' : 'Fee (OMR)'}</th>
                    <th className="py-3.5 px-5 text-center">{isAr ? 'فاتورة Tally' : 'Tally Invoice'}</th>
                    <th className="py-3.5 px-5 text-end">{isAr ? 'إجراءات الإنجاز' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredTasks.map(task => {
                    const isOverdue = task.due_date && new Date(task.due_date) < new Date() && task.status !== 'completed';
                    const isStarting = isProcessingAction === task.id;

                    const colInfo = COLUMNS.find(c => {
                      if (c.key === 'started') return task.status === 'started' || task.status === 'ongoing';
                      return c.key === task.status;
                    }) || COLUMNS[0];

                    return (
                      <tr key={task.id} className="hover:bg-gray-50/70 transition-colors group">
                        {/* Title, Duration, Q1-Q4 & Desc */}
                        <td className="py-4 px-5">
                          <div className="space-y-1.5">
                            <p className="font-black text-sm text-gray-900 group-hover:text-[#A11212] transition-colors">
                              {task.title}
                            </p>
                            {task.duration_type === 'quarterly' && (
                              <div className="flex items-center gap-1 flex-wrap">
                                {(['q1', 'q2', 'q3', 'q4'] as const).map(q => {
                                  const qVal = (task.quarterly_status as any)?.[q] || 'pending';
                                  const cls = qVal === 'completed'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : qVal === 'ongoing'
                                      ? 'bg-blue-50 text-blue-700 border-blue-200'
                                      : 'bg-gray-50 text-gray-500 border-gray-200';
                                  return (
                                    <button
                                      key={q}
                                      type="button"
                                      onClick={() => handleCycleQuarter(task, q)}
                                      className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase border cursor-pointer ${cls}`}
                                      title={isAr ? 'انقر لتبديل حالة الربع' : 'Click to cycle quarter status'}
                                    >
                                      {q.toUpperCase()}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                            {task.description && (
                              <p className="text-[11px] text-gray-500 font-medium line-clamp-1 max-w-xs">
                                {task.description}
                              </p>
                            )}
                          </div>
                        </td>

                        {/* Client */}
                        <td className="py-4 px-5">
                          {task.clients?.company_name ? (
                            <div className="flex items-center gap-1.5 font-bold text-gray-800">
                              <Building2 size={14} className="text-[#A11212] shrink-0" />
                              <span className="truncate max-w-[150px]">{task.clients.company_name}</span>
                            </div>
                          ) : (
                            <span className="text-gray-400 font-medium">{isAr ? 'بدون عميل محدد' : 'General Client'}</span>
                          )}
                        </td>

                        {/* Status */}
                        <td className="py-4 px-5">
                          <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black ${colInfo.badgeCls}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${colInfo.color}`} />
                            {isAr ? colInfo.label_ar : colInfo.label_en}
                          </span>
                        </td>

                        {/* Priority */}
                        <td className="py-4 px-5">
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${
                            task.priority === 'urgent' || task.priority === 'high'
                              ? 'bg-red-100 text-red-700'
                              : task.priority === 'medium'
                              ? 'bg-blue-100 text-blue-700'
                              : 'bg-gray-100 text-gray-600'
                          }`}>
                            {task.priority || 'medium'}
                          </span>
                        </td>

                        {/* Due Date */}
                        <td className="py-4 px-5">
                          {task.due_date ? (
                            <span className={`flex items-center gap-1 font-mono font-bold ${isOverdue ? 'text-red-600 font-black' : 'text-gray-600'}`}>
                              <Calendar size={13} className="shrink-0" />
                              {formatDueDate(task.due_date)}
                            </span>
                          ) : (
                            <span className="text-gray-400 font-mono">—</span>
                          )}
                        </td>

                        {/* Budget */}
                        <td className="py-4 px-5">
                          <span className="font-mono font-black text-gray-900 text-xs">
                            {(task.budget || 0).toFixed(3)}
                          </span>
                        </td>

                        {/* Tally Invoice Status */}
                        <td className="py-4 px-5 text-center">
                          <button
                            type="button"
                            onClick={() => handleToggleTallyInvoice(task)}
                            title={isAr ? 'انقر لتحديث حالة فاتورة Tally' : 'Click to toggle Tally invoice status'}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                              task.invoice_issued
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                : 'bg-gray-100 text-gray-600 border-gray-200 hover:bg-gray-200'
                            }`}
                          >
                            {task.invoice_issued
                              ? (isAr ? '✓ تم الإنشاء' : '✓ Created')
                              : (isAr ? 'لم تُنشأ' : 'Not Created')}
                          </button>
                        </td>

                        {/* Actions */}
                        <td className="py-4 px-5 text-end">
                          <div className="flex items-center justify-end gap-2">
                            {task.status === 'pending' && (
                              <button
                                onClick={() => handleStartTask(task)}
                                disabled={isStarting}
                                className="flex items-center gap-1 bg-[#A11212] hover:bg-[#800e0e] text-white px-3 py-1.5 rounded-xl text-xs font-black transition-all shadow-xs disabled:opacity-50"
                              >
                                <PlayCircle size={13} />
                                <span>{isStarting ? (isAr ? 'جاري البدء...' : 'Starting...') : (isAr ? 'بدء العمل' : 'Start')}</span>
                              </button>
                            )}

                            {(task.status === 'started' || task.status === 'ongoing') && (
                              <>
                                <button
                                  onClick={() => setSelectedTaskForPayment(task)}
                                  className="flex items-center gap-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 px-3 py-1.5 rounded-xl text-xs font-black transition-colors"
                                >
                                  <Receipt size={13} />
                                  <span>{isAr ? 'تسجيل دفعة' : 'Payment'}</span>
                                </button>
                                <button
                                  onClick={() => handleUpdateStatus(task.id, 'under_review')}
                                  className="flex items-center gap-1 bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 px-3 py-1.5 rounded-xl text-xs font-black transition-colors"
                                >
                                  <Send size={13} />
                                  <span>{isAr ? 'للمراجعة' : 'Review'}</span>
                                </button>
                              </>
                            )}

                            {task.status === 'under_review' && (
                              <button
                                onClick={() => handleUpdateStatus(task.id, 'completed')}
                                className="flex items-center gap-1 bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-xl text-xs font-black transition-colors"
                              >
                                <CheckCircle2 size={13} />
                                <span>{isAr ? 'اعتماد الإنجاز' : 'Complete'}</span>
                              </button>
                            )}

                            {task.status === 'completed' && (
                              <span className="flex items-center gap-1 text-emerald-600 font-black text-xs">
                                <CheckCircle2 size={14} />
                                {isAr ? 'مكتملة' : 'Completed'}
                              </span>
                            )}

                            <button
                              type="button"
                              onClick={() => openEditTaskModal(task)}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                              title={isAr ? 'تعديل' : 'Edit'}
                            >
                              <Edit size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteTaskService(task)}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                              title={isAr ? 'حذف' : 'Delete'}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* ── KANBAN BOARD VIEW ────────────────────────────────────────── */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {COLUMNS.map(col => {
            const columnTasks = filteredTasks.filter(t => {
              if (col.key === 'started') return t.status === 'started' || t.status === 'ongoing';
              return t.status === col.key;
            });

            return (
              <div key={col.key} className="bg-gray-50/80 rounded-3xl p-4 border border-gray-100 flex flex-col min-h-[500px]">
                {/* Column Title */}
                <div className="flex items-center justify-between pb-3 mb-3 border-b border-gray-200/60">
                  <div className="flex items-center gap-2">
                    <span className={`w-2.5 h-2.5 rounded-full ${col.color}`} />
                    <h3 className="font-black text-xs text-gray-900 uppercase tracking-wider">
                      {isAr ? col.label_ar : col.label_en}
                    </h3>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${col.badgeCls}`}>
                    {columnTasks.length}
                  </span>
                </div>

                {/* Task Cards */}
                <div className="space-y-3 flex-1 overflow-y-auto max-h-[650px] scrollbar-hide">
                  {columnTasks.length === 0 ? (
                    <div className="h-36 flex flex-col items-center justify-center text-center p-4 border border-dashed border-gray-200 rounded-2xl bg-white/40">
                      <Briefcase size={22} className="text-gray-300 mb-1" />
                      <p className="text-xs font-bold text-gray-400">{isAr ? 'لا توجد مهام' : 'No tasks'}</p>
                    </div>
                  ) : (
                    columnTasks.map(task => {
                      const isOverdue = task.due_date && new Date(task.due_date) < new Date() && task.status !== 'completed';
                      const isStarting = isProcessingAction === task.id;

                      return (
                        <div
                          key={task.id}
                          className={`bg-white rounded-2xl p-4 border border-gray-100 shadow-xs hover:shadow-md transition-all border-s-4 ${col.borderAccent} space-y-3`}
                        >
                          {/* Title & Priority */}
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="font-black text-sm text-gray-900 leading-snug">
                              {task.title}
                            </h4>
                            <span className={`px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider shrink-0 ${
                              task.priority === 'urgent' || task.priority === 'high'
                                ? 'bg-red-100 text-red-700'
                                : 'bg-gray-100 text-gray-600'
                            }`}>
                              {task.priority || 'medium'}
                            </span>
                          </div>

                          {/* Client Name */}
                          {task.clients?.company_name && (
                            <div className="flex items-center gap-1.5 text-xs font-bold text-[#A11212] bg-[#A11212]/5 px-2.5 py-1 rounded-lg w-fit">
                              <Building2 size={12} />
                              <span className="truncate max-w-[170px]">{task.clients.company_name}</span>
                            </div>
                          )}

                          {/* Description */}
                          {task.description && (
                            <p className="text-xs text-gray-500 font-medium line-clamp-2">
                              {task.description}
                            </p>
                          )}

                          {/* Budget & Due Date */}
                          <div className="flex items-center justify-between text-[11px] text-gray-400 pt-2 border-t border-gray-50 flex-wrap gap-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-black text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                OMR {(task.budget || 0).toFixed(3)}
                              </span>
                              {task.duration_type && (
                                <span className="font-bold text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded text-[10px] border border-purple-200">
                                  {task.duration_type === 'quarterly' ? (isAr ? 'ربع سنوي' : 'Quarterly') :
                                   task.duration_type === 'annual' ? (isAr ? 'سنوي' : 'Annual') :
                                   task.duration_type === 'one_time' ? (isAr ? 'مرة واحدة' : '1-Time') : (isAr ? 'شهري' : 'Monthly')}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => handleToggleTallyInvoice(task)}
                                title={isAr ? 'انقر لتحديث حالة فاتورة Tally' : 'Click to toggle Tally invoice status'}
                                className={`font-bold px-1.5 py-0.5 rounded text-[10px] border transition cursor-pointer ${
                                  task.invoice_issued
                                    ? 'text-emerald-700 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                                    : 'text-gray-600 bg-gray-100 border-gray-200 hover:bg-gray-200'
                                }`}
                              >
                                {task.invoice_issued
                                  ? (isAr ? 'Tally: تم' : 'Tally: Created')
                                  : (isAr ? 'Tally: لم تُنشأ' : 'Tally: Not Created')}
                              </button>
                            </div>
                            {task.due_date && (
                              <span className={`flex items-center gap-1 font-bold ${isOverdue ? 'text-red-600 font-black' : ''}`}>
                                <Calendar size={12} />
                                {formatDueDate(task.due_date)}
                              </span>
                            )}
                          </div>

                          {/* Action Bar Based on Current Stage */}
                          <div className="pt-2 border-t border-gray-100 flex flex-col gap-2">
                            {/* If Pending -> Show Big "Start Work" Button */}
                            {task.status === 'pending' && (
                              <button
                                onClick={() => handleStartTask(task)}
                                disabled={isStarting}
                                className="w-full flex items-center justify-center gap-2 bg-[#A11212] hover:bg-[#800e0e] text-white py-2 rounded-xl text-xs font-black transition-all shadow-xs disabled:opacity-50"
                              >
                                <PlayCircle size={14} />
                                <span>{isStarting ? (isAr ? 'جاري البدء...' : 'Starting...') : (isAr ? 'بدء العمل' : 'Start Work')}</span>
                              </button>
                            )}

                            {/* If Started/In Progress -> Show Log Payment and Submit for Review */}
                            {(task.status === 'started' || task.status === 'ongoing') && (
                              <div className="flex gap-2">
                                <button
                                  onClick={() => setSelectedTaskForPayment(task)}
                                  className="flex-1 flex items-center justify-center gap-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 py-1.5 rounded-xl text-[11px] font-black transition-colors"
                                >
                                  <Receipt size={13} />
                                  <span>{isAr ? 'تسجيل دفعة' : 'Log Payment'}</span>
                                </button>
                                <button
                                  onClick={() => handleUpdateStatus(task.id, 'under_review')}
                                  className="flex-1 flex items-center justify-center gap-1 bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 py-1.5 rounded-xl text-[11px] font-black transition-colors"
                                >
                                  <Send size={13} />
                                  <span>{isAr ? 'للمراجعة' : 'Review'}</span>
                                </button>
                              </div>
                            )}

                            {/* If Under Review -> Option to complete */}
                            {task.status === 'under_review' && (
                              <button
                                onClick={() => handleUpdateStatus(task.id, 'completed')}
                                className="w-full flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white py-1.5 rounded-xl text-xs font-black transition-colors"
                              >
                                <CheckCircle2 size={13} />
                                <span>{isAr ? 'اعتماد الإنجاز كـ مكتمل' : 'Mark as Completed'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── MODAL: LOG DRAFT PAYMENT ───────────────────────────────────── */}
      {selectedTaskForPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl border border-gray-100 overflow-hidden" dir={isAr ? 'rtl' : 'ltr'}>
            {/* Modal Header */}
            <div className="p-6 border-b border-gray-100 flex items-center justify-between bg-gray-50/50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-black">
                  <Receipt size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-gray-900">
                    {isAr ? 'تسجيل دفعة / تحصيل نقد' : 'Log Client Payment'}
                  </h3>
                  <p className="text-xs text-gray-500 font-medium">
                    {selectedTaskForPayment.title}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedTaskForPayment(null)}
                className="p-2 hover:bg-gray-200 rounded-full transition-colors text-gray-400"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handlePaymentSubmit} className="p-6 space-y-4">
              <div className="bg-emerald-50/60 p-3 rounded-2xl border border-emerald-100 text-xs text-emerald-950 font-bold flex items-center justify-between">
                <span>{isAr ? 'العميل المستفيد:' : 'Client:'} {selectedTaskForPayment.clients?.company_name || 'N/A'}</span>
                <span>{isAr ? 'الميزانية:' : 'Budget:'} OMR {(selectedTaskForPayment.budget || 0).toFixed(3)}</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                    {isAr ? 'المبلغ المحصل (ر.ع) *' : 'Amount Paid (OMR) *'}
                  </label>
                  <NumericInput
                    step="0.001"
                    min="0"
                    required
                    value={parseFloat(paymentData.amount) || 0}
                    onValueChange={val => setPaymentData({ ...paymentData, amount: val > 0 ? String(val) : '' })}
                    placeholder="0.000"
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                    {isAr ? 'الرسوم الحكومية (إن وجدت)' : 'Government Fees (OMR)'}
                  </label>
                  <NumericInput
                    step="0.001"
                    min="0"
                    value={parseFloat(paymentData.gov_fee) || 0}
                    onValueChange={val => setPaymentData({ ...paymentData, gov_fee: val > 0 ? String(val) : '' })}
                    placeholder="0.000"
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                    {isAr ? 'طريقة الدفع *' : 'Payment Method *'}
                  </label>
                  <select
                    value={paymentData.payment_method}
                    onChange={e => setPaymentData({ ...paymentData, payment_method: e.target.value as any })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  >
                    <option value="Bank transfer">{isAr ? 'تحويل بنكي' : 'Bank Transfer'}</option>
                    <option value="POS">{isAr ? 'نقطة بيع (POS)' : 'POS Card'}</option>
                    <option value="Mobile Payment">{isAr ? 'دفع عبر الهاتف' : 'Mobile Payment'}</option>
                    <option value="Cash">{isAr ? 'نقداً (Cash)' : 'Cash'}</option>
                    <option value="Cheque">{isAr ? 'شيك' : 'Cheque'}</option>
                    <option value="Online">{isAr ? 'بوابة إلكترونية' : 'Online'}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                    {isAr ? 'تاريخ الدفعة' : 'Payment Date'}
                  </label>
                  <input
                    type="date"
                    value={paymentData.payment_date}
                    onChange={e => setPaymentData({ ...paymentData, payment_date: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                  {isAr ? 'رقم الإيصال البنكي / المرجع' : 'Payment / Bank Slip Reference'}
                </label>
                <input
                  type="text"
                  value={paymentData.payment_reference}
                  onChange={e => setPaymentData({ ...paymentData, payment_reference: e.target.value })}
                  placeholder={isAr ? 'مثال: TRX-88219482 أو رقم الشيك' : 'e.g. Bank slip reference, POS ref'}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                  {isAr ? 'ملاحظات المحاسبة' : 'Notes / Remarks'}
                </label>
                <textarea
                  rows={2}
                  value={paymentData.notes}
                  onChange={e => setPaymentData({ ...paymentData, notes: e.target.value })}
                  placeholder={isAr ? 'أي ملاحظات إضافية...' : 'Optional notes...'}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                />
              </div>

              <div className="flex gap-3 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setSelectedTaskForPayment(null)}
                  className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 py-3 rounded-xl font-black text-xs uppercase"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isProcessingAction === selectedTaskForPayment.id}
                  className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white py-3 rounded-xl font-black text-xs uppercase transition-all shadow-md shadow-emerald-600/20 disabled:opacity-50"
                >
                  {isProcessingAction === selectedTaskForPayment.id ? (isAr ? 'جاري التسجيل...' : 'Logging...') : (isAr ? 'تسجيل كـ مسودة إيصال' : 'Log Draft Receipt')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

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
                  <button
                    type="button"
                    onClick={() => {
                      setTaskForm(prev => {
                        const nextCustom = !prev.useCustomTitle;
                        const firstSvc = getDepartmentServicesList(prev.department_id)[0] || '';
                        return {
                          ...prev,
                          useCustomTitle: nextCustom,
                          title: nextCustom ? '' : firstSvc,
                        };
                      });
                    }}
                    className="text-[11px] font-bold text-[#A11212] hover:underline cursor-pointer"
                  >
                    {taskForm.useCustomTitle
                      ? (isAr ? '← اختيار من القائمة' : '← Choose from Catalog')
                      : (isAr ? '+ خدمة مخصصة' : '+ Custom Service')}
                  </button>
                </div>

                {!taskForm.useCustomTitle ? (
                  <select
                    required
                    value={taskForm.title}
                    onChange={e => {
                      if (e.target.value === '__custom__') {
                        setTaskForm({ ...taskForm, useCustomTitle: true, title: '' });
                      } else {
                        setTaskForm({ ...taskForm, title: e.target.value });
                      }
                    }}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212] cursor-pointer"
                  >
                    {getDepartmentServicesList(taskForm.department_id).map(svcName => (
                      <option key={svcName} value={svcName}>
                        {svcName}
                      </option>
                    ))}
                    <option value="__custom__">
                      {isAr ? '+ كتابة خدمة مخصصة...' : '+ Custom Service Title...'}
                    </option>
                  </select>
                ) : (
                  <input
                    type="text"
                    required
                    autoComplete="off"
                    value={taskForm.title}
                    onChange={e => setTaskForm({ ...taskForm, title: e.target.value })}
                    placeholder={isAr ? 'اكتب اسم الخدمة المطلوبة بدون سنة تلقائية...' : 'Type service title...'}
                    className="w-full bg-gray-50 border border-[#A11212]/40 rounded-xl px-4 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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

                <div>
                  <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                    {isAr ? 'السنة / الفترة (اختياري)' : 'Period / Year (Opt.)'}
                  </label>
                  <select
                    value={taskForm.period}
                    onChange={e => setTaskForm({ ...taskForm, period: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  >
                    <option value="">{isAr ? 'بدون سنة / فترة' : 'None (No Year)'}</option>
                    <option value="2025">2025</option>
                    <option value="2026">2026</option>
                    <option value="2027">2027</option>
                    <option value="Q1">Q1</option>
                    <option value="Q2">Q2</option>
                    <option value="Q3">Q3</option>
                    <option value="Q4">Q4</option>
                  </select>
                </div>
              </div>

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
                    <option value="one_time">{isAr ? 'مرة واحدة' : '1-Time'}</option>
                    <option value="quarterly">{isAr ? 'ربع سنوي (Q1-Q4)' : 'Quarterly'}</option>
                    <option value="monthly">{isAr ? 'شهري' : 'Monthly'}</option>
                    <option value="annual">{isAr ? 'سنوي' : 'Annual'}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                    {isAr ? 'تاريخ التسليم' : 'Due Date'}
                  </label>
                  <input
                    type="date"
                    value={taskForm.due_date}
                    onChange={e => setTaskForm({ ...taskForm, due_date: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-black text-gray-600 uppercase mb-1">
                    {isAr ? 'الأولوية' : 'Priority'}
                  </label>
                  <select
                    value={taskForm.priority}
                    onChange={e => setTaskForm({ ...taskForm, priority: e.target.value as any })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-bold text-gray-900 focus:outline-none focus:border-[#A11212]"
                  >
                    <option value="low">{isAr ? 'منخفضة' : 'Low'}</option>
                    <option value="medium">{isAr ? 'متوسطة' : 'Medium'}</option>
                    <option value="high">{isAr ? 'عالية' : 'High'}</option>
                    <option value="urgent">{isAr ? 'عاجلة' : 'Urgent'}</option>
                  </select>
                </div>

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
