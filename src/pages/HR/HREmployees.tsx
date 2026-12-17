import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { createClient } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabaseClient';
import { EXPIRY_WARNING_DAYS, daysLeft } from '../../utils/companyDocs';
import { openDocument, pathFromUrl } from '../../utils/documentFiles';
import {
  Search, User, Phone, MapPin, Briefcase, DollarSign,
  GraduationCap, Award, Users as FamilyIcon, PhoneCall,
  FileText, TrendingUp, AlertTriangle, Gift, ArrowLeftRight,
  Download, UploadCloud, Plus, Edit, Trash2, CheckCircle2, X, PlusCircle, LayoutGrid, ListFilter, SlidersHorizontal, UserX, AlertCircle, ShieldAlert,
  Copy, Check, Share2, Send, Lock, Mail, Key, Loader2, Sparkles, MoreHorizontal
} from 'lucide-react';
import { upsertRecruitToDatabase, deleteRecruitFromDatabase, syncRecruitsFromSupabase } from '../../utils/recruitmentSync';
import { debounce } from '../../utils/debounce';
import { getAllDepartments, getDepartmentById, getJobPositionsByDepartment } from '../../config/departments';
import NumericInput from '../../components/common/NumericInput';
import { edgeError } from '../../utils/edgeError';
import EmployeeFileDetail, { missingFields, type FileEmployee as Employee, type FileDocument } from './EmployeeFileDetail';

// Helper to determine work schedule based on nationality
export const getWorkSchedule = (nationality: string) => {
  const isOmani = (nationality || '').trim().toLowerCase() === 'oman' || (nationality || '').trim().toLowerCase() === 'omani' || (nationality || '').trim() === 'عماني';
  return {
    days: isOmani ? 5 : 6,
    weekend: isOmani ? 'Friday & Saturday' : 'Friday',
    weekendAr: isOmani ? 'الجمعة والسبت' : 'الجمعة',
    schedule: isOmani ? 'Sun - Thu' : 'Sat - Thu',
    scheduleAr: isOmani ? 'الأحد - الخميس' : 'السبت - الخميس'
  };
};

