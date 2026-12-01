import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../../lib/supabaseClient';
import { useAuth } from '../../../hooks/useAuth';
import { normalizeDepartmentId, isServiceMatchingDepartment } from '../../../utils/departmentScoping';
import { logActivity } from '../../../lib/activityLogger';
import {
  FileCheck,
  Shield,
  CheckCircle2,
  ChevronRight,
  ChevronLeft,
  Search,
  Share2,
  FileText,
  RefreshCw,
  Loader2,
  AlertTriangle,
  Inbox,
  UserCheck,
} from 'lucide-react';
import HandoffModal from '../HandoffModal';

interface AuditEngagement {
  id: string;
  client_id: string | null;
  client_name: string;
  cr_number?: string | null;
  audit_type: string;
  fy_period: string;
  current_stage: number; // 1 to 6
  lead_auditor: string;
  employee_id: string | null;
  docs_collected: number;
  docs_total: number;
  manager_signoff: boolean;
  status: 'on_track' | 'review' | 'delayed' | 'completed';
  raw_status: string;
  quarterly_status?: Record<string, any> | null;
}

const AUDIT_STAGES = [
  { step: 1, name_en: 'Engagement Letter', name_ar: 'توقيع خطاب الارتباط', tag: 'Start' },
  { step: 2, name_en: 'Doc Collection', name_ar: 'تجميع الوثائق', tag: 'Ongoing' },
  { step: 3, name_en: 'Fieldwork', name_ar: 'التدقيق الميداني', tag: '2-4 wks' },
  { step: 4, name_en: 'Draft Report', name_ar: 'مسودة التقرير', tag: 'Review' },
  { step: 5, name_en: 'Manager Approval', name_ar: 'اعتماد مدير التدقيق', tag: 'Sign-off' },
  { step: 6, name_en: 'Client Delivery', name_ar: 'التسليم للعميل', tag: 'Done' },
];

function deriveStageFromService(
  row: any,
  docsCollected: number
): { stage: number; managerSignoff: boolean } {
  const qs = row.quarterly_status && typeof row.quarterly_status === 'object' ? row.quarterly_status : null;
  const savedStage = Number(qs?.audit_stage);
  const managerSignoff = Boolean(qs?.manager_signoff) || row.status === 'completed';

  if (row.status === 'completed') {
    return { stage: 6, managerSignoff: true };
  }
  if (!Number.isNaN(savedStage) && savedStage >= 1 && savedStage <= 6) {
    return { stage: savedStage, managerSignoff };
  }
  if (row.status === 'under_review') {
    return { stage: managerSignoff ? 5 : 4, managerSignoff };
  }
  if (row.status === 'ongoing' || row.status === 'started') {
    return { stage: docsCollected > 0 ? 3 : 2, managerSignoff };
  }
  return { stage: 1, managerSignoff };
}

function mapStageToServiceStatus(stage: number): 'pending' | 'ongoing' | 'under_review' | 'completed' {
  if (stage >= 6) return 'completed';
  if (stage >= 4) return 'under_review';
  if (stage >= 2) return 'ongoing';
  return 'pending';
}

