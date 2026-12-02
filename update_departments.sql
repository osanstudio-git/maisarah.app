-- This script updates the database to support the new 8-tier department structure.

-- 1. Add department_id to profiles (if managers/employees need to be strictly assigned)
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS department_id TEXT;

-- 2. Add department_id to service_catalog (to replace category text fields)
ALTER TABLE public.service_catalog ADD COLUMN IF NOT EXISTS department_id TEXT;

-- 3. We can seed the service_catalog with the new official services per department
-- (Optional: uncomment and run if you want to wipe old services and insert new ones)

/*
DELETE FROM public.service_catalog;

INSERT INTO public.service_catalog (name_en, name_ar, department_id) VALUES
-- Audit
('Internal Audit', 'تدقيق داخلي', 'audit'),
('KSA Audit', 'تدقيق في السعودية', 'audit'),
('Financial Statements', 'القوائم المالية', 'audit'),
('Tax Audit', 'تدقيق ضريبي', 'audit'),
('Bank Audit', 'تدقيق بنكي', 'audit'),

-- Tax & VAT
('Income Tax filing', 'تقديم الإقرار الضريبي', 'tax_vat'),
('VAT filing', 'تقديم إقرار ضريبة القيمة المضافة', 'tax_vat'),
('Tax Certificate', 'الشهادة الضريبية', 'tax_vat'),
('Renew Tax Certificate', 'تجديد الشهادة الضريبية', 'tax_vat'),
('Objection', 'الاعتراض', 'tax_vat'),
('Exemption', 'الإعفاء', 'tax_vat'),
('VAT Cancelation', 'إلغاء ضريبة القيمة المضافة', 'tax_vat'),

-- Bookkeeping
('Bookkeeping', 'مسك الدفاتر', 'bookkeeping'),

-- Business Advisory and Development
('Consultancy', 'استشارات', 'business_advisory'),
('Feasibility', 'دراسة جدوى', 'business_advisory'),
('Liquidation', 'تصفية', 'business_advisory'),
('Corporate Services', 'خدمات الشركات', 'business_advisory'),
('Business plan', 'خطة عمل', 'business_advisory'),
('Project budgeting', 'ميزانية المشروع', 'business_advisory'),
('Bank feasibility study', 'دراسة جدوى بنكية', 'business_advisory'),
('CR cancelation', 'إلغاء السجل التجاري', 'business_advisory'),

-- Client Success and Operations Coordination
('Client support and coordination', 'دعم العملاء والتنسيق', 'client_success'),

-- Innovation and Development
('Digital Marketing', 'التسويق الرقمي', 'innovation_dev'),
('Technology Projects', 'مشاريع التقنية', 'innovation_dev'),

-- Internal Support & Administration
('HR Management', 'إدارة الموارد البشرية', 'internal_support'),
('Internal Accounting', 'محاسبة داخلية', 'internal_support'),
('Facility Maintenance', 'صيانة المرافق', 'internal_support'),

-- Management
('Strategic Oversight', 'الإشراف الاستراتيجي', 'management');
*/
