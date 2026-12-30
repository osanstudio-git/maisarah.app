import { DEPARTMENTS } from './departments';
import type { CatalogServiceItem } from '../components/services/ServiceDetailModal';

/**
 * What clients see on "Our services": the same departments and services as the office list
 * (departments.ts), so a client asks for exactly what staff pick in the register and in works.
 * This file only adds the words for clients. A service added in departments.ts shows here too.
 */

/** The departments clients see, in this order */
export const CLIENT_DEPARTMENTS = ['tax_vat', 'income_tax', 'bookkeeping', 'audit', 'consultancy', 'liquidation'] as const;

export const DEPARTMENT_INTRO: Record<string, [string, string]> = {
  tax_vat: ['VAT registration, returns, tax certificates and objections with the Oman Tax Authority.', 'التسجيل في ضريبة القيمة المضافة والإقرارات والشهادات الضريبية والاعتراضات لدى جهاز الضرائب.'],
  income_tax: ['Yearly income tax returns, tax cards and the statements behind them.', 'إقرارات ضريبة الدخل السنوية والبطاقة الضريبية والقوائم المالية اللازمة لها.'],
  bookkeeping: ['Monthly books, reconciliations and financial statements.', 'مسك الدفاتر الشهري والتسويات والقوائم المالية.'],
  audit: ['Independent audits of your accounts, controls and reports.', 'تدقيق مستقل لحساباتك وأنظمة الرقابة والتقارير.'],
  consultancy: ['Studies, plans and advice to start and grow your business.', 'دراسات وخطط واستشارات لبدء نشاطك وتنميته.'],
  liquidation: ['Closing a company, cancelling a CR and government clearances.', 'تصفية الشركات وإلغاء السجل التجاري والبراءات الحكومية.'],
};

const OFTEN = {
  monthly: ['Every month', 'شهرياً'],
  quarterly: ['Every quarter', 'كل ربع سنة'],
  yearly: ['Every year', 'سنوياً'],
  once: ['One time', 'مرة واحدة'],
  needed: ['When you need it', 'عند الحاجة'],
} as const;

const TAX: [string, string] = ['Oman Tax Authority', 'جهاز الضرائب'];
const MOC: [string, string] = ['Ministry of Commerce, Industry and Investment Promotion', 'وزارة التجارة والصناعة وترويج الاستثمار'];
const GOV: [string, string] = ['Government ministries', 'الجهات الحكومية'];

interface Words {
  often: keyof typeof OFTEN;
  authority?: [string, string];
  about: [string, string];
  get: [string[], string[]];
  docs: [string[], string[]];
  deadline?: [string, string];
}

const VAT_DEADLINE: [string, string] = ['Within 30 days after the end of each tax period', 'خلال 30 يوماً من نهاية كل فترة ضريبية'];