export const AuditCockpit: React.FC = () => {
  const { i18n } = useTranslation();
  const { user } = useAuth();
  const isAr = i18n.language === 'ar';

  const [audits, setAudits] = useState<AuditEngagement[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [viewFilter, setViewFilter] = useState<'all' | 'mine' | 'delayed' | 'completed'>('all');

  // Handoff state
  const [handoffModalOpen, setHandoffModalOpen] = useState(false);
  const [selectedAuditForHandoff, setSelectedAuditForHandoff] = useState<AuditEngagement | null>(null);

  const fetchAudits = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);

    try {
      const [servicesRes, profilesRes, checklistsRes] = await Promise.all([
        supabase
          .from('services')
          .select('*, clients(id, company_name, cr_number, contact_person)')
          .order('created_at', { ascending: false }),
        supabase
          .from('profiles')
          .select('id, full_name, role, department_id'),
        supabase
          .from('client_checklists')
          .select('client_id, department_id, is_completed')
          .eq('department_id', 'audit'),
      ]);

      if (servicesRes.error) {
        console.warn('Error fetching audit services:', servicesRes.error.message);
      }

      const profilesMap = new Map<string, { id: string; full_name: string; role?: string }>();
      for (const p of (profilesRes.data as any[]) || []) {
        profilesMap.set(p.id, p);
      }

      const checklistStatsMap = new Map<string, { collected: number; total: number }>();
      if (!checklistsRes.error && Array.isArray(checklistsRes.data)) {
        for (const item of checklistsRes.data as any[]) {
          if (!item.client_id) continue;
          const prev = checklistStatsMap.get(item.client_id) || { collected: 0, total: 0 };
          prev.total += 1;
          if (item.is_completed) prev.collected += 1;
          checklistStatsMap.set(item.client_id, prev);
        }
      }

      const rawServices = (servicesRes.data as any[]) || [];
      const todayIso = new Date().toISOString().split('T')[0];

      const auditServices: AuditEngagement[] = rawServices
        .filter((s) => {
          const deptMatch = s.department_id && normalizeDepartmentId(s.department_id) === 'audit';
          const titleMatch = isServiceMatchingDepartment(s.title || '', 'audit');
          return deptMatch || titleMatch;
        })
        .map((s) => {
          const clientObj = Array.isArray(s.clients) ? s.clients[0] : s.clients;
          const clientId: string | null = s.client_id || clientObj?.id || null;
          const clientName =
            clientObj?.company_name ||
            clientObj?.contact_person ||
            (isAr ? 'ارتباط تدقيق عام' : 'General Audit Engagement');

          // Evidence collected: 1) client_checklists, 2) service.activities, 3) service.job_documents
          let docsCollected = 0;
          let docsTotal = 0;
          if (clientId && checklistStatsMap.has(clientId)) {
            const st = checklistStatsMap.get(clientId)!;
            docsCollected = st.collected;
            docsTotal = st.total;
          } else if (Array.isArray(s.activities) && s.activities.length > 0) {
            docsTotal = s.activities.length;
            docsCollected = s.activities.filter((a: any) => Boolean(a?.completed)).length;
          } else if (Array.isArray(s.job_documents) && s.job_documents.length > 0) {
            docsTotal = s.job_documents.length;
            docsCollected = s.job_documents.length;
          }

          const { stage, managerSignoff } = deriveStageFromService(s, docsCollected);
          const assignee = s.employee_id ? profilesMap.get(s.employee_id) : undefined;
          const leadAuditor = assignee?.full_name || (isAr ? 'غير معيّن' : 'Unassigned');

          const isOverdue = Boolean(s.due_date && s.due_date < todayIso && s.status !== 'completed');
          let uiStatus: AuditEngagement['status'] = 'on_track';
          if (s.status === 'completed' || stage === 6) uiStatus = 'completed';
          else if (s.status === 'delayed' || isOverdue) uiStatus = 'delayed';
          else if (s.status === 'under_review' || stage >= 4) uiStatus = 'review';

          const fyPeriod = s.due_date
            ? `${isAr ? 'الاستحقاق:' : 'Due:'} ${s.due_date}`
            : `FY ${new Date(s.created_at || Date.now()).getFullYear()}`;

          return {
            id: s.id,
            client_id: clientId,
            client_name: clientName,
            cr_number: clientObj?.cr_number || null,
            audit_type: s.title || (isAr ? 'تدقيق' : 'Audit Engagement'),
            fy_period: fyPeriod,
            current_stage: stage,
            lead_auditor: leadAuditor,
            employee_id: s.employee_id || null,
            docs_collected: docsCollected,
            docs_total: docsTotal,
            manager_signoff: managerSignoff,
            status: uiStatus,
            raw_status: s.status || 'ongoing',
            quarterly_status: s.quarterly_status && typeof s.quarterly_status === 'object' ? s.quarterly_status : null,
          };
        });

      setAudits(auditServices);
    } catch (err) {
      console.error('Failed to load real-time audit engagements:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isAr]);

  useEffect(() => {
    fetchAudits(false);

    const channel = supabase
      .channel(`audit-cockpit-realtime-${user?.id || 'global'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, () => fetchAudits(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'clients' }, () => fetchAudits(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'client_checklists' }, () => fetchAudits(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'department_handoffs' }, () => fetchAudits(true))
      .subscribe();

    const handleChecklistEvent = () => fetchAudits(true);
    window.addEventListener('maisarah_checklist_updated', handleChecklistEvent);

    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener('maisarah_checklist_updated', handleChecklistEvent);
    };
  }, [fetchAudits, user?.id]);

  const updateStage = async (audit: AuditEngagement, targetStage: number) => {
    const clampedStage = Math.max(1, Math.min(6, targetStage));
    if (clampedStage === audit.current_stage || updatingId === audit.id) return;

    setUpdatingId(audit.id);
    const nextDbStatus = mapStageToServiceStatus(clampedStage);
    const nextSignoff = clampedStage === 6 ? true : clampedStage < 5 ? false : audit.manager_signoff;
    const nextQuarterlyStatus = {
      ...(audit.quarterly_status || {}),
      audit_stage: clampedStage,
      manager_signoff: nextSignoff,
    };

    const nextUiStatus: AuditEngagement['status'] =
      clampedStage === 6 ? 'completed' : clampedStage >= 4 ? 'review' : 'on_track';

    // Optimistic update
    setAudits((prev) =>
      prev.map((a) =>
        a.id === audit.id
          ? {
              ...a,
              current_stage: clampedStage,
              manager_signoff: nextSignoff,
              status: nextUiStatus,
              raw_status: nextDbStatus,
              quarterly_status: nextQuarterlyStatus,
            }
          : a
      )
    );

    try {
      const payload: Record<string, any> = {
        status: nextDbStatus,
        quarterly_status: nextQuarterlyStatus,
        completed_at: clampedStage === 6 ? new Date().toISOString() : null,
      };

      let { error } = await supabase.from('services').update(payload).eq('id', audit.id);

      // Safe fallback if quarterly_status or completed_at column is missing in an older schema
      if (error && (error.message?.includes('quarterly_status') || error.message?.includes('completed_at'))) {
        const fallbackPayload = { status: nextDbStatus };
        const retry = await supabase.from('services').update(fallbackPayload).eq('id', audit.id);
        error = retry.error;
      }

      if (error) throw error;

      // Sync client_jobs if engagement reaches Stage 6
      if (clampedStage === 6 && audit.client_id) {
        await supabase
          .from('client_jobs')
          .update({ status: 'completed', completed_at: new Date().toISOString() })
          .eq('client_id', audit.client_id);
      }

      const stageMeta = AUDIT_STAGES[clampedStage - 1];
      await logActivity(
        user?.id || '',
        user?.user_metadata?.full_name || user?.email || 'Auditor',
        clampedStage === 6 ? 'service_approved' : 'service_updated',
        `Updated "${audit.audit_type}" (${audit.client_name}) to Stage ${clampedStage}/6: ${stageMeta.name_en}`,
        `تم تحديث "${audit.audit_type}" (${audit.client_name}) إلى المرحلة ${clampedStage}/6: ${stageMeta.name_ar}`
      );
    } catch (err) {
      console.error('Failed to persist audit stage update:', err);
      fetchAudits(true);
    } finally {
      setUpdatingId(null);
    }
  };

  const filteredAudits = useMemo(() => {
    return audits.filter((a) => {
      if (viewFilter === 'mine' && user?.id && a.employee_id !== user.id) return false;
      if (viewFilter === 'delayed' && a.status !== 'delayed') return false;
      if (viewFilter === 'completed' && a.status !== 'completed') return false;

      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchClient = a.client_name.toLowerCase().includes(q);
        const matchType = a.audit_type.toLowerCase().includes(q);
        const matchAuditor = a.lead_auditor.toLowerCase().includes(q);
        const matchCr = (a.cr_number || '').toLowerCase().includes(q);
        if (!matchClient && !matchType && !matchAuditor && !matchCr) return false;
      }
      return true;
    });
  }, [audits, viewFilter, searchTerm, user?.id]);

  const myCount = useMemo(() => audits.filter((a) => user?.id && a.employee_id === user.id).length, [audits, user?.id]);
  const delayedCount = useMemo(() => audits.filter((a) => a.status === 'delayed').length, [audits]);
  const completedCount = useMemo(() => audits.filter((a) => a.status === 'completed').length, [audits]);

  return (
    <div className="space-y-6 animate-fade-in" dir={isAr ? 'rtl' : 'ltr'}>
      {/* 6-Stage Overview Pipeline Header */}
      <div className="bg-gradient-to-r from-orange-500 to-amber-600 text-white rounded-3xl p-5 shadow-lg shadow-orange-500/20">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center font-bold">
              <FileCheck size={20} className="text-white" />
            </div>
            <div>
              <h3 className="font-black text-sm">
                {isAr ? 'مسار مراحل عمليات التدقيق (Audit 6-Stage Pipeline)' : 'Audit Engagement 6-Stage Pipeline'}
              </h3>
              <p className="text-xs text-orange-100 font-medium">
                {isAr ? 'تتبع مباشر لمراحل التعاقد وفحص المستندات والاعتماد النهائي للتقارير' : 'Live delivery pipeline synced in real time from Supabase'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => fetchAudits(true)}
            disabled={refreshing}
            className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
            <span>{isAr ? 'تحديث مباشر' : 'Live Sync'}</span>
          </button>
        </div>

        {/* 6 Stages Stepper */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-2 border-t border-white/20">
          {AUDIT_STAGES.map((s) => (
            <div key={s.step} className="p-2.5 rounded-xl bg-white/10 backdrop-blur-xs text-center">
              <span className="text-[10px] font-black uppercase text-orange-200 block">
                Stage {s.step} • {s.tag}
              </span>
              <span className="font-bold text-white text-[11px] block mt-0.5">
                {isAr ? s.name_ar : s.name_en}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Audit Engagements Cards / Pipeline */}
      <div className="space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h4 className="font-black text-sm text-gray-900">
              {isAr ? 'الارتباطات وعمليات التدقيق الجارية' : 'Active Audit Engagements'}
              <span className="ms-2 text-[11px] font-mono px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200">
                {filteredAudits.length}
              </span>
            </h4>
            <p className="text-[11px] text-gray-500">
              {isAr ? 'انقر على "المرحلة التالية" لحفظ تقدم العميل مباشرة في قاعدة البيانات' : 'Click "Next Stage" to persist engagement progress in real time'}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Filter Pills */}
            <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl text-[11px] font-bold">
              {[
                { key: 'all', label: isAr ? `الكل (${audits.length})` : `All (${audits.length})` },
                { key: 'mine', label: isAr ? `مهامي (${myCount})` : `Mine (${myCount})` },
                { key: 'delayed', label: isAr ? `متأخرة (${delayedCount})` : `Delayed (${delayedCount})` },
                { key: 'completed', label: isAr ? `مكتملة (${completedCount})` : `Completed (${completedCount})` },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setViewFilter(tab.key as any)}
                  className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                    viewFilter === tab.key
                      ? 'bg-white text-orange-700 shadow-xs'
                      : 'text-gray-500 hover:text-gray-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className={`absolute ${isAr ? 'right-3' : 'left-3'} top-1/2 -translate-y-1/2 text-gray-400`} size={14} />
              <input
                type="text"
                placeholder={isAr ? 'بحث بالعميل أو نوع التدقيق...' : 'Search client, auditor, or audit type...'}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className={`py-2 ${isAr ? 'pr-9 pl-3' : 'pl-9 pr-3'} bg-white border border-gray-200 rounded-xl text-xs outline-none focus:border-orange-500`}
              />
            </div>
          </div>
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center py-14 bg-white rounded-3xl border border-gray-200">
            <Loader2 size={28} className="animate-spin text-orange-600 mb-2" />
            <p className="text-xs font-bold text-gray-500">
              {isAr ? 'جاري تحميل ارتباطات التدقيق المباشرة...' : 'Loading live audit engagements...'}
            </p>
          </div>
        ) : filteredAudits.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-14 px-6 text-center bg-white rounded-3xl border border-dashed border-gray-200">
            <Inbox size={32} className="text-gray-300 mb-2" />
            <p className="text-sm font-black text-gray-700">
              {isAr ? 'لا توجد ارتباطات تدقيق مطابقة حالياً' : 'No audit engagements found'}
            </p>
            <p className="text-xs text-gray-400 mt-1 max-w-md">
              {isAr
                ? 'تظهر هنا تلقائياً جميع مهام وخدمات التدقيق المسجلة من بوابة المبيعات أو رئيس القسم أو إدارة الخدمات.'
                : 'Audit tasks assigned or created in CRM, HOD Workspace, or Services Manager will appear here in real time.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredAudits.map((audit) => {
              const isMine = Boolean(user?.id && audit.employee_id === user.id);
              const isUpdating = updatingId === audit.id;
              const stageInfo = AUDIT_STAGES[audit.current_stage - 1] || AUDIT_STAGES[0];

              return (
                <div
                  key={audit.id}
                  className="p-5 bg-white rounded-3xl border border-gray-200 shadow-sm hover:border-orange-300 transition-all space-y-4"
                >
                  {/* Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h5 className="font-black text-sm text-gray-900 truncate">{audit.client_name}</h5>
                        {isMine && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-50 text-amber-700 border border-amber-200">
                            <UserCheck size={10} />
                            <span>{isAr ? 'مُعيّن لي' : 'Assigned to Me'}</span>
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-orange-600 font-bold truncate">{audit.audit_type}</p>
                      <span className="text-[10px] font-mono text-gray-400">
                        {audit.fy_period} • {audit.lead_auditor}
                        {audit.cr_number ? ` • CR ${audit.cr_number}` : ''}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {audit.status === 'delayed' && (
                        <span className="px-2 py-1 rounded-full text-[10px] font-black bg-rose-50 text-rose-700 border border-rose-200 flex items-center gap-1">
                          <AlertTriangle size={10} />
                          <span>{isAr ? 'متأخر' : 'Delayed'}</span>
                        </span>
                      )}
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                          audit.status === 'completed'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : audit.status === 'delayed'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-orange-50 text-orange-700 border border-orange-200'
                        }`}
                      >
                        Stage {audit.current_stage}/6
                      </span>
                    </div>
                  </div>

                  {/* Visual Pipeline Progress */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[11px] font-bold text-gray-600">
                      <span>
                        {isAr ? 'المرحلة الحالية:' : 'Current Stage:'}{' '}
                        {isAr ? stageInfo.name_ar : stageInfo.name_en}
                      </span>
                      <span className="text-orange-600 font-mono">
                        {Math.round((audit.current_stage / 6) * 100)}%
                      </span>
                    </div>
                    <div className="w-full bg-gray-100 h-2.5 rounded-full overflow-hidden flex">
                      {[1, 2, 3, 4, 5, 6].map((st) => (
                        <div
                          key={st}
                          className={`h-full border-r border-white flex-1 transition-all ${
                            st <= audit.current_stage ? 'bg-orange-500' : 'bg-gray-200'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Document Collection & Approval Status */}
                  <div className="p-3 bg-gray-50 rounded-2xl flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <FileText size={14} className="text-gray-500" />
                      <span className="text-gray-600">
                        {isAr ? 'الوثائق المستلمة:' : 'Evidence Collected:'}
                      </span>
                      <span className="font-bold text-gray-900">
                        {audit.docs_total > 0
                          ? `${audit.docs_collected}/${audit.docs_total}`
                          : isAr
                          ? 'لم تُنشأ قائمة الفحص بعد'
                          : 'No checklist items yet'}
                      </span>
                    </div>

                    {audit.current_stage >= 5 && (
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-black flex items-center gap-1 ${
                          audit.manager_signoff
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        <Shield size={11} />
                        <span>
                          {audit.manager_signoff
                            ? isAr
                              ? 'معتمد من المدير'
                              : 'Approved'
                            : isAr
                            ? 'بانتظار الاعتماد'
                            : 'Pending Sign-off'}
                        </span>
                      </span>
                    )}
                  </div>

                  {/* Actions Strip */}
                  <div className="flex items-center justify-between pt-2 border-t border-gray-100 gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAuditForHandoff(audit);
                        setHandoffModalOpen(true);
                      }}
                      className="px-3 py-1.5 bg-gray-100 hover:bg-orange-50 hover:text-orange-700 text-gray-700 rounded-xl text-xs font-bold flex items-center gap-1 transition-all cursor-pointer border border-gray-200"
                    >
                      <Share2 size={12} />
                      <span>{isAr ? 'تحويل المعاملة' : 'Handoff'}</span>
                    </button>

                    <div className="flex items-center gap-2">
                      {audit.current_stage > 1 && audit.current_stage < 6 && (
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => updateStage(audit, audit.current_stage - 1)}
                          className="px-2.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold flex items-center gap-1 transition-all cursor-pointer disabled:opacity-50"
                          title={isAr ? 'الرجوع للمرحلة السابقة' : 'Back to previous stage'}
                        >
                          <ChevronLeft size={14} className={isAr ? 'rotate-180' : ''} />
                        </button>
                      )}

                      {audit.current_stage < 6 ? (
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => updateStage(audit, audit.current_stage + 1)}
                          className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm cursor-pointer disabled:opacity-50"
                        >
                          {isUpdating ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <>
                              <span>{isAr ? 'الانتقال للمرحلة التالية' : 'Next Stage'}</span>
                              <ChevronRight size={14} className={isAr ? 'rotate-180' : ''} />
                            </>
                          )}
                        </button>
                      ) : (
                        <span className="px-3 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-black flex items-center gap-1">
                          <CheckCircle2 size={14} />
                          <span>{isAr ? 'تم التسليم والاعتماد' : 'Delivered & Done'}</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Handoff Modal */}
      {selectedAuditForHandoff && (
        <HandoffModal
          isOpen={handoffModalOpen}
          onClose={() => setHandoffModalOpen(false)}
          sourceDeptId="audit"
          clientName={selectedAuditForHandoff.client_name}
          clientId={selectedAuditForHandoff.client_id || undefined}
          serviceId={selectedAuditForHandoff.id}
          serviceName={selectedAuditForHandoff.audit_type}
          onSuccess={() => fetchAudits(true)}
        />
      )}
    </div>
  );
};

export default AuditCockpit;
