import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Bell, HelpCircle, Settings, Menu, ChevronDown, CheckCircle2,
  AlertTriangle, Clock, Receipt, FileText, Check, X, ShieldCheck, Layers, Sparkles,
  KeyRound, Lock, Eye, EyeOff, Briefcase, User, Crown, ClipboardList, Users, Target, Star
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { getMenuItems } from './navigation';
import { useAuth } from '../hooks/useAuth';
import { supabase } from '../lib/supabaseClient';
import LanguageSwitcher from './LanguageSwitcher';
import { notificationTarget } from '../utils/notificationTarget';

import { staffName } from '../utils/staffName';
import { checkNewPassword, passwordErrorText } from '../utils/password';

export interface AppNotification {
  id: string;
  sender_id?: string | null;
  recipient_id?: string | null;
  recipient_role?: string | null;
  service_id?: string | null;
  invoice_id?: string | null;
  receipt_id?: string | null;
  title: string;
  message: string;
  type: 'due_date_alert' | 'task_started' | 'payment_logged' | 'receipt_verified' | 'invoice_created' | 'job_assigned' | 'general';
  ref_id?: string | null;
  ref_table?: string | null;
  announcement_id?: string | null;
  chat_key?: string | null;
  is_read: boolean;
  created_at: string;
}

