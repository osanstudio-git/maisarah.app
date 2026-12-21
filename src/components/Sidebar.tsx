import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { ChevronDown, LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../hooks/useAuth';
import { supabase } from '../lib/supabaseClient';
import { countWaitingReview } from '../utils/headBadge';
import { APPROVAL_TABLES, countPendingApprovals } from '../utils/pendingApprovals';
import { CHATS_READ_EVENT, countUnreadMessages } from '../utils/unreadMessages';
import { useClientAccount } from '../hooks/useClientAccount';
import { clientMenu, getMenuItems, type MenuItem } from './navigation';

/** Which folded sections the user has opened or closed */
const OPEN_KEY = 'maisarah_menu_sections';
const readOpen = (): Record<string, boolean> => {
  try {
    return JSON.parse(localStorage.getItem(OPEN_KEY) || '{}');
  } catch {
    return {};
  }
};

const Sidebar = ({ isOpen, toggleSidebar }: { isOpen: boolean, toggleSidebar: () => void }) => {
  const { t, i18n } = useTranslation();
  const { role, user, signOut } = useAuth();
  const isAr = i18n.language === 'ar';
  const location = useLocation();
  const account = useClientAccount();
  const [waiting, setWaiting] = useState(0);
  const [unread, setUnread] = useState(0);
  const [reviewing, setReviewing] = useState(0);
  const [open, setOpen] = useState<Record<string, boolean>>(readOpen);

  // Number beside Approvals for the manager, kept up to date
  useEffect(() => {
    if (role !== 'manager') return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => void countPendingApprovals().then(r => { if (alive) setWaiting(r.count); });
    const later = () => { clearTimeout(timer); timer = setTimeout(load, 600); };
    load();
    const channel = supabase.channel('sidebar-approvals');
    APPROVAL_TABLES.forEach(table => channel.on('postgres_changes', { event: '*', schema: 'public', table }, later));
    channel.subscribe();
    return () => {
      alive = false;
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [role, location.pathname]);

  // Number beside Department works for a department head: works waiting for their review
  useEffect(() => {
    if (role !== 'department_head' || !user?.id) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => void countWaitingReview(user.id).then(count => { if (alive) setReviewing(count); });
    const later = () => { clearTimeout(timer); timer = setTimeout(load, 600); };
    load();
    const channel = supabase
      .channel('sidebar-review')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, later)
      .subscribe();
    return () => {
      alive = false;
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [role, user?.id]);

  // Number beside Messages for the manager: unread chat messages
  useEffect(() => {
    if (role !== 'manager') return;
    let latest = 0;
    const load = () => {
      const mine = ++latest;
      void countUnreadMessages().then(count => { if (mine === latest) setUnread(count); });
    };
    load();
    const channel = supabase
      .channel('sidebar-messages')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, load)
      .subscribe();
    window.addEventListener(CHATS_READ_EVENT, load);
    return () => {
      latest = -1;
      window.removeEventListener(CHATS_READ_EVENT, load);
      supabase.removeChannel(channel);
    };
  }, [role, location.pathname]);

  const items = (role === 'client' ? clientMenu(isAr, account.isFullClient, account.unread) : getMenuItems(role, isAr, t, waiting))
    .map(item => (item.path === '/manager/messages' ? { ...item, badge: unread }
      : item.path === '/hod/works' ? { ...item, badge: reviewing } : item));

  // Group the items under their section headings
  const groups: { title: string; items: MenuItem[] }[] = [];
  items.forEach(item => {
    if (item.section || groups.length === 0) groups.push({ title: item.section || '', items: [] });
    groups[groups.length - 1].items.push(item);
  });

  // Work and Clients start open; the rest start folded to keep the menu short
  const isGroupOpen = (title: string, index: number, items: MenuItem[]) =>
    !title || (open[title] ?? (index < 3 || items.some(i => i.path === location.pathname)));

  // Reaching a page opens its group, even one that was folded
  const currentSection = groups.find(g => g.items.some(i => i.path === location.pathname))?.title;
  useEffect(() => {
    if (currentSection) setOpen(all => (all[currentSection] === false ? { ...all, [currentSection]: true } : all));
  }, [location.pathname, currentSection]);

  const toggleGroup = (title: string, value: boolean) => {
    const next = { ...open, [title]: value };
    setOpen(next);
    localStorage.setItem(OPEN_KEY, JSON.stringify(next));
  };

  return (
    <>
      {/* Mobile Overlay */}
      {isOpen && (
        <div className="fixed inset-0 bg-black/50 z-40 lg:hidden" onClick={toggleSidebar} />
      )}

      {/* Sidebar */}
      <aside
        dir={isAr ? 'rtl' : 'ltr'}
        className={`
          fixed top-0 h-screen supports-[height:100dvh]:h-dvh pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] w-64 bg-[#A11212] text-white flex flex-col z-50 transition-transform duration-300
          ${isAr ? 'right-0' : 'left-0'}
          ${isOpen ? 'translate-x-0' : isAr ? 'translate-x-full' : '-translate-x-full'}
          lg:translate-x-0
        `}
      >
        <div className="flex h-16 shrink-0 items-center gap-3 border-b border-white/10 px-4">
          <span className="flex h-9 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white">
            <img src="/logo.png" alt="" className="h-9 w-14 object-cover" />
          </span>
          <span className="truncate text-base font-bold">{isAr ? 'ميسرة' : 'Maisarah'}</span>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3 [scrollbar-color:rgba(255,255,255,0.25)_transparent] [scrollbar-width:thin]">
          {groups.map((group, index) => {
            const shown = isGroupOpen(group.title, index, group.items);
            // A closed group still shows how many things are waiting inside it
            const hidden = shown ? 0 : group.items.reduce((sum, i) => sum + (i.badge || 0), 0);
            return (
              <div key={group.title || 'top'} className={index ? 'mt-2' : ''}>
                {group.title && (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.title, !shown)}
                    aria-expanded={shown}
                    className="mb-0.5 flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] font-semibold text-white/80 hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    {group.title}
                    <span className="flex items-center gap-2">
                      {!!hidden && (
                        <span className="rounded-full bg-white px-1.5 text-[11px] font-semibold leading-5 text-[#A11212]">{hidden}</span>
                      )}
                      <ChevronDown size={15} className={`transition-transform ${shown ? '' : isAr ? 'rotate-90' : '-rotate-90'}`} />
                    </span>
                  </button>
                )}
                {shown && (
                  <ul className="space-y-0.5">
                    {group.items.map(item => (
                      <li key={item.path}>
                        <NavLink
                          to={item.path}
                          onClick={() => {
                            if (window.innerWidth < 1024) toggleSidebar();
                          }}
                          end
                          className={({ isActive }) => `
                            flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] transition-colors
                            ${isActive ? 'bg-white font-semibold text-[#A11212] shadow-sm' : 'font-medium text-white/85 hover:bg-white/10 hover:text-white'}
                          `}
                        >
                          {({ isActive }) => (
                            <>
                              <item.icon size={17} strokeWidth={1.8} className="shrink-0" />
                              <span className="truncate">{item.title}</span>
                              {!!item.badge && (
                                <span className={`ms-auto rounded-full px-1.5 text-[11px] font-semibold leading-5 ${isActive ? 'bg-[#A11212] text-white' : 'bg-white text-[#A11212]'}`}>
                                  {item.badge}
                                </span>
                              )}
                            </>
                          )}
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>

        <div className="shrink-0 border-t border-white/10 p-3">
          <button
            type="button"
            onClick={signOut}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium text-white/85 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <LogOut size={17} strokeWidth={1.8} />
            <span>{t('sidebar.logout')}</span>
          </button>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
