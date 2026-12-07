interface DraftBannerProps {
  label: string;
  isAr: boolean;
  onRestore: () => void;
  onDiscard: () => void;
}

export function DraftBanner({ label, isAr, onRestore, onDiscard }: DraftBannerProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
      <span>
        {isAr ? 'لديك إدخال غير محفوظ' : 'You have an unsaved entry'}
        {label ? <strong> · {label}</strong> : null}
      </span>
      <span className="flex gap-2">
        <button type="button" onClick={onRestore} className="rounded-md bg-amber-600 px-2.5 py-1 font-semibold text-white hover:bg-amber-700 cursor-pointer">
          {isAr ? 'استعادة' : 'Restore'}
        </button>
        <button type="button" onClick={onDiscard} className="rounded-md border border-amber-300 px-2.5 py-1 font-semibold hover:bg-amber-100 cursor-pointer">
          {isAr ? 'تجاهل' : 'Discard'}
        </button>
      </span>
    </div>
  );
}