/** Keyed by the office name in departments.ts */
const WORDS: Record<string, Words> = {
  // Tax & VAT
  'VAT registration': {
    often: 'once', authority: TAX,
    about: ['We register your business for VAT with the Tax Authority. Registration is required when your yearly sales pass OMR 38,500, and you may register from OMR 19,250.', 'نسجّل منشأتك في ضريبة القيمة المضافة لدى جهاز الضرائب. التسجيل إلزامي إذا تجاوزت مبيعاتك السنوية 38,500 ر.ع، ويمكنك التسجيل اختيارياً من 19,250 ر.ع.'],
    get: [['VAT registration number', 'Registration certificate', 'Guidance for your first VAT return'], ['رقم التسجيل الضريبي', 'شهادة التسجيل', 'إرشادك لأول إقرار ضريبي']],
    docs: [['Commercial registration (CR)', 'Sales for the last 12 months', 'ID of the owner or authorised person', 'Bank account details'], ['السجل التجاري', 'المبيعات لآخر 12 شهراً', 'بطاقة هوية المالك أو المفوّض', 'بيانات الحساب البنكي']],
  },
  'VAT filing': {
    often: 'quarterly', authority: TAX, deadline: VAT_DEADLINE,
    about: ['We prepare and submit your VAT return every quarter, check your sales and purchase invoices, and tell you the amount to pay.', 'نعدّ إقرار ضريبة القيمة المضافة كل ربع سنة ونقدّمه، ونراجع فواتير المبيعات والمشتريات، ونبلغك بالمبلغ المستحق.'],
    get: [['Submitted VAT return', 'Summary of VAT to pay or recover', 'Filing receipt'], ['إقرار ضريبي مقدَّم', 'ملخص الضريبة المستحقة أو المستردة', 'إيصال التقديم']],
    docs: [['Sales invoices for the quarter', 'Purchase and expense invoices', 'Import documents, if any'], ['فواتير المبيعات للربع', 'فواتير المشتريات والمصروفات', 'مستندات الاستيراد إن وجدت']],
  },
  'VAT zero filing': {
    often: 'quarterly', authority: TAX, deadline: VAT_DEADLINE,
    about: ['No sales this quarter? A VAT return is still required. We submit a zero return on time, so you avoid penalties.', 'لا توجد مبيعات في هذا الربع؟ يبقى تقديم الإقرار واجباً. نقدّم لك إقراراً صفرياً في موعده لتتجنب الغرامات.'],
    get: [['Submitted zero return', 'Filing receipt'], ['إقرار صفري مقدَّم', 'إيصال التقديم']],
    docs: [['Confirmation that there were no sales or purchases'], ['تأكيد بعدم وجود مبيعات أو مشتريات']],
  },
  'VAT consultancy': {
    often: 'needed',
    about: ['Answers on how VAT applies to your business: rates, invoices, exempt and zero-rated items, and the VAT you can recover.', 'إجابات حول تطبيق ضريبة القيمة المضافة على نشاطك: النسب والفواتير والسلع المعفاة والخاضعة لنسبة الصفر والضريبة التي يمكنك استردادها.'],
    get: [['Written advice on your question', 'Clear next steps'], ['رأي مكتوب حول سؤالك', 'خطوات واضحة للتنفيذ']],
    docs: [['A short description of your question', 'Related invoices or contracts'], ['وصف مختصر لسؤالك', 'الفواتير أو العقود المتعلقة']],
  },
  'VAT cancellation': {
    often: 'once', authority: TAX,
    about: ['If your business stops, or your sales fall below the limit, we apply to cancel your VAT registration and submit the final return.', 'إذا توقف نشاطك أو انخفضت مبيعاتك عن الحد المطلوب، نقدّم طلب إلغاء التسجيل في ضريبة القيمة المضافة والإقرار الأخير.'],
    get: [['Cancellation application', 'Final VAT return', 'Cancellation confirmation'], ['طلب الإلغاء', 'الإقرار الضريبي الأخير', 'تأكيد الإلغاء']],
    docs: [['Commercial registration (CR)', 'Recent sales figures', 'Reason for cancelling'], ['السجل التجاري', 'أرقام المبيعات الأخيرة', 'سبب الإلغاء']],
  },
  'Tax certificate': {
    often: 'once', authority: TAX,
    about: ['We get your tax certificate from the Tax Authority. It is often asked for in tenders, by banks and in government dealings.', 'نستخرج لك الشهادة الضريبية من جهاز الضرائب، وتُطلب عادةً في المناقصات ومن البنوك وفي التعاملات الحكومية.'],
    get: [['Tax certificate'], ['الشهادة الضريبية']],
    docs: [['Commercial registration (CR)', 'Tax card number', 'Latest filed tax returns'], ['السجل التجاري', 'رقم البطاقة الضريبية', 'آخر الإقرارات الضريبية المقدَّمة']],
  },
  'Renew tax certificate': {
    often: 'needed', authority: TAX,
    about: ['We renew your tax certificate before it expires, so your tenders and bank dealings are not held up.', 'نجدد شهادتك الضريبية قبل انتهائها، حتى لا تتأخر مناقصاتك وتعاملاتك البنكية.'],
    get: [['Renewed tax certificate'], ['الشهادة الضريبية المجددة']],
    docs: [['Current tax certificate', 'Commercial registration (CR)'], ['الشهادة الضريبية الحالية', 'السجل التجاري']],
  },
  'Tax objection': {
    often: 'needed', authority: TAX,
    about: ['If you disagree with a tax assessment or penalty, we prepare and submit a formal objection with the supporting documents. The time to object is short, so send us the letter as soon as you receive it.', 'إذا كنت لا توافق على ربط ضريبي أو غرامة، نعدّ اعتراضاً رسمياً ونقدّمه مع المستندات المؤيدة. مدة الاعتراض قصيرة، فأرسل لنا الخطاب فور استلامه.'],
    get: [['Objection letter', 'Submission to the Tax Authority', 'Follow-up until a decision'], ['خطاب الاعتراض', 'تقديمه إلى جهاز الضرائب', 'المتابعة حتى صدور القرار']],
    docs: [['The assessment or penalty letter', 'Related returns and accounts', 'Supporting invoices'], ['خطاب الربط أو الغرامة', 'الإقرارات والحسابات المتعلقة', 'الفواتير المؤيدة']],
  },
  'Tax exemption': {
    often: 'once', authority: TAX,
    about: ['We check whether your business qualifies for a tax exemption and prepare the application.', 'نتحقق من أهلية نشاطك للإعفاء الضريبي ونعدّ طلب الإعفاء.'],
    get: [['Eligibility review', 'Exemption application'], ['دراسة الأهلية', 'طلب الإعفاء']],
    docs: [['Commercial registration (CR)', 'Licences for your activity', 'Latest financial statements'], ['السجل التجاري', 'تراخيص النشاط', 'آخر قوائم مالية']],
  },

  // Income tax
  'Income tax filing': {
    often: 'yearly', authority: TAX,
    deadline: ['Within 4 months after the end of the tax year', 'خلال 4 أشهر من نهاية السنة الضريبية'],
    about: ['We prepare your yearly income tax return from your accounts and submit it to the Tax Authority.', 'نعدّ إقرار ضريبة الدخل السنوي من حساباتك ونقدّمه إلى جهاز الضرائب.'],
    get: [['Submitted tax return', 'Tax calculation', 'Filing receipt'], ['إقرار ضريبي مقدَّم', 'احتساب الضريبة', 'إيصال التقديم']],
    docs: [['Financial statements for the year', 'Trial balance', "Last year's tax return"], ['القوائم المالية للسنة', 'ميزان المراجعة', 'إقرار السنة الماضية']],
  },
  'Income tax zero filing': {
    often: 'yearly', authority: TAX,
    deadline: ['Within 4 months after the end of the tax year', 'خلال 4 أشهر من نهاية السنة الضريبية'],
    about: ['No activity this year? A return is still required. We submit a zero return so your tax file stays clean.', 'لا يوجد نشاط هذه السنة؟ يبقى تقديم الإقرار واجباً. نقدّم لك إقراراً صفرياً ليبقى ملفك الضريبي سليماً.'],
    get: [['Submitted zero return', 'Filing receipt'], ['إقرار صفري مقدَّم', 'إيصال التقديم']],
    docs: [['Confirmation that there was no activity', 'Commercial registration (CR)'], ['تأكيد بعدم وجود نشاط', 'السجل التجاري']],
  },
  'Tax card renewal': {
    often: 'yearly', authority: TAX,
    about: ['We renew your tax card on time, so you can keep dealing with government bodies and banks.', 'نجدد بطاقتك الضريبية في موعدها، لتستمر تعاملاتك مع الجهات الحكومية والبنوك.'],
    get: [['Renewed tax card'], ['البطاقة الضريبية المجددة']],
    docs: [['Current tax card', 'Commercial registration (CR)', 'ID of the authorised person'], ['البطاقة الضريبية الحالية', 'السجل التجاري', 'بطاقة هوية المفوّض']],
  },
  'Profit & loss preparation': {
    often: 'yearly',
    about: ['We prepare your profit and loss statement from your records, ready for your tax return or your bank.', 'نعدّ حساب الأرباح والخسائر من سجلاتك، جاهزاً للإقرار الضريبي أو للبنك.'],
    get: [['Profit and loss statement', 'Notes on the main figures'], ['حساب الأرباح والخسائر', 'ملاحظات على الأرقام الرئيسية']],
    docs: [['Sales and expense records', 'Bank statements'], ['سجلات المبيعات والمصروفات', 'كشوف الحساب البنكي']],
  },
  'Tax calculation': {
    often: 'yearly',
    about: ['We calculate the income tax you owe, with the deductions allowed, before you file.', 'نحتسب ضريبة الدخل المستحقة عليك مع الخصومات المسموح بها قبل تقديم الإقرار.'],
    get: [['Tax calculation sheet', 'Explanation of deductions'], ['جدول احتساب الضريبة', 'شرح الخصومات']],
    docs: [['Profit and loss statement', 'Expense details'], ['حساب الأرباح والخسائر', 'تفاصيل المصروفات']],
  },
  'Financial statements for tax': {
    often: 'yearly', authority: TAX,
    about: ['Financial statements prepared in the form the Tax Authority asks for, to attach to your return.', 'قوائم مالية معدّة بالشكل الذي يطلبه جهاز الضرائب لإرفاقها بالإقرار.'],
    get: [['Balance sheet', 'Profit and loss statement', 'Notes to the statements'], ['الميزانية العمومية', 'حساب الأرباح والخسائر', 'الإيضاحات']],
    docs: [['Trial balance', 'Bank statements', 'List of fixed assets'], ['ميزان المراجعة', 'كشوف الحساب البنكي', 'قائمة الأصول الثابتة']],
  },

  // Bookkeeping
  'Monthly bookkeeping': {
    often: 'monthly',
    about: ['We record your sales, purchases, expenses and bank transactions every month, so your accounts are always up to date.', 'نسجّل مبيعاتك ومشترياتك ومصروفاتك وحركات البنك كل شهر، لتبقى حساباتك محدّثة دائماً.'],
    get: [['Up-to-date accounts', 'Monthly summary report'], ['حسابات محدّثة', 'تقرير شهري مختصر']],
    docs: [['Sales and purchase invoices', 'Bank statements', 'Expense receipts'], ['فواتير المبيعات والمشتريات', 'كشوف الحساب البنكي', 'إيصالات المصروفات']],
  },
  'Monthly reconciliation': {
    often: 'monthly',
    about: ['Every month we match your bank, cash, customer and supplier balances with your books and explain any difference.', 'نطابق كل شهر أرصدة البنك والصندوق والعملاء والموردين مع دفاترك، ونوضح أي فرق.'],
    get: [['Bank reconciliation', 'List of differences to fix'], ['التسوية البنكية', 'قائمة بالفروقات المطلوب تصحيحها']],
    docs: [['Bank statements', 'Your accounting records'], ['كشوف الحساب البنكي', 'سجلاتك المحاسبية']],
  },
  'Financial statement preparation': {
    often: 'yearly',
    about: ['Full financial statements for the year: balance sheet, profit and loss, and cash flow.', 'قوائم مالية كاملة للسنة: الميزانية العمومية وحساب الأرباح والخسائر والتدفقات النقدية.'],
    get: [['Balance sheet', 'Profit and loss statement', 'Cash flow statement'], ['الميزانية العمومية', 'حساب الأرباح والخسائر', 'قائمة التدفقات النقدية']],
    docs: [['Trial balance', 'Bank statements', 'Fixed asset and loan details'], ['ميزان المراجعة', 'كشوف الحساب البنكي', 'تفاصيل الأصول الثابتة والقروض']],
  },
  'Financial reports (merge)': {
    often: 'yearly',
    about: ['Combined financial reports for a group of companies or branches, with the dealings between them taken out.', 'تقارير مالية مجمّعة لمجموعة شركات أو فروع، مع استبعاد المعاملات فيما بينها.'],
    get: [['Combined (consolidated) statements', 'Schedule of amounts taken out'], ['القوائم المالية المجمّعة', 'جدول المعاملات المستبعدة']],
    docs: [['Financial statements of each company or branch', 'Dealings between them'], ['القوائم المالية لكل شركة أو فرع', 'المعاملات فيما بينها']],
  },
  'Net wealth certificate': {
    often: 'needed',
    about: ['A certificate of your net wealth, prepared from your assets and debts. Banks and embassies often ask for it.', 'شهادة بصافي ثروتك تُعدّ من أصولك والتزاماتك، وتطلبها عادةً البنوك والسفارات.'],
    get: [['Net wealth certificate', 'Statement of assets and debts'], ['شهادة صافي الثروة', 'بيان الأصول والالتزامات']],
    docs: [['Bank statements', 'Property and investment documents', 'Loan statements'], ['كشوف الحساب البنكي', 'مستندات العقارات والاستثمارات', 'كشوف القروض']],
  },
  'Accounting consultancy': {
    often: 'needed',
    about: ['Advice on your accounting system, chart of accounts, controls and reports.', 'استشارات حول نظامك المحاسبي ودليل الحسابات وأنظمة الرقابة والتقارير.'],
    get: [['Written advice', 'Recommended next steps'], ['رأي مكتوب', 'الخطوات المقترحة']],
    docs: [['A short description of your question', 'Sample reports'], ['وصف مختصر لسؤالك', 'نماذج من تقاريرك']],
  },

  // Audit
  'Statutory audit': {
    often: 'yearly',
    about: ['The yearly audit of your financial statements required by law, with a signed independent auditor\'s report.', 'التدقيق السنوي لقوائمك المالية الذي يتطلبه القانون، مع تقرير مدقق مستقل موقّع.'],
    get: [['Signed audit report', 'Audited financial statements', 'Management letter'], ['تقرير التدقيق الموقّع', 'القوائم المالية المدققة', 'خطاب الإدارة']],
    docs: [['Financial statements and trial balance', 'Bank statements and confirmations', 'Contracts and fixed asset register'], ['القوائم المالية وميزان المراجعة', 'كشوف وتأكيدات البنوك', 'العقود وسجل الأصول الثابتة']],
  },
  'Internal audit': {
    often: 'needed',
    about: ['We review your processes and controls to find risks, errors and waste, and suggest fixes.', 'نراجع إجراءاتك وأنظمة الرقابة لاكتشاف المخاطر والأخطاء والهدر، ونقترح الحلول.'],
    get: [['Internal audit report', 'Action plan'], ['تقرير التدقيق الداخلي', 'خطة عمل للتصحيح']],
    docs: [['Policies and procedures', 'Access to records for the period'], ['السياسات والإجراءات', 'الاطلاع على سجلات الفترة']],
  },
  'Management audit': {
    often: 'needed',
    about: ['An independent review of how your business is run and how well its resources are used.', 'مراجعة مستقلة لطريقة إدارة منشأتك ومدى كفاءة استخدام مواردها.'],
    get: [['Findings report', 'Recommendations'], ['تقرير بالنتائج', 'التوصيات']],
    docs: [['Organisation chart', 'Management reports'], ['الهيكل التنظيمي', 'التقارير الإدارية']],
  },
  'Financial report audit': {
    often: 'needed',
    about: ['An audit of one financial report or statement, for a bank, a partner or an authority.', 'تدقيق تقرير أو قائمة مالية محددة لتقديمها إلى بنك أو شريك أو جهة رسمية.'],
    get: [["Auditor's opinion on the report"], ['رأي المدقق في التقرير']],
    docs: [['The report to be audited', 'Supporting records'], ['التقرير المطلوب تدقيقه', 'السجلات المؤيدة']],
  },
  'Tax audit': {
    often: 'needed',
    about: ['We review your tax returns and records before the Tax Authority does, to find and fix problems early.', 'نراجع إقراراتك وسجلاتك الضريبية قبل جهاز الضرائب، لاكتشاف المشكلات ومعالجتها مبكراً.'],
    get: [['Tax review report', 'List of risks and fixes'], ['تقرير المراجعة الضريبية', 'قائمة بالمخاطر وطرق معالجتها']],
    docs: [['Filed tax and VAT returns', 'Accounts for the same years'], ['الإقرارات الضريبية المقدَّمة', 'الحسابات لنفس السنوات']],
  },
  'Bank audit': {
    often: 'needed',
    about: ['Audit reports prepared for what a bank asks, such as loan and facility applications.', 'تقارير تدقيق معدّة وفق متطلبات البنوك، مثل طلبات القروض والتسهيلات.'],
    get: [['Audit report for the bank'], ['تقرير تدقيق للبنك']],
    docs: [['Financial statements', "The bank's request letter", 'Bank statements'], ['القوائم المالية', 'خطاب طلب البنك', 'كشوف الحساب البنكي']],
  },
  'Fraud audit': {
    often: 'needed',
    about: ['A confidential investigation when you suspect fraud or missing money, with clear evidence and findings.', 'تحقيق سرّي عند الاشتباه في احتيال أو أموال مفقودة، مع أدلة ونتائج واضحة.'],
    get: [['Confidential findings report', 'Controls to stop it happening again'], ['تقرير سرّي بالنتائج', 'ضوابط تمنع تكراره']],
    docs: [['A description of the concern', 'Access to the related records'], ['وصف للمشكلة', 'الاطلاع على السجلات المتعلقة']],
  },
  'KSA audit': {
    often: 'yearly',
    about: ['Audit for businesses in the Kingdom of Saudi Arabia.', 'تدقيق للمنشآت في المملكة العربية السعودية.'],
    get: [['Signed audit report', 'Audited financial statements'], ['تقرير التدقيق الموقّع', 'القوائم المالية المدققة']],
    docs: [['Financial statements and trial balance', 'Commercial registration (CR)', 'Bank statements'], ['القوائم المالية وميزان المراجعة', 'السجل التجاري', 'كشوف الحساب البنكي']],
  },
  'Audit consultancy': {
    often: 'needed',
    about: ["Help to get ready for an audit, answer the auditor's questions and fix audit findings.", 'مساعدتك في الاستعداد للتدقيق والرد على أسئلة المدقق ومعالجة الملاحظات.'],
    get: [['Audit readiness checklist', 'Advice on findings'], ['قائمة الاستعداد للتدقيق', 'رأي حول الملاحظات']],
    docs: [['Last audit report, if any'], ['آخر تقرير تدقيق إن وجد']],
  },

  // Business advisory
  'Feasibility study': {
    often: 'once',
    about: ['We study whether your project can succeed: market, costs, income and risk, with clear numbers. Banks and investors often ask for one.', 'ندرس فرص نجاح مشروعك: السوق والتكاليف والإيرادات والمخاطر بأرقام واضحة. وتطلبها عادةً البنوك والمستثمرون.'],
    get: [['Feasibility study report', 'Financial projections', 'Our recommendation'], ['تقرير دراسة الجدوى', 'التوقعات المالية', 'توصيتنا']],
    docs: [['Your project idea and location', 'Expected costs', 'Licences, if any'], ['فكرة المشروع وموقعه', 'التكاليف المتوقعة', 'التراخيص إن وجدت']],
  },
  'Business plan': {
    often: 'once',
    about: ['A clear business plan for investors, banks or your own team: goals, market, operations and money.', 'خطة عمل واضحة للمستثمرين أو البنوك أو فريقك: الأهداف والسوق والتشغيل والجانب المالي.'],
    get: [['Business plan document', 'Financial plan'], ['وثيقة خطة العمل', 'الخطة المالية']],
    docs: [['Your idea and goals', 'Current figures, if the business is running'], ['فكرتك وأهدافك', 'الأرقام الحالية إن كان النشاط قائماً']],
  },
  'Market survey': {
    often: 'once',
    about: ['We collect facts on customers, competitors and prices in your market.', 'نجمع معلومات عن العملاء والمنافسين والأسعار في سوقك.'],
    get: [['Survey report', 'Main findings'], ['تقرير المسح', 'أهم النتائج']],
    docs: [['Your target market and questions'], ['السوق المستهدف وأسئلتك']],
  },
  'Industry research': {
    often: 'once',
    about: ['Research on an industry in Oman: its size, growth, main players and rules.', 'بحث عن قطاع في سلطنة عُمان: حجمه ونموه وأبرز العاملين فيه وأنظمته.'],
    get: [['Research report'], ['تقرير البحث']],
    docs: [['The industry and what you want to know'], ['القطاع وما تريد معرفته']],
  },
  'Financial modelling': {
    often: 'once',
    about: ['A spreadsheet model of your business to test prices, costs, funding and growth.', 'نموذج مالي لمنشأتك على جدول بيانات لاختبار الأسعار والتكاليف والتمويل والنمو.'],
    get: [['Financial model (Excel)', 'Summary of scenarios'], ['النموذج المالي (Excel)', 'ملخص السيناريوهات']],
    docs: [['Your assumptions', 'Current figures'], ['افتراضاتك', 'الأرقام الحالية']],
  },
  'Business consultancy': {
    often: 'needed',
    about: ['Advice on running and growing your business: structure, costs, pricing and decisions.', 'استشارات لإدارة نشاطك وتنميته: الهيكل والتكاليف والتسعير والقرارات.'],
    get: [['Written advice', 'Next steps'], ['رأي مكتوب', 'الخطوات التالية']],
    docs: [['A short description of your question'], ['وصف مختصر لسؤالك']],
  },
  'CR registration / company formation': {
    often: 'once', authority: MOC,
    about: ['We register your commercial registration and set up your company, from choosing the activity to getting the CR.', 'نسجّل سجلك التجاري ونؤسس شركتك، من اختيار النشاط حتى استلام السجل.'],
    get: [['Commercial registration (CR)', 'Company documents', 'Guidance on next steps (tax card, VAT)'], ['السجل التجاري', 'مستندات الشركة', 'إرشادك للخطوات التالية (البطاقة الضريبية، القيمة المضافة)']],
    docs: [["Owners' IDs or passports", 'Proposed trade name', 'Business activity', 'Office address'], ['بطاقات أو جوازات الملّاك', 'الاسم التجاري المقترح', 'النشاط التجاري', 'عنوان المكتب']],
  },
  'Wealth & investment advisory': {
    often: 'needed',
    about: ['Advice on managing and investing your wealth, based on your goals and the risk you accept.', 'استشارات لإدارة ثروتك واستثمارها بحسب أهدافك ومستوى المخاطرة الذي تقبله.'],
    get: [['Written advice', 'Suggested plan'], ['رأي مكتوب', 'خطة مقترحة']],
    docs: [['Your current assets and goals'], ['أصولك الحالية وأهدافك']],
  },

  // Liquidation & corporate
  'Business liquidation': {
    often: 'once', authority: MOC,
    about: ['We close your company properly: appoint the liquidator, settle what is owed, get the clearances and finish the legal steps.', 'نغلق شركتك بالطريقة الصحيحة: تعيين المصفّي وتسوية الالتزامات واستخراج البراءات وإتمام الإجراءات القانونية.'],
    get: [['Liquidation report', 'Clearances', 'Final closure'], ['تقرير التصفية', 'البراءات المطلوبة', 'الإغلاق النهائي']],
    docs: [['Commercial registration (CR)', "Partners' decision to liquidate", 'Latest financial statements'], ['السجل التجاري', 'قرار الشركاء بالتصفية', 'آخر قوائم مالية']],
  },
  'CR cancellation': {
    often: 'once', authority: MOC,
    about: ['We cancel your commercial registration once the required clearances are done.', 'نلغي سجلك التجاري بعد استكمال البراءات المطلوبة.'],
    get: [['CR cancellation confirmation'], ['تأكيد إلغاء السجل التجاري']],
    docs: [['Commercial registration (CR)', 'Tax clearance', "Partners' approval"], ['السجل التجاري', 'براءة الذمة الضريبية', 'موافقة الشركاء']],
  },
  'Tax clearance certificate': {
    often: 'once', authority: TAX,
    about: ['We get your tax clearance from the Tax Authority. You need it to close or transfer a company.', 'نستخرج لك براءة الذمة الضريبية من جهاز الضرائب، وتحتاجها لإغلاق الشركة أو نقلها.'],
    get: [['Tax clearance certificate'], ['شهادة براءة الذمة الضريبية']],
    docs: [['Commercial registration (CR)', 'Filed tax returns', 'Payment receipts'], ['السجل التجاري', 'الإقرارات الضريبية المقدَّمة', 'إيصالات السداد']],
  },
  'Ministry approvals': {
    often: 'needed', authority: GOV,
    about: ['We follow up approvals and paperwork with ministries and government bodies for you.', 'نتابع عنك الموافقات والمعاملات لدى الوزارات والجهات الحكومية.'],
    get: [['Approved documents'], ['المستندات المعتمدة']],
    docs: [['Depends on the approval. We tell you the list.'], ['حسب نوع الموافقة، وسنرسل لك القائمة.']],
  },
};

