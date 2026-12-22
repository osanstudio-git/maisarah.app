import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { clientMenu } from './navigation';
import { useClientAccount } from '../hooks/useClientAccount';

/** The client menu on a phone: the same pages as the side menu on a computer. */
const BottomNav = () => {
  const { i18n } = useTranslation();
  const { isFullClient, unread } = useClientAccount();
  // Five fit on a phone; a client opens My company and the Business Club from Home
  const items = clientMenu(i18n.language === 'ar', isFullClient, unread).slice(0, 5);

  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-black/[0.08] bg-white/85 backdrop-blur-xl backdrop-saturate-150 supports-[not(backdrop-filter:blur(1px))]:bg-white pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] lg:hidden">
      <ul className="flex h-16 items-stretch px-1">
        {items.map(item => (
          <li key={item.path} className="min-w-0 flex-1">
            <NavLink
              to={item.path}
              end
              className={({ isActive }) => `flex h-full flex-col items-center justify-center gap-1 transition-colors active:opacity-60 ${isActive ? 'font-semibold text-[#A11212]' : 'font-medium text-gray-500'}`}
            >
              <span className="relative">
                <item.icon size={20} strokeWidth={1.8} />
                {!!item.badge && (
                  <span className="absolute -end-2.5 -top-1.5 rounded-full bg-[#A11212] px-1 text-[10px] font-semibold leading-4 text-white">{item.badge > 9 ? '9+' : item.badge}</span>
                )}
              </span>
              <span className="max-w-full truncate px-0.5 text-[11px]">{item.title}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
};

export default BottomNav;
