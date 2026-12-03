import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../hooks/useAuth';
import { useTranslation } from 'react-i18next';
import { logActivity } from '../../lib/activityLogger';
import {
  Briefcase, Plus, PlusCircle, X, CheckCircle2, Clock, AlertTriangle,
  PlayCircle, Search, ChevronDown, AlertCircle, Eye, Trash2, Edit,
  Receipt, DollarSign, FileCheck, ShieldCheck, CheckCheck, FileText
} from 'lucide-react';
import { getAllDepartments, DEPARTMENT_CONFIGS } from '../../config/departments';
import {
  normalizeDepartmentId,
  isServiceMatchingDepartment,
  getDepartmentServicesList,
  isClientRelevantToDepartment,
  getDepartmentClientIdsFromDSR
} from '../../utils/departmentScoping';
import { getDSREntries, updateDSREntry, addDSREntry, deleteDSRsByTask, type DSREntry } from '../../utils/dsrSync';
import TaxInvoiceModal from '../../components/crm/TaxInvoiceModal';
import PaymentReceiptModal from '../../components/crm/PaymentReceiptModal';
import NumericInput from '../../components/common/NumericInput';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
interface ServiceRecord {
  id: string;
  title: string;
  status: string;
  description: string | null;
  due_date: string | null;
  created_at: string;
  client_id: string | null;
  employee_id?: string | null;
  department_id?: string | null;
  charge_amount?: number | null;
  budget?: number | null;
  duration_type?: string | null;
  quarterly_status?: { q1: string; q2: string; q3: string; q4: string } | null;
  payment_status?: string | null;
  amount_paid?: number | null;
  activities?: { id: string; title: string; completed: boolean }[] | null;
  clients?: { company_name: string } | null;
}

interface Client {
  id: string;
  company_name: string;
  cr_number?: string | null;
  assigned_employee_id?: string | null;
}

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const STATUS_MAP: Record<string, { label_ar: string; label_en: string; icon: React.ReactNode; cls: string; bar: string }> = {
  ongoing: { label_ar: 'قيد التنفيذ', label_en: 'Ongoing', icon: <PlayCircle size={13} />, cls: 'bg-blue-100 text-blue-700', bar: 'bg-blue-400' },
  under_review: { label_ar: 'قيد المراجعة', label_en: 'Under Review', icon: <Clock size={13} />, cls: 'bg-amber-100 text-amber-700', bar: 'bg-amber-400' },
  completed: { label_ar: 'مكتمل', label_en: 'Completed', icon: <CheckCircle2 size={13} />, cls: 'bg-green-100 text-green-700', bar: 'bg-green-500' },
  delayed: { label_ar: 'متأخر', label_en: 'Delayed', icon: <AlertTriangle size={13} />, cls: 'bg-red-100 text-red-700', bar: 'bg-brand-dark' },
};

const useServiceCatalog = (isAr: boolean) => {
  const [catalog, setCatalog] = useState<{ id: string; name: string; department_id: string }[]>([]);

  useEffect(() => {
    const fetchCatalog = async () => {
      try {
        const { data } = await supabase
          .from('service_catalog')
          .select('id, name_ar, name_en, department_id')
          .order('name_en');

        const items: { id: string; name: string; department_id: string }[] = [];
        if (data && data.length > 0) {
          data.forEach(d => {
            items.push({
              id: d.id,
              name: isAr ? (d.name_ar || d.name_en) : (d.name_en || d.name_ar),
              department_id: normalizeDepartmentId(d.department_id)
            });
          });
        }

        // Merge standard department catalog so every department has immediate services available
        const allDepts = getAllDepartments();
        for (const dept of allDepts) {
          const deptServices = getDepartmentServicesList(dept.id);
          for (const svcName of deptServices) {
            const exists = items.some(it => it.name.toLowerCase() === svcName.toLowerCase() && it.department_id === dept.id);
            if (!exists) {
              items.push({
                id: `static-${dept.id}-${svcName.toLowerCase().replace(/\s+/g, '-')}`,
                name: svcName,
                department_id: dept.id
              });
            }
          }
        }
        setCatalog(items);
      } catch {
        const fallbackItems: { id: string; name: string; department_id: string }[] = [];
        const allDepts = getAllDepartments();
        for (const dept of allDepts) {
          const deptServices = getDepartmentServicesList(dept.id);
          for (const svcName of deptServices) {
            fallbackItems.push({
              id: `static-${dept.id}-${svcName.toLowerCase().replace(/\s+/g, '-')}`,
              name: svcName,
              department_id: dept.id
            });
          }
        }
        setCatalog(fallbackItems);
      }
    };
    fetchCatalog();
  }, [isAr]);

  return catalog;
};

