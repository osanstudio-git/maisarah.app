import type { ReactNode } from 'react';
import { getDepartmentById } from '../../config/departments';
import { leaveTypeName } from '../../utils/leave';
import { change, monthBefore, monthTitle, type Figures, type Manual } from '../../utils/officeReport';
import { OLD_DAYS } from '../../utils/workAge';

/** The printed report: six A4 pages */
export default function OfficeReportPages({ month, figures: f, manual: m, isAr }: {
  month: string;
  figures: Figures;
  manual: Manual;
  isAr: boolean;
}) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const omr = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  const now = monthTitle(month, isAr);
  const before = monthTitle(monthBefore(month), isAr);
  const typed = (v: string) => v.trim() || '—';
  const lines = (v: string) => v.split('\n').map(line => line.trim()).filter(Boolean);
  /** A spot the manager types into. The editor highlights it through data-field */
  const spot = (key: keyof Manual, value: ReactNode, inline = false) => (
    <span data-field={key} className={inline ? 'inline-block min-w-[1em]' : 'block min-h-[1em]'}>{value}</span>
  );
  const cell = (key: keyof Manual) => spot(key, typed(String(m[key])));
  const department = (id: string) => {
    const found = id ? getDepartmentById(id) : undefined;
    return found ? (isAr ? found.name_ar || found.name : found.name) : L('No department', 'بدون قسم');
  };

  const page = (number: number, title: string, children: ReactNode) => (
    <section className="office-report-page mx-auto mb-6 flex min-h-[296mm] w-[210mm] flex-col bg-white p-[14mm] text-gray-900 shadow-xl">
      <header className="mb-5 flex items-center justify-between border-b-2 border-[#A11212] pb-3">
        <div className="flex items-center gap-3">
          <img src="/logo.png" alt="" className="h-9 w-14 object-cover" />
          <div>
            <p className="text-xs font-bold">{L('Maisarah Financial Consulting & Auditing', 'ميسرة للاستشارات المالية والتدقيق')}</p>
            <p className="text-[10px] text-gray-500">{L('Monthly Office Performance Report', 'تقرير أداء المكتب الشهري')} · {now}</p>
          </div>
        </div>
        <p className="text-[10px] text-gray-400">MSR-MOPR-{month}</p>
      </header>
      <h2 className="mb-4 text-base font-bold text-[#A11212]">{title}</h2>
      <div className="flex-1 space-y-5">{children}</div>
      <footer className="mt-4 flex justify-between border-t border-gray-200 pt-2 text-[9px] text-gray-400">
        <span>{L('Confidential. For internal management only.', 'سري. للإدارة الداخلية فقط.')}</span>
        <span>{L(`Page ${number} of 6`, `الصفحة ${number} من 6`)}</span>
      </footer>
    </section>
  );

  const table = (heads: string[], rows: ReactNode[][], empty = L('Nothing recorded.', 'لا توجد سجلات.')) => (
    <table className="w-full border-collapse text-[11px]">
      <thead>
        <tr className="bg-gray-100">
          {heads.map(h => <th key={h} className="border border-gray-200 px-2 py-1.5 text-start font-semibold">{h}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            {row.map((cell, j) => <td key={j} className="border border-gray-200 px-2 py-1.5 align-top">{cell}</td>)}
          </tr>
        ))}
        {!rows.length && <tr><td colSpan={heads.length} className="border border-gray-200 px-2 py-3 text-center text-gray-400">{empty}</td></tr>}
      </tbody>
    </table>
  );

  const block = (title: string, children: ReactNode) => (
    <div>
      <h3 className="mb-1.5 text-xs font-bold">{title}</h3>
      {children}
    </div>
  );

  const note = (key: keyof Manual, title: string, text: string) => block(title, (
    <div data-field={key} className="min-h-[48px] rounded-md border border-gray-200 p-3 text-[11px] leading-relaxed">
      {lines(text).length ? lines(text).map((line, i) => <p key={i}>• {line}</p>) : <p className="text-gray-400">—</p>}
    </div>
  ));

  const compare = (label: string, a: number, b: number, format: (v: number) => string = String) => [label, format(a), format(b), change(a, b)];
  const compareHeads = [L('Measure', 'المؤشر'), now, before, L('Change', 'التغير')];
  const leaveDaysTotal = f.leave.reduce((total, l) => total + l.days, 0);

  return (
    <div dir={isAr ? 'rtl' : 'ltr'}>
      {page(1, L('1. Executive summary', '١. الملخص التنفيذي'), (
        <>
          <p className="text-[11px] text-gray-600">
            {L('Prepared by: ', 'إعداد: ')}<strong>{spot('preparedBy', typed(m.preparedBy), true)}</strong>
            {L(' · Presented to: ', ' · يُرفع إلى: ')}<strong>{spot('presentedTo', typed(m.presentedTo), true)}</strong>
          </p>
          {table(compareHeads, [
            compare(L('Money received (OMR)', 'المبالغ المستلمة (ر.ع)'), f.sales.received, f.salesBefore.received, omr),
            compare(L('Office income after gov fees (OMR)', 'دخل المكتب بعد الرسوم (ر.ع)'), f.sales.income, f.salesBefore.income, omr),
            compare(L('Jobs completed', 'الأعمال المنجزة'), f.jobsDone, f.jobsDoneBefore),
            compare(L('New clients', 'العملاء الجدد'), f.newClients, f.newClientsBefore),
            [L('Staff', 'الموظفون'), f.staff, '—', '—'],
          ])}
          {note('achievements', L('Key achievements', 'أهم الإنجازات'), m.achievements)}
          {note('challenges', L('Key challenges and their impact', 'أهم التحديات وأثرها'), m.challenges)}
        </>
      ))}

      {page(2, L('2. Sales and collections', '٢. المبيعات والتحصيل'), (
        <>
          {table(compareHeads, [
            compare(L('New sales made (OMR)', 'المبيعات الجديدة (ر.ع)'), f.sales.newSales, f.salesBefore.newSales, omr),
            compare(L('Number of new sales', 'عدد المبيعات الجديدة'), f.sales.newSalesCount, f.salesBefore.newSalesCount),
            compare(L('Money received (OMR)', 'المبالغ المستلمة (ر.ع)'), f.sales.received, f.salesBefore.received, omr),
            compare(L('Government fees (OMR)', 'الرسوم الحكومية (ر.ع)'), f.sales.govFees, f.salesBefore.govFees, omr),
            compare(L('Office income (OMR)', 'دخل المكتب (ر.ع)'), f.sales.income, f.salesBefore.income, omr),
          ])}
          <p className="text-[11px]">
            {L('Still to collect (as of today, on sales up to the end of this month): ', 'المبالغ المتبقية للتحصيل (حتى اليوم، على مبيعات حتى نهاية الشهر): ')}
            <strong>{omr(f.toCollect)} {L('OMR', 'ر.ع')}</strong>
          </p>
          {block(L('Money received by service (OMR)', 'المبالغ المستلمة حسب الخدمة (ر.ع)'), table(
            [L('Service', 'الخدمة'), now, before, L('Change', 'التغير')],
            f.services.map(s => [s.name, omr(s.now), omr(s.before), change(s.now, s.before)]),
          ))}
          {note('salesNotes', L('Reasons for changes and collection plan', 'أسباب التغيرات وخطة التحصيل'), m.salesNotes)}
        </>
      ))}

      {page(3, L('3. Staff and work', '٣. الموظفون والعمل'), (
        <>
          {block(L('Human resources', 'الموارد البشرية'), table([L('Measure', 'المؤشر'), L('This month', 'هذا الشهر'), L('Details', 'التفاصيل')], [
            [L('Staff', 'الموظفون'), f.staff, ''],
            [L('New staff', 'موظفون جدد'), f.newStaff.length, f.newStaff.join(', ') || '—'],
            [L('Staff who left', 'المغادرون'), '—', cell('departures')],
            [L('Approved leave (days)', 'الإجازات المعتمدة (أيام)'), leaveDaysTotal, f.leave.slice(0, 6).map(l => `${l.name}: ${leaveTypeName(l.type, isAr)} (${l.days})`).join(', ') + (f.leave.length > 6 ? ` +${f.leave.length - 6}` : '') || '—'],
            [L('Late arrivals', 'مرات التأخير'), f.attendanceRecords ? f.lateArrivals : '—', f.attendanceRecords ? L(`Out of ${f.attendanceRecords} recorded days`, `من ${f.attendanceRecords} يوم مسجل`) : L('No attendance recorded', 'لا يوجد حضور مسجل')],
            [L('Training', 'التدريب'), '—', cell('training')],
            [L('Staffing needs', 'احتياجات التوظيف'), '—', cell('staffingNeeds')],
          ]))}
          {block(L('Work by department', 'العمل حسب القسم'), table(
            [L('Department', 'القسم'), L('Completed', 'منجز'), L('Open at month end', 'مفتوح نهاية الشهر'), L(`Open over ${OLD_DAYS} days`, `مفتوح أكثر من ${OLD_DAYS} يوماً`)],
            f.departments.map(d => [department(d.id), d.done, d.open, d.old]),
          ))}
          {note('workNotes', L('Reasons for delays and action taken', 'أسباب التأخير والإجراء المتخذ'), m.workNotes)}
          {note('quality', L('Quality and review findings', 'الجودة وملاحظات المراجعة'), m.quality)}
        </>
      ))}

      {page(4, L('4. Clients, marketing and sales', '٤. العملاء والتسويق والمبيعات'), (
        <>
          {block(L('Client satisfaction', 'رضا العملاء'), table([L('Measure', 'المؤشر'), L('Result', 'النتيجة')], [
            [L('Clients asked for a rating', 'العملاء الذين طُلب تقييمهم'), cell('surveyed')],
            [L('Responses received', 'الردود المستلمة'), cell('responses')],
            [L('Average rating out of 5', 'متوسط التقييم من ٥'), cell('rating')],
            [L('Complaints received', 'الشكاوى المستلمة'), cell('complaints')],
            [L('Complaints closed', 'الشكاوى المغلقة'), cell('complaintsClosed')],
            [L('Clients who renewed', 'العملاء الذين جددوا'), cell('renewed')],
            [L('Clients who left', 'العملاء المنسحبون'), cell('withdrawn')],
            [L('Why they left', 'أسباب الانسحاب'), cell('withdrawReasons')],
          ]))}
          {block(L('Marketing and sales', 'التسويق والمبيعات'), table([L('Measure', 'المؤشر'), L('Result', 'النتيجة')], [
            [L('Marketing calls', 'المكالمات التسويقية'), cell('calls')],
            [L('Visits and meetings', 'الزيارات والاجتماعات'), cell('meetings')],
            [L('New leads recorded', 'الفرص الجديدة المسجلة'), f.newLeads],
            [L('Quotations sent', 'عروض الأسعار المرسلة'), `${f.quotations} (${omr(f.quotationsValue)} ${L('OMR', 'ر.ع')})`],
            [L('Quotations accepted', 'عروض الأسعار المقبولة'), `${f.accepted} (${omr(f.acceptedValue)} ${L('OMR', 'ر.ع')})`],
            [L('New clients', 'العملاء الجدد'), f.newClients],
            [L('Marketing cost (OMR)', 'تكلفة التسويق (ر.ع)'), cell('marketingCost')],
            [L('Where new clients came from', 'مصادر العملاء الجدد'), cell('sources')],
          ]))}
        </>
      ))}

      {page(5, L('5. Brand identity and corporate presence', '٥. الهوية المؤسسية والتواجد المهني'), (
        <>
          <div data-field='brand'>{table(
            [L('Item', 'البند'), L('What was achieved', 'ما تم إنجازه'), L('Notes', 'ملاحظات')],
            m.brand.filter(b => b.item.trim() || b.done.trim()).map(b => [b.item, b.done, b.notes]),
          )}</div>
          {note('improvements', L('Improvements needed', 'التحسينات المطلوبة'), m.improvements)}
        </>
      ))}

      {page(6, L("6. Next month's plan and decisions", '٦. خطة الشهر القادم والقرارات المطلوبة'), (
        <>
          <div data-field='actions'>{table(
            [L('Priority and action', 'الأولوية والإجراء'), L('Target outcome', 'النتيجة المستهدفة'), L('Responsible', 'المسؤول'), L('Deadline', 'الموعد'), L('Support or decision needed', 'الدعم أو القرار المطلوب')],
            m.actions.filter(a => a.action.trim()).map(a => [a.action, a.outcome, a.who, a.when, a.support]),
          )}</div>
          {note('ceoComments', L("CEO's comments and decisions", 'ملاحظات وقرارات الرئيس التنفيذي'), m.ceoComments)}
          <div className="grid grid-cols-2 gap-10 pt-10 text-[11px]">
            {([[L('Prepared by', 'إعداد'), 'preparedBy'], [L('Approved by (CEO)', 'اعتماد (الرئيس التنفيذي)'), 'presentedTo']] as const).map(([label, key]) => (
              <div key={label}>
                <p className="text-gray-500">{label}</p>
                <p data-field={key} className="mb-8 min-h-[1.5em] font-bold">{m[key]}</p>
                <p className="border-t border-gray-400 pt-1 text-gray-500">{L('Signature and date', 'التوقيع والتاريخ')}</p>
              </div>
            ))}
          </div>
        </>
      ))}
    </div>
  );
}
