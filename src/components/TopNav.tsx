import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Bell, HelpCircle, Settings, Menu, ChevronDown, CheckCircle2,
  AlertTriangle, Clock, Receipt, FileText, Check, X, ShieldCheck, Layers, Sparkles,
  KeyRound, Lock, Eye, EyeOff, Briefcase, LogOut, User, Crown, ClipboardList, Users, Target, Star
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { clientMenu, getMenuItems } from './navigation';
import { useClientAccount } from '../hooks/useClientAccount';
import { useAuth } from '../hooks/useAuth';
import { supabase } from '../lib/supabaseClient';
import LanguageSwitcher from './LanguageSwitcher';
import { notificationTarget } from '../utils/notificationTarget';

import { staffName } from '../utils/staffName';
import { clientLocale } from '../utils/clientText';
import ChangePasswordModal from './ChangePasswordModal';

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

/** Two letters for the round avatar: first and last name, or the start of one word */
const displayNameInitials = (name: string) => {
  const words = name.split('@')[0].split(/[\s._-]+/).filter(Boolean);
  if (!words.length) return 'U';
  const two = words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 2);
  return two.toUpperCase();
};

const TopNav = ({ toggleSidebar }: { toggleSidebar: () => void }) => {
  const { t, i18n } = useTranslation();
  const { signOut, user, role, secondaryRoles, switchPortal } = useAuth();
  const isAr = i18n.language === 'ar';
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isClient = role === 'client';
  const account = useClientAccount();
  // Clients and members: the menu sits in this bar on a computer; on a phone it is the bottom bar
  const tabs = isClient ? clientMenu(isAr, account.isFullClient, account.unread) : [];
  const topTabs = tabs.slice(0, 5);
  const moreTabs = tabs.slice(5);
  const initials = displayNameInitials(user?.user_metadata?.full_name || user?.email || '');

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
  const profileBox = useRef<HTMLDivElement>(null);

  // Click outside or Escape closes the open menus
  useEffect(() => {
    if (!isNotificationsOpen && !isPortalDropdownOpen && !isProfileOpen) return;
    const outside = (e: MouseEvent) => {
      const el = e.target as Node;
      if (!notifBox.current?.contains(el)) setIsNotificationsOpen(false);
      if (!portalBox.current?.contains(el)) setIsPortalDropdownOpen(false);
      if (!profileBox.current?.contains(el)) setIsProfileOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setIsNotificationsOpen(false); setIsPortalDropdownOpen(false); setIsProfileOpen(false); }
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', escape); };
  }, [isNotificationsOpen, isPortalDropdownOpen, isProfileOpen]);

  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);

  const displayName = staffName({ full_name: user?.user_metadata?.full_name, email: user?.email });

  const portalNames: Record<string, { en: string; ar: string; icon: React.ElementType; en2: string; ar2: string }> = {
    accountant: { en: 'Accountant Portal', ar: 'بوابة المحاسب والفواتير', icon: Briefcase, en2: 'Invoices, sales register and payments', ar2: 'الفواتير وسجل المبيعات والمدفوعات' },
    employee: { en: 'Staff Workspace', ar: 'مساحة عمل الموظف', icon: User, en2: 'My works, clients and attendance', ar2: 'أعمالي وعملائي والحضور' },
    department_head: { en: 'HOD Leadership', ar: 'بوابة رئيس القسم (HOD)', icon: Crown, en2: 'My department, team and works', ar2: 'قسمي وفريقي وأعمالي' },
    hr: { en: 'HR Control Center', ar: 'إدارة الموارد البشرية', icon: ClipboardList, en2: 'Staff, leave and payroll', ar2: 'الموظفون والإجازات والرواتب' },
    crm: { en: 'CRM & Client Portal', ar: 'بوابة علاقات العملاء', icon: Users, en2: 'Leads, clients and assigning works', ar2: 'الفرص والعملاء وتكليف الأعمال' },
    sales: { en: 'Sales Portal', ar: 'بوابة المبيعات', icon: Target, en2: 'Calls, leads and follow-ups', ar2: 'المكالمات والفرص والمتابعات' },
    client: { en: 'Client Portal', ar: 'بوابة العملاء', icon: User, en2: '', ar2: '' },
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
    return d.toLocaleDateString(isClient ? clientLocale(isAr) : isAr ? 'ar' : 'en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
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
      className={`sticky top-0 z-50 flex h-[calc(4rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] shrink-0 items-center justify-between border-b px-4 sm:px-6 ${
        isClient ? 'gap-3 border-black/[0.06] bg-white/85 backdrop-blur-xl backdrop-saturate-150 supports-[not(backdrop-filter:blur(1px))]:bg-white' : 'border-gray-200 bg-white'
      }`}
    >
      {isClient ? (
        <>
          <NavLink to="/client" end aria-label={isAr ? 'الرئيسية' : 'Home'} className="flex min-w-0 shrink-0 items-center gap-3">
            <span className="flex h-9 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white ring-1 ring-black/[0.06]">
              <img src="/logo1.png" alt="" className="h-full w-full object-contain px-1.5" />
            </span>
            <span aria-hidden className="hidden h-6 w-px bg-gray-200 sm:block" />
            <span className="hidden truncate text-sm font-bold text-gray-900 sm:block">
              {account.isFullClient ? (isAr ? 'بوابة العملاء' : 'Client Portal') : (isAr ? 'نادي الأعمال' : 'Business Club')}
            </span>
          </NavLink>
          <nav aria-label={isAr ? 'القائمة' : 'Menu'} className="hidden h-full min-w-0 flex-1 items-stretch justify-center gap-1 lg:flex">
            {topTabs.map(item => (
              <NavLink
                key={item.path}
                to={item.path}
                end
                className={({ isActive }) => `relative flex items-center gap-1.5 whitespace-nowrap px-3 text-sm transition-colors ${isActive ? 'font-bold text-gray-900' : 'font-medium text-gray-500 hover:text-gray-900'}`}
              >
                {({ isActive }) => (
                  <>
                    {item.title}
                    {!!item.badge && <span className="rounded-full bg-[#A11212] px-1.5 text-[10px] font-semibold leading-4 text-white">{item.badge > 9 ? '9+' : item.badge}</span>}
                    {isActive && <span aria-hidden className="tab-line absolute inset-x-3 bottom-0 h-[3px] rounded-full bg-[#A11212]" />}
                  </>
                )}
              </NavLink>
            ))}
          </nav>
        </>
      ) : (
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
      )}

      <div className={`flex shrink-0 items-center ${isClient ? 'gap-1 sm:gap-2' : 'gap-2 sm:gap-4'}`}>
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
            className={`relative text-gray-600 transition-colors cursor-pointer ${isClient ? 'flex h-11 w-11 items-center justify-center rounded-full hover:bg-black/[0.05] active:opacity-60' : 'rounded-lg border border-gray-200 p-2 hover:bg-gray-50'}`}
            title={isAr ? 'الإشعارات' : 'Notifications'}
            aria-label={isAr ? 'الإشعارات' : 'Notifications'}
          >
            <Bell size={isClient ? 20 : 17} />
            {unreadCount > 0 && (
              <span className={`absolute ${isClient ? 'top-1.5' : 'top-1'} w-4 h-4 bg-red-600 text-white text-[10px] font-black flex items-center justify-center rounded-full border-2 border-white ${isAr ? 'left-2' : 'right-2'}`}>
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
              <div className={`fixed inset-x-3 top-[calc(68px+env(safe-area-inset-top))] sm:absolute sm:inset-x-auto sm:top-auto sm:mt-2 sm:w-96 bg-white rounded-2xl shadow-xl border border-gray-100 z-50 animate-scale-up overflow-hidden ${isAr ? 'sm:left-0' : 'sm:right-0'}`}>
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
                                  {new Date(n.created_at).toLocaleTimeString(isClient ? clientLocale(isAr) : [], { hour: '2-digit', minute: '2-digit' })}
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

        {!isClient && <div className="h-8 w-px bg-gray-200 hidden md:block"></div>}

        {/* User Profile Dropdown */}
        <div className="relative" ref={profileBox}>
          <button
            type="button"
            aria-expanded={isProfileOpen}
            aria-label={isAr ? 'حسابي' : 'My account'}
            className={isClient ? 'flex items-center rounded-full p-0.5 cursor-pointer active:opacity-60' : 'flex items-center gap-3 cursor-pointer hover:bg-gray-50 p-1.5 md:p-2 rounded-lg'}
            onClick={() => {
              setIsProfileOpen(!isProfileOpen);
              setIsPortalDropdownOpen(false);
              setIsNotificationsOpen(false);
            }}
          >
            {isClient ? (
              <span className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-gray-900 bg-white text-[13px] font-bold text-gray-900">{initials}</span>
            ) : (
            <div className="w-8 h-8 rounded-full bg-brand-dark flex items-center justify-center text-white font-semibold flex-shrink-0 text-sm">
              {displayName.charAt(0).toUpperCase() || 'U'}
            </div>
            )}
            <div className={`${isClient ? 'hidden' : 'hidden md:block'} ${isAr ? 'text-right' : 'text-left'}`}>
              <p className="font-semibold text-xs text-gray-800 flex items-center gap-1">
                {displayName} <ChevronDown size={14} className="text-gray-500" />
              </p>
              <p className="text-[11px] text-gray-500">{role ? (portalNames[role]?.[isAr ? 'ar' : 'en'] || role) : t('topNav.role')}</p>
            </div>
          </button>

          {isProfileOpen && (
            <div className={`absolute mt-2 w-64 bg-white rounded-2xl shadow-xl border border-gray-100 p-2 z-50 animate-scale-up ${isAr ? 'left-0' : 'right-0'}`}>
              <div className="flex items-center gap-3 rounded-xl bg-gray-50 px-3 py-3">
                <div className="w-10 h-10 rounded-full bg-brand-dark flex items-center justify-center text-white font-semibold flex-shrink-0">
                  {displayName.charAt(0).toUpperCase() || 'U'}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-gray-900">{displayName}</p>
                  {user?.email && <p className="truncate text-xs text-gray-500">{user.email}</p>}
                  <p className="mt-0.5 truncate text-[11px] font-semibold text-brand-dark">
                    {role ? (portalNames[role]?.[isAr ? 'ar' : 'en'] || role) : ''}
                  </p>
                </div>
              </div>

              {moreTabs.length > 0 && (
                <>
                  <p className="px-3 pb-1 pt-3 text-[10px] font-bold uppercase tracking-wider text-gray-400">{isAr ? 'المزيد' : 'More'}</p>
                  {moreTabs.map(item => (
                    <NavLink
                      key={item.path}
                      to={item.path}
                      end
                      onClick={() => setIsProfileOpen(false)}
                      className={({ isActive }) => `flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${isActive ? 'bg-red-50 text-[#A11212]' : 'text-gray-700 hover:bg-gray-50'}`}
                    >
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gray-100 text-gray-600"><item.icon size={16} /></span>
                      {item.title}
                    </NavLink>
                  ))}
                </>
              )}
              <p className="px-3 pb-1 pt-3 text-[10px] font-bold uppercase tracking-wider text-gray-400">{isAr ? 'الحساب' : 'Account'}</p>
              <button
                type="button"
                onClick={() => { setIsProfileOpen(false); setIsChangePasswordOpen(true); }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gray-100 text-gray-600"><KeyRound size={16} /></span>
                {isAr ? 'تغيير كلمة المرور' : 'Change password'}
              </button>

              <div className="my-2 border-t border-gray-100" />
              <button
                type="button"
                onClick={signOut}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-sm font-medium text-red-600 hover:bg-red-50 cursor-pointer"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 text-red-600"><LogOut size={16} /></span>
                {t('sidebar.logout')}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Change Password Modal */}
      {isChangePasswordOpen && <ChangePasswordModal email={user?.email || ''} isAr={isAr} onClose={() => setIsChangePasswordOpen(false)} />}
    </header>
  );
};

export default TopNav;
