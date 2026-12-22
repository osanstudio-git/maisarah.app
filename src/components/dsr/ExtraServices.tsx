import { Plus, X } from 'lucide-react';
import { ServiceSelect } from '../common/ServicePicker';
import TaxPeriodFields from '../common/TaxPeriodFields';
import { NumericInput } from '../common/NumericInput';
import { taxServiceKind, defaultTaxYear } from '../../utils/taxPeriod';
import { extrasTotal, newExtraService, type ExtraService } from '../../utils/dsrGroup';

interface Props {
  isAr: boolean;
  preferDept?: string;
  extras: ExtraService[];
  onChange: (next: ExtraService[]) => void;
  /** Amount of the first service (the form's Amount field) */
  firstAmount: number;
  error?: string;
}

/**
 * "+ Add another service": more services paid in the same payment. Each one keeps its own amount;
 * the total of all of them is shown. Nothing is shown but the button until it is pressed.
 */
export default function ExtraServices({ isAr, preferDept, extras, onChange, firstAmount, error }: Props) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const set = (key: string, change: Partial<ExtraService>) => onChange(extras.map(x => (x.key === key ? { ...x, ...change } : x)));
  const add = () => onChange([...extras, newExtraService()]);

  if (!extras.length) {
    return (
      <div className="col-span-2">
        <button
          type="button"
          onClick={add}
          className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-gray-300 px-3 py-2.5 text-xs font-bold text-gray-600 hover:border-[#A11212] hover:text-[#A11212]"
        >
          <Plus size={14} />{L('Add another service (paid together)', 'إضافة خدمة أخرى (دفعة واحدة)')}
        </button>
      </div>
    );
  }

  const total = Number(((Number(firstAmount) || 0) + extrasTotal(extras)).toFixed(3));

  return (
    <div data-field="extra_services" tabIndex={-1} className={`col-span-2 space-y-3 rounded-xl border p-3 ${error ? 'border-red-400 bg-red-50/30' : 'border-gray-200 bg-gray-50/60'}`}>
      <div>
        <p className="text-xs font-bold text-gray-800">{L('Other services in this payment', 'خدمات أخرى في هذه الدفعة')}</p>
        <p className="text-[11px] text-gray-500">
          {L('One payment and one invoice. Each service is saved under its own department, with its own amount.', 'دفعة واحدة وفاتورة واحدة. تُحفظ كل خدمة في قسمها وبمبلغها.')}
        </p>
      </div>

      {extras.map((x, i) => (
        <div key={x.key} className="grid grid-cols-2 gap-3 rounded-lg border border-gray-200 bg-white p-3">
          <div className="col-span-2 flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-gray-500">{L(`Service ${i + 2}`, `الخدمة ${i + 2}`)}</span>
            <button
              type="button"
              onClick={() => onChange(extras.filter(e => e.key !== x.key))}
              aria-label={L(`Remove service ${i + 2}`, `إزالة الخدمة ${i + 2}`)}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-600"
            >
              <X size={15} />
            </button>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label className="mb-1 block font-semibold text-gray-700">{L('Service *', 'الخدمة *')}</label>
            <ServiceSelect
              isAr={isAr}
              preferDept={preferDept}
              value={x.service === '__custom__' ? '' : x.service}
              onChange={service => {
                const kind = taxServiceKind(service);
                set(x.key, { service, tax_year: kind ? x.tax_year || defaultTaxYear(kind) : '', tax_quarters: kind === 'vat' ? x.tax_quarters : [] });
              }}
            />
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label className="mb-1 block font-semibold text-gray-700">{L('Amount (OMR) *', 'المبلغ (ر.ع) *')}</label>
            <NumericInput
              step="0.001"
              min="0"
              value={x.amount}
              onValueChange={amount => set(x.key, { amount })}
              placeholder="0.000"
              aria-label={L(`Amount of service ${i + 2}`, `مبلغ الخدمة ${i + 2}`)}
              className="w-full rounded-xl border border-gray-200 bg-gray-50 p-2.5 font-bold text-blue-700 outline-none focus:border-red-700"
            />
          </div>
          <TaxPeriodFields
            isAr={isAr}
            service={x.service}
            year={x.tax_year}
            quarters={x.tax_quarters}
            onChange={v => set(x.key, v)}
          />
        </div>
      ))}

      <button type="button" onClick={add} className="inline-flex cursor-pointer items-center gap-1 text-xs font-bold text-[#A11212] hover:underline">
        <Plus size={13} />{L('Add another service', 'إضافة خدمة أخرى')}
      </button>

      {error && <p className="text-[11px] font-bold text-red-600">{error}</p>}

      <div className="flex items-center justify-between rounded-lg bg-white px-3 py-2 text-xs">
        <span className="text-gray-600">
          {L('First service', 'الخدمة الأولى')} {(Number(firstAmount) || 0).toFixed(3)} + {L('others', 'الأخرى')} {extrasTotal(extras).toFixed(3)}
        </span>
        <span className="font-black text-gray-900">{L('Total', 'الإجمالي')}: OMR {total.toFixed(3)}</span>
      </div>
    </div>
  );
}
