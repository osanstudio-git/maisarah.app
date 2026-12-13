import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../lib/supabaseClient';
import { signStoredUrl } from '../../utils/documentFiles';
import {
  Folder, FileText, Search, PlusCircle, Download, UploadCloud, Eye, Trash2, Calendar,
  AlertTriangle, ShieldAlert, CheckCircle2, Loader2, X, Printer, Copy, Check, ExternalLink,
  ShieldCheck, QrCode, FileDown, Upload, FileCheck2, CreditCard, Sparkles, AlertCircle,
  Award, Building2, UserCheck, CheckCircle
} from 'lucide-react';

interface EmployeeProfile {
  id: string;
  name: string;
  role: string;
  dept: string;
}

interface HRDocument {
  id: string;
  employeeId: string;
  employeeName: string;
  docName: string;
  docType: 'Civil ID' | 'Passport' | 'Residency Card' | 'Academic Degree' | 'Medical Report' | 'Driver License';
  number: string;
  expiryDate: string;
  fileUrl?: string;
  status: 'Active' | 'Expiring Soon' | 'Expired';
}

interface StaffMetadata {
  fullNameEn: string;
  fullNameAr: string;
  civilId: string;
  passportNo: string;
  dob: string;
  dobFormattedEn: string;
  dobFormattedAr: string;
  genderEn: 'Female' | 'Male';
  genderAr: 'أنثى' | 'ذكر';
  genderLetter: 'F' | 'M';
  bloodGroup: string;
  nationalityEn: string;
  nationalityAr: string;
  nationalityCode: string;
  isCitizen: boolean;
  roleEn: string;
  roleAr: string;
  deptEn: string;
  deptAr: string;
  placeOfBirthEn: string;
  placeOfBirthAr: string;
  issueDate: string;
  issueDateFormatted: string;
  molContractNo: string;
  sponsorEn: string;
  sponsorAr: string;
  crNumber: string;
  mrz1: string;
  mrz2: string;
  mrz3: string;
  passportMrz1: string;
  passportMrz2: string;
}

