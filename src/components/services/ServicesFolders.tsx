import React, { useMemo, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, ClipboardCheck, Receipt, Search, Sparkles, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { clientDepartments } from '../../config/clientServices';
import { useClientAccount } from '../../hooks/useClientAccount';
import { DeptArt } from './DeptArt';
import { ServiceCard } from './ServicesCatalogGrid';
import { ServiceDetailModal, type CatalogServiceItem } from './ServiceDetailModal';

/** Each department's folder: the darker back with its tab, and the lighter front */
const FOLDER: Record<string, { front: string; back: string; text: string; card: string }> = {
  tax_vat: { front: 'bg-[#A11212]', back: 'bg-[#6f0c0c]', text: 'text-white', card: 'bg-red-50 ring-red-100' },
  income_tax: { front: 'bg-amber-400', back: 'bg-amber-600', text: 'text-gray-900', card: 'bg-amber-50 ring-amber-100' },
  bookkeeping: { front: 'bg-sky-700', back: 'bg-sky-900', text: 'text-white', card: 'bg-sky-50 ring-sky-100' },
  audit: { front: 'bg-emerald-700', back: 'bg-emerald-900', text: 'text-white', card: 'bg-emerald-50 ring-emerald-100' },
  consultancy: { front: 'bg-violet-600', back: 'bg-violet-800', text: 'text-white', card: 'bg-violet-50 ring-violet-100' },
  liquidation: { front: 'bg-slate-700', back: 'bg-slate-900', text: 'text-white', card: 'bg-slate-100 ring-slate-200' },
};
const folderOf = (id: string) => FOLDER[id] || FOLDER.liquidation;
const tinted = (id: string) => `rounded-[26px] ring-1 shadow-[0_2px_10px_rgba(16,24,40,0.05)] ${folderOf(id).card}`;

/** The services page in the portal: a dark welcome, the departments as folders, and each folder's services as cards */
export const ServicesFolders: React.FC = () => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const navigate = useNavigate();
  const { contactName, displayName } = useClientAccount();
  const departments = useMemo(() => clientDepartments(), []);
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<CatalogServiceItem | null>(null);

  const current = departments.find(d => d.id === params.get('dept'));
  const total = departments.reduce((n, d) => n + d.services.length, 0);
  const firstName = (contactName || displayName || '').trim().split(/\s+/)[0];

  const toTop = () => document.querySelector('main')?.scrollTo({ top: 0 });
  const openFolder = (id: string) => {
    setQuery('');
    setParams({ dept: id });
    toTop();
  };
  const backToFolders = () => {
    // Opening a folder added a step to the history, so Back on the phone and this button do the same
    if ((window.history.state?.idx ?? 0) > 0) navigate(-1);
    else setParams({}, { replace: true });
    toTop();
  };

  const found = useMemo(() => {
    const q = query.toLowerCase().trim();
    if (!q) return [];
    return departments
      .map(d => ({ ...d, services: d.services.filter(s => [s.name_en, s.name_ar, s.description_en, s.description_ar, d.name_en, d.name_ar].some(t => t.toLowerCase().includes(q))) }))
      .filter(d => d.services.length > 0);
  }, [departments, query]);

  const cards = (deptId: string, services: CatalogServiceItem[]) => (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {services.map((service, index) => (
        <ServiceCard key={service.id} service={service} dept={deptId} index={index} onOpen={setOpen} surface={tinted(deptId)} />
      ))}
    </div>
  );

  // The words in the welcome that open a folder straight away
  const quick = [
    { id: 'tax_vat', icon: Receipt, label: L('VAT', 'الضريبة') },
    { id: 'audit', icon: ClipboardCheck, label: L('an audit', 'التدقيق') },
    { id: 'bookkeeping', icon: BookOpen, label: L('bookkeeping', 'مسك الدفاتر') },
  ].filter(q => departments.some(d => d.id === q.id));
  const quickWord = (q: typeof quick[number]) => (
    <button
      key={q.id}
      type="button"
      onClick={() => openFolder(q.id)}
      className="mx-0.5 inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/10 px-3 align-middle text-white ring-1 ring-white/15 transition-colors hover:bg-white/20 active:opacity-70"
    >
      <q.icon size={17} className="text-[#ff8a8a]" />{q.label}
    </button>
  );

  const Back = isAr ? ChevronRight : ChevronLeft;

  if (current) {
    const f = folderOf(current.id);
    return (
      <div className="mx-auto max-w-6xl space-y-5" dir={isAr ? 'rtl' : 'ltr'}>
        <button
          type="button"
          onClick={backToFolders}
          className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-white px-4 text-sm font-semibold text-gray-800 shadow-sm ring-1 ring-black/[0.06] active:opacity-60"
        >
          <Back size={17} />{L('All services', 'كل الخدمات')}
        </button>
        <header className={`sheet-up relative overflow-hidden rounded-[28px] p-5 sm:p-6 ${f.front} ${f.text}`}>
          <div className="flex items-center gap-4">
            <span className="rounded-[20px] bg-white/95 p-1 shadow-sm"><DeptArt dept={current.id} size={60} /></span>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider opacity-80">{L(`${current.services.length} services`, `${current.services.length} خدمات`)}</p>
              <h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">{isAr ? current.name_ar : current.name_en}</h1>
            </div>
          </div>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed opacity-90">{isAr ? current.intro_ar : current.intro_en}</p>
        </header>
        {cards(current.id, current.services)}
        <ServiceDetailModal service={open} isOpen={!!open} onClose={() => setOpen(null)} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6" dir={isAr ? 'rtl' : 'ltr'}>
      {/* The dark welcome */}
      <section className="relative overflow-hidden rounded-[30px] bg-gray-950 p-5 text-white sm:p-8">
        <span aria-hidden className="absolute -end-10 -top-10 h-40 w-40 rounded-full bg-[#A11212]/40 blur-3xl" />
        <div className="relative">
          <div className="flex items-start justify-between gap-3">
            <h1 className="text-4xl font-black tracking-tight sm:text-5xl">{L('Services', 'الخدمات')}</h1>
            <p className="mt-2 flex shrink-0 items-center gap-1.5 text-xs text-white/60">
              <span className="h-2 w-2 rounded-full bg-[#ff5a5a]" />{L(`${total} services`, `${total} خدمة`)}
            </p>
          </div>
          <p className="mt-4 max-w-3xl text-xl font-semibold leading-[2.6rem] text-white/50 sm:text-2xl sm:leading-[3rem]">
            {firstName ? L(`Hi ${firstName}, `, `مرحباً ${firstName}، `) : ''}
            {L('what do you need today?', 'ماذا تحتاج اليوم؟')}{' '}
            {quick.map((q, i) => (
              <React.Fragment key={q.id}>
                {i > 0 && (i === quick.length - 1 ? L(' or ', ' أو ') : isAr ? '، ' : ', ')}
                {quickWord(q)}
              </React.Fragment>
            ))}
          </p>
          <div className="relative mt-5 md:max-w-md">
            <Search size={16} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-white/50" />
            <input
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={L('Search services (VAT, audit, CR...)', 'ابحث عن خدمة (القيمة المضافة، تدقيق، سجل...)')}
              aria-label={L('Search services', 'البحث في الخدمات')}
              className="w-full rounded-2xl border-0 bg-white/10 py-3 pe-10 ps-10 text-white outline-none ring-1 ring-white/15 placeholder:text-white/50 focus:bg-white/15 focus:ring-white/40"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} aria-label={L('Clear search', 'مسح البحث')} className="absolute end-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-xl text-white/60 hover:text-white">
                <X size={15} />
              </button>
            )}
          </div>
        </div>
      </section>

      {query.trim() ? (
        found.length === 0 ? (
          <div className="space-y-2 rounded-[26px] bg-white p-10 text-center ring-1 ring-black/[0.06]">
            <Sparkles size={32} className="mx-auto text-gray-300" />
            <p className="text-sm font-bold text-gray-800">{L('No matching services', 'لا توجد خدمات مطابقة')}</p>
            <p className="text-xs text-gray-500">{L('Try another word, or ask us on WhatsApp.', 'جرّب كلمة أخرى، أو اسألنا عبر واتساب.')}</p>
          </div>
        ) : (
          found.map(d => (
            <section key={d.id} className="space-y-3">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-gray-900">
                <DeptArt dept={d.id} size={36} />{isAr ? d.name_ar : d.name_en}
              </h2>
              {cards(d.id, d.services)}
            </section>
          ))
        )
      ) : (
        <section aria-label={L('Departments', 'الأقسام')}>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-xl font-black tracking-tight text-gray-900">{L('Departments', 'الأقسام')}</h2>
            <p className="text-sm text-gray-500">{L(`${departments.length} folders`, `${departments.length} أقسام`)}</p>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:gap-x-5 lg:grid-cols-3">
            {departments.map((d, index) => {
              const f = folderOf(d.id);
              const name = isAr ? d.name_ar : d.name_en;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => openFolder(d.id)}
                  aria-label={L(`${name}, ${d.services.length} services`, `${name}، ${d.services.length} خدمات`)}
                  style={{ '--i': index } as React.CSSProperties}
                  className="rise-in group relative block h-[176px] w-full text-start transition-transform duration-150 active:scale-[0.97] sm:h-[200px]"
                >
                  {/* Back of the folder, with its tab */}
                  <span aria-hidden className={`absolute start-0 top-0 h-8 w-[46%] rounded-t-[16px] ${f.back}`} />
                  <span aria-hidden className={`absolute inset-x-0 bottom-0 top-4 rounded-[22px] rounded-ss-none ${f.back}`} />
                  {/* Papers inside, one with the department's drawing */}
                  <span aria-hidden className="absolute end-5 top-7 h-20 w-[58%] rotate-[7deg] rounded-xl bg-white/80 shadow-sm transition-transform duration-300 group-hover:-translate-y-1.5" />
                  <span aria-hidden className="absolute start-4 top-6 flex h-24 w-[62%] -rotate-[4deg] items-start justify-start rounded-xl bg-white p-2 shadow-md transition-transform duration-300 group-hover:-translate-y-2.5 sm:w-[54%]">
                    <DeptArt dept={d.id} size={46} />
                  </span>
                  {/* Front of the folder */}
                  <span className={`absolute inset-x-0 bottom-0 flex h-[56%] flex-col justify-end rounded-[22px] p-3.5 shadow-[0_-6px_16px_rgba(0,0,0,0.12)] sm:p-4 ${f.front} ${f.text}`}>
                    <span className="line-clamp-2 text-[15px] font-extrabold leading-tight sm:text-base">{name}</span>
                    <span className="mt-0.5 text-xs font-medium opacity-80">{L(`${d.services.length} services`, `${d.services.length} خدمات`)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <ServiceDetailModal service={open} isOpen={!!open} onClose={() => setOpen(null)} />
    </div>
  );
};

export default ServicesFolders;
