import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  Building2,
  ClipboardCheck,
  Landmark,
  MessageCircle,
  Receipt,
  Repeat,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ServiceDetailModal, type CatalogServiceItem } from './ServiceDetailModal';
import { useWhatsAppRouter } from '../../hooks/useWhatsAppRouter';
import { clientDepartments } from '../../config/clientServices';

const DEPT_ICON: Record<string, React.FC<{ size?: number; className?: string }>> = {
  tax_vat: Receipt,
  income_tax: Landmark,
  bookkeeping: BookOpen,
  audit: ClipboardCheck,
  consultancy: Briefcase,
  liquidation: Building2,
};

interface ServicesCatalogGridProps {
  onServiceSelect?: (service: CatalogServiceItem) => void;
  showCategoryFilters?: boolean;
  limit?: number;
  initialCategory?: string;
  className?: string;
}

/** "Our services": the office's departments and services, grouped and searchable, in English and Arabic */
export const ServicesCatalogGrid: React.FC<ServicesCatalogGridProps> = ({
  onServiceSelect,
  showCategoryFilters = true,
  limit,
  initialCategory = 'all',
  className = '',
}) => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const { routeWhatsApp } = useWhatsAppRouter();

  const departments = useMemo(() => clientDepartments(), []);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(departments.some(d => d.id === initialCategory) ? initialCategory : 'all');
  const [open, setOpen] = useState<CatalogServiceItem | null>(null);

  const total = departments.reduce((n, d) => n + d.services.length, 0);

  const shown = useMemo(() => {
    const q = query.toLowerCase().trim();
    let left = limit || Infinity;
    return departments
      .filter(d => selected === 'all' || d.id === selected || !!q)
      .map(d => {
        const services = d.services.filter(s => !q || [s.name_en, s.name_ar, s.description_en, s.description_ar, d.name_en, d.name_ar]
          .some(t => t.toLowerCase().includes(q)));
        const kept = services.slice(0, left);
        left -= kept.length;
        return { ...d, services: kept };
      })
      .filter(d => d.services.length > 0);
  }, [departments, selected, query, limit]);

  const openService = (service: CatalogServiceItem) => {
    setOpen(service);
    onServiceSelect?.(service);
  };

  const ask = (e: React.MouseEvent, service: CatalogServiceItem) => {
    e.stopPropagation();
    routeWhatsApp({ serviceId: service.id, serviceName: isAr ? service.name_ar : service.name_en, mode: 'presales' });
  };

  const tab = (id: string, label: string, count: number) => {
    const active = selected === id && !query;
    return (
      <button
        key={id}
        type="button"
        onClick={() => { setSelected(id); setQuery(''); }}
        aria-pressed={active}
        className={`flex shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
          active ? 'bg-[#A11212] text-white' : 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
        }`}
      >
        {label}
        <span className={`rounded-full px-1.5 text-[10px] ${active ? 'bg-white/20' : 'bg-gray-100 text-gray-500'}`}>{count}</span>
      </button>
    );
  };

  return (
    <div className={`space-y-6 ${className}`} dir={isAr ? 'rtl' : 'ltr'}>
      <div className="space-y-3">
        <div className="relative max-w-md">
          <Search size={16} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={L('Search services (VAT, audit, CR...)', 'ابحث عن خدمة (القيمة المضافة، تدقيق، سجل...)')}
            aria-label={L('Search services', 'البحث في الخدمات')}
            className="w-full rounded-xl border border-gray-200 bg-white py-2.5 pe-9 ps-10 text-sm text-gray-800 outline-none placeholder:text-gray-400 focus:border-[#A11212] focus:ring-2 focus:ring-[#A11212]/10"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label={L('Clear search', 'مسح البحث')} className="absolute end-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
              <X size={14} />
            </button>
          )}
        </div>

        {showCategoryFilters && (
          <div className="no-scrollbar flex max-w-full snap-x items-center gap-1.5 overflow-x-auto pb-1">
            {tab('all', L('All services', 'كل الخدمات'), total)}
            {departments.map(d => tab(d.id, isAr ? d.name_ar : d.name_en, d.services.length))}
          </div>
        )}
      </div>

      {shown.length === 0 ? (
        <div className="space-y-2 rounded-2xl border border-gray-200 bg-white p-10 text-center">
          <Sparkles size={32} className="mx-auto text-gray-300" />
          <p className="text-sm font-bold text-gray-800">{L('No matching services', 'لا توجد خدمات مطابقة')}</p>
          <p className="text-xs text-gray-500">{L('Try another word, or ask us on WhatsApp.', 'جرّب كلمة أخرى، أو اسألنا عبر واتساب.')}</p>
        </div>
      ) : (
        shown.map(dept => {
          const Icon = DEPT_ICON[dept.id] || Briefcase;
          return (
            <section key={dept.id} aria-labelledby={`dept-${dept.id}`} className="space-y-3">
              <header className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#A11212]/10 text-[#A11212]">
                  <Icon size={20} />
                </span>
                <div className="min-w-0">
                  <h2 id={`dept-${dept.id}`} className="text-base font-bold text-gray-900">
                    {isAr ? dept.name_ar : dept.name_en}
                    <span className="ms-2 text-xs font-medium text-gray-400">{L(`${dept.services.length} services`, `${dept.services.length} خدمات`)}</span>
                  </h2>
                  <p className="text-xs leading-relaxed text-gray-500">{isAr ? dept.intro_ar : dept.intro_en}</p>
                </div>
              </header>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {dept.services.map(service => {
                  const title = isAr ? service.name_ar : service.name_en;
                  const often = isAr ? service.how_often_ar : service.how_often_en;
                  return (
                    <article
                      key={service.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => openService(service)}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openService(service); } }}
                      className="group flex cursor-pointer flex-col justify-between rounded-2xl border border-gray-200 bg-white p-4 transition hover:border-[#A11212]/40 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[#A11212]/30"
                    >
                      <div>
                        <h3 className="text-sm font-bold text-gray-900 group-hover:text-[#A11212]">{title}</h3>
                        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-gray-500">{isAr ? service.description_ar : service.description_en}</p>
                      </div>
                      <div className="mt-4 flex items-center justify-between gap-2 border-t border-gray-100 pt-3">
                        {often ? (
                          <span className="inline-flex min-w-0 items-center gap-1 truncate text-[11px] font-medium text-gray-500">
                            <Repeat size={12} className="shrink-0" />{often}
                          </span>
                        ) : <span />}
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={e => ask(e, service)}
                            title={L('Ask on WhatsApp', 'اسأل عبر واتساب')}
                            aria-label={L(`Ask about ${title} on WhatsApp`, `اسأل عن ${title} عبر واتساب`)}
                            className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                          >
                            <MessageCircle size={16} />
                          </button>
                          <span className="flex min-h-[36px] items-center gap-1 rounded-lg bg-gray-100 px-3 text-[11px] font-bold text-gray-700 group-hover:bg-[#A11212] group-hover:text-white">
                            {L('Details', 'التفاصيل')}
                            <ArrowRight size={12} className={isAr ? 'rotate-180' : ''} />
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })
      )}

      <ServiceDetailModal service={open} isOpen={!!open} onClose={() => setOpen(null)} />
    </div>
  );
};