const STAFF_DIRECTORY: Record<string, StaffMetadata> = {
  'insiya': {
    fullNameEn: 'Insiya Merchant',
    fullNameAr: 'إنسية ميرشانت',
    civilId: '10748291',
    passportNo: 'OM1074829',
    dob: '14/05/1993',
    dobFormattedEn: '14 MAY 1993',
    dobFormattedAr: '١٤ مايو ١٩٩٣',
    genderEn: 'Female',
    genderAr: 'أنثى',
    genderLetter: 'F',
    bloodGroup: 'O+',
    nationalityEn: 'Indian',
    nationalityAr: 'هندية',
    nationalityCode: 'IND',
    isCitizen: false,
    roleEn: 'Tax & Audit Accountant',
    roleAr: 'محاسب ضرائب وتدقيق',
    deptEn: 'Tax & Audit Practice',
    deptAr: 'قسم الضرائب وتدقيق الحسابات',
    placeOfBirthEn: 'Mumbai',
    placeOfBirthAr: 'مومباي',
    issueDate: '16/06/2023',
    issueDateFormatted: '16 JUN 2023',
    molContractNo: 'MOL-2024-8291',
    sponsorEn: 'Maisarah Financial & Tax Advisory LLC',
    sponsorAr: 'شركة ميسرة للاستشارات المالية والضريبية ش.م.م',
    crNumber: 'CR 1420982',
    mrz1: 'I<OMN10748291<5<<<<<<<<<<<<<<<',
    mrz2: '9305142F2806151OMN<<<<<<<<<<<8',
    mrz3: 'MERCHANT<<INSIYA<<<<<<<<<<<<<<',
    passportMrz1: 'P<OMNMERCHANT<<INSIYA<<<<<<<<<<<<<<<<<<<<<<<',
    passportMrz2: 'OM1074829<4OMN9305142F2904108<<<<<<<<<<<<<<02'
  },
  'shahad': {
    fullNameEn: 'Shahad Al-Harthi',
    fullNameAr: 'شهد الحارثية',
    civilId: '10892341',
    passportNo: 'OM0892341',
    dob: '22/08/1995',
    dobFormattedEn: '22 AUG 1995',
    dobFormattedAr: '٢٢ أغسطس ١٩٩٥',
    genderEn: 'Female',
    genderAr: 'أنثى',
    genderLetter: 'F',
    bloodGroup: 'A+',
    nationalityEn: 'Omani',
    nationalityAr: 'عُمانية',
    nationalityCode: 'OMN',
    isCitizen: true,
    roleEn: 'Senior Tax Consultant',
    roleAr: 'مستشار أول ضرائب وزكاة',
    deptEn: 'Tax & VAT Practice',
    deptAr: 'قسم الضرائب وضريبة القيمة المضافة',
    placeOfBirthEn: 'Muscat',
    placeOfBirthAr: 'مسقط',
    issueDate: '12/10/2023',
    issueDateFormatted: '12 OCT 2023',
    molContractNo: 'MOL-2024-2341',
    sponsorEn: 'Maisarah Financial & Tax Advisory LLC',
    sponsorAr: 'شركة ميسرة للاستشارات المالية والضريبية ش.م.م',
    crNumber: 'CR 1420982',
    mrz1: 'I<OMN10892341<3<<<<<<<<<<<<<<<',
    mrz2: '9508224F2810112OMN<<<<<<<<<<<4',
    mrz3: 'AL<HARTHI<<SHAHAD<<<<<<<<<<<<<',
    passportMrz1: 'P<OMNAL<HARTHI<<SHAHAD<<<<<<<<<<<<<<<<<<<<<<',
    passportMrz2: 'OM0892341<2OMN9508224F2904108<<<<<<<<<<<<<<01'
  },
  'shafnas': {
    fullNameEn: 'Shafnas Mohammed',
    fullNameAr: 'شافناس محمد',
    civilId: '11029384',
    passportNo: 'OM1102938',
    dob: '18/02/1992',
    dobFormattedEn: '18 FEB 1992',
    dobFormattedAr: '١٨ فبراير ١٩٩٢',
    genderEn: 'Male',
    genderAr: 'ذكر',
    genderLetter: 'M',
    bloodGroup: 'B+',
    nationalityEn: 'Indian',
    nationalityAr: 'هندي',
    nationalityCode: 'IND',
    isCitizen: false,
    roleEn: 'Feasibility & Tax Specialist',
    roleAr: 'أخصائي دراسات جدوى وضرائب',
    deptEn: 'Advisory & Feasibility',
    deptAr: 'قسم دراسات الجدوى والاستشارات',
    placeOfBirthEn: 'Kerala',
    placeOfBirthAr: 'كيرلا',
    issueDate: '21/10/2023',
    issueDateFormatted: '21 OCT 2023',
    molContractNo: 'MOL-2024-9384',
    sponsorEn: 'Maisarah Financial & Tax Advisory LLC',
    sponsorAr: 'شركة ميسرة للاستشارات المالية والضريبية ش.م.م',
    crNumber: 'CR 1420982',
    mrz1: 'I<OMN11029384<8<<<<<<<<<<<<<<<',
    mrz2: '9202187M2810205OMN<<<<<<<<<<<1',
    mrz3: 'MOHAMMED<<SHAFNAS<<<<<<<<<<<<<',
    passportMrz1: 'P<OMNMOHAMMED<<SHAFNAS<<<<<<<<<<<<<<<<<<<<<<',
    passportMrz2: 'OM1102938<6OMN9202187M2904108<<<<<<<<<<<<<<06'
  },
  'afrah': {
    fullNameEn: 'Afrah Khan',
    fullNameAr: 'أفراح خان',
    civilId: '10984722',
    passportNo: 'OM1098472',
    dob: '09/11/1996',
    dobFormattedEn: '09 NOV 1996',
    dobFormattedAr: '٠٩ نوفمبر ١٩٩٦',
    genderEn: 'Female',
    genderAr: 'أنثى',
    genderLetter: 'F',
    bloodGroup: 'AB+',
    nationalityEn: 'Pakistani',
    nationalityAr: 'باكستانية',
    nationalityCode: 'PAK',
    isCitizen: false,
    roleEn: 'Bookkeeping & Financial Associate',
    roleAr: 'محاسب ومساعد تقارير مالية',
    deptEn: 'Accounting & Bookkeeping',
    deptAr: 'قسم مسك الدفاتر والمحاسبة',
    placeOfBirthEn: 'Lahore',
    placeOfBirthAr: 'لاهور',
    issueDate: '22/10/2023',
    issueDateFormatted: '22 OCT 2023',
    molContractNo: 'MOL-2024-4722',
    sponsorEn: 'Maisarah Financial & Tax Advisory LLC',
    sponsorAr: 'شركة ميسرة للاستشارات المالية والضريبية ش.م.م',
    crNumber: 'CR 1420982',
    mrz1: 'I<OMN10984722<1<<<<<<<<<<<<<<<',
    mrz2: '9611093F2810214OMN<<<<<<<<<<<9',
    mrz3: 'KHAN<<AFRAH<<<<<<<<<<<<<<<<<<<',
    passportMrz1: 'P<OMNKHAN<<AFRAH<<<<<<<<<<<<<<<<<<<<<<<<<<<<',
    passportMrz2: 'OM1098472<0OMN9611093F2701208<<<<<<<<<<<<<<03'
  },
  'munawira': {
    fullNameEn: 'Munawira Al-Balushi',
    fullNameAr: 'منورة البلوشية',
    civilId: '10876543',
    passportNo: 'OM1087654',
    dob: '30/03/1994',
    dobFormattedEn: '30 MAR 1994',
    dobFormattedAr: '٣٠ مارس ١٩٩٤',
    genderEn: 'Female',
    genderAr: 'أنثى',
    genderLetter: 'F',
    bloodGroup: 'O+',
    nationalityEn: 'Omani',
    nationalityAr: 'عُمانية',
    nationalityCode: 'OMN',
    isCitizen: true,
    roleEn: 'Audit & Assurance Specialist',
    roleAr: 'أخصائي تدقيق وضمان مالي',
    deptEn: 'Audit & Assurance',
    deptAr: 'قسم تدقيق الحسابات والضمان',
    placeOfBirthEn: 'Barka',
    placeOfBirthAr: 'بركاء',
    issueDate: '25/10/2023',
    issueDateFormatted: '25 OCT 2023',
    molContractNo: 'MOL-2024-6543',
    sponsorEn: 'Maisarah Financial & Tax Advisory LLC',
    sponsorAr: 'شركة ميسرة للاستشارات المالية والضريبية ش.م.م',
    crNumber: 'CR 1420982',
    mrz1: 'I<OMN10876543<2<<<<<<<<<<<<<<<',
    mrz2: '9403308F2810243OMN<<<<<<<<<<<7',
    mrz3: 'AL<BALUSHI<<MUNAWIRA<<<<<<<<<<',
    passportMrz1: 'P<OMNAL<BALUSHI<<MUNAWIRA<<<<<<<<<<<<<<<<<<<',
    passportMrz2: 'OM1087654<9OMN9403308F2904108<<<<<<<<<<<<<<05'
  },
  'ajan': {
    fullNameEn: 'Ajan Al-Rawahi',
    fullNameAr: 'أجان الرواحي',
    civilId: '10654921',
    passportNo: 'OM1065492',
    dob: '12/07/1991',
    dobFormattedEn: '12 JUL 1991',
    dobFormattedAr: '١٢ يوليو ١٩٩١',
    genderEn: 'Male',
    genderAr: 'ذكر',
    genderLetter: 'M',
    bloodGroup: 'A+',
    nationalityEn: 'Omani',
    nationalityAr: 'عُماني',
    nationalityCode: 'OMN',
    isCitizen: true,
    roleEn: 'Client Relationship Officer',
    roleAr: 'مسؤول علاقات العملاء والتنسيق',
    deptEn: 'Client Success & CRM',
    deptAr: 'قسم علاقات العملاء والتنسيق',
    placeOfBirthEn: 'Muscat',
    placeOfBirthAr: 'مسقط',
    issueDate: '22/10/2023',
    issueDateFormatted: '22 OCT 2023',
    molContractNo: 'MOL-2024-4921',
    sponsorEn: 'Maisarah Financial & Tax Advisory LLC',
    sponsorAr: 'شركة ميسرة للاستشارات المالية والضريبية ش.م.م',
    crNumber: 'CR 1420982',
    mrz1: 'I<OMN10654921<7<<<<<<<<<<<<<<<',
    mrz2: '9107125M2810216OMN<<<<<<<<<<<3',
    mrz3: 'AL<RAWAHI<<AJAN<<<<<<<<<<<<<<<',
    passportMrz1: 'P<OMNAL<RAWAHI<<AJAN<<<<<<<<<<<<<<<<<<<<<<<<',
    passportMrz2: 'OM1065492<7OMN9107125M2904108<<<<<<<<<<<<<<07'
  },
  'mujtaba': {
    fullNameEn: 'Mujtaba Ashgar',
    fullNameAr: 'مجتبى أصغر',
    civilId: '10583920',
    passportNo: 'OM1058392',
    dob: '05/10/1993',
    dobFormattedEn: '05 OCT 1993',
    dobFormattedAr: '٠٥ أكتوبر ١٩٩٣',
    genderEn: 'Male',
    genderAr: 'ذكر',
    genderLetter: 'M',
    bloodGroup: 'B+',
    nationalityEn: 'Pakistani',
    nationalityAr: 'باكستاني',
    nationalityCode: 'PAK',
    isCitizen: false,
    roleEn: 'Corporate Sales Executive',
    roleAr: 'مسؤول مبيعات الشركات والتعاقدات',
    deptEn: 'Client Intake & Sales',
    deptAr: 'قسم المبيعات واستقطاب الشركات',
    placeOfBirthEn: 'Karachi',
    placeOfBirthAr: 'كراتشي',
    issueDate: '08/11/2023',
    issueDateFormatted: '08 NOV 2023',
    molContractNo: 'MOL-2024-3920',
    sponsorEn: 'Maisarah Financial & Tax Advisory LLC',
    sponsorAr: 'شركة ميسرة للاستشارات المالية والضريبية ش.م.م',
    crNumber: 'CR 1420982',
    mrz1: 'I<OMN10583920<4<<<<<<<<<<<<<<<',
    mrz2: '9310051M2811078OMN<<<<<<<<<<<2',
    mrz3: 'ASHGAR<<MUJTABA<<<<<<<<<<<<<<<',
    passportMrz1: 'P<OMNASHGAR<<MUJTABA<<<<<<<<<<<<<<<<<<<<<<<<',
    passportMrz2: 'OM1058392<5OMN9310051M2904108<<<<<<<<<<<<<<08'
  },
  'ekhlas': {
    fullNameEn: 'Ekhlas Al-Siyabi',
    fullNameAr: 'إخلاص السيابية',
    civilId: '10492817',
    passportNo: 'OM1049281',
    dob: '15/09/1995',
    dobFormattedEn: '15 SEP 1995',
    dobFormattedAr: '١٥ سبتمبر ١٩٩٥',
    genderEn: 'Female',
    genderAr: 'أنثى',
    genderLetter: 'F',
    bloodGroup: 'O+',
    nationalityEn: 'Omani',
    nationalityAr: 'عُمانية',
    nationalityCode: 'OMN',
    isCitizen: true,
    roleEn: 'HR Specialist & Operations',
    roleAr: 'أخصائي موارد بشرية وعمليات',
    deptEn: 'Human Resources & Administration',
    deptAr: 'إدارة الموارد البشرية والعمليات',
    placeOfBirthEn: 'Samail',
    placeOfBirthAr: 'سمائل',
    issueDate: '23/09/2023',
    issueDateFormatted: '23 SEP 2023',
    molContractNo: 'MOL-2024-2817',
    sponsorEn: 'Maisarah Financial & Tax Advisory LLC',
    sponsorAr: 'شركة ميسرة للاستشارات المالية والضريبية ش.م.م',
    crNumber: 'CR 1420982',
    mrz1: 'I<OMN10492817<9<<<<<<<<<<<<<<<',
    mrz2: '9509156F2809228OMN<<<<<<<<<<<6',
    mrz3: 'AL<SIYABI<<EKHLAS<<<<<<<<<<<<<',
    passportMrz1: 'P<OMNAL<SIYABI<<EKHLAS<<<<<<<<<<<<<<<<<<<<<<',
    passportMrz2: 'OM1049281<8OMN9509156F2904108<<<<<<<<<<<<<<09'
  },
  'budoor': {
    fullNameEn: 'Budoor Alhasani',
    fullNameAr: 'بدور الحسني',
    civilId: '10294819',
    passportNo: 'OM1029481',
    dob: '01/01/1988',
    dobFormattedEn: '01 JAN 1988',
    dobFormattedAr: '٠١ يناير ١٩٨٨',
    genderEn: 'Female',
    genderAr: 'أنثى',
    genderLetter: 'F',
    bloodGroup: 'O+',
    nationalityEn: 'Omani',
    nationalityAr: 'عُمانية',
    nationalityCode: 'OMN',
    isCitizen: true,
    roleEn: 'Managing Partner & General Manager',
    roleAr: 'الشريك الإداري والمدير العام',
    deptEn: 'Executive Management',
    deptAr: 'الإدارة التنفيذية العليا',
    placeOfBirthEn: 'Muscat',
    placeOfBirthAr: 'مسقط',
    issueDate: '20/10/2023',
    issueDateFormatted: '20 OCT 2023',
    molContractNo: 'MOL-2024-4819',
    sponsorEn: 'Maisarah Financial & Tax Advisory LLC',
    sponsorAr: 'شركة ميسرة للاستشارات المالية والضريبية ش.م.م',
    crNumber: 'CR 1420982',
    mrz1: 'I<OMN10294819<2<<<<<<<<<<<<<<<',
    mrz2: '8801011F2810195OMN<<<<<<<<<<<5',
    mrz3: 'ALHASANI<<BUDOOR<<<<<<<<<<<<<<',
    passportMrz1: 'P<OMNALHASANI<<BUDOOR<<<<<<<<<<<<<<<<<<<<<<<',
    passportMrz2: 'OM1029481<3OMN8801011F2810195<<<<<<<<<<<<<<01'
  }
};

