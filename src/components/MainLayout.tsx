import React, { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Sidebar from './Sidebar';
import PageLoader from './PageLoader';
import TopNav from './TopNav';
import BottomNav from './BottomNav';
import AnnouncementNotice from './common/AnnouncementNotice';
import { useAuth } from '../hooks/useAuth';
import { ClientAccountProvider } from '../hooks/useClientAccount';
import { useTypingHeight } from '../hooks/useTypingHeight';

export const MainLayout = () => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const { role } = useAuth();
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';

  const toggleSidebar = () => {
    setIsSidebarOpen(!isSidebarOpen);
  };

  const isClient = role === 'client';
  const typingHeight = useTypingHeight(isClient);

  return (
    <ClientAccountProvider>
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      data-typing={typingHeight ? '' : undefined}
      style={typingHeight ? { height: typingHeight } : undefined}
      className={`group/portal flex h-screen overflow-hidden bg-gray-50 font-inter supports-[height:100dvh]:h-dvh ${isClient ? 'client-portal touch-friendly' : ''}`}
    >
      {/* Sidebar for staff; clients and members use the tabs in the top bar */}
      {!isClient && <Sidebar isOpen={isSidebarOpen} toggleSidebar={toggleSidebar} />}

      {/* Main Content Area */}
      <div className={`flex-1 flex flex-col overflow-hidden w-full
        ${isClient ? '' : isAr ? 'lg:mr-64 lg:ml-0' : 'lg:ml-64 lg:mr-0'}
        ${typingHeight ? '' : isClient ? 'pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-[env(safe-area-inset-bottom)]' : 'pb-[env(safe-area-inset-bottom)]'}`}
      >
        <TopNav toggleSidebar={toggleSidebar} />
        <AnnouncementNotice />
        
        {/* Scrollable page content */}
        <main className="flex-1 overflow-x-hidden overflow-y-auto bg-gray-50 p-4 md:p-6">
          <PageLoader><Outlet /></PageLoader>
        </main>

        {isClient && !typingHeight && <BottomNav />}
      </div>
    </div>
    </ClientAccountProvider>
  );
};
