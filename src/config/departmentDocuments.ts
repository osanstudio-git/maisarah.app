import { normalizeDepartmentId } from '../utils/departmentScoping';

export interface DepartmentDocBlueprint {
  departmentId: string;
  quotePrefix: string;
  engagementPrefix: string;
  docTitle: string;
  docTitleAr: string;
  docSubtitle: string;
  docSubtitleAr: string;
  badgeEn: string;
  badgeAr: string;
  buildIntro: (clientName: string, period: string, serviceName?: string) => string;
  scopeP1: string;
  scopeP2: string;
  clientResponsibilities: string[];
  firmDutyP1: (period: string) => string;
  firmDutyP2: string;
  deliverablesIntro: string;
  deliverables: string[];
  paymentTerms: string[];
  quoteTermsEn: string;
  quoteTermsAr: string;
  requiredDocs: Array<{ en: string; ar: string }>;
}

const BLUEPRINTS: Record<string, DepartmentDocBlueprint> = {
  audit: {
    departmentId: 'audit',
    quotePrefix: 'QT-AUD',
    engagementPrefix: 'EL-AUD',
    docTitle: 'AUDIT ENGAGEMENT LETTER',
    docTitleAr: 'خطاب ارتباط تدقيق الحسابات',
    docSubtitle: 'Statutory & Financial Audit Engagement',
    docSubtitleAr: 'ارتباط التدقيق القانوني والقوائم المالية',
    badgeEn: 'Audit Engagement Letter',
    badgeAr: 'خطاب ارتباط تدقيق',
    buildIntro: (clientName, period, serviceName) =>
      `We are pleased to confirm our acceptance and understanding of our engagement to perform ${
        serviceName || 'the audit of the financial statements'
      } of ${clientName} for ${period}. This letter sets out the terms and conditions of our engagement and the nature and scope of the services we will provide.`,
    scopeP1:
      'Our audit will be conducted in accordance with International Standards on Auditing (ISA) and applicable commercial and regulatory laws in the Sultanate of Oman.',
    scopeP2:
      'The objective of our engagement is to express an independent opinion on whether the financial statements present fairly, in all material respects, the financial position and financial performance for the respective period.',
    clientResponsibilities: [
      'Preparation and fair presentation of financial statements in accordance with IFRS',
      'Maintaining adequate accounting records and internal controls',
      'Providing timely access to all relevant financial records, bank statements, and supporting vouchers',
      'Ensuring compliance with applicable Oman commercial and tax regulations',
      'Providing formal management representations required for audit sign-off',
    ],
    firmDutyP1: (period) =>
      `Our responsibility is to conduct the engagement and issue our Independent Auditor's Report covering ${period}.`,
    firmDutyP2:
      'We will maintain strict professional independence, objectivity, and ethical standards throughout the engagement.',
    deliverablesIntro: 'Upon completion of our review and fieldwork, we will issue:',
    deliverables: [
      "Signed Independent Auditor's Report & Audited Financial Statements",
      'Management Letter highlighting key internal control observations and recommendations',
    ],
    paymentTerms: [
      '50% advance upon signing this Engagement Letter.',
      '50% upon issuance of the draft / final Audit Report.',
    ],
    quoteTermsEn:
      '1. All fees are quoted in OMR (subject to 5% Oman VAT where applicable).\n2. Payment Terms: 50% upon engagement confirmation, 50% upon final report issuance.\n3. Timeline begins once all Trial Balance and supporting records are received.\n4. Valid for 30 calendar days from issue date.',
    quoteTermsAr:
      '1. جميع الأسعار بالريال العماني (تخضع لضريبة القيمة المضافة 5% عند التطبيق).\n2. شروط الدفع: 50% مقدماً عند التوقيع و 50% عند تسليم التقرير النهائي.\n3. يبدأ احتساب مدة التنفيذ بعد استلام ميزان المراجعة وكافة المستندات.\n4. يسري العرض لمدة 30 يوماً من تاريخه.',
    requiredDocs: [
      { en: 'Valid Commercial Registration (CR) & Chamber Certificate', ar: 'السجل التجاري وشهادة الغرفة سارية المفعول' },
      { en: 'Trial Balance & General Ledger for the Financial Year', ar: 'ميزان المراجعة والأستاذ العام للسنة المالية' },
      { en: '12 Months Bank Statements & Bank Reconciliations', ar: 'كشوفات الحسابات البنكية والمطابقات لـ 12 شهراً' },
      { en: 'Prior Year Audited Financial Statements (if applicable)', ar: 'القوائم المالية المدققة للعام السابق (إن وجدت)' },
      { en: 'Fixed Assets Register & Lease / Loan Agreements', ar: 'سجل الأصول الثابتة وعقود الإيجار والتمويل' },
    ],
  },

  bookkeeping: {
    departmentId: 'bookkeeping',
    quotePrefix: 'QT-BK',
    engagementPrefix: 'EL-BK',
    docTitle: 'ACCOUNTING & BOOKKEEPING ENGAGEMENT LETTER',
    docTitleAr: 'خطاب ارتباط خدمات مسك الدفاتر والمحاسبة',
    docSubtitle: 'Periodic Bookkeeping, Reconciliation & Management Reporting',
    docSubtitleAr: 'مسك الدفاتر الدورية والمطابقات البنكية والتقارير المالية',
    badgeEn: 'Bookkeeping Retainer',
    badgeAr: 'اتفاقية مسك دفاتر',
    buildIntro: (clientName, period, serviceName) =>
      `We are pleased to confirm the terms of our engagement to provide ongoing ${
        serviceName || 'Bookkeeping, Bank Reconciliation & Monthly Financial Reporting'
      } services for ${clientName} covering ${period}.`,
    scopeP1:
      'Our team will record daily financial transactions, reconcile bank and cash balances, maintain accounts payable/receivable ledgers, and prepare periodic management financial reports.',
    scopeP2:
      'Services are structured on an agreed periodic closing schedule so management has timely visibility into cash flow, profitability, and tax-ready accounting records.',
    clientResponsibilities: [
      'Sharing monthly bank statements, POS settlements, and supplier/sales invoices by the 5th of each month',
      'Confirming business purpose for non-standard or petty cash disbursements',
      'Reviewing monthly draft Trial Balance and receivables/payables aging schedules',
      'Retaining original source vouchers for statutory record-keeping periods',
    ],
    firmDutyP1: (period) =>
      `Our team will maintain organized, IFRS-aligned ledgers and deliver monthly/periodic closing packages for ${period}.`,
    firmDutyP2:
      'We will flag missing supporting vouchers early and coordinate seamlessly with Tax & Audit teams when required.',
    deliverablesIntro: 'Upon completing each closing cycle, we will deliver:',
    deliverables: [
      'Monthly Profit & Loss Statement & Balance Sheet',
      'Bank Reconciliation & Accounts Payable / Receivable Aging Summary',
    ],
    paymentTerms: [
      'Monthly retainer payable at the start of each billing period (or as agreed in schedule).',
      'Any backlog catch-up work outside the current cycle is billed separately upon approval.',
    ],
    quoteTermsEn:
      '1. Retainer fees are in OMR and payable per agreed billing cycle (Monthly / Quarterly).\n2. Client documents should be submitted by the 5th of each month to meet closing deadlines.\n3. Valid for 30 calendar days.',
    quoteTermsAr:
      '1. الأتعاب بالريال العماني وتستحق حسب دورة الفوترة المتفق عليها (شهري / ربع سنوي).\n2. يتم تزويدنا بكشوفات البنك والفواتير قبل اليوم الخامس من كل شهر.\n3. يسري العرض لمدة 30 يوماً.',
    requiredDocs: [
      { en: 'Monthly Bank Statements (PDF & Excel/CSV)', ar: 'كشوفات الحسابات البنكية الشهرية (PDF و Excel)' },
      { en: 'Sales Invoices, Credit Notes & POS Z-Reports', ar: 'فواتير المبيعات وتقارير نقاط البيع (POS)' },
      { en: 'Purchase Bills, Expense Receipts & Petty Cash Log', ar: 'فواتير المشتريات والمصروفات وسجل العهدة' },
      { en: 'Monthly WPS / Payroll Sheet & Staff Allowances', ar: 'كشف الرواتب الشهري (WPS)' },
      { en: 'Opening Trial Balance & Prior Period Balances', ar: 'الأرصدة الافتتاحية وميزان المراجعة السابق' },
    ],
  },

  tax_vat: {
    departmentId: 'tax_vat',
    quotePrefix: 'QT-TAX',
    engagementPrefix: 'EL-TAX',
    docTitle: 'TAX & VAT COMPLIANCE ENGAGEMENT LETTER',
    docTitleAr: 'خطاب ارتباط خدمات ضريبة القيمة المضافة والضرائب',
    docSubtitle: 'VAT Return Filing, Tax Certificates & OTA Representation',
    docSubtitleAr: 'إقرارات القيمة المضافة والشهادات الضريبية والتمثيل لدى جهاز الضرائب',
    badgeEn: 'Tax & VAT Engagement',
    badgeAr: 'ارتباط ضرائب وVAT',
    buildIntro: (clientName, period, serviceName) =>
      `We are pleased to confirm our appointment to handle ${
        serviceName || 'VAT Return Filing & Tax Compliance'
      } services for ${clientName} for ${period}. This engagement sets out our scope, statutory deadlines, and mutual responsibilities.`,
    scopeP1:
      'We will review input/output VAT schedules, verify tax invoice compliance under Oman VAT Law, prepare quarterly returns, and assist with Oman Tax Authority (OTA) portal submissions.',
    scopeP2:
      'Where engaged for Tax Certificates, Objections, or VAT Deregistration/Exemption, we will prepare supporting schedules and coordinate responses to OTA queries.',
    clientResponsibilities: [
      'Providing complete sales and purchase VAT listings at least 10 days before statutory OTA deadlines',
      'Maintaining valid VAT-compliant tax invoices (TRN, sequential numbering, 5% VAT breakdown)',
      'Settling any assessed VAT payable directly via the Oman Tax Authority portal on time',
      'Granting timely Tax Portal authorization / OTP access for filing submission',
    ],
    firmDutyP1: (period) =>
      `Our tax specialists will prepare, reconcile, and submit agreed VAT filings / applications for ${period} within statutory deadlines.`,
    firmDutyP2:
      'We treat all tax portal credentials and financial data with strict confidentiality.',
    deliverablesIntro: 'Upon submission and confirmation, we will provide:',
    deliverables: [
      'Reconciled VAT Input/Output Summary & Filing Calculation Sheet',
      'Official OTA Submission Receipt / Tax Certificate / Clearance Confirmation',
    ],
    paymentTerms: [
      'Full / 50% advance payment upon engagement confirmation.',
      'Remaining balance upon filing / certificate issuance.',
    ],
    quoteTermsEn:
      '1. Fees are in OMR and exclude any OTA statutory penalties or tax dues payable by the client.\n2. Documents must be shared at least 10 days before quarter deadline to avoid late-filing penalties.\n3. Valid for 30 calendar days.',
    quoteTermsAr:
      '1. الأتعاب بالريال العماني ولا تشمل أي غرامات أو مستحقات ضريبية على العميل.\n2. يجب تسليم المستندات قبل الموعد النهائي بـ 10 أيام على الأقل لتفادي غرامات التأخير.\n3. يسري العرض لمدة 30 يوماً.',
    requiredDocs: [
      { en: 'VAT Registration Certificate & OTA Portal Access', ar: 'شهادة التسجيل في ضريبة القيمة المضافة وبيانات بوابة الضرائب' },
      { en: 'Quarterly Sales & Purchase Register with TRN Numbers', ar: 'سجل فواتير المبيعات والمشتريات للربع الضريبي' },
      { en: 'Customs Bayan / Import & Export Declarations (if any)', ar: 'البيانات الجمركية للاستيراد والتصدير (إن وجدت)' },
      { en: 'Bank Statements for the Quarter', ar: 'كشوفات البنك للربع الضريبي' },
      { en: 'Previous VAT Return Filings & Assessments', ar: 'إقرارات القيمة المضافة السابقة' },
    ],
  },

  income_tax: {
    departmentId: 'income_tax',
    quotePrefix: 'QT-INC',
    engagementPrefix: 'EL-INC',
    docTitle: 'CORPORATE INCOME TAX ENGAGEMENT LETTER',
    docTitleAr: 'خطاب ارتباط إقرارات ضريبة الدخل للشركات',
    docSubtitle: 'Annual Income Tax Return, Tax Card & P&L Preparation',
    docSubtitleAr: 'الإقرار الضريبي السنوي والبطاقة الضريبية وحساب الأرباح والخسائر',
    badgeEn: 'Income Tax Engagement',
    badgeAr: 'ارتباط ضريبة الدخل',
    buildIntro: (clientName, period, serviceName) =>
      `We are pleased to confirm our engagement to provide ${
        serviceName || 'Corporate Income Tax Filing & Tax Computation'
      } services for ${clientName} covering fiscal year ${period}.`,
    scopeP1:
      'We will prepare tax computation schedules, adjust disallowable expenses per Oman Income Tax Law, prepare supporting P&L / financial statements for tax filing, and submit the return via the OTA portal.',
    scopeP2:
      'For Zero-Filing, Tax Card Renewal, or Objection matters, we will handle the corresponding schedules, authorizations, and authority follow-ups.',
    clientResponsibilities: [
      'Providing complete year-end financial records / trial balance well ahead of the 4-month statutory return deadline',
      'Supplying valid Commercial Registration, Tax Card, and OTA portal authorization',
      'Settling any computed corporate income tax directly with the Oman Tax Authority',
    ],
    firmDutyP1: (period) =>
      `We will compute taxable income, review supporting schedules, and file the Income Tax Return / request for ${period}.`,
    firmDutyP2:
      'We will promptly notify management of any OTA assessment notices or clarification requests.',
    deliverablesIntro: 'Upon completion of the tax filing, we will deliver:',
    deliverables: [
      'Corporate Income Tax Computation & Financial Statement for Tax Purposes',
      'OTA Submission Acknowledgement / Renewed Tax Card',
    ],
    paymentTerms: [
      '50% upon engagement approval.',
      '50% upon submission of the Income Tax Return / issuance of certificate.',
    ],
    quoteTermsEn:
      '1. Fees are in OMR and exclude statutory tax dues or late-filing penalties imposed prior to document handover.\n2. Submission timeline depends on timely receipt of complete financial records.\n3. Valid for 30 calendar days.',
    quoteTermsAr:
      '1. الأتعاب بالريال العماني ولا تشمل الضرائب المستحقة أو غرامات التأخير السابقة.\n2. يعتمد موعد التقديم على استلام البيانات المالية مكتملة قبل المهلة القانونية.\n3. يسري العرض لمدة 30 يوماً.',
    requiredDocs: [
      { en: 'CR Copy, Partner IDs & Current Tax Card', ar: 'السجل التجاري وهويات الشركاء والبطاقة الضريبية الحالية' },
      { en: 'Full-Year Trial Balance / Financial Statements', ar: 'ميزان المراجعة أو القوائم المالية لكامل السنة' },
      { en: 'Fixed Assets Schedule & Depreciation Details', ar: 'جدول الأصول الثابتة والإهلاك' },
      { en: 'Prior Year Income Tax Assessment / Returns', ar: 'إقرارات وتقييمات ضريبة الدخل للسنوات السابقة' },
    ],
  },

  consultancy: {
    departmentId: 'consultancy',
    quotePrefix: 'QT-ADV',
    engagementPrefix: 'EL-ADV',
    docTitle: 'BUSINESS ADVISORY & CONSULTANCY PROPOSAL LETTER',
    docTitleAr: 'خطاب ارتباط وعرض خدمات الاستشارات ودراسات الجدوى',
    docSubtitle: 'Feasibility Study, Business Plan & Financial Modelling Scope',
    docSubtitleAr: 'نطاق عمل دراسة الجدوى وخطة العمل والنمذجة المالية',
    badgeEn: 'Advisory Proposal / SOW',
    badgeAr: 'عرض استشاري ونطاق عمل',
    buildIntro: (clientName, period, serviceName) =>
      `We are pleased to submit our engagement terms for ${
        serviceName || 'Business Advisory & Financial Feasibility Study'
      } for ${clientName} (${period}). This document outlines our research scope, methodology, milestones, and deliverables.`,
    scopeP1:
      'Our advisory team will conduct market, technical, and financial evaluations including CAPEX/OPEX projections, cash flow modelling, sensitivity analysis, and payback/IRR metrics.',
    scopeP2:
      'Deliverables are structured to support bank financing, investor pitching, Jaheez/government applications, or internal strategic expansion.',
    clientResponsibilities: [
      'Providing project brief, operational assumptions, and target capacity / location details',
      'Sharing supplier quotations, lease estimates, and historical figures (for expansion projects)',
      'Providing timely feedback on the draft report prior to finalization',
    ],
    firmDutyP1: (period) =>
      `Our consultants will prepare the structured research analysis, 5-year financial model, and report package for ${period}.`,
    firmDutyP2:
      'Includes an interactive review session to walk management or stakeholders through the assumptions and model.',
    deliverablesIntro: 'Upon project completion, you will receive:',
    deliverables: [
      'Comprehensive Feasibility Study / Business Plan Report (PDF & Editable)',
      'Dynamic 5-Year Financial Model & Executive Summary Deck',
    ],
    paymentTerms: [
      '50% mobilization advance upon approval.',
      '50% upon delivery of final approved study / financial model.',
    ],
    quoteTermsEn:
      '1. Fees are in OMR and tailored to project complexity and financing requirements.\n2. Includes up to 2 rounds of assumption revisions on the draft model.\n3. Valid for 30 calendar days.',
    quoteTermsAr:
      '1. الأتعاب بالريال العماني وفق متطلبات المشروع والجهة الممولة.\n2. يشمل العرض جولتي تعديل على مسودة الدراسة والنموذج المالي.\n3. يسري العرض لمدة 30 يوماً.',
    requiredDocs: [
      { en: 'Completed Project Brief / Business Concept Summary', ar: 'ملخص فكرة المشروع والنشاط المستهدف' },
      { en: 'CR Copy & Shareholder Profile (for Existing Entities)', ar: 'السجل التجاري وبيانات المؤسسين (للشركات القائمة)' },
      { en: 'Machinery / Equipment / Fit-out Supplier Quotes', ar: 'عروض أسعار المعدات والتجهيزات ورأس المال التشغيلي' },
      { en: 'Target Location Lease / Land Allocation Details', ar: 'تفاصيل الموقع أو عقد الإيجار التقديري' },
    ],
  },

  liquidation: {
    departmentId: 'liquidation',
    quotePrefix: 'QT-LIQ',
    engagementPrefix: 'EL-LIQ',
    docTitle: 'LIQUIDATION & CORPORATE CLEARANCE ENGAGEMENT LETTER',
    docTitleAr: 'خطاب ارتباط إجراءات التصفية وإلغاء السجل التجاري',
    docSubtitle: 'Liquidator Appointment, Tax/GOSI Clearances & CR Cancellation',
    docSubtitleAr: 'تعيين المصفي وبراءات الذمة وإلغاء السجل التجاري',
    badgeEn: 'Liquidation & PRO Engagement',
    badgeAr: 'ارتباط تصفية وإجراءات',
    buildIntro: (clientName, period, serviceName) =>
      `We are pleased to confirm our engagement to manage ${
        serviceName || 'Company Liquidation & Commercial Registration Cancellation'
      } procedures for ${clientName} (${period}).`,
    scopeP1:
      'Our team will prepare liquidator resolution documentation, coordinate final liquidation financial statements, and pursue clearances across Oman Tax Authority (OTA), Ministry of Labour / GOSI, and Ministry of Commerce, Industry & Investment Promotion (MOCIIP).',
    scopeP2:
      'Government statutory fees, newspaper publication costs, and bank settlement fees remain separate and payable directly per official receipts.',
    clientResponsibilities: [
      'Signing shareholder liquidation resolution and official power of attorney / authorization',
      'Settling any outstanding employee visas, GOSI dues, bank liabilities, and tax assessments',
      'Providing original CR, articles of association, and final closing bank balances',
    ],
    firmDutyP1: (period) =>
      `We will manage step-by-step ministerial submissions, clearance tracking, and final CR strike-off reporting (${period}).`,
    firmDutyP2:
      'We will keep stakeholders updated as each authority clearance milestone is completed.',
    deliverablesIntro: 'Upon completing the liquidation workflow, we will deliver:',
    deliverables: [
      'Tax Clearance & Ministry / Labour Clearance Confirmations',
      'Final Cancelled Commercial Registration (CR) Certificate',
    ],
    paymentTerms: [
      '50% upon signing authorization / shareholder resolution.',
      '50% upon final CR cancellation certificate issuance (Govt fees separate).',
    ],
    quoteTermsEn:
      '1. Professional fee is in OMR; official Ministry, newspaper, and authority fees are billed separately at actuals.\n2. Clearance timelines depend on external government processing and client settlement of open dues.\n3. Valid for 30 calendar days.',
    quoteTermsAr:
      '1. أتعاب المكتب بالريال العماني؛ الرسوم الحكومية والإعلانات الرسمية تدفع بشكل منفصل حسب الفواتير.\n2. تعتمد مدة الإنجاز على تسوية الالتزامات الضريبية والعمالية القائمة وإجراءات الجهات.\n3. يسري العرض لمدة 30 يوماً.',
    requiredDocs: [
      { en: 'Valid Commercial Registration (CR) & Articles of Association', ar: 'السجل التجاري وعقد التأسيس' },
      { en: 'Signed Shareholder Resolution Appointing Liquidator', ar: 'قرار الشركاء الموقع بتعيين المصفي وتصفية الشركة' },
      { en: 'Zero Visa / Labour Clearance & GOSI Statement', ar: 'ما يثبت خلو السجل من العمالة وبراءة ذمة التأمينات' },
      { en: 'Bank Account Closure Confirmation & Final Trial Balance', ar: 'إفادة إغلاق الحساب البنكي وميزان الإغلاق' },
    ],
  },
};

