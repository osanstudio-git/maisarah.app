import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { supabase } from '../lib/supabaseClient';
import { EXPIRY_WARNING_DAYS, STANDARD_DOCUMENTS, daysLeft } from './companyDocs';

export interface Paper {
  key: string;
  title: string | null;
  expires_on: string | null;
  /** The file, only when staff shared it */
  path: string | null;
}

export interface MyCompany {
  company_name: string | null;
  cr_number: string | null;
  vat_number: string | null;
  tax_number: string | null;
  contact: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  papers: Paper[];
}

/** Standard papers have a name in both languages; others keep the name staff typed */
export function paperName(paper: Paper, isAr: boolean): string {
  const known = STANDARD_DOCUMENTS.find(d => d.key === paper.key);
  return known ? (isAr ? known.ar : known.en) : paper.title || (isAr ? 'مستند' : 'Document');
}

/** Papers that have expired or will soon, the most urgent first */
export const papersDue = (company: MyCompany | null) => (company?.papers || [])
  .filter(p => p.expires_on && daysLeft(p.expires_on) <= EXPIRY_WARNING_DAYS)
  .sort((a, b) => a.expires_on!.localeCompare(b.expires_on!));

// The last answer is shown at once on the next page, while it is read again
let last: { userId: string; company: MyCompany | null } | null = null;

/** The signed-in client's company. `company` is null when the office has no company record for this login. */
export function useMyCompany() {
  const { user } = useAuth();
  const userId = user?.id;
  const known = last && last.userId === userId ? last : null;
  const [company, setCompany] = useState<MyCompany | null>(known?.company ?? null);
  const [loading, setLoading] = useState(!known);
  const [error, setError] = useState<unknown>(null);

  const reload = useCallback(async () => {
    if (!userId) return;
    const { data, error: problem } = await supabase.rpc('my_company');
    if (problem) setError(problem);
    else {
      last = { userId, company: (data as MyCompany) || null };
      setCompany(last.company);
      setError(null);
    }
    setLoading(false);
  }, [userId]);
  useEffect(() => { void reload(); }, [reload]);
  return { company, loading, error, reload };
}