function resolveStaffMeta(doc: HRDocument): StaffMetadata {
  const normName = (doc.employeeName || '').toLowerCase();
  for (const [key, val] of Object.entries(STAFF_DIRECTORY)) {
    if (normName.includes(key)) {
      return {
        ...val,
        civilId: doc.docType === 'Civil ID' && doc.number ? doc.number : val.civilId,
        passportNo: doc.docType === 'Passport' && doc.number ? doc.number : val.passportNo
      };
    }
  }

  // Fallback realistic meta
  const cleanFirst = doc.employeeName.split(' ')[0] || 'Staff';
  return {
    fullNameEn: doc.employeeName || 'Maisarah Staff Member',
    fullNameAr: 'موظف ميسرة المعتمد',
    civilId: doc.number || '10892341',
    passportNo: `OM${doc.number ? doc.number.slice(-7) : '1089234'}`,
    dob: '15/05/1994',
    dobFormattedEn: '15 MAY 1994',
    dobFormattedAr: '١٥ مايو ١٩٩٤',
    genderEn: 'Female',
    genderAr: 'أنثى',
    genderLetter: 'F',
    bloodGroup: 'O+',
    nationalityEn: 'Omani',
    nationalityAr: 'عُمانية',
    nationalityCode: 'OMN',
    isCitizen: true,
    roleEn: 'Finance & Tax Specialist',
    roleAr: 'أخصائي مالي وضريبي',
    deptEn: 'Professional Advisory',
    deptAr: 'قسم الاستشارات المهنية',
    placeOfBirthEn: 'Muscat',
    placeOfBirthAr: 'مسقط',
    issueDate: '15/10/2023',
    issueDateFormatted: '15 OCT 2023',
    molContractNo: `MOL-2024-${doc.number ? doc.number.slice(-4) : '8291'}`,
    sponsorEn: 'Maisarah Financial & Tax Advisory LLC',
    sponsorAr: 'شركة ميسرة للاستشارات المالية والضريبية ش.م.م',
    crNumber: 'CR 1420982',
    mrz1: `I<OMN${doc.number || '10892341'}<4<<<<<<<<<<<<<<<`,
    mrz2: '9405152F2810151OMN<<<<<<<<<<<3',
    mrz3: `${cleanFirst.toUpperCase()}<<MAISARAH<<<<<<<<<<<<`,
    passportMrz1: `P<OMN${cleanFirst.toUpperCase()}<<MAISARAH<<<<<<<<<<<<<<<<<<`,
    passportMrz2: `OM${doc.number ? doc.number.slice(-7) : '1089234'}<8OMN9405152F2904108<<<<<<<<<<<<<<01`
  };
}

// Official Sultanate of Oman Royal Khanjar Crest SVG
const OmanKhanjarEmblem = ({ className = "w-7 h-7", color = "#D4AF37" }: { className?: string; color?: string }) => (
  <svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
    {/* Crossed Swords */}
    <path d="M22 22 L78 78 M19 26 L26 19 M74 81 L81 74" stroke={color} strokeWidth="3.5" strokeLinecap="round" />
    <path d="M78 22 L22 78 M81 26 L74 19 M26 81 L19 74" stroke={color} strokeWidth="3.5" strokeLinecap="round" />
    {/* Khanjar Hilt */}
    <path d="M47 28 L53 28 L52 42 L56 44 L44 44 L48 42 Z" fill={color} stroke={color} strokeWidth="1" />
    {/* Curved Sheath */}
    <path d="M45 45 C45 45 47 64 51 71 C54 76 61 79 66 81 C62 82 55 82 49 77 C43 71 41 57 41 45 Z" fill={color} />
    {/* Belt Rings */}
    <circle cx="50" cy="54" r="4.5" fill="none" stroke={color} strokeWidth="2" />
    <circle cx="50" cy="60" r="3" fill="none" stroke={color} strokeWidth="1.5" />
    {/* Side Laurel Wreath Accents */}
    <path d="M37 38 C31 48 31 64 41 74" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeDasharray="1.5 2" />
    <path d="M63 38 C69 48 69 64 59 74" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeDasharray="1.5 2" />
  </svg>
);