export const serviceSlug = (name: string) => name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export interface ClientDepartment {
  id: string;
  name_en: string;
  name_ar: string;
  intro_en: string;
  intro_ar: string;
  services: CatalogServiceItem[];
}

/** The client list, built from the office list. A service without words above still shows, with its department's line. */
/** Shorter names shown to clients (the office keeps its own department names) */
const CLIENT_NAME_EN: Record<string, string> = {
  consultancy: 'Business Advisory',
  liquidation: 'Liquidation Services',
};

export function clientDepartments(): ClientDepartment[] {
  return CLIENT_DEPARTMENTS.filter(id => DEPARTMENTS[id]).map(id => {
    const dept = DEPARTMENTS[id];
    const [intro_en, intro_ar] = DEPARTMENT_INTRO[id] || ['', ''];
    const name_ar = dept.name_ar || dept.name;
    return {
      id, name_en: CLIENT_NAME_EN[id] || dept.name, name_ar, intro_en, intro_ar,
      services: dept.services.map(name => {
        const w = WORDS[name];
        const often = w ? OFTEN[w.often] : null;
        return {
          id: serviceSlug(name),
          slug: serviceSlug(name),
          name_en: name,
          name_ar: dept.services_ar?.[name] || name,
          category: id,
          department_en: dept.name,
          department_ar: name_ar,
          description_en: w?.about[0] || intro_en,
          description_ar: w?.about[1] || intro_ar,
          deliverables_en: w?.get[0], deliverables_ar: w?.get[1],
          required_docs_en: w?.docs[0], required_docs_ar: w?.docs[1],
          statutory_deadline_en: w?.deadline?.[0] || null,
          statutory_deadline_ar: w?.deadline?.[1] || null,
          authority_en: w?.authority?.[0], authority_ar: w?.authority?.[1],
          how_often_en: often?.[0], how_often_ar: often?.[1],
        };
      }),
    };
  });
}
