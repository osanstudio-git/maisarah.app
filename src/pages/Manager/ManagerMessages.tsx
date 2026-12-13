import { useTranslation } from 'react-i18next';
import { useSubView } from '../../utils/useSubView';
import Messaging from '../Shared/Messaging';
import Announcements from './messages/Announcements';

/** The manager's Messages page: the shared chat, plus announcements to all staff. */
export default function ManagerMessages() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const view = useSubView('tab');
  const announcing = view.value === 'announcements';
  const tab = (active: boolean) =>
    `cursor-pointer rounded-md px-4 py-1.5 text-sm font-semibold ${active ? 'bg-[#A11212] text-white' : 'text-gray-600 hover:bg-gray-100'}`;

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="flex h-full flex-col gap-3">
      <div role="tablist" className="flex w-fit shrink-0 gap-1 rounded-lg border border-gray-200 bg-white p-1">
        <button type="button" role="tab" aria-selected={!announcing} className={tab(!announcing)} onClick={() => announcing && view.close()}>
          {isAr ? 'المحادثات' : 'Chats'}
        </button>
        <button type="button" role="tab" aria-selected={announcing} className={tab(announcing)} onClick={() => !announcing && view.open('announcements')}>
          {isAr ? 'الإعلانات' : 'Announcements'}
        </button>
      </div>
      <div className="min-h-0 flex-1">
        {announcing ? <Announcements /> : <Messaging />}
      </div>
    </div>
  );
}
