import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabaseClient';
import { 
  getAllDepartments, 
  getDepartmentById, 
  type DepartmentConfig 
} from '../../config/departments';
import { fetchAllDepartments } from '../../services/departmentService';
import TaxVatCockpit from './departments/TaxVatCockpit';
import BookkeepingCockpit from './departments/BookkeepingCockpit';
import AuditCockpit from './departments/AuditCockpit';
import IncomeTaxCockpit from './departments/IncomeTaxCockpit';
import ConsultancyCockpit from './departments/ConsultancyCockpit';
import LiquidationCockpit from './departments/LiquidationCockpit';
import { 
  Layers, Building2, Sparkles, User, Briefcase, Share2, 
  ShieldCheck, RefreshCw, Calendar, Clock 
} from 'lucide-react';

export const DepartmentAdaptiveWorkspace: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { user, role, departmentId } = useAuth();
  const isAr = i18n.language === 'ar';
  const isManagerOrAdmin = role === 'manager' || role === 'department_head';

  const [departments, setDepartments] = useState<DepartmentConfig[]>(getAllDepartments());
  const [activeDeptId, setActiveDeptId] = useState<string>('bookkeeping');
  const [loading, setLoading] = useState(true);
  const [userProfile, setUserProfile] = useState<any | null>(null);

  // Normalize legacy department IDs
  const normalizeDeptId = (id?: string | null): string => {
    if (!id) return 'bookkeeping';
    const clean = id.toLowerCase().trim();
    if (clean === 'tax' || clean === 'vat') return 'tax_vat';
    if (clean === 'accounting') return 'bookkeeping';
    if (clean === 'legal') return 'liquidation';
    if (clean === 'advisory' || clean === 'business_advisory') return 'consultancy';
    return clean;
  };

  // Load user assigned department
  useEffect(() => {
    const fetchUserDept = async () => {
      setLoading(true);
      try {
        const dynamicDepts = await fetchAllDepartments();
        if (dynamicDepts && dynamicDepts.length > 0) {
          setDepartments(dynamicDepts);
        }

        if (user) {
          const { data: profile } = await supabase
            .from('profiles')
            .select('id, full_name, role, department_id')
            .eq('id', user.id)
            .maybeSingle();

          setUserProfile(profile);

          const rawDept = profile?.department_id || departmentId || user.user_metadata?.department_id;
          const targetDept = normalizeDeptId(rawDept);
          setActiveDeptId(targetDept);
        }
      } catch (err) {
        console.warn('Error fetching employee department context:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchUserDept();
  }, [user, departmentId]);

  const currentDept = getDepartmentById(activeDeptId) || departments[0];

  const renderActiveCockpit = () => {
    switch (activeDeptId) {
      case 'tax_vat':
        return <TaxVatCockpit />;
      case 'bookkeeping':
        return <BookkeepingCockpit />;
      case 'audit':
        return <AuditCockpit />;
      case 'income_tax':
        return <IncomeTaxCockpit />;
      case 'consultancy':
      case 'business_advisory':
        return <ConsultancyCockpit />;
      case 'liquidation':
        return <LiquidationCockpit />;
      default:
        return <TaxVatCockpit />;
    }
  };

  return (
    <div className="space-y-4" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Quick Switcher only for Managers / HODs */}
      {isManagerOrAdmin && (
        <div className="flex items-center justify-end gap-2 overflow-x-auto pb-1">
          <span className="text-[10px] font-black uppercase text-gray-400 whitespace-nowrap">
            {isAr ? 'معاينة الإدارة:' : 'Manager Preview:'}
          </span>
          {departments.slice(0, 6).map(d => {
            const isSelected = d.id === activeDeptId;
            return (
              <button
                key={d.id}
                onClick={() => setActiveDeptId(d.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap border ${
                  isSelected 
                    ? 'bg-[#A11212] text-white border-[#A11212] shadow-sm'
                    : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                }`}
              >
                {isAr ? d.name_ar || d.name : d.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Render the Active Department Cockpit */}
      {renderActiveCockpit()}
    </div>
  );
};

export default DepartmentAdaptiveWorkspace;
