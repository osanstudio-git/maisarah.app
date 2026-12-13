import React from 'react';
import { Download, Eye, FileText, Trash2 } from 'lucide-react';

const iconButton = 'cursor-pointer rounded-lg p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-40';

/** One file in a list, with the same buttons everywhere */
export default function FileRow({ title, detail, badge, shared, onShare, onView, onDownload, onDelete, isAr, children }: {
  title: string;
  detail?: string;
  badge?: React.ReactNode;
  shared?: boolean;
  /** Absent where sharing does not apply */
  onShare?: (shared: boolean) => void;
  onView?: () => void;
  onDownload?: () => void;
  onDelete?: () => void;
  isAr: boolean;
  /** Extra controls, placed before the buttons */
  children?: React.ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <FileText size={18} className={onDownload ? 'shrink-0 text-gray-500' : 'shrink-0 text-gray-300'} />
      <div className="min-w-[10rem] flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-gray-900">
          <bdi className="break-all">{title}</bdi>
          {badge}
        </p>
        {detail && <p className="break-all text-xs text-gray-500">{detail}</p>}
      </div>
      {children}
      {onShare && (
        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-gray-600">
          <input type="checkbox" className="accent-[#A11212]" checked={!!shared} onChange={e => onShare(e.target.checked)} />
          {isAr ? 'يراه العميل' : 'Client can see'}
        </label>
      )}
      <div className="flex items-center">
        {onView && <button type="button" className={iconButton} onClick={onView} title={isAr ? 'معاينة' : 'View'} aria-label={isAr ? 'معاينة' : 'View'}><Eye size={16} /></button>}
        {onDownload && <button type="button" className={iconButton} onClick={onDownload} title={isAr ? 'تنزيل' : 'Download'} aria-label={isAr ? 'تنزيل' : 'Download'}><Download size={16} /></button>}
        {onDelete && <button type="button" className={`${iconButton} hover:text-red-700`} onClick={onDelete} title={isAr ? 'حذف' : 'Delete'} aria-label={isAr ? 'حذف' : 'Delete'}><Trash2 size={16} /></button>}
      </div>
    </li>
  );
}