export default function HREmployees() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [selectedEmpId, setSelectedEmpId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'split' | 'table'>('split');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadEmployeesAndSync = async () => {
      setLoading(true);
      try {
        const [{ data: dbEmployees, error: hrError }, { data: profiles, error: profError }, { data: docRows }] = await Promise.all([
          supabase.from('hr_employees').select('*'),
          supabase.from('profiles').select('*'),
          supabase.from('hr_documents').select('id, employee_id, doc_name, doc_type, number, expiry_date, file_url')
        ]);
        const docsOf = (...ids: (string | undefined)[]): FileDocument[] => (docRows || [])
          .filter((d: any) => ids.includes(d.employee_id))
          .map((d: any) => {
            const days = d.expiry_date ? daysLeft(d.expiry_date) : null;
            return {
              id: d.id, name: d.doc_name, type: d.doc_type, number: d.number || '',
              expiry: d.expiry_date ? String(d.expiry_date).slice(0, 10) : 'N/A',
              status: (days === null ? 'active' : days < 0 ? 'expired' : days <= EXPIRY_WARNING_DAYS ? 'warning' : 'active') as FileDocument['status'],
              url: d.file_url || undefined,
            };
          });

        const rawProfiles = (profiles || []).filter(p => p.role !== 'client');
        const rawHr = dbEmployees || [];

        const getNormalizedDeptName = (rawDept: any, role: string = '', jobTitle: string = ''): string => {
          const d = String(rawDept || '').toLowerCase().trim();
          const r = String(role || '').toLowerCase().trim();
          const t = String(jobTitle || '').toLowerCase().trim();

          if (d.includes('manage') || d.includes('execut') || r === 'manager' || t.includes('executive') || t.includes('manager')) return 'Management';
          if (d.includes('hr') || d.includes('human') || d.includes('support') || d.includes('admin') || r === 'hr' || t.includes('hr')) return 'Internal Support & Administration';
          if (d.includes('innovat') || d.includes('tech') || d.includes('dev')) return 'Innovation & Development';
          if (d.includes('crm') || d.includes('client') || d.includes('success')) return 'Client Success';
          if (d.includes('tax') || d.includes('vat')) return 'Tax & VAT';
          if (d.includes('book') || d.includes('ledger') || d.includes('account')) return 'Bookkeeping';
          if (d.includes('advis') || d.includes('consult')) return 'Business Advisory';
          if (d.includes('audit')) return 'Audit';

          if (r === 'manager' || t.includes('executive')) return 'Management';
          if (r === 'hr' || t.includes('hr')) return 'Internal Support & Administration';
          if (r === 'crm' || t.includes('client')) return 'Client Success';
          if (r === 'accountant') return 'Bookkeeping';

          if (rawDept && rawDept.toLowerCase() !== 'audit') return rawDept;
          return 'Audit';
        };

        // Build unified list from Supabase profiles + hr_employees
        const liveEmployees: Employee[] = rawProfiles.map(p => {
          const hrEmp = rawHr.find((h: any) => h.id === p.id || (h.email && p.email && h.email.toLowerCase() === p.email.toLowerCase()));

          // Map department
          let rawDept = hrEmp?.dept || p.department || p.department_id || '';
          let dept = getDepartmentById(p.department_id)?.name || getNormalizedDeptName(rawDept, p.role || hrEmp?.role, hrEmp?.role);

          // Map role
          let role = hrEmp?.role;
          if (!role) {
            if (p.role === 'department_head') role = `Head of ${dept}`;
            else if (p.role === 'accountant') role = 'Senior Accountant';
            else if (p.role === 'hr') role = 'HR Specialist';
            else if (p.role === 'manager') role = 'Operations & Executive Manager';
            else if (p.role === 'crm') role = 'Client Relationship Officer';
            else role = 'Staff Member';
          }

          const phone = hrEmp?.phone || p.phone || '';

          return {
            id: p.id,
            name: hrEmp?.full_name || p.full_name || p.name || 'Employee',
            role: role || (p.role === 'department_head' ? `Head of ${dept}` : p.role || 'Staff Member'),
            dept: dept,
            email: p.email || hrEmp?.email || '',
            phone: phone,
            companyPhone: hrEmp?.company_phone || '',
            civilId: hrEmp?.civil_id || '',
            passportNo: hrEmp?.passport_no || '',
            residencyNo: hrEmp?.residency_no || '',
            nationality: hrEmp?.nationality || 'Omani',
            dob: hrEmp?.dob || '',
            gender: hrEmp?.gender || 'Male',
            maritalStatus: hrEmp?.marital_status || 'Single',
            joinedDate: hrEmp?.joined_date || (p.created_at ? p.created_at.split('T')[0] : ''),
            immediateSupervisor: hrEmp?.immediate_supervisor || '',
            basicSalary: Number(hrEmp?.basic_salary || 0),
            type: ((hrEmp?.employee_type as any) || 'Experienced') as 'Experienced' | 'Trainee' | 'Worker',
            status: hrEmp?.status || 'active',
            accommodationStatus: hrEmp?.accommodation_status || 'Lives with family',
            accommodationDetails: hrEmp?.accommodation_details || '',
            allowances: hrEmp?.allowances || { transport: 0, housing: 0, other: 0 },
            education: hrEmp?.education || [],
            experience: hrEmp?.experience || [],
            family: hrEmp?.family || [],
            emergencyContact: hrEmp?.emergency_contact || { name: '', relation: '', phone: '' },
            documents: docsOf(p.id, hrEmp?.id),
            oldDocuments: hrEmp?.documents || [],
            promotions: hrEmp?.promotions || [],
            disciplinaries: hrEmp?.disciplinaries || [],
            bonuses: hrEmp?.bonuses || [],
            transfers: hrEmp?.transfers || []
          };
        });

        // Also add any hr_employees that didn't have profiles
        for (const h of rawHr) {
          if (!liveEmployees.some(e => e.id === h.id || (h.email && e.email && h.email.toLowerCase() === e.email.toLowerCase()))) {
            const hDept = getNormalizedDeptName(h.dept || h.department_id, h.role, h.role);
            const hRole = h.role || 'Staff Member';
            liveEmployees.push({
              id: h.id,
              name: h.full_name || 'Employee',
              role: hRole,
              dept: hDept,
              email: h.email || '',
              phone: h.phone || '',
              companyPhone: h.company_phone || '',
              civilId: h.civil_id || '',
              passportNo: h.passport_no || '',
              residencyNo: h.residency_no || '',
              nationality: h.nationality || 'Omani',
              dob: h.dob || '',
              gender: h.gender || 'Male',
              maritalStatus: h.marital_status || 'Single',
              joinedDate: h.joined_date || '',
              immediateSupervisor: h.immediate_supervisor || '',
              basicSalary: Number(h.basic_salary || 0),
              type: (h.employee_type || 'Experienced') as 'Experienced' | 'Trainee' | 'Worker',
              status: h.status || 'active',
              accommodationStatus: h.accommodation_status || 'Lives with family',
              accommodationDetails: h.accommodation_details || '',
              allowances: h.allowances || { transport: 0, housing: 0, other: 0 },
              education: h.education || [],
              experience: h.experience || [],
              family: h.family || [],
              emergencyContact: h.emergency_contact || { name: '', relation: '', phone: '' },
              documents: docsOf(h.id),
              oldDocuments: h.documents || [],
              promotions: h.promotions || [],
              disciplinaries: h.disciplinaries || [],
              bonuses: h.bonuses || [],
              transfers: h.transfers || []
            });
          }
        }

        // Load pending/offered/placed recruits from hr_recruits in Supabase
        try {
          const dbRecruits = await syncRecruitsFromSupabase();
          (dbRecruits || []).forEach(r => {
            if (r.email) {
              const alreadyInLive = liveEmployees.some(e => (r.email && e.email && e.email.toLowerCase() === r.email.toLowerCase()) || e.id === r.id);
              if (!alreadyInLive) {
                liveEmployees.push({
                  id: r.id || crypto.randomUUID(),
                  name: r.name || 'New Candidate',
                  role: r.role || 'Pending Assignment',
                  dept: r.dept || 'Pending Department',
                  email: r.email,
                  phone: r.phone || '',
                  companyPhone: r.company_phone || '',
                  civilId: r.civil_id || '',
                  passportNo: r.passport_no || '',
                  residencyNo: r.residency_no || '',
                  nationality: r.nationality || 'Omani',
                  dob: r.dob || '',
                  gender: (r.gender as any) || 'Male',
                  maritalStatus: r.marital_status || 'Single',
                  joinedDate: r.created_at ? r.created_at.split('T')[0] : new Date().toISOString().split('T')[0],
                  immediateSupervisor: r.supervisor || 'To Be Assigned by Executive Manager',
                  basicSalary: Number(r.basic_salary || 0),
                  type: (r.employment_type || 'Experienced') as 'Experienced' | 'Trainee' | 'Worker',
                  status: r.placement_status === 'placed' ? 'active' : 'pending_placement',
                  accommodationStatus: r.accommodation_status || 'Lives with family',
                  accommodationDetails: '',
                  allowances: r.allowances || { transport: 0, housing: 0, other: 0 },
                  education: r.education || [],
                  experience: r.experience || [],
                  family: [],
                  emergencyContact: r.emergency_contact || { name: '', relation: 'Parent', phone: r.phone || '' },
                  documents: r.resume_url ? [{ name: r.resume_name || 'Resume / CV', type: 'resume', expiry: 'N/A', status: 'active' }] : [],
                  promotions: [],
                  disciplinaries: [],
                  bonuses: [],
                  transfers: []
                });
              }
            }
          });
        } catch (rErr) {
          console.warn('Error reading recruits in HR:', rErr);
        }

        const sanitizedEmployees = liveEmployees;

        setEmployees(sanitizedEmployees);
        if (sanitizedEmployees.length > 0) {
          setSelectedEmpId(prev => prev && sanitizedEmployees.some(e => e.id === prev) ? prev : sanitizedEmployees[0].id);
        }
      } catch (err) {
        console.error('Failed to load live employees:', err);
      } finally {
        setLoading(false);
      }
    };

    loadEmployeesAndSync();
    // One save fires several events; reload once
    const reloadSoon = debounce(loadEmployeesAndSync, 700);

    // Supabase Realtime Subscription
    const channel = supabase
      .channel('hr_dossier_sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => reloadSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_employees' }, () => reloadSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_recruits' }, () => reloadSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_documents' }, () => reloadSoon())
      .subscribe();

    const handleLocalSync = () => reloadSoon();
    window.addEventListener('maisarah_recruits_updated', handleLocalSync);
    window.addEventListener('maisarah_employees_updated', handleLocalSync);

    return () => {
      reloadSoon.cancel();
      supabase.removeChannel(channel);
      window.removeEventListener('maisarah_recruits_updated', handleLocalSync);
      window.removeEventListener('maisarah_employees_updated', handleLocalSync);
    };
  }, []);

  // Filter States
  const [deptFilter, setDeptFilter] = useState('All');
  const [genderFilter, setGenderFilter] = useState('All');
  const [nationalityFilter, setNationalityFilter] = useState('All');
  const [typeFilter, setTypeFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'missing' | 'expiring'>('all');
  const [moreFilters, setMoreFilters] = useState(false);
  const [menuId, setMenuId] = useState('');
  const [sortBy, setSortBy] = useState<'alphabetical' | 'seniority_old' | 'seniority_new'>('alphabetical');

  // Modal States
  const [showModal, setShowModal] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showCredentialsModal, setShowCredentialsModal] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<{
    name: string;
    email: string;
    password: string;
    role: string;
    dept: string;
    emailDispatched?: boolean;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const handleCopyText = (text: string, fieldName: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleShareWhatsApp = () => {
    if (!createdCredentials) return;
    const phone = formData.phone ? formData.phone.replace(/\s+/g, '') : '';
    const text = `مرحباً ${createdCredentials.name}،\n\nتم إنشاء وتفعيل حسابك في منصة ميسرة بنجاح.\nالبريد الإلكتروني: ${createdCredentials.email}\nكلمة المرور المؤقتة: ${createdCredentials.password}\nالقسم: ${createdCredentials.dept}\nرابط تسجيل الدخول: ${window.location.origin}/login\n\nيرجى تغيير كلمة المرور عند تسجيل الدخول لأول مرة.`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank');
  };

  const [editFor, setEditFor] = useState('');
  const patchEmployee = (id: string, patch: Partial<Employee>) =>
    setEmployees(list => list.map(e => (e.id === id ? { ...e, ...patch } : e)));
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [showRevokeConfirm, setShowRevokeConfirm] = useState(false);
  const [pendingRevokeId, setPendingRevokeId] = useState<string | null>(null);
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

  /** Saves fields on the person's HR record. Throws when the database did not accept it. */
  const saveHrFields = async (emp: Employee, fields: Record<string, unknown>) => {
    const { data, error } = await supabase.from('hr_employees').update(fields).eq('id', emp.id).select('id');
    if (error) throw new Error(error.message);
    if (data?.length) return;
    // This person has no HR record yet (for example only a login): create it
    const created = await supabase.from('hr_employees')
      .upsert({ id: emp.id, full_name: emp.name, email: emp.email, ...fields }, { onConflict: 'id' })
      .select('id');
    if (created.error) throw new Error(created.error.message);
    if (!created.data?.length) throw new Error((isAr ? 'لم يُحفظ. قد لا تملك الصلاحية.' : 'Not saved. You may not have permission.'));
  };

  // Form Fields State
  const [formData, setFormData] = useState({
    id: '',
    name: '',
    role: 'Senior Auditor',
    systemRole: 'employee' as 'employee' | 'accountant' | 'department_head' | 'hr' | 'manager' | 'crm',
    dept: 'Audit',
    email: '',
    phone: '',
    companyPhone: '',
    civilId: '',
    passportNo: '',
    residencyNo: '',
    nationality: 'Omani',
    dob: '',
    gender: 'Male',
    maritalStatus: 'Single',
    joinedDate: '',
    immediateSupervisor: 'To Be Assigned by Executive Manager',
    basicSalary: 1000,
    type: 'Experienced' as Employee['type'],
    accommodationStatus: 'Lives with family',
    accommodationDetails: '',
    transportAllowance: 150,
    housingAllowance: 250,
    otherAllowance: 50,
    degree: '',
    field: '',
    institution: '',
    year: '',
    prevRole: '',
    prevCompany: '',
    prevDuration: '',
    emergencyName: '',
    emergencyRelation: 'Parent',
    emergencyPhone: '',
    activationMode: 'manager_placement' as 'direct_activate' | 'manager_placement',
    uploadedFiles: [] as Array<{ name: string; type: string; file?: File }>
  });

  const selectedEmp = employees.find(e => e.id === selectedEmpId) || employees[0];

  // Unique lists for filters
  const departments = ['All', ...Array.from(new Set(employees.map(e => e.dept)))];
  const nationalities = ['All', ...Array.from(new Set(employees.map(e => e.nationality)))];

  const handleOpenAddModal = () => {
    setIsEditMode(false);
    setFormError(null);
    setIsSubmitting(false);
    setFormData({
      id: `EMP-00${employees.length + 1}`,
      name: '',
      role: 'Pending Assignment',
      systemRole: 'employee',
      dept: 'Pending Department',
      email: '',
      phone: '',
      companyPhone: '',
      civilId: '',
      passportNo: '',
      residencyNo: '',
      nationality: 'Omani',
      dob: '',
      gender: 'Male',
      maritalStatus: 'Single',
      joinedDate: new Date().toISOString().split('T')[0],
      immediateSupervisor: 'To Be Assigned by Executive Manager',
      basicSalary: 0,
      type: 'Experienced',
      accommodationStatus: 'Lives with family',
      accommodationDetails: '',
      transportAllowance: 0,
      housingAllowance: 0,
      otherAllowance: 0,
      degree: '',
      field: '',
      institution: '',
      year: '',
      prevRole: '',
      prevCompany: '',
      prevDuration: '',
      emergencyName: '',
      emergencyRelation: 'Parent',
      emergencyPhone: '',
      activationMode: 'manager_placement',
      uploadedFiles: []
    });
    setShowModal(true);
  };


  const handleDelete = async (empId: string) => {
    setPendingDeleteId(empId);
    setShowDeleteConfirm(true);
  };

  const executeDelete = async () => {
    if (!pendingDeleteId) return;
    const id = pendingDeleteId;
    const emp = employees.find(e => e.id === id);
    const empName = emp?.name || '';
    setShowDeleteConfirm(false);
    setPendingDeleteId(null);

    const removeFromList = () => {
      const remaining = employees.filter(e => e.id !== id);
      setEmployees(remaining);
      setSelectedEmpId(remaining.length > 0 ? remaining[0].id : null);
    };

    try {
      if (emp?.status === 'pending_placement') {
        // A candidate who has no login yet: remove the recruit record
        await deleteRecruitFromDatabase(id);
      } else {
        // The server removes the login and the records together, and refuses callers who may not do it
        const { data, error } = await supabase.functions.invoke('manage-auth', {
          body: { action: 'delete', user_id: id, email: emp?.email }
        });
        const refused = await edgeError(data, error);
        if (refused) throw new Error(refused);
        // Remove a leftover recruit record for the same person, if there is one
        if (emp?.email) { try { await deleteRecruitFromDatabase(emp.email); } catch { /* none left */ } }
      }
      removeFromList();
      setNotification({
        show: true,
        title: isAr ? 'تم الحذف بنجاح' : 'Dossier & Account Deleted',
        message: isAr
          ? `تم حذف ملف الموظف "${empName}" وسجلاته وحساب وصوله بالكامل.`
          : `Employee dossier and portal account for "${empName}" permanently removed from database.`,
        type: 'success'
      });
    } catch (err: any) {
      setNotification({
        show: true,
        title: isAr ? 'خطأ في الحذف' : 'Deletion Error',
        message: isAr ? `لم يتم حذف الموظف: ${err.message}` : `The employee was not deleted: ${err.message}`,
        type: 'error'
      });
      return;
    }

    window.dispatchEvent(new CustomEvent('maisarah_recruits_updated'));
    window.dispatchEvent(new CustomEvent('maisarah_employees_updated'));
  };

  const handleRevokeAccess = (empId: string) => {
    setPendingRevokeId(empId);
    setShowRevokeConfirm(true);
  };

  const executeRevoke = async () => {
    if (!pendingRevokeId) return;
    const id = pendingRevokeId;
    setShowRevokeConfirm(false);
    setPendingRevokeId(null);

    try {
      // The database goes first. The screen changes only after it accepted the change.
      const { data: profRows, error: profErr } = await supabase
        .from('profiles').update({ role: 'terminated' }).eq('id', id).select('id');
      if (profErr) throw profErr;
      if (!profRows?.length) throw new Error((isAr ? 'لم يُحفظ. قد لا تملك الصلاحية.' : 'Not saved. You may not have permission.'));

      const { error: hrErr } = await supabase.from('hr_employees').update({ status: 'terminated' }).eq('id', id);
      if (hrErr) throw hrErr;

      setEmployees(prev => prev.map(e => e.id === id ? { ...e, status: 'terminated' } : e));
      setNotification({
        show: true,
        title: isAr ? 'تم إلغاء الوصول' : 'Access Revoked',
        message: isAr ? 'تم إلغاء صلاحية الوصول للنظام بنجاح وتجميد الحساب.' : 'System access suspended. Portal login access revoked.',
        type: 'success'
      });
    } catch (err: any) {
      setNotification({
        show: true,
        title: isAr ? 'خطأ في إلغاء الوصول' : 'Revocation Error',
        message: (isAr ? 'لم يتم إلغاء الوصول: ' : 'Access was not revoked: ') + (err?.message || ''),
        type: 'error'
      });
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>, fileType: string) => {
    if (e.target.files && e.target.files.length > 0) {
      const fileObj = e.target.files[0];
      setFormData(prev => ({
        ...prev,
        uploadedFiles: [...prev.uploadedFiles, { name: fileObj.name, type: fileType, file: fileObj }]
      }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!formData.name?.trim()) {
      setFormError(isAr ? 'يرجى إدخال الاسم الكامل للموظف' : 'Please provide full name of the employee');
      return;
    }

    if (!isEditMode) {
      const norm = (v?: string) => (v || '').trim().toLowerCase();
      const same = (a?: string, b?: string) => !!norm(a) && norm(a) === norm(b);
      const dup = employees.find(e =>
        same(e.email, formData.email) || same(e.civilId, formData.civilId) || same(e.passportNo, formData.passportNo)
      );
      if (dup) {
        setFormError(isAr
          ? `يوجد موظف بنفس البريد أو الرقم المدني أو الجواز: ${dup.name}. لن تتم الإضافة مرة ثانية.`
          : `Someone with the same email, Civil ID or passport already exists: ${dup.name}. It was not added again.`);
        return;
      }
    }

    setIsSubmitting(true);
    setFormError(null);

    // Safety net: force-reset isSubmitting after 5s so button never stays stuck
    const safetyTimer = setTimeout(() => {
      setIsSubmitting(false);
    }, 25000);

    try {
      // 1. All new candidate registrations -> Saved to hr_recruits (non-blocking) and queued for Manager Placement:
      if (!isEditMode) {
        const recruitId = crypto.randomUUID();
        const cleanName = formData.name.trim();
        const cleanEmail = formData.email.trim().toLowerCase();

        const recruitPayload: any = {
          id: recruitId,
          name: cleanName,
          email: cleanEmail,
          phone: formData.phone || '',
          company_phone: formData.companyPhone || '',
          civil_id: formData.civilId || '',
          passport_no: formData.passportNo || '',
          residency_no: formData.residencyNo || '',
          nationality: formData.nationality || 'Omani',
          dob: formData.dob || null,
          gender: formData.gender || 'Male',
          marital_status: formData.maritalStatus || 'Single',
          role: formData.role || 'Pending Assignment',
          dept: formData.dept || 'Pending Department',
          stage: 'offered',
          placement_status: 'pending_placement',
          employment_type: formData.type || 'Experienced',
          supervisor: formData.immediateSupervisor || 'To Be Assigned by Executive Manager',
          basic_salary: Number(formData.basicSalary || 0),
          accommodation_status: formData.accommodationStatus || 'Lives with family',
          allowances: {
            transport: Number(formData.transportAllowance || 0),
            housing: Number(formData.housingAllowance || 0),
            other: Number(formData.otherAllowance || 0)
          },
          education: formData.degree ? [{ degree: formData.degree, field: formData.field, institution: formData.institution, year: formData.year }] : [],
          experience: formData.prevRole ? [{ role: formData.prevRole, company: formData.prevCompany, duration: formData.prevDuration }] : [],
          emergency_contact: { name: formData.emergencyName || '', relation: formData.emergencyRelation || 'Parent', phone: formData.emergencyPhone || '' },
          score: 90,
          onboarding_tasks: {
            contract_signed: false,
            bank_details_submitted: false,
            documents_uploaded: false,
            it_assets_ready: false
          },
          created_at: new Date().toISOString()
        };

        // 1. Direct DB Save to hr_recruits in Supabase (candidate record)
        await upsertRecruitToDatabase(recruitPayload);

        // 2. Add to local state & persist to local storage
        const pendingEmp: any = {
          id: recruitId,
          name: cleanName,
          role: formData.role || 'Pending Assignment',
          dept: formData.dept || 'Pending Department',
          email: cleanEmail,
          phone: formData.phone || '',
          companyPhone: formData.companyPhone || '',
          civilId: formData.civilId || '',
          passportNo: formData.passportNo || '',
          residencyNo: formData.residencyNo || '',
          nationality: formData.nationality || 'Omani',
          dob: formData.dob || '',
          gender: formData.gender || 'Male',
          maritalStatus: formData.maritalStatus || 'Single',
          joinedDate: formData.joinedDate || new Date().toISOString().split('T')[0],
          immediateSupervisor: 'To Be Assigned by Executive Manager',
          basicSalary: Number(formData.basicSalary || 0),
          type: (formData.type || 'Experienced') as any,
          status: 'pending_placement',
          accommodationStatus: formData.accommodationStatus || 'Lives with family',
          accommodationDetails: formData.accommodationDetails || '',
          allowances: {
            transport: Number(formData.transportAllowance || 0),
            housing: Number(formData.housingAllowance || 0),
            other: Number(formData.otherAllowance || 0)
          },
          education: formData.degree ? [{ degree: formData.degree, field: formData.field, institution: formData.institution, year: formData.year }] : [],
          experience: formData.prevRole ? [{ role: formData.prevRole, company: formData.prevCompany, duration: formData.prevDuration }] : [],
          family: [],
          emergencyContact: { name: formData.emergencyName || '', relation: formData.emergencyRelation || 'Parent', phone: formData.emergencyPhone || '' },
          documents: [],
          promotions: [], disciplinaries: [], bonuses: [], transfers: []
        };
        const updatedEmpList = [pendingEmp, ...employees.filter(e => e.email?.toLowerCase() !== pendingEmp.email && e.id !== recruitId)];
        setEmployees(updatedEmpList);
        // 4. Fire cross-component and cross-portal sync events immediately
        window.dispatchEvent(new CustomEvent('maisarah_recruits_updated'));
        window.dispatchEvent(new CustomEvent('maisarah_employees_updated'));

        // Show success and close modal
        setNotification({
          show: true,
          title: isAr ? 'تم تسجيل الموظف بنجاح' : 'Employee Registered Successfully',
          message: isAr
            ? `تم حفظ ملف ${cleanName} في قاعدة البيانات وإدراجه في قائمة التعيينات للمراجعة والاعتماد.`
            : `${cleanName} saved directly to database and queued under Manager Placements for placement review.`,
          type: 'success'
        });

        setIsSubmitting(false);
        clearTimeout(safetyTimer);
        setShowModal(false);
        return;
      }

      // 2. Direct Activation Flow:
      let targetId = formData.id;
      let tempPassword = 'Welcome@' + Math.floor(1000 + Math.random() * 9000);
      let accessRole = formData.systemRole || 'employee';
      let departmentId = 'audit';

      const normalizedDept = (formData.dept || '').toLowerCase();
      if (normalizedDept.includes('manage') || normalizedDept.includes('execut') || accessRole === 'manager') {
        departmentId = 'management';
      } else if (normalizedDept.includes('hr') || normalizedDept.includes('human') || normalizedDept.includes('support') || normalizedDept.includes('admin') || accessRole === 'hr') {
        departmentId = 'internal_support';
      } else if (normalizedDept.includes('innovat') || normalizedDept.includes('tech') || normalizedDept.includes('dev')) {
        departmentId = 'innovation_dev';
      } else if (normalizedDept.includes('crm') || normalizedDept.includes('client') || normalizedDept.includes('success')) {
        departmentId = 'client_success';
      } else if (normalizedDept.includes('tax') || normalizedDept.includes('vat')) {
        departmentId = 'tax_vat';
      } else if (normalizedDept.includes('book') || normalizedDept.includes('ledger') || normalizedDept.includes('account')) {
        departmentId = 'bookkeeping';
      } else if (normalizedDept.includes('advis') || normalizedDept.includes('consult')) {
        departmentId = 'business_advisory';
      } else if (normalizedDept.includes('audit')) {
        departmentId = 'audit';
      }

      if (!isEditMode) {
        // Create the login first. Without one there is no employee account to save, so any failure stops here.
        const authPromise = supabase.functions.invoke('manage-auth', {
          body: {
            email: formData.email.trim().toLowerCase(),
            password: tempPassword,
            full_name: formData.name.trim(),
            role: accessRole,
            department_id: departmentId,
            phone: formData.phone,
            job_title: formData.role,
            dept: formData.dept,
            basic_salary: Number(formData.basicSalary || 0),
            joined_date: formData.joinedDate || new Date().toISOString().split('T')[0],
            immediate_supervisor: formData.immediateSupervisor || 'To Be Assigned by Executive Manager',
            employee_type: formData.type || 'Experienced'
          }
        });
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(isAr ? 'لم يرد الخادم. تحقق من الاتصال ثم حاول مرة أخرى.' : 'The server did not answer. Check the connection and try again.')), 20000)
        );
        const { data: authResult, error: authError } = await Promise.race([authPromise, timeoutPromise]);
        const refused = await edgeError(authResult, authError);
        if (refused) throw new Error(refused);
        targetId = authResult?.userId || authResult?.user?.id;
        if (!targetId) throw new Error(isAr ? 'لم يتم إنشاء حساب الدخول.' : 'The login account was not created.');
      }

      // Build new employee record for immediate local state
      const newEmp: Employee = {
        id: targetId,
        name: formData.name,
        role: formData.role,
        dept: formData.dept,
        email: formData.email,
        phone: formData.phone,
        companyPhone: formData.companyPhone,
        civilId: formData.civilId,
        passportNo: formData.passportNo,
        residencyNo: formData.residencyNo,
        nationality: formData.nationality,
        dob: formData.dob,
        gender: formData.gender,
        maritalStatus: formData.maritalStatus,
        joinedDate: formData.joinedDate || new Date().toISOString().split('T')[0],
        immediateSupervisor: formData.immediateSupervisor,
        basicSalary: Number(formData.basicSalary),
        type: formData.type,
        accommodationStatus: formData.accommodationStatus,
        accommodationDetails: formData.accommodationDetails,
        allowances: {
          transport: Number(formData.transportAllowance),
          housing: Number(formData.housingAllowance),
          other: Number(formData.otherAllowance)
        },
        education: formData.degree ? [{
          degree: formData.degree,
          field: formData.field,
          institution: formData.institution,
          year: formData.year
        }] : [],
        experience: formData.prevRole ? [{
          role: formData.prevRole,
          company: formData.prevCompany,
          duration: formData.prevDuration
        }] : [],
        family: [],
        emergencyContact: {
          name: formData.emergencyName,
          relation: formData.emergencyRelation,
          phone: formData.emergencyPhone
        },
        documents: [],
        promotions: [],
        disciplinaries: [],
        bonuses: [],
        transfers: []
      };

      if (isEditMode) {
        // Edit mode: update in place
        const updatedList = employees.map(emp => {
          if (emp.id === formData.id) {
            return {
              ...emp,
              name: formData.name,
              role: formData.role,
              dept: formData.dept,
              email: formData.email,
              phone: formData.phone,
              companyPhone: formData.companyPhone,
              civilId: formData.civilId,
              passportNo: formData.passportNo,
              residencyNo: formData.residencyNo,
              nationality: formData.nationality,
              dob: formData.dob,
              gender: formData.gender,
              maritalStatus: formData.maritalStatus,
              joinedDate: formData.joinedDate,
              immediateSupervisor: formData.immediateSupervisor,
              basicSalary: Number(formData.basicSalary),
              type: formData.type,
              accommodationStatus: formData.accommodationStatus,
              accommodationDetails: formData.accommodationDetails,
              allowances: {
                transport: Number(formData.transportAllowance),
                housing: Number(formData.housingAllowance),
                other: Number(formData.otherAllowance)
              },
              education: formData.degree ? [{
                degree: formData.degree,
                field: formData.field,
                institution: formData.institution,
                year: formData.year
              }] : emp.education,
              experience: formData.prevRole ? [{
                role: formData.prevRole,
                company: formData.prevCompany,
                duration: formData.prevDuration
              }] : emp.experience,
              emergencyContact: {
                name: formData.emergencyName,
                relation: formData.emergencyRelation,
                phone: formData.emergencyPhone
              }
            };
          }
          return emp;
        });
        // The database goes first; the screen changes only after it accepted the change
        const cleanEmpEmail = formData.email.trim().toLowerCase();
        const [hrRes, , profRes] = await Promise.all([
          supabase.from('hr_employees').upsert({
            id: formData.id,
            full_name: formData.name,
            email: cleanEmpEmail,
            phone: formData.phone,
            role: formData.role,
            basic_salary: Number(formData.basicSalary || 0),
            joined_date: formData.joinedDate,
            immediate_supervisor: formData.immediateSupervisor
          }, { onConflict: 'id' }).select('id'),
          supabase.from('hr_recruits').update({
            role: formData.role,
            name: formData.name,
            placement_status: 'placed'
          }).or(`id.eq.${formData.id},email.eq.${cleanEmpEmail}`),
          // The department is chosen by the manager, so it is not written here
          supabase.from('profiles').update({
            full_name: formData.name
          }).or(`id.eq.${formData.id},email.eq.${cleanEmpEmail}`)
        ]);
        if (hrRes.error) throw new Error(hrRes.error.message);
        if (!hrRes.data?.length) throw new Error((isAr ? 'لم يُحفظ. قد لا تملك الصلاحية.' : 'Not saved. You may not have permission.'));
        if (profRes.error) throw new Error(profRes.error.message);
        setEmployees(updatedList);

        window.dispatchEvent(new CustomEvent('maisarah_employees_updated'));
        window.dispatchEvent(new CustomEvent('maisarah_recruits_updated'));

        setNotification({
          show: true,
          title: isAr ? 'تم تحديث الملف' : 'Dossier Updated',
          message: isAr ? 'تم حفظ التعديلات على ملف الموظف وتحديث قاعدة البيانات بنجاح.' : 'Employee dossier and database records updated successfully.',
          type: 'success'
        });
        setIsSubmitting(false);
        setShowModal(false);
      } else {
        // New employee: add to list immediately and show credentials modal
        const nextList = [newEmp, ...employees.filter(e => e.id !== targetId)];
        setEmployees(nextList);
        setSelectedEmpId(newEmp.id);

        window.dispatchEvent(new CustomEvent('maisarah_employees_updated'));

        // Send Welcome credentials email (fire-and-forget)
        supabase.functions.invoke('send-email', {
          body: {
            to: formData.email.trim().toLowerCase(),
            subject: isAr ? 'مرحباً بك في مجموعة ميسرة - حساب الموظف الخاص بك جاهز!' : 'Welcome to Maisarah - Your Employee Portal is Active!',
            html: `<div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 16px; direction: ${isAr ? 'rtl' : 'ltr'};">
              <h2 style="color: #A11212;">Welcome to Maisarah Group!</h2>
              <p>Dear <strong>${formData.name}</strong>,</p>
              <p>Your employee portal account is now active.</p>
              <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:18px;margin:24px 0;">
                <p><strong>Portal:</strong> <a href="${window.location.origin}/login">${window.location.origin}/login</a></p>
                <p><strong>Email:</strong> <code>${formData.email.trim().toLowerCase()}</code></p>
                <p><strong>Temp Password:</strong> <code style="background:#fee2e2;color:#991b1b;padding:2px 6px;border-radius:4px;">${tempPassword}</code></p>
                <p><strong>Role:</strong> ${formData.role}</p>
                <p><strong>Department:</strong> ${formData.dept}</p>
              </div>
              <p style="color:#6b7280;font-size:13px;">Please sign in and change your temporary password upon first login.</p>
              <p style="color:#9ca3af;font-size:12px;margin-top:20px;">Maisarah Corporate Platform • HR Department</p>
            </div>`
          }
        }).catch(mailErr => console.warn('Welcome email notice:', mailErr));

        // The login, role and department were created by the server. Save the HR file now and say so if it fails.
        const hrFile = await supabase.from('hr_employees').upsert({
          id: targetId,
          full_name: formData.name.trim(),
          email: formData.email.trim().toLowerCase(),
          phone: formData.phone || '',
          company_phone: formData.companyPhone || '',
          civil_id: formData.civilId || '',
          passport_no: formData.passportNo || '',
          residency_no: formData.residencyNo || '',
          nationality: formData.nationality || 'Omani',
          dob: formData.dob || null,
          gender: formData.gender || 'Male',
          marital_status: formData.maritalStatus || 'Single',
          joined_date: formData.joinedDate || new Date().toISOString().split('T')[0],
          immediate_supervisor: formData.immediateSupervisor || 'To Be Assigned by Executive Manager',
          basic_salary: Number(formData.basicSalary || 0),
          employee_type: formData.type || 'Experienced',
          accommodation_status: formData.accommodationStatus || 'Lives with family',
          role: formData.role,
          dept: formData.dept,
          accessrole: accessRole
        }, { onConflict: 'id' }).select('id');
        if (hrFile.error || !hrFile.data?.length) {
          setNotification({
            show: true,
            title: isAr ? 'تم إنشاء الحساب، لكن ملف الموظف لم يُحفظ' : 'Login created, but the HR file was not saved',
            message: (isAr ? 'افتح الموظف واحفظ بياناته مرة أخرى. ' : 'Open the employee and save the details again. ') + (hrFile.error?.message || ''),
            type: 'error'
          });
        }

        // Show credentials modal IMMEDIATELY
        setCreatedCredentials({
          name: formData.name,
          email: formData.email,
          password: tempPassword,
          role: formData.role,
          dept: formData.dept,
          emailDispatched: true
        });
        setIsSubmitting(false);
        clearTimeout(safetyTimer);
        setShowCredentialsModal(true);
        setShowModal(false);
      }
    } catch (err: any) {
      console.error('Employee registration error:', err);
      setFormError(err.message || (isAr ? 'فشل تسجيل الموظف. يرجى المحاولة مجدداً.' : 'Failed to register employee. Please try again.'));
    } finally {
      clearTimeout(safetyTimer);
      setIsSubmitting(false);
    }
  };

  const L = (en: string, ar: string) => (isAr ? ar : en);
  /** What is still empty in a file */
  const missingOf = (e: Employee) => missingFields(e, L).map(m => m.label);
  const expiringOf = (e: Employee) => (e.documents || []).filter(d => d.status === 'warning' || d.status === 'expired').length;

  // Filter & Sort Logic
  const filteredEmployees = employees
    .filter(emp => {
      const matchesSearch =
        emp.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        emp.role.toLowerCase().includes(searchQuery.toLowerCase()) ||
        emp.dept.toLowerCase().includes(searchQuery.toLowerCase()) ||
        emp.id.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesDept = deptFilter === 'All' || emp.dept === deptFilter;
      const matchesGender = genderFilter === 'All' || emp.gender === genderFilter;
      const matchesNationality = nationalityFilter === 'All' || emp.nationality === nationalityFilter;
      const matchesType = typeFilter === 'All' || emp.type === typeFilter;
      const matchesStatus = statusFilter === 'all'
        || (statusFilter === 'pending' && emp.status === 'pending_placement')
        || (statusFilter === 'missing' && missingOf(emp).length > 0)
        || (statusFilter === 'expiring' && expiringOf(emp) > 0);

      return matchesSearch && matchesDept && matchesGender && matchesNationality && matchesType && matchesStatus;
    })
    .sort((a, b) => {
      if (sortBy === 'alphabetical') {
        return a.name.localeCompare(b.name);
      }
      if (sortBy === 'seniority_old') {
        return new Date(a.joinedDate).getTime() - new Date(b.joinedDate).getTime();
      }
      if (sortBy === 'seniority_new') {
        return new Date(b.joinedDate).getTime() - new Date(a.joinedDate).getTime();
      }
      return 0;
    });

  // Overview metrics
  const countExperienced = employees.filter(e => e.type === 'Experienced').length;
  const countTrainees = employees.filter(e => e.type === 'Trainee').length;
  const countActive = employees.filter(e => e.status !== 'pending_placement' && e.status !== 'inactive').length;
  const countPending = employees.filter(e => e.status === 'pending_placement').length;
  const countMissing = employees.filter(e => missingOf(e).length > 0).length;
  const countExpiring = employees.filter(e => expiringOf(e) > 0).length;
  // Two files with the same name are probably one person entered twice
  const dupNames = (() => {
    const seen = new Map<string, number>();
    employees.forEach(e => { const k = e.name.trim().toLowerCase(); seen.set(k, (seen.get(k) || 0) + 1); });
    return new Set([...seen].filter(([, n]) => n > 1).map(([k]) => k));
  })();

  return (
    <div className="space-y-6 animate-in fade-in duration-300" dir={isAr ? 'rtl' : 'ltr'}>

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-black text-gray-900">{L('Employee Files', 'ملفات الموظفين')}</h1>
          <p className="text-xs font-medium text-gray-500">{L('Register staff, keep their documents and details', 'تسجيل الموظفين وحفظ مستنداتهم وبياناتهم')}</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-md bg-gray-100 p-0.5">
            {([['split', L('Split', 'مقسم')], ['table', L('Table', 'جدول')]] as const).map(([id, label]) => (
              <button key={id} type="button" onClick={() => setViewMode(id)}
                className={`cursor-pointer rounded px-3 py-1.5 text-xs font-bold ${viewMode === id ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-500 hover:text-gray-900'}`}>{label}</button>
            ))}
          </div>
          <button type="button" onClick={handleOpenAddModal} className="inline-flex items-center gap-1.5 rounded-lg bg-[#A11212] px-4 py-2 text-xs font-bold text-white hover:bg-[#8a0f0f] cursor-pointer">
            <Plus size={14} />{L('Add employee', 'إضافة موظف')}
          </button>
        </div>
      </div>

      {/* Figures: each one filters the list */}
      <div className="grid grid-cols-2 divide-x divide-y rounded-xl border border-gray-200 bg-white rtl:divide-x-reverse md:grid-cols-5 md:divide-y-0">
        {([
          ['all', L('Employees', 'الموظفون'), employees.length, false],
          ['all', L('Active', 'نشط'), countActive, false],
          ['pending', L('Pending placement', 'بانتظار التسكين'), countPending, countPending > 0],
          ['missing', L('Missing information', 'بيانات ناقصة'), countMissing, countMissing > 0],
          ['expiring', L('Documents expiring', 'وثائق تنتهي'), countExpiring, countExpiring > 0],
        ] as ['all' | 'pending' | 'missing' | 'expiring', string, number, boolean][]).map(([id, label, value, alert]) => (
          <button key={label} type="button" onClick={() => setStatusFilter(id === statusFilter ? 'all' : id)}
            className={`px-4 py-3 text-start hover:bg-gray-50 cursor-pointer ${id !== 'all' && statusFilter === id ? 'bg-red-50/50' : ''}`}>
            <span className="block text-xs text-gray-500">{label}</span>
            <span className={`mt-1 block text-lg font-semibold ${alert ? 'text-[#A11212]' : 'text-gray-900'}`}>{value}</span>
          </button>
        ))}
      </div>

      {/* Search and filters */}
      <div className="space-y-2 rounded-xl border border-gray-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search size={14} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder={L('Search name, role or department…', 'ابحث بالاسم أو الوظيفة أو القسم…')} className="rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs font-medium text-gray-700 outline-none focus:border-[#A11212] w-full ps-8" />
          </div>
          <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} aria-label={L('Department', 'القسم')} className="rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs font-medium text-gray-700 outline-none focus:border-[#A11212]">
            {departments.map(d => <option key={d} value={d}>{d === 'All' ? L('All departments', 'كل الأقسام') : d}</option>)}
          </select>
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label={L('Category', 'التصنيف')} className="rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs font-medium text-gray-700 outline-none focus:border-[#A11212]">
            <option value="All">{L('All categories', 'كل التصنيفات')}</option>
            <option value="Experienced">{L('Experienced', 'خبير')}</option>
            <option value="Trainee">{L('Trainee', 'متدرب')}</option>
            <option value="Worker">{L('Worker', 'عامل')}</option>
          </select>
          <button type="button" onClick={() => setMoreFilters(v => !v)} aria-expanded={moreFilters} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 hover:border-[#A11212] cursor-pointer">
            <SlidersHorizontal size={13} />{L('More filters', 'المزيد')}
          </button>
          {(statusFilter !== 'all' || deptFilter !== 'All' || typeFilter !== 'All' || genderFilter !== 'All' || nationalityFilter !== 'All' || searchQuery) && (
            <button type="button" className="cursor-pointer text-xs font-bold text-[#A11212]" onClick={() => { setStatusFilter('all'); setDeptFilter('All'); setTypeFilter('All'); setGenderFilter('All'); setNationalityFilter('All'); setSearchQuery(''); }}>{L('Clear filters', 'مسح الفلاتر')}</button>
          )}
        </div>
        {moreFilters && (
          <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-2">
            <select value={genderFilter} onChange={(e) => setGenderFilter(e.target.value)} aria-label={L('Gender', 'الجنس')} className="rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs font-medium text-gray-700 outline-none focus:border-[#A11212]">
              <option value="All">{L('All genders', 'الكل')}</option>
              <option value="Male">{L('Male', 'ذكر')}</option>
              <option value="Female">{L('Female', 'أنثى')}</option>
            </select>
            <select value={nationalityFilter} onChange={(e) => setNationalityFilter(e.target.value)} aria-label={L('Nationality', 'الجنسية')} className="rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs font-medium text-gray-700 outline-none focus:border-[#A11212]">
              {nationalities.map(nat => <option key={nat} value={nat}>{nat === 'All' ? L('All nationalities', 'كل الجنسيات') : nat}</option>)}
            </select>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)} aria-label={L('Sort by', 'ترتيب')} className="rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs font-medium text-gray-700 outline-none focus:border-[#A11212]">
              <option value="alphabetical">{L('Name (A-Z)', 'الاسم (أ-ي)')}</option>
              <option value="seniority_old">{L('Joined: oldest first', 'الانضمام: الأقدم')}</option>
              <option value="seniority_new">{L('Joined: newest first', 'الانضمام: الأحدث')}</option>
            </select>
          </div>
        )}
      </div>

      {viewMode === 'split' ? (
        /* Split view: directory list on left, detail view on right */
        <div className="flex flex-col lg:flex-row gap-6 min-h-[600px]">
          {/* Left list */}
          <div className="w-full lg:w-1/3 bg-white rounded-2xl border border-gray-100 p-4 flex flex-col shadow-sm">
            <div className="flex-1 overflow-y-auto space-y-2 max-h-[320px] lg:max-h-[700px] no-scrollbar">
              {filteredEmployees.map((emp) => (
                <button
                  key={emp.id}
                  onClick={() => setSelectedEmpId(emp.id)}
                  className={`w-full p-3 rounded-xl flex items-center justify-between border transition-all text-start ${selectedEmpId === emp.id
                      ? 'bg-[#A11212]/5 border-[#A11212]'
                      : 'bg-white border-gray-100 hover:bg-gray-50'
                    }`}
                >
                  <div className="flex-1 min-w-0 me-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h4 className="font-semibold text-sm text-gray-900 truncate">{emp.name}</h4>
                      {emp.status === 'pending_placement' && (
                        <span className="text-[11px] bg-amber-50 text-amber-800 font-medium px-2 py-0.5 rounded-full whitespace-nowrap">
                          {isAr ? 'قيد الاعتماد' : 'Pending'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 truncate">{emp.role} · {emp.dept}</p>
                  </div>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    {missingOf(emp).length > 0 && <span title={L('Missing: ', 'ناقص: ') + missingOf(emp).join(', ')} className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">{L('Incomplete', 'ناقص')}</span>}
                    {expiringOf(emp) > 0 && <span title={L('A document is expiring or expired', 'وثيقة تنتهي أو منتهية')} className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700">{L('Document expiring', 'وثيقة تنتهي')}</span>}
                    {dupNames.has(emp.name.trim().toLowerCase()) && <span title={L('Another file has the same name. Check for a duplicate.', 'يوجد ملف آخر بنفس الاسم. تحقق من التكرار.')} className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">{L('Same name', 'اسم مكرر')}</span>}
                  </span>
                </button>
              ))}
              {filteredEmployees.length === 0 && (
                <p className="text-center text-xs text-gray-400 py-8">No employees match filters.</p>
              )}
            </div>
          </div>

          {/* Right detail view */}
          <div className="flex-1 bg-white rounded-2xl border border-gray-100 p-6 shadow-sm flex flex-col">
            {selectedEmp ? (
              <>
                <EmployeeFileDetail
                  key={selectedEmp.id}
                  emp={selectedEmp}
                  isAr={isAr}
                  schedule={getWorkSchedule}
                  onPatch={patchEmployee}
                  saveHrFields={saveHrFields}
                  notify={(title, message, type) => setNotification({ show: true, title, message, type })}
                  autoEdit={editFor === selectedEmp.id}
                  onAutoEditDone={() => setEditFor('')}
                    menu={!(selectedEmp.email === 'hr@maisarah.om' || selectedEmp.email === 'manager@maisarah.om') ? (
                      <>
                        <button type="button" aria-label={L('More actions', 'المزيد')} aria-expanded={menuId === selectedEmp.id} onClick={() => setMenuId(menuId === selectedEmp.id ? '' : selectedEmp.id)}
                          className="rounded-lg border border-gray-200 bg-white p-2 text-gray-600 hover:border-[#A11212] hover:text-[#A11212] cursor-pointer"><MoreHorizontal size={15} /></button>
                        {menuId === selectedEmp.id && (
                          <>
                            <button type="button" aria-label={L('Close menu', 'إغلاق')} className="fixed inset-0 z-10 cursor-default" onClick={() => setMenuId('')} />
                            <div className="absolute end-0 top-full z-20 mt-1 w-48 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
                              <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-start text-xs font-bold text-gray-700 hover:bg-gray-50 cursor-pointer"
                                onClick={() => { setMenuId(''); if (window.confirm(L("Revoke this person's system access?", 'إلغاء صلاحية دخول هذا الموظف للنظام؟'))) handleRevokeAccess(selectedEmp.id); }}>
                                <UserX size={13} />{L('Revoke access', 'إلغاء الصلاحية')}
                              </button>
                              <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-start text-xs font-bold text-red-700 hover:bg-red-50 cursor-pointer"
                                onClick={() => { setMenuId(''); handleDelete(selectedEmp.id); }}>
                                <Trash2 size={13} />{L('Delete file', 'حذف الملف')}
                              </button>
                            </div>
                          </>
                        )}
                      </>
                    ) : (
                      <span className="rounded-lg border border-amber-200/60 bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-700">{L('Protected account', 'حساب محمي')}</span>
                    )}
                />
              </>
            ) : (
              <div className="h-full flex items-center justify-center text-gray-400">
                Select an employee file to display the dossier.
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Table view */
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-start">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50 text-xs font-bold text-gray-500">
                  <th className="p-3 text-start">{L('Employee', 'الموظف')}</th>
                  <th className="p-3 text-start">{L('Department', 'القسم')}</th>
                  <th className="p-3 text-start">{L('Category', 'التصنيف')}</th>
                  <th className="p-3 text-start">{L('Phone', 'الهاتف')}</th>
                  <th className="p-3 text-start">{L('Joined', 'الانضمام')}</th>
                  <th className="p-3 text-start">{L('Status', 'الحالة')}</th>
                  <th className="p-3 text-end">{L('Actions', 'إجراءات')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredEmployees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-gray-50/50">
                    <td className="p-3">
                      <button type="button" className="text-start cursor-pointer" onClick={() => { setSelectedEmpId(emp.id); setViewMode('split'); }}>
                        <p className="text-xs font-bold text-gray-900 hover:text-[#A11212]">{emp.name}</p>
                        <p className="text-[11px] text-gray-500">{emp.role}</p>
                      </button>
                    </td>
                    <td className="p-3 text-xs text-gray-600">{emp.dept}</td>
                    <td className="p-3 text-xs text-gray-600">{emp.type === 'Experienced' ? L('Experienced', 'خبير') : emp.type === 'Trainee' ? L('Trainee', 'متدرب') : L('Worker', 'عامل')}</td>
                    <td className="p-3 text-xs text-gray-600" dir="ltr">{emp.phone || '—'}</td>
                    <td className="p-3 text-xs text-gray-500">{emp.joinedDate || '—'}</td>
                    <td className="p-3 text-xs">
                      {emp.status === 'pending_placement'
                        ? <span className="rounded-full bg-amber-50 px-2 py-0.5 font-bold text-amber-800">{L('Pending', 'قيد الاعتماد')}</span>
                        : <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-bold text-emerald-700">{L('Active', 'نشط')}</span>}
                      {missingOf(emp).length > 0 && <span className="ms-1.5 text-[11px] text-amber-700">{L('incomplete', 'ناقص')}</span>}
                    </td>
                    <td className="relative p-3 text-end">
                      <button type="button" aria-label={L('Actions', 'إجراءات')} aria-expanded={menuId === emp.id} onClick={() => setMenuId(menuId === emp.id ? '' : emp.id)}
                        className="rounded-lg border border-gray-200 bg-white p-1.5 text-gray-600 hover:border-[#A11212] hover:text-[#A11212] cursor-pointer"><MoreHorizontal size={14} /></button>
                      {menuId === emp.id && (
                        <>
                          <button type="button" aria-label={L('Close menu', 'إغلاق')} className="fixed inset-0 z-10 cursor-default" onClick={() => setMenuId('')} />
                          <div className="absolute end-3 top-full z-20 w-44 rounded-lg border border-gray-200 bg-white py-1 text-start shadow-lg">
                            <button type="button" className="block w-full px-3 py-2 text-start text-xs font-bold text-gray-700 hover:bg-gray-50 cursor-pointer" onClick={() => { setMenuId(''); setSelectedEmpId(emp.id); setViewMode('split'); }}>{L('View file', 'عرض الملف')}</button>
                            <button type="button" className="block w-full px-3 py-2 text-start text-xs font-bold text-gray-700 hover:bg-gray-50 cursor-pointer" onClick={() => { setMenuId(''); setSelectedEmpId(emp.id); setViewMode('split'); setEditFor(emp.id); }}>{L('Edit', 'تعديل')}</button>
                            <button type="button" className="block w-full px-3 py-2 text-start text-xs font-bold text-red-700 hover:bg-red-50 cursor-pointer" onClick={() => { setMenuId(''); handleDelete(emp.id); }}>{L('Delete file', 'حذف الملف')}</button>
                          </div>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredEmployees.length === 0 && (
                  <tr><td colSpan={7} className="p-8 text-center text-xs text-gray-400">{L('No employees match the filters.', 'لا يوجد موظفون مطابقون.')}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add/Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 backdrop-blur-xs p-4 overflow-y-auto">
          <form onSubmit={handleSubmit} className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden my-8 border border-gray-100 animate-scale-up">
            <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
              <h3 className="text-sm font-black text-gray-900 uppercase tracking-wider">
                {isEditMode ? (isAr ? 'تعديل ملف الموظف' : 'Edit Employee Dossier') : (isAr ? 'تسجيل موظف جديد' : 'Register New Employee')}
              </h3>
              <button type="button" onClick={() => setShowModal(false)} className="p-1.5 hover:bg-gray-100 rounded-lg cursor-pointer"><X size={18} className="text-gray-400" /></button>
            </div>

            {/* Inline Error Message */}
            {formError && (
              <div className="mx-6 mt-4 p-3.5 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-xl flex items-center gap-2 animate-shake">
                <AlertCircle size={18} className="shrink-0 text-[#A11212]" />
                <span>{formError}</span>
              </div>
            )}

            <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
              {/* All new hires always go to Manager for placement — no activation mode picker */}
              {!isEditMode && (
                <div className="flex items-center gap-3 bg-gradient-to-r from-red-50 to-orange-50 border border-red-100 rounded-2xl px-4 py-3 mb-1">
                  <div className="h-8 w-8 rounded-xl bg-[#A11212]/10 flex items-center justify-center shrink-0">
                    <span className="text-base">👤</span>
                  </div>
                  <div>
                    <p className="text-xs font-black text-gray-900">{isAr ? 'تسجيل موظف جديد' : 'New Employee Registration'}</p>
                    <p className="text-[9px] text-gray-500 font-bold leading-tight mt-0.5">
                      {isAr
                        ? 'سيتم إدراج الموظف في قائمة التعيينات الجديدة لدى المدير التنفيذي لاعتماد القسم والمسمى والراتب'
                        : 'Dossier will be automatically queued in Manager Placements for role & department setup.'}
                    </p>
                  </div>
                  <div className="ml-auto flex items-center gap-1.5 text-[#A11212] bg-white border border-red-100 rounded-lg px-2.5 py-1 shadow-sm">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#A11212] animate-pulse"></span>
                    <span className="text-[9px] font-black uppercase tracking-wide">{isAr ? 'نشط' : 'Active'}</span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'الاسم الكامل *' : 'Full Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Salim Al-Harthy"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">
                      {isAr ? 'البريد الشخصي (اختياري)' : 'Personal Email (Optional)'}
                    </label>
                    <span className="text-[9px] font-bold text-gray-400">
                      {isAr ? 'البريد المؤسسي يحدده المدير' : 'Corporate email set by Manager'}
                    </span>
                  </div>
                  <input
                    type="email"
                    placeholder="candidate@gmail.com"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                  />
                </div>
              </div>

              {/* Role/Dept/Category are assigned by Manager — HR does not set these */}

              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'الرقم المدني' : 'Civil ID Number'}
                  </label>
                  <input
                    type="text"
                    placeholder="109876543"
                    value={formData.civilId}
                    onChange={(e) => setFormData({ ...formData, civilId: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'رقم جواز السفر' : 'Passport Number'}
                  </label>
                  <input
                    type="text"
                    placeholder="OM123456"
                    value={formData.passportNo}
                    onChange={(e) => setFormData({ ...formData, passportNo: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'رقم الإقامة' : 'Residency Number'}
                  </label>
                  <input
                    type="text"
                    placeholder="PR987654"
                    value={formData.residencyNo}
                    onChange={(e) => setFormData({ ...formData, residencyNo: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'الهاتف الشخصي' : 'Personal Phone Number'}
                  </label>
                  <input
                    type="text"
                    placeholder="+968..."
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'هاتف العمل' : 'Company Phone Number'}
                  </label>
                  <input
                    type="text"
                    placeholder="+968 2456..."
                    value={formData.companyPhone}
                    onChange={(e) => setFormData({ ...formData, companyPhone: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'حالة السكن' : 'Accommodation Status'}
                  </label>
                  <select
                    value={formData.accommodationStatus}
                    onChange={(e) => setFormData({ ...formData, accommodationStatus: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212] cursor-pointer"
                  >
                    <option value="Lives with family">Lives with family</option>
                    <option value="Company Accommodation">Company Accommodation</option>
                  </select>
                  {formData.accommodationStatus === 'Company Accommodation' && (
                    <input
                      type="text"
                      placeholder="e.g. Building 12, Flat 3B, Muscat"
                      value={formData.accommodationDetails || ''}
                      onChange={(e) => setFormData({ ...formData, accommodationDetails: e.target.value })}
                      className="mt-2 w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212] animate-scale-up"
                    />
                  )}
                </div>
              </div>

              <div className="border-t border-gray-100 pt-4 space-y-3">
                <h4 className="text-[10px] font-black text-[#A11212] uppercase tracking-wider">
                  {isAr ? 'بيانات جهة الاتصال في حالات الطوارئ' : 'Emergency Contact (Parent/Family Info)'}
                </h4>
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                      {isAr ? 'اسم جهة الاتصال' : 'Contact Name'}
                    </label>
                    <input
                      type="text"
                      placeholder="Parent/Spouse Name"
                      value={formData.emergencyName}
                      onChange={(e) => setFormData({ ...formData, emergencyName: e.target.value })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                      {isAr ? 'صلة القرابة' : 'Relation'}
                    </label>
                    <select
                      value={formData.emergencyRelation}
                      onChange={(e) => setFormData({ ...formData, emergencyRelation: e.target.value })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212] cursor-pointer"
                    >
                      <option value="Parent">Parent</option>
                      <option value="Spouse">Spouse</option>
                      <option value="Sibling">Sibling</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                      {isAr ? 'هاتف الطوارئ' : 'Emergency Phone'}
                    </label>
                    <input
                      type="text"
                      placeholder="+968..."
                      value={formData.emergencyPhone}
                      onChange={(e) => setFormData({ ...formData, emergencyPhone: e.target.value })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-4 border-t border-gray-100 pt-4">
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'الجنسية' : 'Nationality'}
                  </label>
                  <input
                    type="text"
                    value={formData.nationality}
                    onChange={(e) => setFormData({ ...formData, nationality: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                  />
                  <div className="mt-1 flex flex-col text-[8px] text-gray-500 font-bold leading-normal">
                    <span>
                      {isAr ? 'نظام العمل: ' : 'Schedule: '}
                      <span className="text-[#A11212]">
                        {isAr
                          ? `${getWorkSchedule(formData.nationality).days} أيام (${getWorkSchedule(formData.nationality).scheduleAr})`
                          : `${getWorkSchedule(formData.nationality).days} Days (${getWorkSchedule(formData.nationality).schedule})`
                        }
                      </span>
                    </span>
                    <span>
                      {isAr ? 'الإجازة الأسبوعية: ' : 'Weekend: '}
                      <span className="text-gray-700">
                        {isAr ? getWorkSchedule(formData.nationality).weekendAr : getWorkSchedule(formData.nationality).weekend}
                      </span>
                    </span>
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'الجنس' : 'Gender'}
                  </label>
                  <select
                    value={formData.gender}
                    onChange={(e) => setFormData({ ...formData, gender: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212] cursor-pointer"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'الحالة الاجتماعية' : 'Marital Status'}
                  </label>
                  <select
                    value={formData.maritalStatus}
                    onChange={(e) => setFormData({ ...formData, maritalStatus: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212] cursor-pointer"
                  >
                    <option value="Single">Single</option>
                    <option value="Married">Married</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'تاريخ الميلاد' : 'DOB'}
                  </label>
                  <input
                    type="date"
                    value={formData.dob}
                    onChange={(e) => setFormData({ ...formData, dob: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                  />
                </div>
              </div>

              {/* Joined Date only — Supervisor & Salary assigned by Manager */}
              <div className="grid grid-cols-1 gap-4 border-t border-gray-100 pt-4">
                <div className="flex items-center gap-2 bg-amber-50 border border-amber-100 rounded-xl px-4 py-2.5">
                  <span className="text-xs">ℹ️</span>
                  <p className="text-[9px] font-bold text-amber-700">
                    {isAr
                      ? 'سيتم تعيين القسم والمسمى الوظيفي والمشرف والراتب من قِبل المدير التنفيذي عند مراجعة الملف'
                      : 'Department, role, supervisor & salary will be assigned by the Executive Manager upon review.'}
                  </p>
                </div>
              </div>

              {/* Academic Qualifications Section */}
              <div className="border-t border-gray-100 pt-4 space-y-3">
                <h4 className="text-[10px] font-black text-[#A11212] uppercase tracking-wider">
                  {isAr ? 'المؤهلات العلمية' : 'Academic Qualifications'}
                </h4>
                <div className="grid grid-cols-4 gap-4">
                  <div>
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">Degree</label>
                    <input
                      type="text"
                      placeholder="Bachelor, Master, etc."
                      value={formData.degree}
                      onChange={(e) => setFormData({ ...formData, degree: e.target.value })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">Field of Study</label>
                    <input
                      type="text"
                      placeholder="Accounting, Computer Sci, etc."
                      value={formData.field}
                      onChange={(e) => setFormData({ ...formData, field: e.target.value })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">Institution</label>
                    <input
                      type="text"
                      placeholder="Sultan Qaboos University"
                      value={formData.institution}
                      onChange={(e) => setFormData({ ...formData, institution: e.target.value })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">Graduation Year</label>
                    <input
                      type="text"
                      placeholder="2020"
                      value={formData.year}
                      onChange={(e) => setFormData({ ...formData, year: e.target.value })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                    />
                  </div>
                </div>
              </div>

              {/* Work Experience Section */}
              <div className="border-t border-gray-100 pt-4 space-y-3">
                <h4 className="text-[10px] font-black text-[#A11212] uppercase tracking-wider">
                  {isAr ? 'الخبرات العملية السابقة' : 'Previous Work Experience'}
                </h4>
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">Previous Job Title</label>
                    <input
                      type="text"
                      placeholder="Tax Auditor, Accountant, etc."
                      value={formData.prevRole}
                      onChange={(e) => setFormData({ ...formData, prevRole: e.target.value })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">Company Name</label>
                    <input
                      type="text"
                      placeholder="EY Oman, Deloitte, etc."
                      value={formData.prevCompany}
                      onChange={(e) => setFormData({ ...formData, prevCompany: e.target.value })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">Duration</label>
                    <input
                      type="text"
                      placeholder="3 Years, 6 Months, etc."
                      value={formData.prevDuration}
                      onChange={(e) => setFormData({ ...formData, prevDuration: e.target.value })}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-bold outline-none focus:border-[#A11212]"
                    />
                  </div>
                </div>
              </div>

              {/* Uploading Files Section */}
              <div className="border-t border-gray-100 pt-4 space-y-3">
                <h4 className="text-[10px] font-black text-[#A11212] uppercase tracking-wider">
                  {isAr ? 'إرفاق المستندات والشهادات' : 'Attach Scans & File Certificates'}
                </h4>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  <div className="bg-gray-50 p-4 rounded-xl border border-dashed border-gray-300 flex flex-col items-center justify-center text-center cursor-pointer relative hover:bg-gray-100 transition-colors">
                    <UploadCloud size={20} className="text-gray-400 mb-1" />
                    <span className="text-[9px] font-black text-gray-500 uppercase">Passport Copy Scan</span>
                    <input
                      type="file"
                      onChange={(e) => handleFileChange(e, 'Passport Copy')}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                    />
                  </div>

                  <div className="bg-gray-50 p-4 rounded-xl border border-dashed border-gray-300 flex flex-col items-center justify-center text-center cursor-pointer relative hover:bg-gray-100 transition-colors">
                    <UploadCloud size={20} className="text-gray-400 mb-1" />
                    <span className="text-[9px] font-black text-gray-500 uppercase">Civil ID Scan</span>
                    <input
                      type="file"
                      onChange={(e) => handleFileChange(e, 'Civil ID Card')}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                    />
                  </div>

                  <div className="bg-gray-50 p-4 rounded-xl border border-dashed border-gray-300 flex flex-col items-center justify-center text-center cursor-pointer relative hover:bg-gray-100 transition-colors">
                    <UploadCloud size={20} className="text-gray-400 mb-1" />
                    <span className="text-[9px] font-black text-gray-500 uppercase">Residency Permit Scan</span>
                    <input
                      type="file"
                      onChange={(e) => handleFileChange(e, 'Residency Permit')}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                    />
                  </div>

                  <div className="bg-gray-50 p-4 rounded-xl border border-dashed border-gray-300 flex flex-col items-center justify-center text-center cursor-pointer relative hover:bg-gray-100 transition-colors">
                    <UploadCloud size={20} className="text-gray-400 mb-1" />
                    <span className="text-[9px] font-black text-gray-500 uppercase">Employment Contract</span>
                    <input
                      type="file"
                      onChange={(e) => handleFileChange(e, 'Employment Contract')}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                    />
                  </div>

                  <div className="bg-gray-50 p-4 rounded-xl border border-dashed border-gray-300 flex flex-col items-center justify-center text-center cursor-pointer relative hover:bg-gray-100 transition-colors">
                    <UploadCloud size={20} className="text-gray-400 mb-1" />
                    <span className="text-[9px] font-black text-gray-500 uppercase">Academic Certificate</span>
                    <input
                      type="file"
                      onChange={(e) => handleFileChange(e, 'Academic Certificate')}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                    />
                  </div>

                  <div className="bg-gray-50 p-4 rounded-xl border border-dashed border-gray-300 flex flex-col items-center justify-center text-center cursor-pointer relative hover:bg-gray-100 transition-colors">
                    <UploadCloud size={20} className="text-gray-400 mb-1" />
                    <span className="text-[9px] font-black text-gray-500 uppercase">Experience Certificate</span>
                    <input
                      type="file"
                      onChange={(e) => handleFileChange(e, 'Experience Certificate')}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                    />
                  </div>
                </div>

                {formData.uploadedFiles.length > 0 && (
                  <div className="space-y-1.5 pt-2">
                    <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest">Selected Attachments</p>
                    {formData.uploadedFiles.map((file, idx) => (
                      <div key={idx} className="flex justify-between items-center bg-gray-50 px-3 py-2 rounded-lg border border-gray-150">
                        <div className="flex flex-col">
                          <span className="text-[10px] font-bold text-gray-700">{file.name}</span>
                          <span className="text-[8px] text-gray-400 font-bold uppercase">{file.type}</span>
                        </div>
                        <div className="flex gap-2">
                          {file.file && (
                            <button
                              type="button"
                              onClick={() => {
                                const url = URL.createObjectURL(file.file!);
                                window.open(url, '_blank');
                              }}
                              className="text-[9px] bg-blue-50 text-blue-700 font-black uppercase px-2.5 py-1 rounded border border-blue-100 hover:bg-blue-100 transition-colors cursor-pointer"
                            >
                              View
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setFormData(prev => ({
                                ...prev,
                                uploadedFiles: prev.uploadedFiles.filter((_, i) => i !== idx)
                              }));
                            }}
                            className="text-[9px] bg-red-50 text-red-700 font-black uppercase px-2.5 py-1 rounded border border-red-100 hover:bg-red-100 transition-colors cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="p-6 border-t border-gray-100 flex gap-3 bg-gray-50/50">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                disabled={isSubmitting}
                className="flex-1 bg-white border border-gray-200 text-gray-700 py-3 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-gray-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex-1 bg-[#A11212] text-white py-3 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-[#800e0e] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-md hover:shadow-lg"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>{isAr ? 'جاري تسجيل الموظف...' : 'Registering Employee...'}</span>
                  </>
                ) : (
                  <span className="flex items-center gap-2">
                    <Plus size={15} />
                    {isEditMode
                      ? (isAr ? 'حفظ التعديلات' : 'Save Changes')
                      : (isAr ? 'تسجيل الموظف' : 'Register Employee')}
                  </span>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── Employee Credentials & Registration Success Modal ── */}
      {showCredentialsModal && createdCredentials && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-gray-900/60 backdrop-blur-xs p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden border border-gray-100 animate-scale-up">
            {/* Header */}
            <div className="p-6 text-center border-b border-gray-100 bg-gradient-to-b from-green-50/50 to-white relative">
              <div className="mx-auto w-14 h-14 bg-green-100/80 rounded-2xl flex items-center justify-center text-green-700 mb-3 shadow-xs">
                <CheckCircle2 size={30} className="text-green-600" />
              </div>
              <h3 className="text-base font-black text-gray-900 uppercase tracking-wider">
                {isAr ? 'تم تسجيل الموظف وتفعيل الحساب بنجاح' : 'EMPLOYEE REGISTERED SUCCESSFULLY'}
              </h3>
              <p className="text-xs text-gray-500 font-bold mt-1">
                {isAr
                  ? 'تم إنشاء الملف الوظيفي وبيانات تسجيل الدخول إلى منصة ميسرة.'
                  : 'Employee profile dossier and authentication access credentials have been initialized.'
                }
              </p>
            </div>

            {/* Credentials Card */}
            <div className="p-6 space-y-4">
              {/* Employee Summary Card */}
              <div className="bg-gray-50 border border-gray-200/80 rounded-2xl p-4 space-y-3">
                <div className="flex justify-between items-center pb-2 border-b border-gray-200">
                  <span className="text-[10px] font-black text-gray-400 uppercase tracking-wider">{isAr ? 'اسم الموظف' : 'Full Name'}</span>
                  <span className="text-xs font-black text-gray-900">{createdCredentials.name}</span>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-gray-200">
                  <span className="text-[10px] font-black text-gray-400 uppercase tracking-wider">{isAr ? 'المسمى والفرع' : 'Role & Department'}</span>
                  <span className="text-xs font-black text-[#A11212]">{createdCredentials.role} • {createdCredentials.dept}</span>
                </div>

                {/* Email address with copy */}
                <div className="flex justify-between items-center pt-1">
                  <div>
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-wider">{isAr ? 'البريد المؤسسي' : 'Corporate Email'}</p>
                    <p className="text-xs font-mono font-bold text-gray-800 mt-0.5">{createdCredentials.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyText(createdCredentials.email, 'email')}
                    className="p-2 bg-white hover:bg-gray-100 text-gray-600 rounded-xl border border-gray-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {copiedField === 'email' ? <Check size={14} className="text-green-600" /> : <Copy size={14} />}
                    <span className="text-[10px]">{copiedField === 'email' ? (isAr ? 'تم النسخ' : 'Copied') : (isAr ? 'نسخ' : 'Copy')}</span>
                  </button>
                </div>

                {/* Password with copy */}
                <div className="flex justify-between items-center pt-2 border-t border-gray-200">
                  <div>
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-wider">{isAr ? 'كلمة المرور المؤقتة' : 'Temporary Password'}</p>
                    <p className="text-xs font-mono font-black text-[#A11212] mt-0.5 tracking-wider bg-red-50 px-2 py-0.5 rounded border border-red-100 inline-block">
                      {createdCredentials.password}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyText(createdCredentials.password, 'password')}
                    className="p-2 bg-white hover:bg-gray-100 text-gray-600 rounded-xl border border-gray-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {copiedField === 'password' ? <Check size={14} className="text-green-600" /> : <Copy size={14} />}
                    <span className="text-[10px]">{copiedField === 'password' ? (isAr ? 'تم النسخ' : 'Copied') : (isAr ? 'نسخ' : 'Copy')}</span>
                  </button>
                </div>
              </div>

              {/* Email dispatch badge */}
              <div className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2.5 ${createdCredentials.emailDispatched
                  ? 'bg-green-50 border-green-200 text-green-800'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}>
                <Mail size={16} className={createdCredentials.emailDispatched ? 'text-green-600' : 'text-amber-600'} />
                <span>
                  {createdCredentials.emailDispatched
                    ? (isAr ? `تم إرسال بريد ترحيبي مع بيانات الدخول إلى ${createdCredentials.email}` : `Welcome login email dispatched to ${createdCredentials.email}`)
                    : (isAr ? 'يرجى مشاركة بيانات الدخول المؤقتة مع الموظف مباشرة.' : 'Please share these temporary credentials directly with the employee.')
                  }
                </span>
              </div>
            </div>

            {/* Actions */}
            <div className="p-6 border-t border-gray-100 bg-gray-50/50 flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const allText = `Maisarah Employee Account:\nName: ${createdCredentials.name}\nEmail: ${createdCredentials.email}\nTemporary Password: ${createdCredentials.password}\nPortal URL: ${window.location.origin}/login`;
                  handleCopyText(allText, 'all');
                }}
                className="flex-1 py-3 px-4 bg-white border border-gray-200 text-gray-700 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-gray-100 transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                {copiedField === 'all' ? <Check size={14} className="text-green-600" /> : <Copy size={14} />}
                <span>{copiedField === 'all' ? (isAr ? 'تم نسخ كافة البيانات' : 'Copied All') : (isAr ? 'نسخ كافة البيانات' : 'Copy All')}</span>
              </button>

              <button
                type="button"
                onClick={handleShareWhatsApp}
                className="flex-1 py-3 px-4 bg-green-600 hover:bg-green-700 text-white rounded-xl font-black text-xs uppercase tracking-wider transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-xs"
              >
                <Share2 size={14} />
                <span>{isAr ? 'مشاركة عبر واتساب' : 'WhatsApp'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowCredentialsModal(false);
                  setCreatedCredentials(null);
                }}
                className="flex-1 py-3 px-4 bg-[#A11212] hover:bg-[#800e0e] text-white rounded-xl font-black text-xs uppercase tracking-wider transition-colors cursor-pointer shadow-xs text-center"
              >
                {isAr ? 'حسناً' : 'OK'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Premium Custom Delete Confirmation Modal */}
      {showDeleteConfirm && pendingDeleteId && (
        <div className="fixed inset-0 z-55 flex items-center justify-center bg-gray-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden p-6 text-center space-y-4 animate-scale-up border border-gray-100">
            <div className="mx-auto w-12 h-12 bg-red-50 rounded-2xl flex items-center justify-center text-[#A11212] animate-pulse">
              <AlertCircle size={24} />
            </div>
            <div>
              <h3 className="text-sm font-black text-gray-900 uppercase tracking-wider">
                {isAr ? 'تأكيد حذف الملف' : 'Confirm Dossier Deletion'}
              </h3>
              <p className="text-xs text-gray-505 mt-2 leading-relaxed font-bold">
                {isAr
                  ? `هل أنت متأكد من حذف ملف الموظف "${employees.find(e => e.id === pendingDeleteId)?.name}" نهائياً؟ لا يمكن التراجع عن هذا الإجراء وسيتم حذفه من قاعدة البيانات.`
                  : `Are you sure you want to permanently delete the employee dossier for "${employees.find(e => e.id === pendingDeleteId)?.name}"? This action is irreversible and will remove all database records.`
                }
              </p>
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setPendingDeleteId(null);
                }}
                className="flex-1 bg-gray-100 text-gray-700 py-3 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-gray-200 transition-all cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={executeDelete}
                className="flex-1 bg-[#A11212] text-white py-3 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-[#800e0e] hover:shadow-lg transition-all cursor-pointer"
              >
                {isAr ? 'تأكيد الحذف' : 'Confirm & Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Premium Custom Revoke Access Confirmation Modal */}
      {showRevokeConfirm && pendingRevokeId && (
        <div className="fixed inset-0 z-55 flex items-center justify-center bg-gray-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden p-6 text-center space-y-4 animate-scale-up border border-gray-100">
            <div className="mx-auto w-12 h-12 bg-red-50 rounded-2xl flex items-center justify-center text-[#A11212] animate-pulse">
              <ShieldAlert size={24} />
            </div>
            <div>
              <h3 className="text-sm font-black text-gray-900 uppercase tracking-wider">
                {isAr ? 'تأكيد إلغاء صلاحية الوصول' : 'Suspend Portal Access'}
              </h3>
              <p className="text-xs text-gray-505 mt-2 leading-relaxed font-bold">
                {isAr
                  ? `هل أنت متأكد من إلغاء صلاحيات وصول الموظف "${employees.find(e => e.id === pendingRevokeId)?.name}" للنظام فوراً؟ سيتم تعليق حسابه ومنعه من تسجيل الدخول.`
                  : `Are you sure you want to suspend portal login access for "${employees.find(e => e.id === pendingRevokeId)?.name}"? Their account access will be frozen immediately.`
                }
              </p>
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowRevokeConfirm(false);
                  setPendingRevokeId(null);
                }}
                className="flex-1 bg-gray-100 text-gray-700 py-3 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-gray-200 transition-all cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={executeRevoke}
                className="flex-1 bg-[#A11212] text-white py-3 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-[#800e0e] hover:shadow-lg transition-all cursor-pointer"
              >
                {isAr ? 'إلغاء الصلاحيات' : 'Confirm & Suspend'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Sleek Floating Toast Notification ─────────────────────────── */}
      {notification.show && (
        <div className="fixed top-20 end-6 z-[9999] max-w-md w-full animate-slide-down pointer-events-auto" dir={isAr ? 'rtl' : 'ltr'}>
          <div className="bg-white/95 backdrop-blur-md rounded-2xl p-4 shadow-2xl border border-gray-100/80 flex items-start gap-3.5 ring-1 ring-black/5">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${notification.type === 'success' ? 'bg-emerald-50 text-emerald-600' : 'bg-red-50 text-[#A11212]'
              }`}>
              {notification.type === 'success' ? <CheckCircle2 size={20} /> : <AlertCircle size={20} />}
            </div>
            <div className="flex-1 min-w-0 pt-0.5">
              <h4 className="text-xs font-black text-gray-900 tracking-tight">
                {notification.title}
              </h4>
              <p className="text-[11px] text-gray-600 mt-0.5 leading-relaxed font-medium">
                {notification.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setNotification(prev => ({ ...prev, show: false }))}
              className="p-1 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100 transition-colors cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