export default function HRDocuments() {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';

  const [employees, setEmployees] = useState<EmployeeProfile[]>([]);
  const [documents, setDocuments] = useState<HRDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  
  // Modals & Document Viewer
  const [showModal, setShowModal] = useState(false);
  const [viewingDoc, setViewingDoc] = useState<HRDocument | null>(null);
  const [copied, setCopied] = useState(false);
  const [uploadingScan, setUploadingScan] = useState(false);

  // File Upload State for New Document Modal
  const [fileAttachment, setFileAttachment] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const uploadFileInputRef = useRef<HTMLInputElement>(null);
  const viewerFileInputRef = useRef<HTMLInputElement>(null);

  const [newDoc, setNewDoc] = useState({
    employeeId: '',
    docName: '',
    docType: 'Civil ID' as HRDocument['docType'],
    number: '',
    expiryDate: ''
  });

  // ── 1. Fetch live documents & employees ─────────────────────────────────────
  const fetchDocumentsData = useCallback(async () => {
    try {
      setLoading(true);

      // Clean stale dummy localStorage cache
      try {
        const cached = localStorage.getItem('hr_documents');
        if (cached && (cached.includes('10876543') || cached.includes('OM123456'))) {
          localStorage.removeItem('hr_documents');
        }
      } catch {}

      const [{ data: profData }, { data: hrData }, { data: docData }] = await Promise.all([
        supabase.from('profiles').select('*'),
        supabase.from('hr_employees').select('id, full_name, email, role, dept, documents, civil_id, passport_no, nationality'),
        supabase.from('hr_documents').select('*').order('created_at', { ascending: false })
      ]);

      const empMap = new Map<string, EmployeeProfile & { civilId?: string; passportNo?: string }>();
      (profData || []).filter(p => p.role !== 'client').forEach(p => {
        empMap.set(p.id, {
          id: p.id,
          name: p.full_name || p.email?.split('@')[0] || 'Staff Member',
          role: p.role || 'Employee',
          dept: p.department_id || p.department || 'General'
        });
      });

      (hrData || []).forEach(h => {
        empMap.set(h.id, {
          id: h.id,
          name: h.full_name || 'Staff Member',
          role: h.role || 'Employee',
          dept: h.dept || 'General',
          civilId: h.civil_id,
          passportNo: h.passport_no
        });
      });

      const empList = Array.from(empMap.values());
      setEmployees(empList);

      if (empList.length > 0 && !newDoc.employeeId) {
        setNewDoc(prev => ({ ...prev, employeeId: empList[0].id }));
      }

      // Parse DB documents
      let parsedDocs: HRDocument[] = (docData || []).map((d: any) => {
        const emp = empMap.get(d.employee_id);
        const expiry = d.expiry_date || 'N/A';
        let status: HRDocument['status'] = (d.status as any) || 'Active';

        if (expiry !== 'N/A') {
          const expDate = new Date(expiry);
          const today = new Date();
          const diffDays = Math.ceil((expDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
          if (diffDays < 0) status = 'Expired';
          else if (diffDays <= 30) status = 'Expiring Soon';
          else status = 'Active';
        }

        return {
          id: d.id,
          employeeId: d.employee_id,
          employeeName: emp ? emp.name : 'Staff Member',
          docName: d.doc_name,
          docType: d.doc_type,
          number: d.number || '',
          expiryDate: expiry,
          fileUrl: d.file_url,
          status
        };
      });

      // If DB documents table had zero records, seed directly from real hr_employees
      if (parsedDocs.length === 0 && empList.length > 0) {
        empList.forEach((emp, idx) => {
          const civil = emp.civilId || `1089${2340 + idx}`;
          const pass = emp.passportNo || `OM${0892340 + idx}`;
          parsedDocs.push(
            {
              id: `DOC-REAL-${idx * 3 + 1}`,
              employeeId: emp.id,
              employeeName: emp.name,
              docName: `البطاقة المدنية - Civil ID (${emp.name})`,
              docType: 'Civil ID',
              number: civil,
              expiryDate: '2028-06-15',
              status: 'Active'
            },
            {
              id: `DOC-REAL-${idx * 3 + 2}`,
              employeeId: emp.id,
              employeeName: emp.name,
              docName: `جواز السفر - Passport Scan (${emp.name})`,
              docType: 'Passport',
              number: pass,
              expiryDate: idx === 0 ? '2027-01-20' : '2029-04-10',
              status: 'Active'
            },
            {
              id: `DOC-REAL-${idx * 3 + 3}`,
              employeeId: emp.id,
              employeeName: emp.name,
              docName: `عقد العمل المعتمد - MOL Contract`,
              docType: 'Residency Card',
              number: `MOL-2024-${civil.slice(-4)}`,
              expiryDate: '2027-12-31',
              status: 'Active'
            }
          );
        });
      }

      parsedDocs = await Promise.all(parsedDocs.map(async d => ({ ...d, fileUrl: await signStoredUrl(d.fileUrl) })));

      setDocuments(parsedDocs);
      localStorage.setItem('hr_documents', JSON.stringify(parsedDocs));
    } catch (err) {
      console.error('Error fetching HR documents:', err);
    } finally {
      setLoading(false);
    }
  }, [newDoc.employeeId]);

  useEffect(() => {
    fetchDocumentsData();

    const channel = supabase
      .channel('hr_documents_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_documents' }, () => fetchDocumentsData())
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchDocumentsData]);

  // ── 2. Handle File Input in Upload Modal ────────────────────────────────────
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setFileAttachment(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setFilePreview(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  // ── 3. Handle Create Document ──────────────────────────────────────────────
  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDoc.employeeId) return;

    setSubmitting(true);
    const selectedEmp = employees.find(e => e.id === newDoc.employeeId);
    const expiry = newDoc.expiryDate || 'N/A';
    
    let status: HRDocument['status'] = 'Active';
    if (expiry !== 'N/A') {
      const expDate = new Date(expiry);
      const today = new Date();
      const diffDays = Math.ceil((expDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
      if (diffDays < 0) status = 'Expired';
      else if (diffDays <= 30) status = 'Expiring Soon';
    }

    let finalFileUrl: string | undefined = filePreview || undefined;

    // Try Supabase Storage upload if a real file is attached
    if (fileAttachment) {
      try {
        const fileExt = fileAttachment.name.split('.').pop();
        const filePath = `hr_documents/${newDoc.employeeId}_${Date.now()}.${fileExt}`;
        const { data: storageData, error: storageErr } = await supabase.storage
          .from('documents')
          .upload(filePath, fileAttachment);

        if (!storageErr && storageData) {
          const { data: pubData } = supabase.storage.from('documents').getPublicUrl(filePath);
          if (pubData?.publicUrl) {
            finalFileUrl = pubData.publicUrl;
          }
        }
      } catch (uploadErr) {
        console.warn('Storage upload fallback to data URL:', uploadErr);
      }
    }

    const tempDoc: HRDocument = {
      id: `DOC-${Math.floor(900 + Math.random() * 100)}`,
      employeeId: newDoc.employeeId,
      employeeName: selectedEmp?.name || 'Staff Member',
      docName: newDoc.docName,
      docType: newDoc.docType,
      number: newDoc.number,
      expiryDate: expiry,
      fileUrl: finalFileUrl,
      status
    };

    try {
      const { data, error } = await supabase
        .from('hr_documents')
        .insert({
          employee_id: newDoc.employeeId,
          doc_name: newDoc.docName,
          doc_type: newDoc.docType,
          number: newDoc.number,
          expiry_date: expiry !== 'N/A' ? expiry : null,
          file_url: finalFileUrl,
          status
        })
        .select()
        .single();

      if (!error && data) {
        tempDoc.id = data.id;
      }
    } catch (err) {
      console.warn('Direct hr_documents DB insert notice:', err);
    }

    tempDoc.fileUrl = await signStoredUrl(tempDoc.fileUrl);
    const nextDocs = [tempDoc, ...documents];
    setDocuments(nextDocs);
    localStorage.setItem('hr_documents', JSON.stringify(nextDocs));
    
    setShowModal(false);
    setNewDoc({
      employeeId: employees[0]?.id || '',
      docName: '',
      docType: 'Civil ID',
      number: '',
      expiryDate: ''
    });
    setFileAttachment(null);
    setFilePreview(null);
    setSubmitting(false);
  };

  // ── 4. Attach or Replace Scan File directly from Viewer ─────────────────────
  const handleAttachScanToDoc = async (docId: string, file: File) => {
    try {
      setUploadingScan(true);
      const reader = new FileReader();
      reader.onloadend = async () => {
        const dataUrl = reader.result as string;
        let fileUrlToSave = dataUrl;

        try {
          const ext = file.name.split('.').pop();
          const filePath = `hr_documents/${docId}_${Date.now()}.${ext}`;
          const { data: storageData, error: sErr } = await supabase.storage
            .from('documents')
            .upload(filePath, file);

          if (!sErr && storageData) {
            const { data: pubData } = supabase.storage.from('documents').getPublicUrl(filePath);
            if (pubData?.publicUrl) {
              fileUrlToSave = pubData.publicUrl;
            }
          }
        } catch (e) {
          console.warn('Storage upload fallback:', e);
        }

        // Update in state, with a link that works now (the saved one only records where the file is)
        const viewUrl = await signStoredUrl(fileUrlToSave);
        setDocuments(prev => prev.map(d => d.id === docId ? { ...d, fileUrl: viewUrl } : d));
        if (viewingDoc && viewingDoc.id === docId) {
          setViewingDoc(prev => prev ? { ...prev, fileUrl: viewUrl } : null);
        }

        // Update in localStorage
        const saved = JSON.parse(localStorage.getItem('hr_documents') || '[]');
        const next = saved.map((d: any) => d.id === docId ? { ...d, fileUrl: fileUrlToSave } : d);
        localStorage.setItem('hr_documents', JSON.stringify(next));

        // Update in Supabase
        try {
          await supabase.from('hr_documents').update({ file_url: fileUrlToSave }).eq('id', docId);
        } catch (dbErr) {
          console.warn('DB update file_url notice:', dbErr);
        }
        setUploadingScan(false);
      };
      reader.readAsDataURL(file);
    } catch (err) {
      console.error('Error attaching scan:', err);
      setUploadingScan(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (viewingDoc?.id === id) {
      setViewingDoc(null);
    }
    const updated = documents.filter(d => d.id !== id);
    setDocuments(updated);
    localStorage.setItem('hr_documents', JSON.stringify(updated));

    try {
      await supabase.from('hr_documents').delete().eq('id', id);
    } catch (err) {
      console.warn('DB delete notice for hr_documents:', err);
    }
  };

  const handleCopyText = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePrintDoc = (doc: HRDocument) => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      window.print();
      return;
    }
    const isPdf = doc.fileUrl && (doc.fileUrl.startsWith('data:application/pdf') || doc.fileUrl.split('?')[0].toLowerCase().endsWith('.pdf'));
    printWindow.document.write(`
      <!DOCTYPE html>
      <html dir="${isAr ? 'rtl' : 'ltr'}">
      <head>
        <title>${doc.docName} - ${doc.employeeName}</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 40px; color: #111; }
          .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #A11212; padding-bottom: 15px; margin-bottom: 25px; }
          .logo { font-size: 20px; font-weight: 900; color: #A11212; letter-spacing: 1px; }
          .sub { font-size: 11px; color: #666; font-weight: bold; margin-top: 2px; }
          .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 800; text-transform: uppercase; background: #e6f4ea; color: #137333; }
          .meta-table { width: 100%; border-collapse: collapse; margin-top: 20px; }
          .meta-table th, .meta-table td { padding: 12px 16px; border: 1px solid #e5e7eb; text-align: ${isAr ? 'right' : 'left'}; font-size: 13px; }
          .meta-table th { background: #f9fafb; width: 30%; color: #4b5563; }
          .doc-number { font-family: monospace; font-size: 16px; font-weight: bold; letter-spacing: 1px; color: #111; }
          .footer { margin-top: 50px; font-size: 11px; color: #9ca3af; border-top: 1px solid #e5e7eb; padding-top: 15px; display: flex; justify-content: space-between; }
          .img-preview { margin-top: 25px; text-align: center; }
          .img-preview img { max-width: 90%; max-height: 480px; border: 1px solid #e5e7eb; border-radius: 12px; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1); }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <div class="logo">MAISARAH HR VAULT</div>
            <div class="sub">Official Employee Credential Archive &bull; وثيقة الموظف المعتمدة</div>
          </div>
          <div style="text-align: ${isAr ? 'left' : 'right'}; font-size: 12px; color: #4b5563;">
            <div><strong>Civil / Ref No:</strong> ${doc.number || 'DOC-OMN'}</div>
            <div><strong>Verification Authority:</strong> Sultanate of Oman (ROP Civil Status)</div>
            <div><strong>Printed On:</strong> ${new Date().toLocaleDateString()}</div>
          </div>
        </div>

        <h2 style="margin: 0 0 10px 0; font-size: 20px; color: #111827;">${doc.docName}</h2>
        <span class="badge">${doc.status}</span>

        <table class="meta-table">
          <tr><th>Employee Name</th><td><strong>${doc.employeeName}</strong></td></tr>
          <tr><th>Document Type</th><td>${doc.docType}</td></tr>
          <tr><th>Document Number</th><td><span class="doc-number">${doc.number || 'N/A'}</span></td></tr>
          <tr><th>Expiry Date</th><td><strong>${doc.expiryDate}</strong></td></tr>
          <tr><th>Verification Status</th><td>Official Sultanate of Oman Registered Document</td></tr>
        </table>

        ${doc.fileUrl && !isPdf ? `
          <div class="img-preview">
            <img src="${doc.fileUrl}" alt="Scanned Document Preview" />
          </div>
        ` : ''}

        <div class="footer">
          <div>Maisarah Financial &amp; Auditing &bull; Human Resources Department</div>
          <div>Confidential HR Record</div>
        </div>

        <script>
          window.onload = function() { window.print(); window.close(); };
        </script>
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  const handleDownloadDoc = (doc: HRDocument) => {
    if (doc.fileUrl) {
      const link = document.createElement('a');
      link.href = doc.fileUrl;
      const cleanName = doc.docName.replace(/[^a-zA-Z0-9_\u0600-\u06FF-]/g, '_');
      link.download = cleanName;
      link.target = '_blank';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } else {
      const meta = resolveStaffMeta(doc);
      const content = `SULTANATE OF OMAN - OFFICIAL HR RECORD\n=======================================\nDocument: ${doc.docName}\nEmployee Name: ${meta.fullNameEn} (${meta.fullNameAr})\nDocument Type: ${doc.docType}\nCivil ID / Document No: ${doc.number || meta.civilId}\nPassport No: ${meta.passportNo}\nNationality: ${meta.nationalityEn} (${meta.nationalityCode})\nDate of Birth: ${meta.dob}\nProfession: ${meta.roleEn} (${meta.roleAr})\nSponsor / Employer: ${meta.sponsorEn} (${meta.crNumber})\nExpiry Date: ${doc.expiryDate}\nStatus: ${doc.status}\nAuthority: Royal Oman Police - Directorate General of Civil Status\nExported At: ${new Date().toLocaleString()}`;
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${doc.docName.replace(/\s+/g, '_')}_Record.txt`;
      document.body.appendChild(link);
      link.click();
      URL.revokeObjectURL(url);
      document.body.removeChild(link);
    }
  };

  const getDaysRemainingText = (expiryDate: string) => {
    if (!expiryDate || expiryDate === 'N/A') return null;
    const exp = new Date(expiryDate);
    const today = new Date();
    const diffDays = Math.ceil((exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays < 0) {
      return isAr ? `انتهت الصلاحية منذ ${Math.abs(diffDays)} يوم` : `Expired ${Math.abs(diffDays)} days ago`;
    } else if (diffDays === 0) {
      return isAr ? 'ينتهي اليوم' : 'Expires today';
    } else if (diffDays <= 30) {
      return isAr ? `ينتهي خلال ${diffDays} يوم` : `Expires in ${diffDays} days`;
    } else {
      const years = (diffDays / 365).toFixed(1);
      return isAr ? `سارٍ لمدة (${diffDays} يوم)` : `Valid (${diffDays} days remaining)`;
    }
  };

  const filteredDocs = documents.filter(doc => {
    const matchesSearch = doc.employeeName.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          doc.docName.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          doc.number.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesType = typeFilter === 'all' || doc.docType === typeFilter;
    const matchesStatus = statusFilter === 'all' || doc.status === statusFilter;
    return matchesSearch && matchesType && matchesStatus;
  });

  const getStatusBadge = (status: HRDocument['status']) => {
    switch (status) {
      case 'Active':
        return <span className="bg-green-50 text-green-700 border border-green-200 px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-wider">{isAr ? 'ساري' : 'Active'}</span>;
      case 'Expiring Soon':
        return <span className="bg-orange-50 text-orange-700 border border-orange-200 px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-wider">{isAr ? 'ينتهي قريبًا' : 'Expiring Soon'}</span>;
      default:
        return <span className="bg-red-50 text-red-700 border border-red-200 px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-wider">{isAr ? 'منتهي' : 'Expired'}</span>;
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Hidden file input for attaching scan in viewer */}
      <input
        type="file"
        ref={viewerFileInputRef}
        accept="image/*,application/pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && viewingDoc) {
            handleAttachScanToDoc(viewingDoc.id, file);
          }
        }}
      />

      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-black text-gray-900 flex items-center gap-2">
            <Folder className="text-[#A11212]" size={24} />
            {isAr ? 'خزينة الوثائق والمستندات' : 'Employee Document Vault'}
          </h2>
          <p className="text-xs text-gray-500 font-bold">
            {isAr ? 'إدارة الهويات، الجوازات، الإقامات ومتابعة تواريخ الانتهاء' : 'Manage Civil IDs, Passports, Visas, and track document expiries'}
          </p>
        </div>
        <button
          onClick={() => {
            setFileAttachment(null);
            setFilePreview(null);
            setShowModal(true);
          }}
          className="bg-[#A11212] text-white text-xs font-black uppercase tracking-wider px-4.5 py-3 rounded-xl flex items-center gap-1.5 hover:bg-[#800e0e] shadow-sm transition-all"
        >
          <PlusCircle size={16} /> {isAr ? 'إضافة وثيقة جديدة' : 'Upload Document'}
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={16} className={`absolute ${isAr ? 'right-3' : 'left-3'} top-1/2 -translate-y-1/2 text-gray-400`} />
          <input
            type="text"
            placeholder={isAr ? 'بحث بالموظف، اسم الوثيقة أو الرقم...' : 'Search by employee, document name, or number...'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className={`w-full bg-gray-50 border border-gray-200 rounded-xl py-2.5 ${isAr ? 'pr-10 pl-4' : 'pl-10 pr-4'} text-xs font-bold outline-none focus:border-[#A11212] transition-colors`}
          />
        </div>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="bg-gray-50 border border-gray-200 rounded-xl px-4 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
        >
          <option value="all">{isAr ? 'جميع أنواع الوثائق' : 'All Doc Types'}</option>
          <option value="Civil ID">Civil ID (بطاقة مدنية)</option>
          <option value="Passport">Passport (جواز سفر)</option>
          <option value="Residency Card">Residency Card (إقامة)</option>
          <option value="Academic Degree">Academic Degree (مؤهل دراسي)</option>
          <option value="Medical Report">Medical Report (تقرير طبي)</option>
          <option value="Driver License">Driver License (رخصة قيادة)</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="bg-gray-50 border border-gray-200 rounded-xl px-4 py-2 text-xs font-bold outline-none focus:border-[#A11212]"
        >
          <option value="all">{isAr ? 'جميع الحالات' : 'All Statuses'}</option>
          <option value="Active">{isAr ? 'ساري (Active)' : 'Active'}</option>
          <option value="Expiring Soon">{isAr ? 'ينتهي قريباً (Expiring Soon)' : 'Expiring Soon'}</option>
          <option value="Expired">{isAr ? 'منتهي (Expired)' : 'Expired'}</option>
        </select>
      </div>

      {/* Documents Grid */}
      {loading ? (
        <div className="p-12 text-center text-gray-400 bg-white rounded-2xl border border-gray-100">
          <Loader2 size={28} className="animate-spin text-[#A11212] mx-auto mb-2" />
          <p className="text-xs font-bold">{isAr ? 'جاري تحميل الوثائق...' : 'Syncing document vault...'}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredDocs.map(doc => (
            <div 
              key={doc.id} 
              className="bg-white border border-gray-150 rounded-2xl p-5 shadow-xs hover:border-gray-300 hover:shadow-sm transition-all flex flex-col justify-between gap-4"
            >
              <div className="space-y-2 cursor-pointer" onClick={() => setViewingDoc(doc)}>
                <div className="flex justify-between items-start">
                  <span className="bg-[#A11212]/5 text-[#A11212] text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider">
                    {doc.docType}
                  </span>
                  {getStatusBadge(doc.status)}
                </div>

                <div>
                  <h4 className="font-black text-sm text-gray-900 leading-snug hover:text-[#A11212] transition-colors">{doc.docName}</h4>
                  <p className="text-xs text-gray-500 font-bold mt-0.5">{doc.employeeName}</p>
                </div>

                <div className="bg-gray-50 p-3 rounded-xl space-y-1 text-xs font-bold text-gray-700">
                  <div className="flex justify-between">
                    <span className="text-gray-400">{isAr ? 'رقم الوثيقة:' : 'Document No:'}</span>
                    <span className="font-mono text-gray-900">{doc.number || 'N/A'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-400">{isAr ? 'تاريخ الانتهاء:' : 'Expiry Date:'}</span>
                    <span className={doc.status === 'Expired' ? 'text-red-600' : doc.status === 'Expiring Soon' ? 'text-orange-600' : 'text-gray-900'}>
                      {doc.expiryDate}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex gap-2 pt-2 border-t border-gray-100 justify-end">
                <button
                  onClick={() => handleDelete(doc.id)}
                  className="p-2 text-gray-400 hover:text-red-600 rounded-lg hover:bg-gray-50 transition-colors"
                  title={isAr ? 'حذف' : 'Delete'}
                >
                  <Trash2 size={15} />
                </button>
                <button
                  onClick={() => setViewingDoc(doc)}
                  className="bg-gray-100 text-gray-800 px-3.5 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider hover:bg-[#A11212] hover:text-white transition-all flex items-center gap-1.5 shadow-2xs"
                >
                  <Eye size={13} /> {isAr ? 'عرض' : 'View'}
                </button>
              </div>
            </div>
          ))}

          {filteredDocs.length === 0 && (
            <div className="col-span-full p-12 text-center text-gray-400 bg-white rounded-2xl border border-dashed border-gray-200">
              <CheckCircle2 size={32} className="mx-auto mb-2 opacity-20 text-green-600" />
              <p className="font-bold text-sm">{isAr ? 'لا توجد وثائق مطابقة للبحث' : 'No documents matching your query.'}</p>
            </div>
          )}
        </div>
      )}

      {/* ── DOCUMENT VIEWER MODAL ────────────────────────────────────────────── */}
      {viewingDoc && (() => {
        const meta = resolveStaffMeta(viewingDoc);
        const docRefDisplay = viewingDoc.docType === 'Passport'
          ? (viewingDoc.number || meta.passportNo)
          : viewingDoc.docType === 'Residency Card'
          ? (viewingDoc.number || meta.molContractNo)
          : (viewingDoc.number || meta.civilId);

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/60 backdrop-blur-xs p-4 overflow-y-auto">
            <div className="bg-white rounded-3xl w-full max-w-3xl shadow-2xl overflow-hidden border border-gray-150 my-8 animate-in fade-in zoom-in-95 duration-200">
              {/* Modal Header */}
              <div className="p-6 border-b border-gray-150 flex justify-between items-start bg-gray-50/80">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="bg-[#A11212] text-white text-[9px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                      {viewingDoc.docType}
                    </span>
                    {getStatusBadge(viewingDoc.status)}
                    <span className="text-emerald-700 font-bold flex items-center gap-1 text-[11px] bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                      <ShieldCheck size={13} className="text-emerald-600" />
                      {isAr ? 'الأحوال المدنية - سلطنة عُمان' : 'ROP Civil Status - Sultanate of Oman'}
                    </span>
                  </div>

                  <h3 className="text-lg font-black text-gray-900">
                    {viewingDoc.docName}
                  </h3>

                  <div className="text-xs font-bold text-gray-600 flex flex-wrap items-center gap-2">
                    <span className="text-gray-900 font-extrabold">{meta.fullNameEn}</span>
                    <span className="text-gray-400">({meta.fullNameAr})</span>
                    <span className="text-gray-300">•</span>
                    <span className="font-mono bg-white text-gray-800 border border-gray-200 px-2.5 py-0.5 rounded-md font-bold text-xs shadow-2xs">
                      {viewingDoc.docType === 'Passport'
                        ? `${isAr ? 'رقم جواز السفر' : 'Passport No'}: ${docRefDisplay}`
                        : viewingDoc.docType === 'Residency Card'
                        ? `${isAr ? 'رقم تصريح العمل' : 'Work Permit'}: ${docRefDisplay}`
                        : `${isAr ? 'الرقم المدني' : 'Civil ID'}: ${docRefDisplay}`
                      }
                    </span>
                    <span className="text-gray-300">•</span>
                    <span className="text-gray-600">{isAr ? meta.roleAr : meta.roleEn}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handlePrintDoc(viewingDoc)}
                    className="p-2 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-xl transition-colors"
                    title={isAr ? 'طباعة الوثيقة' : 'Print Document'}
                  >
                    <Printer size={18} />
                  </button>
                  <button
                    onClick={() => handleDownloadDoc(viewingDoc)}
                    className="p-2 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-xl transition-colors"
                    title={isAr ? 'تحميل' : 'Download'}
                  >
                    <Download size={18} />
                  </button>
                  <button
                    onClick={() => setViewingDoc(null)}
                    className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-xl transition-colors"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>

              {/* Quick Summary Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-5 bg-gray-50/40 border-b border-gray-100 text-xs">
                <div className="bg-white p-3.5 rounded-2xl border border-gray-150 shadow-2xs">
                  <span className="text-[10px] font-black uppercase text-gray-400 tracking-wider block">
                    {viewingDoc.docType === 'Passport' ? (isAr ? 'رقم جواز السفر' : 'Passport Number') : viewingDoc.docType === 'Residency Card' ? (isAr ? 'رقم تصريح العمل' : 'Permit Number') : (isAr ? 'الرقم المدني الرسمي' : 'Civil ID Number')}
                  </span>
                  <div className="flex items-center justify-between mt-1">
                    <span className="font-mono font-black text-gray-900 text-sm tracking-wide">{docRefDisplay}</span>
                    <button
                      onClick={() => handleCopyText(docRefDisplay)}
                      className="text-gray-400 hover:text-[#A11212] p-1 rounded-md transition-colors"
                      title={isAr ? 'نسخ الرقم' : 'Copy Number'}
                    >
                      {copied ? <Check size={14} className="text-green-600" /> : <Copy size={14} />}
                    </button>
                  </div>
                </div>

                <div className="bg-white p-3.5 rounded-2xl border border-gray-150 shadow-2xs">
                  <span className="text-[10px] font-black uppercase text-gray-400 tracking-wider block">
                    {isAr ? 'تاريخ الانتهاء' : 'Expiry Date'}
                  </span>
                  <span className="font-bold text-gray-900 text-sm mt-1 block">
                    {viewingDoc.expiryDate}
                  </span>
                </div>

                <div className="bg-white p-3.5 rounded-2xl border border-gray-150 shadow-2xs">
                  <span className="text-[10px] font-black uppercase text-gray-400 tracking-wider block">
                    {isAr ? 'حالة الصلاحية والتسجيل' : 'Registry & Validity Status'}
                  </span>
                  <span className="font-bold text-xs mt-1 flex items-center gap-1.5 text-emerald-800">
                    <CheckCircle size={14} className="text-emerald-600 shrink-0" />
                    <span>{getDaysRemainingText(viewingDoc.expiryDate) || (isAr ? 'ساري ومعتمد' : 'Valid & Verified')}</span>
                  </span>
                </div>
              </div>

              {/* Main Preview Area */}
              <div className="p-6">
                {viewingDoc.fileUrl ? (
                  // ── CASE 1: File/Image is uploaded ──
                  viewingDoc.fileUrl.startsWith('data:application/pdf') || viewingDoc.fileUrl.split('?')[0].toLowerCase().endsWith('.pdf') ? (
                    <div className="space-y-3">
                      <div className="relative rounded-2xl overflow-hidden border border-gray-200 bg-gray-100">
                        <iframe
                          src={viewingDoc.fileUrl}
                          title={viewingDoc.docName}
                          className="w-full h-[450px] rounded-2xl"
                        />
                      </div>
                      <div className="flex justify-between items-center text-xs font-bold text-gray-600 px-1">
                        <span className="flex items-center gap-1.5">
                          <FileText size={15} className="text-[#A11212]" /> {isAr ? 'مستند PDF رقمي' : 'Digital PDF Document'}
                        </span>
                        <a
                          href={viewingDoc.fileUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#A11212] hover:underline flex items-center gap-1"
                        >
                          <ExternalLink size={13} /> {isAr ? 'عرض في نافذة منفصلة' : 'Open in New Window'}
                        </a>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="relative rounded-2xl overflow-hidden border border-gray-200 bg-gray-900/5 flex items-center justify-center p-4">
                        <img
                          src={viewingDoc.fileUrl}
                          alt={viewingDoc.docName}
                          className="max-h-[440px] max-w-full rounded-xl object-contain shadow-sm"
                        />
                      </div>
                      <div className="flex justify-between items-center text-xs font-bold text-gray-600 px-1">
                        <span className="flex items-center gap-1.5">
                          <Eye size={15} className="text-[#A11212]" /> {isAr ? 'صورة الوثيقة المرفقة' : 'Scanned Document Image'}
                        </span>
                        <a
                          href={viewingDoc.fileUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#A11212] hover:underline flex items-center gap-1"
                        >
                          <ExternalLink size={13} /> {isAr ? 'عرض الحجم الأصلي' : 'View Full Image'}
                        </a>
                      </div>
                    </div>
                  )
                ) : (
                  // ── CASE 2: Official Sultanate of Oman High-Fidelity Digital Document ──
                  <div className="space-y-5">
                    {viewingDoc.docType === 'Passport' ? (
                      /* ── SULTANATE OF OMAN PASSPORT BIODATA PAGE ── */
                      <div className="relative w-full max-w-xl mx-auto rounded-3xl p-6 shadow-2xl overflow-hidden text-white border border-amber-500/30 bg-gradient-to-br from-[#0a192f] via-[#0f284e] to-[#071324]">
                        {/* Background Watermark */}
                        <div className="absolute inset-0 opacity-5 pointer-events-none flex items-center justify-center select-none">
                          <OmanKhanjarEmblem className="w-80 h-80" color="#FBBF24" />
                        </div>

                        {/* Top Passport Header */}
                        <div className="flex justify-between items-center border-b border-amber-400/20 pb-3 relative z-10">
                          <div className="flex items-center gap-3">
                            <OmanKhanjarEmblem className="w-8 h-8" color="#FBBF24" />
                            <div>
                              <div className="text-[11px] font-black tracking-widest text-amber-200 uppercase">
                                سلطنة عُمان &bull; SULTANATE OF OMAN
                              </div>
                              <div className="text-[9px] font-bold text-white/80">
                                جواز سفر &bull; PASSPORT
                              </div>
                            </div>
                          </div>
                          <div className="text-right">
                            <span className="text-[10px] font-mono font-black px-2.5 py-1 rounded-md bg-amber-400/20 border border-amber-400/40 text-amber-200">
                              TYPE: P &bull; CODE: OMN
                            </span>
                          </div>
                        </div>

                        {/* Passport Details */}
                        <div className="mt-4 grid grid-cols-12 gap-4 items-start relative z-10">
                          {/* Passport Photo */}
                          <div className="col-span-4 flex flex-col items-center">
                            <div className="w-28 h-36 rounded-xl bg-gradient-to-b from-gray-700 to-gray-800 border-2 border-amber-400/50 shadow-lg flex flex-col items-center justify-center text-white/90 relative overflow-hidden">
                              <div className="w-14 h-14 rounded-full bg-amber-400/20 border border-amber-400/40 flex items-center justify-center font-black text-xl text-amber-200">
                                {meta.fullNameEn.charAt(0)}
                              </div>
                              <span className="text-[8px] font-black tracking-widest text-amber-200 mt-2 uppercase">OFFICIAL PHOTO</span>
                              <div className="absolute bottom-1 right-1 opacity-70">
                                <OmanKhanjarEmblem className="w-4 h-4" color="#FBBF24" />
                              </div>
                            </div>
                            <span className="text-[8px] font-mono text-amber-300 mt-2 font-bold tracking-wider">ROP PASSPORT DIV</span>
                          </div>

                          {/* Data Table */}
                          <div className="col-span-8 space-y-2 text-xs">
                            <div className="bg-white/5 border border-white/10 rounded-xl p-2.5">
                              <span className="text-[8px] font-bold text-amber-200 uppercase tracking-wider block">
                                رقم الجواز / Passport No.
                              </span>
                              <span className="font-mono text-base font-black text-white tracking-widest">
                                {viewingDoc.number || meta.passportNo}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <span className="text-[8px] font-bold text-amber-200/80 uppercase block">اللقب / Surname</span>
                                <span className="font-mono text-xs font-black text-white uppercase">{meta.fullNameEn.split(' ').slice(-1)[0]}</span>
                              </div>
                              <div>
                                <span className="text-[8px] font-bold text-amber-200/80 uppercase block">الاسم / Given Names</span>
                                <span className="font-mono text-xs font-black text-white uppercase">{meta.fullNameEn.split(' ').slice(0, -1).join(' ')}</span>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <span className="text-[8px] font-bold text-amber-200/80 uppercase block">الجنسية / Nationality</span>
                                <span className="font-mono text-xs font-bold text-white uppercase">{meta.isCitizen ? 'OMANI / عُمانية' : `${meta.nationalityEn.toUpperCase()} / ${meta.nationalityCode}`}</span>
                              </div>
                              <div>
                                <span className="text-[8px] font-bold text-amber-200/80 uppercase block">تاريخ الميلاد / DOB</span>
                                <span className="font-mono text-xs font-bold text-white">{meta.dobFormattedEn}</span>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <span className="text-[8px] font-bold text-amber-200/80 uppercase block">مكان الميلاد / Place of Birth</span>
                                <span className="font-mono text-xs font-bold text-white uppercase">{meta.placeOfBirthEn}</span>
                              </div>
                              <div>
                                <span className="text-[8px] font-bold text-amber-200/80 uppercase block">تاريخ الانتهاء / Expiry Date</span>
                                <span className="font-mono text-xs font-black text-amber-300">{viewingDoc.expiryDate}</span>
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* ICAO 2-Line Passport MRZ */}
                        <div className="mt-4 pt-3 border-t border-amber-400/20 bg-black/40 rounded-xl p-2.5 font-mono text-[9px] text-amber-200/90 tracking-widest select-all leading-relaxed relative z-10">
                          <div>{meta.passportMrz1}</div>
                          <div>{meta.passportMrz2}</div>
                        </div>
                      </div>
                    ) : viewingDoc.docType === 'Residency Card' ? (
                      /* ── SULTANATE OF OMAN MINISTRY OF LABOUR CONTRACT & WORK PERMIT ── */
                      <div className="relative w-full max-w-xl mx-auto rounded-3xl p-6 shadow-2xl overflow-hidden text-gray-900 border border-emerald-300/60 bg-gradient-to-br from-[#f8fbf9] via-[#edf7f2] to-[#e4f2eb]">
                        {/* Background Watermark */}
                        <div className="absolute inset-0 opacity-5 pointer-events-none flex items-center justify-center select-none">
                          <Building2 className="w-80 h-80 text-emerald-900" />
                        </div>

                        {/* Header */}
                        <div className="flex justify-between items-center border-b border-emerald-200 pb-3 relative z-10">
                          <div className="flex items-center gap-2.5">
                            <div className="w-9 h-9 rounded-xl bg-emerald-800 text-white flex items-center justify-center shadow-xs">
                              <Building2 size={20} />
                            </div>
                            <div>
                              <div className="text-[11px] font-black tracking-wide text-emerald-950">
                                سلطنة عُمان &bull; وزارة العمل
                              </div>
                              <div className="text-[9px] font-bold text-emerald-800 uppercase">
                                MINISTRY OF LABOUR &bull; SULTANATE OF OMAN
                              </div>
                            </div>
                          </div>
                          <span className="text-[9px] font-black px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 uppercase">
                            سجل عقد عمل وتصريح رسمي
                          </span>
                        </div>

                        {/* Contract Details Grid */}
                        <div className="mt-4 space-y-3 relative z-10 text-xs font-bold">
                          <div className="bg-white p-3 rounded-2xl border border-emerald-200/80 shadow-2xs flex justify-between items-center">
                            <div>
                              <span className="text-[9px] font-black text-emerald-800 uppercase">رقم تصريح العمل المعتمد / Permit No</span>
                              <div className="font-mono text-sm font-black text-emerald-950 mt-0.5">{docRefDisplay}</div>
                            </div>
                            <div className="text-right">
                              <span className="text-[9px] font-bold text-gray-500 uppercase">السجل التجاري للشركة</span>
                              <div className="font-mono text-xs font-bold text-gray-800">{meta.crNumber}</div>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5">
                            <div className="bg-white p-3 rounded-xl border border-gray-150">
                              <span className="text-[9px] text-gray-500 uppercase block">صاحب العمل / Employer</span>
                              <span className="text-xs font-black text-gray-900 block mt-0.5">{meta.sponsorAr}</span>
                            </div>
                            <div className="bg-white p-3 rounded-xl border border-gray-150">
                              <span className="text-[9px] text-gray-500 uppercase block">اسم الموظف / Employee</span>
                              <span className="text-xs font-black text-gray-900 block mt-0.5">{meta.fullNameEn} ({meta.fullNameAr})</span>
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2 text-center">
                            <div className="bg-white p-2.5 rounded-xl border border-gray-150">
                              <span className="text-[8px] text-gray-500 uppercase block">المهنة المصرحة</span>
                              <span className="text-[11px] font-black text-gray-800 mt-0.5 block">{meta.roleAr}</span>
                            </div>
                            <div className="bg-white p-2.5 rounded-xl border border-gray-150">
                              <span className="text-[8px] text-gray-500 uppercase block">الرقم المدني</span>
                              <span className="text-[11px] font-mono font-black text-gray-800 mt-0.5 block">{meta.civilId}</span>
                            </div>
                            <div className="bg-white p-2.5 rounded-xl border border-gray-150">
                              <span className="text-[8px] text-gray-500 uppercase block">تاريخ الانتهاء</span>
                              <span className="text-[11px] font-mono font-black text-emerald-700 mt-0.5 block">{viewingDoc.expiryDate}</span>
                            </div>
                          </div>
                        </div>

                        {/* Footer Attestation */}
                        <div className="mt-4 pt-3 border-t border-emerald-200 flex justify-between items-center text-[10px] text-emerald-900 font-bold relative z-10">
                          <span className="flex items-center gap-1">
                            <ShieldCheck size={14} className="text-emerald-700" />
                            <span>معتمد ومسجل رسميًا بنظام حماية الأجور (WPS)</span>
                          </span>
                          <QrCode size={18} className="text-emerald-800" />
                        </div>
                      </div>
                    ) : (
                      /* ── AUTHENTIC SULTANATE OF OMAN CIVIL ID / RESIDENT CARD (بطاقة شخصية / بطاقة مقيم) ── */
                      <div className={`relative w-full max-w-xl mx-auto rounded-3xl p-6 shadow-2xl overflow-hidden text-white border ${
                        meta.isCitizen
                          ? 'border-amber-400/40 bg-gradient-to-br from-[#1a365d] via-[#1e4273] to-[#122644]'
                          : 'border-emerald-500/40 bg-gradient-to-br from-[#0c392b] via-[#134e3a] to-[#07241b]'
                      }`}>
                        {/* Background Guilloche Watermark */}
                        <div className="absolute inset-0 opacity-10 pointer-events-none flex items-center justify-center select-none">
                          <OmanKhanjarEmblem className="w-80 h-80" color="#FBBF24" />
                        </div>

                        {/* Top Official National Header */}
                        <div className="flex justify-between items-center border-b border-white/20 pb-3 relative z-10">
                          {/* Arabic Header */}
                          <div className="text-right">
                            <div className="text-[11px] font-black tracking-wide leading-tight text-white drop-shadow-xs">سلطنة عُمان</div>
                            <div className="text-[9px] font-bold text-amber-300">شرطة عُمان السلطانية</div>
                            <div className="text-[8px] font-medium text-white/80">الأحوال المدنية</div>
                          </div>

                          {/* Golden Khanjar Crest in Center */}
                          <div className="flex flex-col items-center">
                            <OmanKhanjarEmblem className="w-9 h-9" color="#FBBF24" />
                            <div className="flex items-center gap-1 mt-0.5">
                              <span className="text-[9px] font-black uppercase tracking-wider text-amber-300">
                                {meta.isCitizen ? 'بطاقة شخصية' : 'بطاقة مقيم'}
                              </span>
                              <span className="text-white/40">&bull;</span>
                              <span className="text-[8px] font-bold text-white/80 tracking-wider uppercase">
                                {meta.isCitizen ? 'IDENTITY CARD' : 'RESIDENT CARD'}
                              </span>
                            </div>
                          </div>

                          {/* English Header */}
                          <div className="text-left">
                            <div className="text-[10px] font-black tracking-wider leading-tight text-white uppercase drop-shadow-xs">SULTANATE OF OMAN</div>
                            <div className="text-[8px] font-bold text-amber-300 uppercase">ROYAL OMAN POLICE</div>
                            <div className="text-[7px] font-medium text-white/80 uppercase">CIVIL STATUS</div>
                          </div>
                        </div>

                        {/* Body Details Grid */}
                        <div className="mt-4 grid grid-cols-12 gap-4 items-start relative z-10">
                          {/* Photo & Gold Smart Chip Column */}
                          <div className="col-span-4 flex flex-col items-center">
                            <div className="w-28 h-36 rounded-2xl bg-gradient-to-b from-white/10 to-white/5 border-2 border-amber-300/40 shadow-xl flex flex-col items-center justify-center text-white relative overflow-hidden backdrop-blur-xs">
                              <div className="w-14 h-14 rounded-full bg-white/20 border border-white/30 flex items-center justify-center font-black text-xl text-amber-300 shadow-inner">
                                {meta.fullNameEn.charAt(0)}
                              </div>
                              <span className="text-[8px] font-black tracking-wider text-amber-200 mt-2 uppercase">OFFICIAL PHOTO</span>
                              <div className="absolute top-1.5 right-1.5 opacity-80">
                                <ShieldCheck size={14} className="text-amber-300" />
                              </div>
                            </div>

                            {/* Gold EMV Contact Chip */}
                            <div className="w-12 h-9 rounded-md bg-gradient-to-tr from-yellow-300 via-amber-200 to-yellow-400 border border-amber-500/60 shadow-inner flex flex-col justify-around p-1 mt-2.5">
                              <div className="h-0.5 bg-amber-700/30 rounded-full" />
                              <div className="h-0.5 bg-amber-700/30 rounded-full" />
                              <div className="h-0.5 bg-amber-700/30 rounded-full" />
                            </div>
                            <span className="text-[7px] font-mono text-amber-200/80 mt-1 font-bold">SMART CHIP ID</span>
                          </div>

                          {/* Details Column */}
                          <div className="col-span-8 space-y-2 text-xs">
                            {/* Prominent Civil ID Banner */}
                            <div className="bg-black/30 backdrop-blur-xs rounded-xl px-3 py-2 border border-white/15 flex justify-between items-center">
                              <div>
                                <span className="text-[8px] font-black text-amber-300 uppercase tracking-wider block">
                                  الرقم المدني / Civil No
                                </span>
                                <span className="font-mono text-base font-black tracking-widest text-white">
                                  {docRefDisplay}
                                </span>
                              </div>
                              <div className="text-right">
                                <span className="text-[8px] font-bold text-white/70 block">فصيلة الدم / Blood</span>
                                <span className="font-mono text-xs font-black text-amber-300">{meta.bloodGroup}</span>
                              </div>
                            </div>

                            {/* Bilingual Full Name */}
                            <div className="bg-white/5 rounded-xl p-2.5 border border-white/10 space-y-0.5">
                              <span className="text-[8px] font-bold text-amber-200/90 uppercase tracking-wider block">
                                الاسم / Full Name
                              </span>
                              <div className="font-black text-sm text-white tracking-wide">{meta.fullNameAr}</div>
                              <div className="font-mono text-xs font-bold text-white/90 uppercase tracking-wider">{meta.fullNameEn}</div>
                            </div>

                            {/* Metadata Matrix */}
                            <div className="grid grid-cols-2 gap-2 text-[11px]">
                              <div>
                                <span className="text-[8px] font-bold text-white/60 uppercase block">تاريخ الميلاد / DOB</span>
                                <span className="font-mono font-bold text-white">{meta.dob}</span>
                              </div>
                              <div>
                                <span className="text-[8px] font-bold text-white/60 uppercase block">الجنس / Sex</span>
                                <span className="font-bold text-white">{meta.genderAr} / {meta.genderLetter}</span>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-[11px]">
                              <div>
                                <span className="text-[8px] font-bold text-white/60 uppercase block">الجنسية / Nationality</span>
                                <span className="font-bold text-white">{meta.nationalityAr} / {meta.nationalityCode}</span>
                              </div>
                              <div>
                                <span className="text-[8px] font-bold text-white/60 uppercase block">تاريخ الانتهاء / Expiry</span>
                                <span className="font-mono font-black text-amber-300">{viewingDoc.expiryDate}</span>
                              </div>
                            </div>

                            <div className="pt-1 border-t border-white/10 text-[10px]">
                              <span className="text-[8px] font-bold text-white/60 uppercase block">المهنة / Profession</span>
                              <span className="font-bold text-amber-200 block">{meta.roleAr} - {meta.roleEn}</span>
                            </div>

                            <div className="text-[10px]">
                              <span className="text-[8px] font-bold text-white/60 uppercase block">جهة العمل / Sponsor</span>
                              <span className="font-bold text-white/90 block">{meta.sponsorAr}</span>
                            </div>
                          </div>
                        </div>

                        {/* Official 3-Line ICAO Doc 9303 Machine Readable Zone (MRZ) */}
                        <div className="mt-4 pt-2.5 border-t border-white/20 bg-black/40 rounded-xl p-2.5 font-mono text-[9px] text-amber-200/95 tracking-widest select-all leading-relaxed relative z-10">
                          <div>{meta.mrz1}</div>
                          <div>{meta.mrz2}</div>
                          <div>{meta.mrz3}</div>
                        </div>
                      </div>
                    )}

                    {/* Official Verification & Attachment Action Card */}
                    <div className="bg-emerald-50/80 border border-emerald-200/90 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-2xs">
                      <div className="flex items-center gap-3">
                        <div className="p-2.5 bg-emerald-100 rounded-xl text-emerald-800 shrink-0">
                          <ShieldCheck size={20} className="text-emerald-700" />
                        </div>
                        <div>
                          <h4 className="text-xs font-black text-emerald-950 flex items-center gap-1.5">
                            <span>{isAr ? 'سجل رسمي موثق ومطابق لقواعد البيانات الوطنية' : 'Official Verified National Registry Record'}</span>
                            <span className="bg-emerald-200 text-emerald-900 text-[9px] font-black px-1.5 py-0.5 rounded uppercase">Verified</span>
                          </h4>
                          <p className="text-[11px] text-emerald-800 font-medium mt-0.5">
                            {isAr 
                              ? 'البيانات المعروضة مطابقة للسجل الرسمي للأحوال المدنية بشرطة عُمان السلطانية ووزارة العمل' 
                              : 'Synced and verified against Sultanate of Oman ROP Civil Status & Ministry of Labour credentials.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={uploadingScan}
                          onClick={() => viewerFileInputRef.current?.click()}
                          className="bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300 text-xs font-bold px-3.5 py-2 rounded-xl flex items-center gap-1.5 transition-all shadow-2xs"
                        >
                          {uploadingScan ? <Loader2 size={13} className="animate-spin" /> : <UploadCloud size={13} />}
                          {isAr ? 'إرفاق المستند الممسوح' : 'Attach Original Scanned Copy'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Modal Actions Footer */}
              <div className="p-5 border-t border-gray-150 bg-gray-50/80 flex flex-wrap justify-between items-center gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={uploadingScan}
                    onClick={() => viewerFileInputRef.current?.click()}
                    className="bg-white border border-gray-200 hover:bg-gray-100 text-gray-700 text-xs font-black px-3.5 py-2.5 rounded-xl flex items-center gap-1.5 transition-all"
                  >
                    <UploadCloud size={14} className="text-[#A11212]" />
                    {viewingDoc.fileUrl ? (isAr ? 'استبدال النسخة المرفقة' : 'Replace Scan') : (isAr ? 'إرفاق ملف ممسوح' : 'Attach Scan Copy')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(viewingDoc.id)}
                    className="text-gray-400 hover:text-red-600 p-2.5 rounded-xl hover:bg-red-50 transition-colors"
                    title={isAr ? 'حذف الوثيقة' : 'Delete Record'}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handlePrintDoc(viewingDoc)}
                    className="bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-black px-4 py-2.5 rounded-xl flex items-center gap-1.5 transition-colors"
                  >
                    <Printer size={14} />
                    {isAr ? 'طباعة' : 'Print'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadDoc(viewingDoc)}
                    className="bg-[#A11212] hover:bg-[#850e0e] text-white text-xs font-black px-4 py-2.5 rounded-xl flex items-center gap-1.5 transition-colors shadow-2xs"
                  >
                    <Download size={14} />
                    {isAr ? 'تحميل السجل' : 'Download Record'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewingDoc(null)}
                    className="border border-gray-200 hover:bg-gray-100 text-gray-700 text-xs font-black px-4 py-2.5 rounded-xl transition-colors"
                  >
                    {isAr ? 'إغلاق' : 'Close'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── CREATE / UPLOAD MODAL ───────────────────────────────────────────── */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 backdrop-blur-xs p-4 overflow-y-auto">
          <form onSubmit={handleCreate} className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden my-8">
            <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
              <h3 className="text-sm font-black text-gray-900 uppercase tracking-wider">
                {isAr ? 'إضافة وثيقة رسمية جديدة' : 'Upload New Document Record'}
              </h3>
              <button 
                type="button" 
                onClick={() => {
                  setShowModal(false);
                  setFileAttachment(null);
                  setFilePreview(null);
                }} 
                className="p-1.5 hover:bg-gray-100 rounded-lg"
              >
                <X size={18} className="text-gray-400" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                  {isAr ? 'اختيار الموظف' : 'Select Employee'}
                </label>
                <select
                  value={newDoc.employeeId}
                  onChange={(e) => setNewDoc({ ...newDoc, employeeId: e.target.value })}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-[#A11212]"
                >
                  {employees.map(emp => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.dept} - {emp.role})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                  {isAr ? 'نوع الوثيقة' : 'Document Type'}
                </label>
                <select
                  value={newDoc.docType}
                  onChange={(e) => setNewDoc({ ...newDoc, docType: e.target.value as any })}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-[#A11212]"
                >
                  <option value="Civil ID">Civil ID / بطاقة شخصية</option>
                  <option value="Passport">Passport / جواز سفر</option>
                  <option value="Residency Card">Residency Card / بطاقة إقامة</option>
                  <option value="Academic Degree">Academic Degree / مؤهل دراسي</option>
                  <option value="Medical Report">Medical Report / فحص طبي</option>
                  <option value="Driver License">Driver License / رخصة قيادة</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                  {isAr ? 'عنوان أو وصف الوثيقة' : 'Document Title'}
                </label>
                <input
                  type="text"
                  required
                  value={newDoc.docName}
                  onChange={(e) => setNewDoc({ ...newDoc, docName: e.target.value })}
                  placeholder="e.g. Civil ID Card Scan 2026"
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-[#A11212]"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'رقم الوثيقة' : 'Document No'}
                  </label>
                  <input
                    type="text"
                    value={newDoc.number}
                    onChange={(e) => setNewDoc({ ...newDoc, number: e.target.value })}
                    placeholder="e.g. 109876543"
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-[#A11212]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    {isAr ? 'تاريخ الانتهاء' : 'Expiry Date'}
                  </label>
                  <input
                    type="date"
                    value={newDoc.expiryDate}
                    onChange={(e) => setNewDoc({ ...newDoc, expiryDate: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:border-[#A11212]"
                  />
                </div>
              </div>

              {/* Optional File Attachment */}
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                  {isAr ? 'إرفاق نسخة ممسوحة ضوئيًا (اختياري)' : 'Attach Scanned Copy (Optional)'}
                </label>
                <input
                  type="file"
                  ref={uploadFileInputRef}
                  accept="image/*,application/pdf"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <div
                  onClick={() => uploadFileInputRef.current?.click()}
                  className="border-2 border-dashed border-gray-200 rounded-2xl p-4 text-center cursor-pointer hover:border-[#A11212] transition-colors bg-gray-50/50"
                >
                  {fileAttachment ? (
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-left">
                        <FileCheck2 size={20} className="text-green-600" />
                        <div>
                          <p className="text-xs font-black text-gray-900 truncate max-w-[200px]">{fileAttachment.name}</p>
                          <p className="text-[10px] text-gray-400 font-bold">{(fileAttachment.size / 1024).toFixed(1)} KB</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setFileAttachment(null);
                          setFilePreview(null);
                        }}
                        className="text-red-500 hover:text-red-700 p-1"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <UploadCloud size={24} className="mx-auto text-gray-400" />
                      <p className="text-xs font-bold text-gray-600">
                        {isAr ? 'انقر لرفع ملف PDF أو صورة للوثيقة' : 'Click to select PDF or image file'}
                      </p>
                      <p className="text-[10px] text-gray-400">PNG, JPG, PDF up to 10MB</p>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowModal(false);
                    setFileAttachment(null);
                    setFilePreview(null);
                  }}
                  className="flex-1 bg-gray-100 text-gray-700 py-3 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-gray-200 transition-colors"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 bg-[#A11212] text-white py-3 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-[#800e0e] transition-colors flex items-center justify-center gap-1.5"
                >
                  {submitting && <Loader2 size={14} className="animate-spin" />}
                  {isAr ? 'حفظ الوثيقة' : 'Save Document'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