const TopNav = ({ toggleSidebar }: { toggleSidebar: () => void }) => {
  const { t, i18n } = useTranslation();
  const { signOut, user, role, secondaryRoles, switchPortal } = useAuth();
  const isAr = i18n.language === 'ar';
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isClient = role === 'client';

  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isPortalDropdownOpen, setIsPortalDropdownOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loadingNotifs, setLoadingNotifs] = useState(false);
  const [notifTab, setNotifTab] = useState<'all' | 'unread'>('all');
  const [hasMore, setHasMore] = useState(false);
  const notifLimit = useRef(25);
  const notifBox = useRef<HTMLDivElement>(null);
  const portalBox = useRef<HTMLDivElement>(null);

  // Click outside or Escape closes the open menus
  useEffect(() => {
    if (!isNotificationsOpen && !isPortalDropdownOpen) return;
    const outside = (e: MouseEvent) => {
      const el = e.target as Node;
      if (!notifBox.current?.contains(el)) setIsNotificationsOpen(false);
      if (!portalBox.current?.contains(el)) setIsPortalDropdownOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setIsNotificationsOpen(false); setIsPortalDropdownOpen(false); }
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', escape); };
  }, [isNotificationsOpen, isPortalDropdownOpen]);

  // Change Password State
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ password: '', confirm: '' });
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);

    const problem = checkNewPassword(passwordForm.password, passwordForm.confirm, isAr);
    if (problem) {
      setPasswordError(problem);
      return;
    }

    setPasswordLoading(true);
    try {
      const { error: updateErr } = await supabase.auth.updateUser({
        password: passwordForm.password
      });

      if (updateErr) throw updateErr;

      setPasswordSuccess(true);
      setTimeout(() => {
        setIsChangePasswordOpen(false);
        setPasswordSuccess(false);
        setPasswordForm({ password: '', confirm: '' });
      }, 2000);
    } catch (err: any) {
      console.error('Password update notice:', err);
      setPasswordError(passwordErrorText(err, isAr));
    } finally {
      setPasswordLoading(false);
    }
  };

  const displayName = staffName({ full_name: user?.user_metadata?.full_name, email: user?.email });

  const portalNames: Record<string, { en: string; ar: string; icon: React.ElementType; en2: string; ar2: string }> = {
    accountant: { en: 'Accountant Portal', ar: 'بوابة المحاسب والفواتير', icon: Briefcase, en2: 'Invoices, sales register and payments', ar2: 'الفواتير وسجل المبيعات والمدفوعات' },
    employee: { en: 'Staff Workspace', ar: 'مساحة عمل الموظف', icon: User, en2: 'My works, clients and attendance', ar2: 'أعمالي وعملائي والحضور' },
    department_head: { en: 'HOD Leadership', ar: 'بوابة رئيس القسم (HOD)', icon: Crown, en2: 'My department, team and works', ar2: 'قسمي وفريقي وأعمالي' },
    hr: { en: 'HR Control Center', ar: 'إدارة الموارد البشرية', icon: ClipboardList, en2: 'Staff, leave and payroll', ar2: 'الموظفون والإجازات والرواتب' },
    crm: { en: 'CRM & Client Portal', ar: 'بوابة علاقات العملاء', icon: Users, en2: 'Leads, clients and assigning works', ar2: 'الفرص والعملاء وتكليف الأعمال' },
    sales: { en: 'Sales Portal', ar: 'بوابة المبيعات', icon: Target, en2: 'Calls, leads and follow-ups', ar2: 'المكالمات والفرص والمتابعات' },
    manager: { en: 'Executive Manager Panel', ar: 'لوحة المدير التنفيذي', icon: Star, en2: 'Everything across the company', ar2: 'كل ما يخص الشركة' },
  };

  const availablePortals = useMemo(() => {
    // In Manager mode, Manager operates directly from their unified Command Center without needing switching
    if (role === 'manager') {
      return ['manager'];
    }
    const list = new Set<string>();
    if (role) list.add(role);
    (secondaryRoles || []).forEach(r => list.add(r));

    return Array.from(list);
  }, [role, secondaryRoles]);

  // ── Fetch Notifications ───────────────────────────────────────────────────
  const fetchNotifications = useCallback(async () => {
    if (!user?.id) return;
    try {
      setLoadingNotifs(true);
      const orCondition = role 
        ? `recipient_id.eq.${user.id},user_id.eq.${user.id},recipient_role.eq.${role},role.eq.${role}`
        : `recipient_id.eq.${user.id},user_id.eq.${user.id}`;

      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .or(orCondition)
        .order('created_at', { ascending: false })
        .limit(notifLimit.current);

      if (!error && data) {
        setNotifications(data as AppNotification[]);
        setHasMore(data.length >= notifLimit.current);
      }
    } catch (err: any) {
      console.warn('Notifications fetch notice:', err.message);
    } finally {
      setLoadingNotifs(false);
    }
  }, [user?.id, role]);

  useEffect(() => {
    fetchNotifications();

    if (!user?.id) return;

    // Supabase Realtime Subscription for Live Alerts
    const channel = supabase
      .channel(`user-notifications-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const newNotif = payload.new as any;
            const matchUser = newNotif.recipient_id === user.id || newNotif.user_id === user.id;
            const matchRole = (newNotif.recipient_role && newNotif.recipient_role === role) || (newNotif.role && newNotif.role === role);
            if (matchUser || matchRole) {
              setNotifications(prev => [newNotif as AppNotification, ...prev.filter(n => n.id !== newNotif.id)]);
            }
          } else {
            fetchNotifications();
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchNotifications, user?.id, role]);

  // Mark single notification as read
  const handleMarkAsRead = async (notifId: string) => {
    setNotifications(prev => prev.map(n => n.id === notifId ? { ...n, is_read: true } : n));
    try {
      await supabase.from('notifications').update({ is_read: true }).eq('id', notifId);
    } catch { }
  };

  // Clicking a notice marks it read, opens what it is about and closes the list
  const handleOpenNotification = (n: AppNotification) => {
    if (!n.is_read) handleMarkAsRead(n.id);
    const to = notificationTarget(n, role);
    setIsNotificationsOpen(false);
    if (to) navigate(to);
  };

  const showOlder = () => {
    notifLimit.current += 25;
    void fetchNotifications();
  };

  // Mark all as read
  const handleMarkAllAsRead = async () => {
    setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
    try {
      if (user?.id) {
        await supabase
          .from('notifications')
          .update({ is_read: true })
          .or(role ? `recipient_id.eq.${user.id},user_id.eq.${user.id},recipient_role.eq.${role},role.eq.${role}` : `recipient_id.eq.${user.id},user_id.eq.${user.id}`);
      }
    } catch { }
  };

  const dayLabel = (iso: string) => {
    const d = new Date(iso);
    const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const days = Math.round((midnight(new Date()) - midnight(d)) / 86400000);
    if (days <= 0) return isAr ? 'اليوم' : 'Today';
    if (days === 1) return isAr ? 'أمس' : 'Yesterday';
    return d.toLocaleDateString(isAr ? 'ar' : 'en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  const unreadCount = useMemo(() => notifications.filter(n => !n.is_read).length, [notifications]);

  const getNotificationIcon = (type: string) => {
    switch (type) {
      case 'due_date_alert':
        return <AlertTriangle size={15} className="text-red-500 shrink-0" />;
      case 'receipt_verified':
        return <CheckCircle2 size={15} className="text-emerald-500 shrink-0" />;
      case 'payment_logged':
        return <Receipt size={15} className="text-blue-500 shrink-0" />;
      case 'task_started':
        return <FileText size={15} className="text-amber-500 shrink-0" />;
      default:
        return <Bell size={15} className="text-gray-500 shrink-0" />;
    }
  };

  // Name of the open page, taken from the menu (longest matching address wins)
  const page = getMenuItems(role, isAr, t)
    .filter(i => pathname === i.path || pathname.startsWith(`${i.path}/`))
    .sort((a, b) => b.path.length - a.path.length)[0];

  return (
    <header 
      dir={isAr ? 'rtl' : 'ltr'}
      className="sticky top-0 z-50 flex h-16 shrink-0 items-center justify-between border-b border-gray-200 bg-white px-4 sm:px-6"
    >
      <div className="flex items-center gap-4">
        {!isClient && (
          <button 
            onClick={toggleSidebar}
            className="lg:hidden p-2 text-gray-500 hover:bg-gray-100 rounded-lg cursor-pointer"
          >
            <Menu size={24} />
          </button>
        )}
        <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-800 sm:text-base">
          {page && <page.icon size={17} strokeWidth={1.8} className="shrink-0 text-gray-500" />}
          {page ? page.title : isAr ? `مرحباً، ${displayName}` : `Welcome, ${displayName}`}
        </h2>
      </div>

      <div className="flex items-center gap-2 sm:gap-4">
        {/* Switch Workspace Dropdown */}
        {!isClient && availablePortals.length > 1 && (
          <div className="relative" ref={portalBox}>
            <button
              type="button"
              onClick={() => {
                setIsPortalDropdownOpen(!isPortalDropdownOpen);
                setIsProfileOpen(false);
                setIsNotificationsOpen(false);
              }}
              aria-expanded={isPortalDropdownOpen}
              className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
              title={isAr ? 'تبديل مساحة العمل' : 'Switch Workspace'}
            >
              <Layers size={15} className="text-gray-500" />
              <span className="hidden md:inline">{isAr ? 'تبديل مساحة العمل' : 'Switch Workspace'}</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-brand-dark text-white font-bold">{availablePortals.length}</span>
              <ChevronDown size={14} className="text-brand-dark" />
            </button>

            {isPortalDropdownOpen && (
              <div className={`absolute mt-2 w-64 bg-white rounded-2xl shadow-xl border border-gray-100 p-2 z-[100] animate-scale-up ${isAr ? 'left-0' : 'right-0'}`}>
                <p className="px-3 pb-1.5 pt-1 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  {isAr ? 'مساحات العمل' : 'Your workspaces'}
                </p>
                {availablePortals.map(pKey => {
                  const info = portalNames[pKey] || { en: pKey, ar: pKey, icon: Layers, en2: '', ar2: '' };
                  const Icon = info.icon;
                  const isActive = role === pKey;
                  return (
                    <button
                      key={pKey}
                      type="button"
                      onClick={() => {
                        setIsPortalDropdownOpen(false);
                        if (!isActive) switchPortal(pKey);
                      }}
                      className={`w-full rounded-xl px-3 py-2.5 flex items-center gap-3 text-start cursor-pointer transition-colors ${
                        isActive ? 'bg-red-50' : 'hover:bg-gray-50'
                      }`}
                    >
                      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${isActive ? 'bg-brand-dark text-white' : 'bg-gray-100 text-gray-600'}`}>
                        <Icon size={17} strokeWidth={1.8} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-xs ${isActive ? 'font-black text-brand-dark' : 'font-bold text-gray-800'}`}>{isAr ? info.ar : info.en}</span>
                        {(isAr ? info.ar2 : info.en2) && <span className="block truncate text-[11px] text-gray-500">{isAr ? info.ar2 : info.en2}</span>}
                      </span>
                      {isActive && <Check size={16} className="shrink-0 text-brand-dark" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <LanguageSwitcher />

        {/* Realtime Notification Bell */}
        <div className="relative" ref={notifBox}>
          <button
            onClick={() => {
              setIsNotificationsOpen(!isNotificationsOpen);
              setIsProfileOpen(false);
              setIsPortalDropdownOpen(false);
            }}
            aria-expanded={isNotificationsOpen}
            className="relative rounded-lg border border-gray-200 p-2 text-gray-600 transition-colors hover:bg-gray-50 cursor-pointer"
            title={isAr ? 'الإشعارات' : 'Notifications'}
          >
            <Bell size={17} />
            {unreadCount > 0 && (
              <span className={`absolute top-1 w-4 h-4 bg-red-600 text-white text-[10px] font-black flex items-center justify-center rounded-full border-2 border-white ${isAr ? 'left-2' : 'right-2'}`}>
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          {isNotificationsOpen && (() => {
            const shown = notifTab === 'unread' ? notifications.filter(n => !n.is_read) : notifications;
            const groups: { label: string; items: AppNotification[] }[] = [];
            shown.forEach(n => {
              const label = dayLabel(n.created_at);
              const last = groups[groups.length - 1];
              if (last && last.label === label) last.items.push(n);
              else groups.push({ label, items: [n] });
            });
            return (
              <div className={`fixed inset-x-3 top-[68px] sm:absolute sm:inset-x-auto sm:top-auto sm:mt-2 sm:w-96 bg-white rounded-2xl shadow-xl border border-gray-100 z-50 animate-scale-up overflow-hidden ${isAr ? 'sm:left-0' : 'sm:right-0'}`}>
                <div className="px-4 pt-3 pb-2 flex items-center justify-between">
                  <h4 className="font-black text-sm text-gray-900">
                    {isAr ? 'الإشعارات' : 'Notifications'}
                    {unreadCount > 0 && (
                      <span className="ms-2 px-2 py-0.5 rounded-full text-[10px] font-black bg-red-100 text-red-700">
                        {unreadCount} {isAr ? 'جديد' : 'new'}
                      </span>
                    )}
                  </h4>
                  <div className="flex items-center gap-3">
                    {unreadCount > 0 && (
                      <button onClick={handleMarkAllAsRead} className="text-[11px] font-bold text-[#A11212] hover:underline cursor-pointer">
                        {isAr ? 'تحديد الكل كمقروء' : 'Mark all read'}
                      </button>
                    )}
                    <button onClick={() => setIsNotificationsOpen(false)} aria-label={isAr ? 'إغلاق' : 'Close'} className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 cursor-pointer">
                      <X size={15} />
                    </button>
                  </div>
                </div>

                <div className="flex gap-1 px-4 border-b border-gray-100">
                  {([['all', isAr ? 'الكل' : 'All'], ['unread', isAr ? 'غير المقروءة' : 'Unread']] as const).map(([id, label]) => (
                    <button
                      key={id}
                      onClick={() => setNotifTab(id)}
                      className={`px-3 py-2 text-xs font-bold border-b-2 -mb-px cursor-pointer ${notifTab === id ? 'border-[#A11212] text-[#A11212]' : 'border-transparent text-gray-500 hover:text-gray-800'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="max-h-[60vh] sm:max-h-[420px] overflow-y-auto">
                  {shown.length === 0 ? (
                    <div className="p-8 text-center text-gray-400">
                      <Bell size={24} className="mx-auto mb-2 opacity-30" />
                      <p className="text-xs font-bold">
                        {notifTab === 'unread' ? (isAr ? 'لا توجد إشعارات غير مقروءة' : 'Nothing unread') : (isAr ? 'لا توجد إشعارات حالياً' : 'No notifications yet')}
                      </p>
                    </div>
                  ) : (
                    groups.map(g => (
                      <div key={g.label}>
                        <p className="sticky top-0 bg-gray-50 px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-500">{g.label}</p>
                        <div className="divide-y divide-gray-50">
                          {g.items.map(n => (
                            <div
                              key={n.id}
                              onClick={() => handleOpenNotification(n)}
                              className={`p-3.5 hover:bg-gray-50 transition-colors cursor-pointer flex items-start gap-3 ${!n.is_read ? 'bg-red-50/40' : ''}`}
                            >
                              <div className="mt-0.5 p-1.5 rounded-xl bg-gray-100">{getNotificationIcon(n.type)}</div>
                              <div className="flex-1 min-w-0">
                                <h5 className={`text-xs truncate ${!n.is_read ? 'font-black text-gray-900' : 'font-bold text-gray-700'}`}>{n.title}</h5>
                                <p className={`text-[11px] text-gray-500 leading-relaxed ${n.announcement_id ? 'whitespace-pre-wrap break-words' : 'line-clamp-2'}`}>{n.message}</p>
                                <span className="text-[10px] text-gray-400 font-semibold mt-1 block">
                                  {new Date(n.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                </span>
                              </div>
                              {!n.is_read && (
                                <button
                                  type="button"
                                  onClick={e => { e.stopPropagation(); void handleMarkAsRead(n.id); }}
                                  title={isAr ? 'تحديد كمقروء' : 'Mark as read'}
                                  aria-label={isAr ? 'تحديد كمقروء' : 'Mark as read'}
                                  className="mt-0.5 shrink-0 rounded-md p-1 text-gray-400 hover:bg-white hover:text-[#A11212] cursor-pointer"
                                >
                                  <Check size={15} />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                  {hasMore && (
                    <button onClick={showOlder} disabled={loadingNotifs} className="w-full py-3 text-xs font-bold text-[#A11212] hover:bg-gray-50 cursor-pointer">
                      {loadingNotifs ? (isAr ? 'جارٍ التحميل...' : 'Loading...') : (isAr ? 'عرض الأقدم' : 'Show older')}
                    </button>
                  )}
                </div>
              </div>
            );
          })()}
        </div>

        <div className="h-8 w-px bg-gray-200 hidden md:block"></div>

        {/* User Profile Dropdown */}
        <div className="relative">
          <div 
            className="hidden md:flex items-center gap-3 cursor-pointer hover:bg-gray-50 p-2 rounded-lg"
            onClick={() => {
              setIsProfileOpen(!isProfileOpen);
              setIsPortalDropdownOpen(false);
              setIsNotificationsOpen(false);
            }}
          >
            <div className="w-8 h-8 rounded-full bg-brand-dark flex items-center justify-center text-white font-semibold flex-shrink-0 text-sm">
              {displayName.charAt(0).toUpperCase() || 'U'}
            </div>
            <div className={isAr ? 'text-right' : 'text-left'}>
              <p className="font-semibold text-xs text-gray-800 flex items-center gap-1">
                {displayName} <ChevronDown size={14} className="text-gray-500" />
              </p>
              <p className="text-[11px] text-gray-500 capitalize">{role ? (portalNames[role]?.[isAr ? 'ar' : 'en'] || role) : t('topNav.role')}</p>
            </div>
          </div>

          {isProfileOpen && (
            <div className={`absolute mt-2 w-52 bg-white rounded-2xl shadow-xl border border-gray-100 py-2 z-50 animate-scale-up ${isAr ? 'left-0' : 'right-0'}`}>
              <div className="px-4 py-2 border-b border-gray-100 md:hidden">
                <p className="font-bold text-sm text-gray-800 truncate">{displayName}</p>
                <p className="text-xs text-gray-500 capitalize">{role}</p>
              </div>
              <button 
                onClick={() => {
                  setIsProfileOpen(false);
                  setIsChangePasswordOpen(true);
                  setPasswordForm({ password: '', confirm: '' });
                  setPasswordError(null);
                  setPasswordSuccess(false);
                }}
                className={`w-full px-4 py-2.5 text-xs text-gray-700 hover:bg-gray-50 font-bold transition flex items-center gap-2 cursor-pointer border-b border-gray-100 ${isAr ? 'text-right' : 'text-left'}`}
              >
                <KeyRound size={14} className="text-[#A11212]" />
                <span>{isAr ? 'تغيير كلمة المرور' : 'Change Password'}</span>
              </button>
              <button 
                onClick={signOut}
                className={`w-full px-4 py-2.5 text-xs text-red-600 hover:bg-red-50 font-bold transition flex items-center gap-2 cursor-pointer ${isAr ? 'text-right' : 'text-left'}`}
              >
                {t('sidebar.logout')}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Change Password Modal */}
      {isChangePasswordOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl border border-gray-100 relative animate-scale-up" dir={isAr ? 'rtl' : 'ltr'}>
            <button
              type="button"
              onClick={() => setIsChangePasswordOpen(false)}
              className={`absolute top-5 ${isAr ? 'left-5' : 'right-5'} p-2 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors`}
            >
              <X size={18} />
            </button>

            <div className="text-center mb-6">
              <div className="inline-flex p-3 bg-red-50 text-[#A11212] rounded-2xl mb-3">
                <KeyRound size={26} />
              </div>
              <h3 className="text-xl font-black text-gray-900">
                {isAr ? 'تغيير كلمة المرور' : 'Change Password'}
              </h3>
              <p className="text-xs text-gray-500 font-medium mt-1">
                {isAr 
                  ? 'أدخل كلمة المرور الجديدة لحسابك المؤسسي' 
                  : 'Enter your new password to secure your account'}
              </p>
            </div>

            {passwordSuccess ? (
              <div className="space-y-3 py-4 text-center">
                <div className="w-14 h-14 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mx-auto animate-bounce">
                  <CheckCircle2 size={32} />
                </div>
                <p className="text-sm font-black text-gray-900">
                  {isAr ? 'تم تحديث كلمة المرور بنجاح!' : 'Password Updated Successfully!'}
                </p>
              </div>
            ) : (
              <form onSubmit={handleChangePassword} className="space-y-4">
                {passwordError && (
                  <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-xl text-xs font-bold flex items-center gap-2">
                    <AlertTriangle size={16} className="shrink-0" />
                    <span>{passwordError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-[10px] font-black text-gray-400 mb-1.5 uppercase tracking-widest px-1">
                    {isAr ? 'كلمة المرور الجديدة' : 'New Password'}
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={passwordForm.password}
                      onChange={(e) => setPasswordForm(prev => ({ ...prev, password: e.target.value }))}
                      placeholder="••••••••"
                      className={`w-full ${isAr ? 'pr-11 pl-11' : 'pl-11 pr-11'} py-3.5 bg-gray-50 border border-gray-200 rounded-2xl outline-none focus:border-[#A11212] focus:bg-white text-sm font-medium`}
                    />
                    <Lock className={`absolute top-1/2 -translate-y-1/2 ${isAr ? 'right-3.5' : 'left-3.5'} text-gray-400`} size={18} />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword(!showNewPassword)}
                      className={`absolute top-1/2 -translate-y-1/2 ${isAr ? 'left-3' : 'right-3'} text-gray-400 hover:text-gray-700 p-1 rounded-lg`}
                    >
                      {showNewPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-black text-gray-400 mb-1.5 uppercase tracking-widest px-1">
                    {isAr ? 'تأكيد كلمة المرور' : 'Confirm New Password'}
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={passwordForm.confirm}
                      onChange={(e) => setPasswordForm(prev => ({ ...prev, confirm: e.target.value }))}
                      placeholder="••••••••"
                      className={`w-full ${isAr ? 'pr-11 pl-11' : 'pl-11 pr-11'} py-3.5 bg-gray-50 border border-gray-200 rounded-2xl outline-none focus:border-[#A11212] focus:bg-white text-sm font-medium`}
                    />
                    <Lock className={`absolute top-1/2 -translate-y-1/2 ${isAr ? 'right-3.5' : 'left-3.5'} text-gray-400`} size={18} />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className={`absolute top-1/2 -translate-y-1/2 ${isAr ? 'left-3' : 'right-3'} text-gray-400 hover:text-gray-700 p-1 rounded-lg`}
                    >
                      {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <p className="text-[11px] text-gray-400 px-1">
                  {isAr ? '• ٨ أحرف على الأقل' : '• Must be at least 8 characters'}
                </p>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsChangePasswordOpen(false)}
                    className="flex-1 px-4 py-3 border border-gray-200 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-50 transition cursor-pointer"
                  >
                    {isAr ? 'إلغاء' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    disabled={passwordLoading}
                    className="flex-1 bg-[#A11212] hover:bg-red-800 text-white font-bold text-xs py-3 rounded-xl transition shadow-md shadow-red-900/10 active:scale-95 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    {passwordLoading ? (
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <span>{isAr ? 'تحديث كلمة المرور' : 'Update Password'}</span>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </header>
  );
};

export default TopNav;