// ---------------------------------------------------------------------------
// Status Badge
// ---------------------------------------------------------------------------
const StatusBadge = ({ status, isAr }: { status: string; isAr: boolean }) => {
  const s = STATUS_MAP[status] || STATUS_MAP.ongoing;
  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-bold rounded-full ${s.cls}`}>
      {s.icon}
      {isAr ? s.label_ar : s.label_en}
    </span>
  );
};

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------
const ServicesManager = () => {
  const { t, i18n } = useTranslation();
  const { user, role, departmentId } = useAuth();
  const isAr = i18n.language === 'ar';
  const isManagerOrAdmin = role === 'manager' || role === 'department_head';

  const effectiveDeptId = useMemo(() => {
    const raw = departmentId || user?.user_metadata?.department_id || 'bookkeeping';
    const clean = raw.toLowerCase().trim();
    if (clean === 'accounting') return 'bookkeeping';
    if (clean === 'tax' || clean === 'vat') return 'tax_vat';
    if (clean === 'legal') return 'liquidation';
    if (clean === 'advisory' || clean === 'business_advisory') return 'consultancy';
    return clean;
  }, [departmentId, user?.user_metadata?.department_id]);

  const catalog = useServiceCatalog(isAr);

  const [services, setServices] = useState<ServiceRecord[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [allCompanyClients, setAllCompanyClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formMsg, setFormMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [formData, setFormData] = useState({
    title: '',
    custom_name: '',
    client_id: '',
    due_date: '',
    description: '',
    status: 'ongoing',
    charge_amount: '',
    duration_type: 'quarterly',
  });
  const [selectedDeptId, setSelectedDeptId] = useState(effectiveDeptId);
  const [useCustomName, setUseCustomName] = useState(false);
  const [viewingService, setViewingService] = useState<ServiceRecord | null>(null);
  const [deletingService, setDeletingService] = useState<ServiceRecord | null>(null);
  const [editingService, setEditingService] = useState<ServiceRecord | null>(null);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [deleteTaskDsrAlso, setDeleteTaskDsrAlso] = useState(true);

  // Keep selectedDeptId synced with employee department
  useEffect(() => {
    if (effectiveDeptId) {
      setSelectedDeptId(effectiveDeptId);
    }
  }, [effectiveDeptId]);

  // Clients from other departments to allow assigning tasks without duplicate registration
  const otherClients = useMemo(() => {
    const scopedIds = new Set(clients.map(c => c.id));
    return allCompanyClients.filter(c => !scopedIds.has(c.id));
  }, [allCompanyClients, clients]);

  // ── DSR & Payment States ──────────────────────────────────────────────────
  const [dsrEntries, setDsrEntries] = useState<DSREntry[]>([]);
  const [paymentModalService, setPaymentModalService] = useState<ServiceRecord | null>(null);
  const [paymentForm, setPaymentForm] = useState({
    amount: 0,
    method: 'Mobile Payment' as DSREntry['payment_method'],
    date: new Date().toISOString().split('T')[0],
    reference: '',
    notes: '',
  });
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
  const [selectedReceiptDsr, setSelectedReceiptDsr] = useState<DSREntry | null>(null);
  const [selectedInvoiceDsr, setSelectedInvoiceDsr] = useState<DSREntry | null>(null);

  const loadDSR = useCallback(() => {
    setDsrEntries(getDSREntries());
  }, []);

  // ── Fetch (Scoped to Logged-in Employee & Department) ─────────────────────
  const fetchData = useCallback(async () => {
    setLoading(true);
    loadDSR();
    try {
      let query = supabase
        .from('services')
        .select('*, clients(company_name)')
        .order('created_at', { ascending: false });

      const [svcRes, clientRes] = await Promise.all([
        query,
        supabase.from('clients').select('id, company_name, cr_number, assigned_employee_id').order('company_name'),
      ]);

      const rawServices: ServiceRecord[] = ((svcRes.data as any[]) || []).map(item => ({
        ...item,
        clients: Array.isArray(item.clients) ? item.clients[0] || null : item.clients || null,
      }));

      const allClients: Client[] = ((clientRes.data as any[]) || []);
      setAllCompanyClients(allClients);

      if (!isManagerOrAdmin) {
        // Filter services strictly to this employee's department and assigned tasks
        const scopedServices = rawServices.filter(s => {
          if (s.employee_id && user?.id && s.employee_id === user.id) return true;
          if (s.department_id && normalizeDepartmentId(s.department_id) === effectiveDeptId) return true;
          if (isServiceMatchingDepartment(s.title, effectiveDeptId)) return true;
          return false;
        });
        setServices(scopedServices);

        // Filter clients list for this employee & department
        const clientDsrSet = getDepartmentClientIdsFromDSR(user?.id, effectiveDeptId);
        const clientServicesMap = new Map<string, Array<{ title: string; employee_id?: string | null; department_id?: string | null }>>();
        for (const s of (svcRes.data as any[]) || []) {
          if (!s.client_id) continue;
          if (!clientServicesMap.has(s.client_id)) clientServicesMap.set(s.client_id, []);
          clientServicesMap.get(s.client_id)!.push(s);
        }

        const scopedClients = allClients.filter(c =>
          isClientRelevantToDepartment(c, user?.id, effectiveDeptId, clientServicesMap, clientDsrSet)
        );
        setClients(scopedClients.length > 0 ? scopedClients : allClients.slice(0, 15));
      } else {
        setServices(rawServices);
        setClients(allClients);
      }
    } catch (err) {
      console.error('Fetch services exception:', err);
    }
    setLoading(false);
  }, [user?.id, isManagerOrAdmin, effectiveDeptId, loadDSR]);

  useEffect(() => {
    fetchData();

    // Live Realtime sync for employee tasks
    const channel = supabase
      .channel(`employee-services-live-${user?.id || 'all'}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'services' },
        () => {
          fetchData();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchData, user?.id]);

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setFormMsg(null);

    const name = useCustomName ? formData.custom_name : formData.title;
    if (!name.trim()) {
      setFormMsg({ type: 'err', text: isAr ? 'يرجى اختيار أو كتابة اسم الخدمة' : 'Please select or enter a service name' });
      setIsSubmitting(false);
      return;
    }

    try {
      const taskCharge = parseFloat(formData.charge_amount) || 0;
      const payload: any = {
        title: name,
        status: formData.status,
        description: formData.description || null,
        due_date: formData.due_date || null,
        client_id: formData.client_id || null,
        employee_id: user?.id, // Digital Signature: Tag the employee who created it
        department_id: selectedDeptId || effectiveDeptId,
        charge_amount: taskCharge,
        budget: taskCharge,
        duration_type: formData.duration_type || 'quarterly',
        quarterly_status: { q1: 'ongoing', q2: 'pending', q3: 'pending', q4: 'pending' },
        payment_status: 'unpaid'
      };

      if (editingService) {
        let { error } = await supabase.from('services').update(payload).eq('id', editingService.id);
        if (error && (error.message?.includes('charge_amount') || error.message?.includes('duration_type') || error.message?.includes('quarterly_status'))) {
          delete payload.charge_amount;
          delete payload.duration_type;
          delete payload.quarterly_status;
          delete payload.payment_status;
          const retry = await supabase.from('services').update(payload).eq('id', editingService.id);
          error = retry.error;
        }
        if (error) throw error;
        setFormMsg({ type: 'ok', text: isAr ? 'تم تحديث الخدمة بنجاح' : 'Service updated successfully' });
        setServices(prev => prev.map(s => s.id === editingService.id ? { ...s, ...payload, clients: clients.find(c => c.id === payload.client_id) ? { company_name: clients.find(c => c.id === payload.client_id)!.company_name } : null } : s));
      } else {
        let { data, error } = await supabase
          .from('services')
          .insert([payload])
          .select('*, clients(company_name)')
          .maybeSingle();

        // Safe retry if employee_id foreign key constraint or new schema columns fail
        if (error && (error.message?.includes('charge_amount') || error.message?.includes('duration_type') || error.message?.includes('quarterly_status') || error.message?.includes('foreign key') || (error as any).code === '23503')) {
          delete payload.charge_amount;
          delete payload.duration_type;
          delete payload.quarterly_status;
          delete payload.payment_status;
          delete payload.employee_id;
          const retry = await supabase
            .from('services')
            .insert([payload])
            .select('*, clients(company_name)')
            .maybeSingle();
          data = retry.data;
          error = retry.error;
        }

        if (error) throw error;

        // Log the activity
        await logActivity(
          user?.id || '',
          user?.user_metadata?.full_name || user?.email || 'Employee',
          'service_created',
          `Started a new service: ${name}`,
          `بدأ خدمة جديدة: ${name}`
        );

        setFormMsg({ type: 'ok', text: isAr ? 'تم تعيين الخدمة بنجاح' : 'Service assigned successfully' });
        if (data) {
          const item: any = data;
          const formatted: ServiceRecord = {
            ...item,
            clients: Array.isArray(item.clients) ? item.clients[0] || null : item.clients || null,
          };
          setServices(prev => [formatted, ...prev]);
        }
      }

      setFormData({ title: '', custom_name: '', client_id: '', due_date: '', description: '', status: 'ongoing', charge_amount: '', duration_type: 'quarterly' });
      setTimeout(() => { setIsModalOpen(false); setEditingService(null); setFormMsg(null); }, 1600);
    } catch (err: any) {
      setFormMsg({ type: 'err', text: err.message || 'Error saving service' });
    }
    setIsSubmitting(false);
  };

  // ── Edit Trigger ─────────────────────────────────────────────────────────
  const openEditModal = (svc: ServiceRecord) => {
    setEditingService(svc);
    const matchedCatalogItem = catalog.find(c => c.name === svc.title);
    const isMaster = !!matchedCatalogItem;
    if (matchedCatalogItem?.department_id) {
      setSelectedDeptId(matchedCatalogItem.department_id);
    }
    setFormData({
      title: isMaster ? svc.title : '',
      custom_name: isMaster ? '' : svc.title,
      client_id: svc.client_id || '',
      due_date: svc.due_date || '',
      description: svc.description || '',
      status: svc.status,
      charge_amount: (svc.charge_amount ?? svc.budget) ? String(svc.charge_amount ?? svc.budget) : '',
      duration_type: svc.duration_type || 'quarterly',
    });
    setUseCustomName(!isMaster);
    setIsModalOpen(true);
  };

  // ── Status update ─────────────────────────────────────────────────────────
  const updateStatus = async (id: string, newStatus: string) => {
    const svc = services.find(s => s.id === id);
    const { error } = await supabase.from('services').update({ status: newStatus }).eq('id', id);
    if (error) {
      alert(error.message);
      return;
    }
    setServices(prev => prev.map(s => s.id === id ? { ...s, status: newStatus } : s));

    // If job marked complete → notify Accountant & create auto-draft invoice
    if (newStatus === 'completed' && svc) {
      try {
        // 1. Update client_jobs status if exists (fallback if completed_at column missing)
        if (svc.client_id) {
          const { error: cjErr } = await supabase.from('client_jobs')
            .update({ status: 'completed', completed_at: new Date().toISOString() })
            .eq('client_id', svc.client_id);
          if (cjErr && cjErr.message?.includes('completed_at')) {
            await supabase.from('client_jobs')
              .update({ status: 'completed' })
              .eq('client_id', svc.client_id);
          }
        }

        // 2. Notify Accountant
        const clientName = svc.clients?.company_name || 'Client';
        await supabase.from('notifications').insert([{
          role: 'accountant',
          type: 'job_complete',
          title: isAr ? 'مهمة مكتملة — مطلوبة فاتورة' : 'Job Completed — Invoice Needed',
          message: isAr
            ? `أكمل الموظف المهمة "${svc.title}" للعميل ${clientName}. يرجى إصدار الفاتورة.`
            : `Employee completed "${svc.title}" for ${clientName}. Please generate invoice.`,
          ref_id: svc.client_id || id,
          ref_table: 'client_jobs',
        }]);

        // 3. Auto-draft Invoice in Supabase with REAL task charge amount (No dummy fallback!)
        const autoInvNum = `INV-2026-${Math.floor(1000 + Math.random() * 9000)}`;
        const realCharge = Number(svc.charge_amount) || Number(svc.budget) || 0;
        const realVat = realCharge > 0 ? Math.round(realCharge * 0.05 * 1000) / 1000 : 0;
        await supabase.from('invoices').insert([{
          invoice_number: autoInvNum,
          client_id: svc.client_id || null,
          amount: realCharge,
          vat_amount: realVat,
          status: 'draft',
          notes: `Auto-draft for completed service: ${svc.title}`,
          due_date: new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0],
          created_by: user?.id || null,
        }]);

        alert(isAr
          ? 'تم تحديث الحالة إلى مكتمل وإشعار قسم المحاسبة لإصدار الفاتورة! 🔔'
          : 'Status updated to Completed! Accountant notified to generate invoice. 🔔'
        );
      } catch (err) {
        console.error('Error triggering accountant notification:', err);
      }
    }
  };

  // ── Delete service ────────────────────────────────────────────────────────
  const handleDelete = async () => {
    if (!deletingService) return;
    if (deleteConfirmInput !== deletingService.title) {
      alert(isAr ? 'الاسم غير متطابق' : 'Name does not match');
      return;
    }

    setIsSubmitting(true);
    try {
      // 1. Remove associated DSR from Employee & Accounts portals if user confirmed
      if (deleteTaskDsrAlso) {
        await deleteDSRsByTask({
          taskId: deletingService.id,
          serviceTitle: deletingService.title,
          clientName: deletingService.clients?.company_name,
          clientId: deletingService.client_id
        });
      }

      // 2. Delete service from database
      const { error } = await supabase.from('services').delete().eq('id', deletingService.id);
      if (error) throw error;
      setServices(prev => prev.filter(s => s.id !== deletingService.id));
      setDeletingService(null);
      setDeleteConfirmInput('');
    } catch (err: any) {
      alert(err.message || 'Error deleting');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ── DSR Matcher Helper ───────────────────────────────────────────────────
  const getDSRForService = (svc: ServiceRecord) => {
    const cName = svc.clients?.company_name?.toLowerCase() || '';
    return dsrEntries.find(d =>
      (cName && d.company_name.toLowerCase().includes(cName)) ||
      (cName && cName.includes(d.company_name.toLowerCase())) ||
      (svc.title.toLowerCase().includes(d.service.toLowerCase()))
    );
  };

  const openPaymentModal = (svc: ServiceRecord) => {
    const dsr = getDSRForService(svc);
    setPaymentModalService(svc);
    setPaymentForm({
      amount: dsr?.amount || Number(svc.charge_amount) || Number(svc.budget) || 0,
      method: dsr?.payment_method || 'Mobile Payment',
      date: dsr?.payment_date || new Date().toISOString().split('T')[0],
      reference: dsr?.payment_reference || '',
      notes: dsr?.accountant_note || '',
    });
  };

  const handleRecordPaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentModalService) return;
    setIsSubmittingPayment(true);

    try {
      const clientName = paymentModalService.clients?.company_name || 'Valued Client';
      const dsr = getDSRForService(paymentModalService);

      if (dsr) {
        updateDSREntry(dsr.id, {
          amount: Number(paymentForm.amount),
          payment_method: paymentForm.method,
          payment_date: paymentForm.date,
          payment_reference: paymentForm.reference,
          status: 'Paid',
          accountant_note: paymentForm.notes ? `${dsr.accountant_note} | Staff: ${paymentForm.notes}` : dsr.accountant_note,
        });
      } else {
        addDSREntry({
          date: new Date().toISOString().split('T')[0],
          employee_name: user?.user_metadata?.full_name || 'Staff Member',
          employee_id: user?.id,
          service: paymentModalService.title,
          company_name: clientName,
          client_id: paymentModalService.client_id || undefined,
          cr_number: '1454255',
          amount: Number(paymentForm.amount),
          gov_fee: 0,
          profit: Number(paymentForm.amount),
          status: 'Paid',
          payment_date: paymentForm.date,
          payment_method: paymentForm.method,
          payment_reference: paymentForm.reference,
          accountant_note: paymentForm.notes ? `Staff logged: ${paymentForm.notes}` : 'Payment logged by employee',
          invoice_issued: false,
        });
      }

      // Notify Accounts Desk
      await supabase.from('notifications').insert([{
        role: 'accountant',
        type: 'payment_received',
        title: isAr ? 'تم استلام دفعة جديدة من الموظف' : 'Client Payment Logged by Staff',
        message: `Staff logged payment of OMR ${Number(paymentForm.amount).toFixed(3)} via ${paymentForm.method} for "${clientName}". Ready for verification & Tax Invoice.`,
        ref_id: paymentModalService.id,
        ref_table: 'services',
      }]);

      loadDSR();
      setPaymentModalService(null);
      alert(isAr ? 'تم تسجيل الدفعة وإرسالها للمحاسبة للتحقق وإصدار الفاتورة! 🎉' : 'Payment successfully recorded and sent to Accounts for verification! 🎉');
    } catch (err: any) {
      alert(err.message || 'Error recording payment');
    } finally {
      setIsSubmittingPayment(false);
    }
  };

  // ── Filtered list ─────────────────────────────────────────────────────────
  const filtered = services.filter(s => {
    const matchSearch = (s.title || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (s.clients?.company_name || '').toLowerCase().includes(searchTerm.toLowerCase());
    const matchStatus = filterStatus === 'all' || s.status === filterStatus;
    return matchSearch && matchStatus;
  });

  // ── Stat counts ───────────────────────────────────────────────────────────
  const counts = {
    ongoing: services.filter(s => s.status === 'ongoing').length,
    under_review: services.filter(s => s.status === 'under_review').length,
    completed: services.filter(s => s.status === 'completed').length,
    delayed: services.filter(s => s.status === 'delayed').length,
  };

  return (
    <div className="space-y-6 pb-10" dir={isAr ? 'rtl' : 'ltr'}>

      {/* Header */}
      <div className={`flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 ${isAr ? 'text-right' : 'text-left'}`}>
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-3xl font-black text-gray-900 flex items-center gap-3 tracking-tight">
              <Briefcase size={28} className="text-brand-dark" />
              {isAr ? 'إدارة الخدمات' : 'Services Manager'}
            </h2>
            {!isManagerOrAdmin && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-brand-dark/10 text-brand-dark font-bold text-xs rounded-full border border-brand-dark/20">
                <span className="w-2 h-2 rounded-full bg-brand-dark animate-pulse"></span>
                {getAllDepartments().find(d => d.id === effectiveDeptId)?.name || effectiveDeptId}
              </span>
            )}
          </div>
          <p className="text-sm text-gray-500 mt-2 font-medium">
            {isAr
              ? !isManagerOrAdmin
                ? `${services.length} خدمة مخصصة لقسم ${getAllDepartments().find(d => d.id === effectiveDeptId)?.name || ''}`
                : `${services.length} خدمة مسجّلة`
              : !isManagerOrAdmin
                ? `${services.length} services in ${getAllDepartments().find(d => d.id === effectiveDeptId)?.name || 'Department'}`
                : `${services.length} total services`}
          </p>
        </div>
        <button
          onClick={() => {
            setSelectedDeptId(effectiveDeptId);
            setIsModalOpen(true);
          }}
          className="flex items-center gap-2 px-6 py-3 bg-brand-dark text-white rounded-2xl
            hover:bg-red-800 transition-all text-sm font-black uppercase tracking-widest shadow-xl shadow-red-900/20 active:scale-95"
        >
          <Plus size={18} />
          {isAr ? 'تعيين خدمة جديدة' : 'Assign New Service'}
        </button>
      </div>

      {/* Status Summary Pills */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6">
        {Object.entries(STATUS_MAP).map(([key, cfg]) => (
          <button
            key={key}
            onClick={() => setFilterStatus(filterStatus === key ? 'all' : key)}
            className={`flex items-center justify-between p-5 rounded-3xl border-2 transition-all duration-300 shadow-sm ${filterStatus === key
              ? 'border-brand-dark bg-red-50/50 shadow-md translate-y-[-2px]'
              : 'border-gray-100 bg-white hover:border-gray-200'
              }`}
          >
            <div className={isAr ? 'text-right' : 'text-left'}>
              <div className="text-3xl font-black text-gray-900 tracking-tight">{counts[key as keyof typeof counts]}</div>
              <div className="text-[10px] text-gray-500 font-black uppercase tracking-widest mt-1 opacity-70">{isAr ? cfg.label_ar : cfg.label_en}</div>
            </div>
            <div className={`p-3 rounded-2xl shadow-inner ${cfg.cls}`}>{cfg.icon}</div>
          </button>
        ))}
      </div>

      {/* Services Table */}
      <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
        {/* Toolbar */}
        <div className={`p-6 border-b border-gray-50 flex flex-col sm:flex-row gap-4 bg-gray-50/30 ${isAr ? 'sm:flex-row' : 'sm:flex-row'}`}>
          <div className="relative flex-1 max-w-sm">
            <Search className={`absolute ${isAr ? 'right-4' : 'left-4'} top-1/2 -translate-y-1/2 text-gray-400`} size={16} />
            <input
              type="text"
              placeholder={isAr ? 'بحث في الخدمات...' : 'Search services...'}
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className={`w-full ${isAr ? 'pr-11 pl-4' : 'pl-11 pr-4'} py-3 border border-gray-200 rounded-2xl text-sm outline-none
                focus:border-red-700 focus:ring-2 focus:ring-red-700/10 bg-white shadow-inner transition-all`}
            />
          </div>
          <div className="relative">
            <select
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value)}
              className={`appearance-none ${isAr ? 'pr-5 pl-10' : 'pl-5 pr-10'} py-3 border border-gray-200 rounded-2xl text-sm
                outline-none focus:border-red-700 bg-white font-black uppercase tracking-widest text-gray-600 cursor-pointer shadow-inner`}
            >
              <option value="all">{isAr ? 'كل الحالات' : 'All Statuses'}</option>
              {Object.entries(STATUS_MAP).map(([k, v]) => (
                <option key={k} value={k}>{isAr ? v.label_ar : v.label_en}</option>
              ))}
            </select>
            <ChevronDown size={14} className={`absolute ${isAr ? 'left-4' : 'right-4'} top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none`} />
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center p-14">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-dark" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center p-14 text-gray-400">
            <Briefcase size={36} className="mx-auto mb-3 opacity-30" />
            <p>{isAr ? 'لا توجد خدمات' : 'No services found'}</p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs text-gray-500 uppercase tracking-wide">
                  <tr>
                    <th className="px-5 py-3 text-start">{isAr ? 'اسم الخدمة' : 'Service Name'}</th>
                    <th className="px-5 py-3 text-start">{isAr ? 'العميل' : 'Client'}</th>
                    <th className="px-5 py-3 text-start">{isAr ? 'تاريخ الاستحقاق' : 'Due Date'}</th>
                    <th className="px-5 py-3 text-start">{isAr ? 'الحالة' : 'Status'}</th>
                    <th className="px-5 py-3 text-start">{isAr ? 'تعديل الحالة' : 'Update'}</th>
                    <th className="px-5 py-3 text-end">{isAr ? 'إجراءات' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {filtered.map(svc => {
                    const isOverdue = svc.due_date && new Date(svc.due_date) < new Date() && svc.status !== 'completed';
                    return (
                      <tr key={svc.id} className="hover:bg-gray-50/70 transition-colors">
                        <td className="px-5 py-4">
                          <p className="font-semibold text-gray-800">{svc.title}</p>
                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                              {(Number(svc.charge_amount) || Number(svc.budget) || 0).toLocaleString()} OMR
                            </span>
                            {svc.duration_type && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200">
                                {svc.duration_type === 'quarterly' ? (isAr ? 'ربع سنوي' : 'Quarterly') :
                                 svc.duration_type === 'annual' ? (isAr ? 'سنوي' : 'Annual') :
                                 svc.duration_type === 'one_time' ? (isAr ? 'مرة واحدة' : '1-Time') : (isAr ? 'شهري' : 'Monthly')}
                              </span>
                            )}
                          </div>
                          {svc.description && <p className="text-xs text-gray-400 truncate max-w-[200px] mt-0.5">{svc.description}</p>}
                        </td>
                        <td className="px-5 py-4 text-gray-600 font-medium">
                          {svc.clients?.company_name || <span className="text-gray-300">—</span>}
                        </td>
                        <td className="px-5 py-4">
                          {svc.due_date ? (
                            <span className={`text-sm font-medium ${isOverdue ? 'text-red-500' : 'text-gray-600'}`}>
                              {new Date(svc.due_date).toLocaleDateString()}
                            </span>
                          ) : <span className="text-gray-300">—</span>}
                        </td>
                        <td className="px-5 py-4">
                          <StatusBadge status={svc.status} isAr={isAr} />
                        </td>
                        <td className="px-5 py-4">
                          <select
                            value={svc.status}
                            onChange={e => updateStatus(svc.id, e.target.value)}
                            className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 outline-none
                              focus:border-red-700 bg-white text-gray-600 cursor-pointer"
                          >
                            {Object.entries(STATUS_MAP).map(([k, v]) => (
                              <option key={k} value={k}>{isAr ? v.label_ar : v.label_en}</option>
                            ))}
                          </select>
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {/* Payment & Receipt Action */}
                            {(() => {
                              const dsr = getDSRForService(svc);
                              if (dsr && dsr.invoice_issued) {
                                return (
                                  <div className="flex items-center gap-1">
                                    <button
                                      onClick={() => setSelectedInvoiceDsr(dsr)}
                                      className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-[10px] rounded-lg transition flex items-center gap-1 border border-blue-200"
                                      title={isAr ? 'عرض الفاتورة الضريبية' : 'View Tax Invoice'}
                                    >
                                      <FileText size={12} />
                                      {isAr ? 'الفاتورة' : 'Invoice'}
                                    </button>
                                    <button
                                      onClick={() => setSelectedReceiptDsr(dsr)}
                                      className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-[10px] rounded-lg transition flex items-center gap-1 border border-emerald-200"
                                      title={isAr ? 'عرض سند القبض' : 'View Receipt'}
                                    >
                                      <Receipt size={12} />
                                      {isAr ? 'السند' : 'Receipt'}
                                    </button>
                                  </div>
                                );
                              }
                              return (
                                <button
                                  onClick={() => openPaymentModal(svc)}
                                  className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] rounded-lg shadow-sm transition flex items-center gap-1"
                                  title={isAr ? 'تسجيل استلام الدفعة' : 'Record Client Payment'}
                                >
                                  <DollarSign size={12} />
                                  {isAr ? 'تسجيل دفعة' : 'Record Payment'}
                                </button>
                              );
                            })()}

                            <button
                              onClick={() => setViewingService(svc)}
                              className="p-1.5 text-gray-400 hover:text-brand-dark hover:bg-red-50 rounded-lg transition-all"
                              title={isAr ? 'عرض التفاصيل' : 'View Details'}
                            >
                              <Eye size={15} />
                            </button>
                            <button
                              onClick={() => openEditModal(svc)}
                              className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-all"
                              title={isAr ? 'تعديل' : 'Edit'}
                            >
                              <Edit size={15} />
                            </button>
                            <button
                              onClick={() => setDeletingService(svc)}
                              className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
                              title={isAr ? 'حذف الخدمة' : 'Delete Service'}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-gray-50">
              {filtered.map(svc => (
                <div key={svc.id} className="p-4 space-y-3">
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <p className="font-semibold text-sm text-gray-800">{svc.title}</p>
                      <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                        <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {(Number(svc.charge_amount) || Number(svc.budget) || 0).toLocaleString()} OMR
                        </span>
                        {svc.duration_type && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200">
                            {svc.duration_type === 'quarterly' ? (isAr ? 'ربع سنوي' : 'Quarterly') :
                             svc.duration_type === 'annual' ? (isAr ? 'سنوي' : 'Annual') :
                             svc.duration_type === 'one_time' ? (isAr ? 'مرة واحدة' : '1-Time') : (isAr ? 'شهري' : 'Monthly')}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-400 mt-1">{svc.clients?.company_name || '—'}</p>
                    </div>
                    <StatusBadge status={svc.status} isAr={isAr} />
                  </div>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs text-gray-400">
                      {svc.due_date ? new Date(svc.due_date).toLocaleDateString() : '—'}
                    </span>
                    <div className="flex items-center gap-2">
                      {(() => {
                        const dsr = getDSRForService(svc);
                        if (dsr && dsr.invoice_issued) {
                          return (
                            <button
                              onClick={() => setSelectedReceiptDsr(dsr)}
                              className="px-2 py-1 bg-emerald-100 text-emerald-800 font-bold text-[10px] rounded-lg"
                            >
                              {isAr ? 'السند والفاتورة' : 'Receipt & Invoice'}
                            </button>
                          );
                        }
                        return (
                          <button
                            onClick={() => openPaymentModal(svc)}
                            className="px-2 py-1 bg-emerald-600 text-white font-bold text-[10px] rounded-lg flex items-center gap-1"
                          >
                            <DollarSign size={10} />
                            {isAr ? 'تسجيل دفعة' : 'Payment'}
                          </button>
                        );
                      })()}
                      <select
                        value={svc.status}
                        onChange={e => updateStatus(svc.id, e.target.value)}
                        className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 outline-none
                            focus:border-red-700 bg-white text-gray-600"
                      >
                        {Object.entries(STATUS_MAP).map(([k, v]) => (
                          <option key={k} value={k}>{isAr ? v.label_ar : v.label_en}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Assign Service Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex justify-center items-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center p-5 border-b border-gray-100 sticky top-0 bg-white z-10">
              <h3 className="font-bold text-lg text-gray-800 flex items-center gap-2">
                <Briefcase size={20} className="text-brand-dark" />
                {editingService
                  ? (isAr ? 'تعديل الخدمة' : 'Edit Service')
                  : (isAr ? 'تعيين خدمة جديدة' : 'Assign New Service')}
              </h3>
              <button
                onClick={() => { setIsModalOpen(false); setEditingService(null); setFormMsg(null); }}
                className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {formMsg && (
                <div className={`p-3 text-sm rounded-xl flex items-center gap-2 border ${formMsg.type === 'ok' ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200'}`}>
                  {formMsg.type === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                  {formMsg.text}
                </div>
              )}

              <form onSubmit={handleAssign} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Department */}
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-1.5">
                      {isAr ? 'القسم' : 'Department'}
                    </label>
                    {!isManagerOrAdmin ? (
                      <div className="p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-semibold text-gray-800 flex items-center justify-between">
                        <span>{getAllDepartments().find(d => d.id === effectiveDeptId)?.name || effectiveDeptId}</span>
                        <span className="text-[10px] bg-brand-dark/10 text-brand-dark font-bold px-2 py-0.5 rounded-full border border-brand-dark/20">
                          {isAr ? 'قسمك المخصص' : 'Assigned Dept'}
                        </span>
                      </div>
                    ) : (
                      <div className="relative">
                        <select
                          value={selectedDeptId}
                          onChange={e => setSelectedDeptId(e.target.value)}
                          className="w-full appearance-none p-2.5 pe-8 border border-gray-200 rounded-xl text-sm
                            outline-none focus:border-red-700 focus:ring-2 focus:ring-red-700/10 bg-white"
                        >
                          <option value="">{isAr ? '-- جميع الأقسام --' : '-- All Departments --'}</option>
                          {getAllDepartments().map(d => (
                            <option key={d.id} value={d.id}>{d.name}</option>
                          ))}
                        </select>
                        <ChevronDown size={14} className="absolute end-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                      </div>
                    )}
                  </div>

                  {/* Service Name Toggle */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-sm font-semibold text-gray-700">
                        {isAr ? 'اسم الخدمة' : 'Service Name'} <span className="text-red-500">*</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setUseCustomName(!useCustomName)}
                        className="text-xs text-brand-dark font-bold hover:underline"
                      >
                        {useCustomName
                          ? (isAr ? 'اختر من القائمة' : 'Choose from list')
                          : (isAr ? 'أدخل اسماً مخصصاً' : 'Custom name')}
                      </button>
                    </div>

                    {useCustomName ? (
                      <input
                        type="text"
                        value={formData.custom_name}
                        onChange={e => setFormData({ ...formData, custom_name: e.target.value })}
                        placeholder={isAr ? 'اكتب اسم الخدمة...' : 'Enter service name...'}
                        className="w-full p-2.5 border border-gray-200 rounded-xl text-sm outline-none
                          focus:border-red-700 focus:ring-2 focus:ring-red-700/10 transition"
                      />
                    ) : (
                      <div className="relative">
                        <select
                          value={formData.title}
                          onChange={e => setFormData({ ...formData, title: e.target.value })}
                          className="w-full appearance-none p-2.5 pe-8 border border-gray-200 rounded-xl text-sm
                            outline-none focus:border-red-700 focus:ring-2 focus:ring-red-700/10 bg-white"
                        >
                          <option value="">{isAr ? '-- اختر خدمة --' : '-- Select a service --'}</option>
                          {catalog.filter(svc => !selectedDeptId || svc.department_id === selectedDeptId).map(svc => (
                            <option key={svc.id} value={svc.name}>{svc.name}</option>
                          ))}
                        </select>
                        <ChevronDown size={14} className="absolute end-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                      </div>
                    )}
                  </div>
                </div>

                {/* Client */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-sm font-semibold text-gray-700">
                      {isAr ? 'العميل' : 'Client'}
                    </label>
                    <a
                      href="/employee/clients"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-brand-dark font-bold hover:underline flex items-center gap-1"
                      title={isAr ? 'تسجيل عميل جديد إذا لم يكن موجوداً' : 'Register a new client if not listed'}
                    >
                      <PlusCircle size={13} />
                      <span>{isAr ? '+ تسجيل عميل جديد' : '+ Register New Client'}</span>
                    </a>
                  </div>
                  <div className="relative">
                    <select
                      value={formData.client_id}
                      onChange={e => setFormData({ ...formData, client_id: e.target.value })}
                      className="w-full appearance-none p-2.5 pe-8 border border-gray-200 rounded-xl text-sm
                        outline-none focus:border-red-700 focus:ring-2 focus:ring-red-700/10 bg-white"
                    >
                      <option value="">{isAr ? '-- بدون عميل --' : '-- No client --'}</option>
                      {clients.length > 0 && (
                        <optgroup label={isAr ? 'عملاء قسمي الحالي' : 'My Department Clients'}>
                          {clients.map(c => (
                            <option key={c.id} value={c.id}>{c.company_name}</option>
                          ))}
                        </optgroup>
                      )}
                      {otherClients.length > 0 && (
                        <optgroup label={isAr ? 'عملاء مسجلين بأقسام أخرى في ميسرة (لتفادي التكرار)' : 'Other Existing Maisarah Clients (Avoid duplicates)'}>
                          {otherClients.map(c => (
                            <option key={c.id} value={c.id}>
                              {c.company_name} {c.cr_number ? `(CR: ${c.cr_number})` : ''}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                    <ChevronDown size={14} className="absolute end-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                  </div>
                  <p className="text-[11px] text-gray-400 mt-1">
                    {isAr
                      ? 'يمكنك ربط الخدمة بأي عميل مسجل بالشركة وسينتقل فوراً إلى قائمة عملائك.'
                      : 'Assign to any existing client to instantly add them to your department portfolio.'}
                  </p>
                </div>

                {/* Status & Due Date */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-1.5">
                      {isAr ? 'الحالة الابتدائية' : 'Initial Status'}
                    </label>
                    <div className="relative">
                      <select
                        value={formData.status}
                        onChange={e => setFormData({ ...formData, status: e.target.value })}
                        className="w-full appearance-none p-2.5 pe-8 border border-gray-200 rounded-xl text-sm
                          outline-none focus:border-red-700 bg-white"
                      >
                        {Object.entries(STATUS_MAP).map(([k, v]) => (
                          <option key={k} value={k}>{isAr ? v.label_ar : v.label_en}</option>
                        ))}
                      </select>
                      <ChevronDown size={14} className="absolute end-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-1.5">
                      {isAr ? 'تاريخ الاستحقاق' : 'Due Date'}
                    </label>
                    <input
                      type="date"
                      value={formData.due_date}
                      onChange={e => setFormData({ ...formData, due_date: e.target.value })}
                      className="w-full p-2.5 border border-gray-200 rounded-xl text-sm outline-none
                        focus:border-red-700 focus:ring-2 focus:ring-red-700/10 transition"
                    />
                  </div>
                </div>

                {/* Charge Amount & Duration Frequency */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-1.5">
                      {isAr ? 'أتعاب الخدمة (ريال عماني)' : 'Service Charge (OMR)'}
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min="0"
                        step="0.001"
                        value={formData.charge_amount}
                        onChange={e => setFormData({ ...formData, charge_amount: e.target.value })}
                        placeholder="0.000"
                        className="w-full p-2.5 border border-gray-200 rounded-xl text-sm font-bold text-gray-900 outline-none focus:border-red-700"
                      />
                      <span className={`absolute ${isAr ? 'left-3' : 'right-3'} top-2.5 text-xs font-bold text-gray-400`}>
                        OMR
                      </span>
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-1.5">
                      {isAr ? 'المدة / التكرار' : 'Duration / Frequency'}
                    </label>
                    <div className="relative">
                      <select
                        value={formData.duration_type}
                        onChange={e => setFormData({ ...formData, duration_type: e.target.value })}
                        className="w-full appearance-none p-2.5 pe-8 border border-gray-200 rounded-xl text-sm outline-none focus:border-red-700 bg-white font-medium text-gray-800"
                      >
                        <option value="quarterly">{isAr ? 'ربع سنوي (Quarterly)' : 'Quarterly'}</option>
                        <option value="annual">{isAr ? 'سنوي (Annual / 1 Year)' : 'Annual (1 Year)'}</option>
                        <option value="one_time">{isAr ? 'مرة واحدة (1-Time)' : 'One-Time'}</option>
                        <option value="monthly">{isAr ? 'شهري (Monthly)' : 'Monthly'}</option>
                      </select>
                      <ChevronDown size={14} className="absolute end-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                    </div>
                  </div>
                </div>

                {/* Description */}
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">
                    {isAr ? 'ملاحظات (اختياري)' : 'Notes (optional)'}
                  </label>
                  <textarea
                    rows={3}
                    value={formData.description}
                    onChange={e => setFormData({ ...formData, description: e.target.value })}
                    placeholder={isAr ? 'تفاصيل إضافية...' : 'Additional details...'}
                    className="w-full p-2.5 border border-gray-200 rounded-xl text-sm outline-none
                      focus:border-red-700 focus:ring-2 focus:ring-red-700/10 transition resize-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full bg-brand-dark hover:bg-red-800 disabled:opacity-60 text-white
                    font-bold py-3 rounded-xl transition-colors flex items-center justify-center gap-2 text-sm"
                >
                  {isSubmitting
                    ? <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin mx-auto" />
                    : <>
                      {editingService ? <Edit size={16} /> : <Plus size={16} />}
                      {editingService
                        ? (isAr ? 'حفظ التغييرات' : 'Save Changes')
                        : (isAr ? 'تعيين الخدمة' : 'Assign Service')}
                    </>}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
      {/* View Detail Modal */}
      {viewingService && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex justify-center items-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden border border-gray-100">
            <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
              <h3 className="font-black text-xl text-gray-900 tracking-tight flex items-center gap-2">
                <Eye size={22} className="text-brand-dark" />
                {isAr ? 'تفاصيل الخدمة' : 'Service Details'}
              </h3>
              <button onClick={() => setViewingService(null)} className="p-2 hover:bg-white rounded-xl transition-all text-gray-400 hover:text-gray-600">
                <X size={20} />
              </button>
            </div>
            <div className="p-8 space-y-6">
              <div className="space-y-1">
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{isAr ? 'اسم الخدمة' : 'Service Name'}</p>
                <p className="text-lg font-black text-gray-800 tracking-tight">{viewingService.title}</p>
              </div>
              <div className="grid grid-cols-2 gap-6">
                <div className="space-y-1">
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{isAr ? 'العميل' : 'Client'}</p>
                  <p className="font-bold text-gray-700">{viewingService.clients?.company_name || '—'}</p>
                </div>
                <div className="space-y-1">
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{isAr ? 'تاريخ الاستحقاق' : 'Due Date'}</p>
                  <p className="font-bold text-gray-700">{viewingService.due_date ? new Date(viewingService.due_date).toLocaleDateString() : '—'}</p>
                </div>
              </div>
              <div className="space-y-1">
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{isAr ? 'الحالة الحالية' : 'Current Status'}</p>
                <div className="pt-1"><StatusBadge status={viewingService.status} isAr={isAr} /></div>
              </div>
              <div className="space-y-1">
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{isAr ? 'الوصف / ملاحظات' : 'Description / Notes'}</p>
                <p className="text-sm text-gray-600 leading-relaxed bg-gray-50 p-4 rounded-2xl border border-gray-100 italic">
                  {viewingService.description || (isAr ? 'لا توجد ملاحظات إضافية' : 'No additional notes provided.')}
                </p>
              </div>
              <div className="pt-4">
                <button onClick={() => setViewingService(null)} className="w-full py-3.5 bg-gray-900 text-white font-black uppercase tracking-widest rounded-2xl hover:bg-black transition-all">
                  {isAr ? 'إغلاق' : 'Close'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingService && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-md z-[60] flex justify-center items-center p-4">
          <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-md overflow-hidden border border-red-100">
            <div className="p-8 text-center space-y-6">
              <div className="w-20 h-20 bg-red-50 text-brand-dark rounded-full flex items-center justify-center mx-auto shadow-inner border border-red-100 animate-pulse">
                <Trash2 size={40} />
              </div>
              <div className="space-y-2">
                <h3 className="font-black text-2xl text-gray-900 tracking-tight uppercase">
                  {isAr ? 'هل أنت متأكد؟' : 'Are you sure?'}
                </h3>
                <p className="text-sm text-gray-500 font-medium leading-relaxed">
                  {isAr
                    ? `سيتم حذف الخدمة "${deletingService.title}" نهائياً. لا يمكن التراجع عن هذا الإجراء.`
                    : `This will permanently delete the service "${deletingService.title}". This action cannot be undone.`}
                </p>
              </div>

              <div className="bg-red-50/50 p-6 rounded-3xl border border-red-100 space-y-4">
                <p className="text-[10px] font-black text-red-700 uppercase tracking-widest">
                  {isAr ? 'لتأكيد الحذف، يرجى كتابة اسم الخدمة:' : 'To confirm, please type the service name:'}
                </p>
                <input
                  type="text"
                  placeholder={deletingService.title}
                  value={deleteConfirmInput}
                  onChange={e => setDeleteConfirmInput(e.target.value)}
                  className="w-full p-4 border-2 border-red-100 rounded-2xl text-sm font-bold text-center outline-none focus:border-brand-dark bg-white shadow-sm transition-all"
                />
              </div>

              {/* Optional DSR Deletion Checkbox */}
              <div className="p-4 bg-amber-50/70 rounded-2xl border border-amber-200/80 text-start">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deleteTaskDsrAlso}
                    onChange={e => setDeleteTaskDsrAlso(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded text-red-600 focus:ring-red-500 border-gray-300"
                  />
                  <div className="text-xs">
                    <p className="font-bold text-gray-900">
                      {isAr ? 'حذف سجل تقرير الإيراد (DSR) المرتبط بهذه المهمة أيضاً؟' : 'Also remove associated DSR record for this task?'}
                    </p>
                    <p className="text-[10px] text-gray-500 mt-0.5 leading-relaxed">
                      {isAr
                        ? 'سيتم حذف قيد الـ DSR المرتبط فوراً من بوابة الموظف وبوابة المحاسبة وقاعدة البيانات.'
                        : 'Removes the corresponding DSR entry from both the Employee & Accounts portals.'}
                    </p>
                  </div>
                </label>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  onClick={() => { setDeletingService(null); setDeleteConfirmInput(''); }}
                  className="flex-1 py-4 bg-gray-100 text-gray-600 font-black uppercase tracking-widest rounded-2xl hover:bg-gray-200 transition-all text-xs"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  onClick={handleDelete}
                  disabled={isSubmitting || deleteConfirmInput !== deletingService.title}
                  className="flex-1 py-4 bg-brand-dark text-white font-black uppercase tracking-widest rounded-2xl hover:bg-red-800 disabled:opacity-20 disabled:grayscale transition-all text-xs shadow-xl shadow-red-900/20"
                >
                  {isSubmitting ? <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin mx-auto" /> : (isAr ? 'حذف نهائي' : 'Confirm Delete')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Record Client Payment Modal */}
      {paymentModalService && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl overflow-hidden border border-gray-100 animate-in fade-in zoom-in duration-150">
            <div className="p-5 bg-gradient-to-r from-emerald-800 to-teal-900 text-white flex justify-between items-center">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-200">
                  {isAr ? 'تسجيل مدفوعات العميل' : 'Client Payment Logging'}
                </span>
                <h3 className="text-base font-bold mt-0.5">
                  {paymentModalService.clients?.company_name || paymentModalService.title}
                </h3>
              </div>
              <button
                onClick={() => setPaymentModalService(null)}
                className="p-1.5 text-emerald-200 hover:text-white hover:bg-white/10 rounded-xl"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleRecordPaymentSubmit} className="p-5 space-y-4">
              <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-xl text-xs text-emerald-900 flex items-start gap-2">
                <CheckCheck size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                <p>
                  {isAr
                    ? 'سيتم تسجيل الدفعة وإرسالها فوراً إلى قسم المحاسبة في سجل DSR لإصدار الفاتورة الضريبية.'
                    : 'Payment will be registered immediately into the Accounts DSR queue for Tax Invoice & Receipt issuance.'}
                </p>
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-700 block mb-1">
                  {isAr ? 'المبلغ المستلم (ر.ع)' : 'Amount Paid (OMR)'} *
                </label>
                <NumericInput
                  step="0.001"
                  min="0"
                  value={paymentForm.amount}
                  onValueChange={val => setPaymentForm({ ...paymentForm, amount: val })}
                  placeholder="0.000"
                  className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-900 outline-none focus:border-emerald-600"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-gray-700 block mb-1">
                    {isAr ? 'طريقة الدفع' : 'Payment Method'}
                  </label>
                  <select
                    value={paymentForm.method}
                    onChange={e => setPaymentForm({ ...paymentForm, method: e.target.value as any })}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium outline-none focus:border-emerald-600"
                  >
                    <option value="Mobile Payment">Mobile Payment</option>
                    <option value="POS">POS Terminal</option>
                    <option value="Bank transfer">Bank transfer</option>
                    <option value="Cash">Cash</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-gray-700 block mb-1">
                    {isAr ? 'تاريخ الدفع' : 'Payment Date'}
                  </label>
                  <input
                    type="date"
                    value={paymentForm.date}
                    onChange={e => setPaymentForm({ ...paymentForm, date: e.target.value })}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-700 block mb-1">
                  {isAr ? 'رقم الإيصال / الحوالة' : 'Transaction Ref / Slip #'}
                </label>
                <input
                  type="text"
                  placeholder="e.g. BM-984723 or POS-009"
                  value={paymentForm.reference}
                  onChange={e => setPaymentForm({ ...paymentForm, reference: e.target.value })}
                  className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-mono outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-700 block mb-1">
                  {isAr ? 'ملاحظة للمحاسب' : 'Notes for Accountant'}
                </label>
                <input
                  type="text"
                  placeholder="e.g. Client paid in full via BenefitPay"
                  value={paymentForm.notes}
                  onChange={e => setPaymentForm({ ...paymentForm, notes: e.target.value })}
                  className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs outline-none focus:border-emerald-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPaymentModalService(null)}
                  className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-xl text-xs font-semibold"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingPayment}
                  className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl shadow-md transition flex items-center gap-1.5"
                >
                  <DollarSign size={15} />
                  {isSubmittingPayment ? (isAr ? 'جاري الحفظ...' : 'Saving...') : (isAr ? 'تأكيد وإرسال للمحاسب' : 'Submit Payment')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Tax Invoice Modal for Employee */}
      {selectedInvoiceDsr && (
        <TaxInvoiceModal
          isOpen={!!selectedInvoiceDsr}
          onClose={() => setSelectedInvoiceDsr(null)}
          clientData={{
            clientName: selectedInvoiceDsr.company_name,
            companyName: selectedInvoiceDsr.company_name,
            crNumber: selectedInvoiceDsr.cr_number,
            registrationNumber: selectedInvoiceDsr.cr_number,
            totalAmount: selectedInvoiceDsr.amount,
            subtotal: selectedInvoiceDsr.amount,
            quoteNumber: selectedInvoiceDsr.invoice_number || 'INV-2026-8801',
            serviceType: selectedInvoiceDsr.service,
            serviceName: selectedInvoiceDsr.service,
          }}
        />
      )}

      {/* Payment Receipt Modal for Employee */}
      {selectedReceiptDsr && (
        <PaymentReceiptModal
          isOpen={!!selectedReceiptDsr}
          onClose={() => setSelectedReceiptDsr(null)}
          clientData={{
            clientName: selectedReceiptDsr.company_name,
            companyName: selectedReceiptDsr.company_name,
            registrationNumber: selectedReceiptDsr.cr_number,
            totalAmount: selectedReceiptDsr.amount,
            subtotal: selectedReceiptDsr.amount,
            quoteNumber: selectedReceiptDsr.receipt_number || 'REC-2026-8801',
            serviceName: selectedReceiptDsr.service,
          }}
        />
      )}
    </div>
  );
};

export default ServicesManager;