export function getDepartmentDocBlueprint(
  rawDeptId?: string | null,
  serviceName?: string | null
): DepartmentDocBlueprint {
  const norm = normalizeDepartmentId(rawDeptId);
  const base = BLUEPRINTS[norm] || BLUEPRINTS.bookkeeping;
  const svc = (serviceName || '').toLowerCase();

  // Lightweight service-specific subtitle customization without changing core structure
  if (svc) {
    if (norm === 'bookkeeping' && svc.includes('net wealth')) {
      return {
        ...base,
        docTitle: 'NET WEALTH CERTIFICATE ENGAGEMENT LETTER',
        docSubtitle: 'Net Wealth Assessment & Certified Financial Statement',
        requiredDocs: [
          { en: 'CR Copy & Shareholder Personal / Business Bank Balances', ar: 'السجل التجاري وأرصدة الحسابات البنكية' },
          { en: 'Title Deeds / Property Valuations (Mulkiya / Mulk)', ar: 'صكوك الملكية وتقييم العقارات والأصول' },
          { en: 'Vehicle / Equipment Ownership & Loan Liability Letters', ar: 'ملكيات المركبات والمعدات وشهادات المديونية' },
        ],
      };
    }
    if ((norm === 'tax_vat' || norm === 'income_tax') && svc.includes('objection')) {
      return {
        ...base,
        docTitle: 'TAX OBJECTION & REPRESENTATION ENGAGEMENT',
        docSubtitle: 'OTA Assessment Review, Objection Filing & Legal Defense Schedule',
      };
    }
    if (norm === 'consultancy' && svc.includes('jaheez')) {
      return {
        ...base,
        docTitle: 'JAHEEZ PROGRAM ADVISORY ENGAGEMENT LETTER',
        docSubtitle: 'Program Documentation, Readiness Plan & Financial Advisory',
      };
    }
  }

  return base;
}
