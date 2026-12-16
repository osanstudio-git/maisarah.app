import { supabase } from '../lib/supabaseClient';

export interface RecruitCandidate {
  id: string;
  name: string;
  role: string;
  dept: string;
  stage: 'cv_received' | 'shortlisted' | 'interview_scheduled' | 'interview_done' | 'offered' | 'on_hold' | 'rejected';
  score: number;
  email: string;
  personal_email?: string;
  phone: string;
  company_phone?: string;
  id_type?: 'civil_id' | 'passport';
  civil_id?: string;
  passport_no?: string;
  residency_no?: string;
  nationality?: string;
  dob?: string;
  gender?: string;
  marital_status?: string;
  supervisor?: string;
  basic_salary?: number;
  accommodation_status?: string;
  resume_name?: string;
  resume_url?: string;
  employment_type?: 'Experienced' | 'Trainee' | 'Worker';
  placement_status?: 'pending_placement' | 'placed' | null;
  onboarding_tasks?: {
    contract_signed: boolean;
    bank_details_submitted: boolean;
    documents_uploaded: boolean;
    it_assets_ready: boolean;
    dossier?: any;
  };
  created_at?: string;
}

const STORAGE_KEY = 'maisarah_hr_recruits_v1';

export const DEFAULT_OFFERED_RECRUITS: RecruitCandidate[] = [];

let syncBroadcastChannel: BroadcastChannel | null = null;
try {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    syncBroadcastChannel = new BroadcastChannel('maisarah_sync_channel');
    syncBroadcastChannel.onmessage = (msg) => {
      if (msg.data?.type === 'recruits_updated') {
        window.dispatchEvent(new CustomEvent('maisarah_recruits_updated'));
      }
    };
  }
} catch { }

export function getLocalRecruits(): RecruitCandidate[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.warn('Failed to read local recruits:', e);
  }
  saveLocalRecruits(DEFAULT_OFFERED_RECRUITS);
  return DEFAULT_OFFERED_RECRUITS;
}

export function saveLocalRecruits(recruits: RecruitCandidate[], shouldDispatch: boolean = true) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(recruits));
    if (shouldDispatch) {
      window.dispatchEvent(new CustomEvent('maisarah_recruits_updated'));
      if (syncBroadcastChannel) {
        syncBroadcastChannel.postMessage({ type: 'recruits_updated' });
      }
    }
  } catch (e) {
    console.warn('Failed to save local recruits:', e);
  }
}

export function deleteLocalRecruit(idOrEmail: string) {
  try {
    const current = getLocalRecruits();
    const cleanTarget = (idOrEmail || '').trim().toLowerCase();
    const filtered = current.filter(r =>
      r.id !== idOrEmail &&
      r.name?.toLowerCase() !== cleanTarget &&
      r.email?.toLowerCase() !== cleanTarget
    );
    saveLocalRecruits(filtered);
  } catch (e) {
    console.warn('Failed to delete local recruit:', e);
  }
}

export function upsertLocalRecruit(candidate: RecruitCandidate) {
  const current = getLocalRecruits();
  const index = current.findIndex(c => c.id === candidate.id || (c.email && c.email.toLowerCase() === candidate.email.toLowerCase()));

  let updated: RecruitCandidate[];
  if (index >= 0) {
    updated = [...current];
    updated[index] = { ...updated[index], ...candidate };
  } else {
    updated = [candidate, ...current];
  }

  saveLocalRecruits(updated);
  return updated;
}

/** Sanitize placement_status to only what Postgres check constraint allows */
function sanitizePlacementStatus(status?: string | null): 'pending_placement' | 'placed' | null {
  if (status === 'pending_placement' || status === 'placed') return status;
  return null;
}

function getDeletedBlacklist(): string[] {
  try {
    const raw = localStorage.getItem('maisarah_deleted_employees');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

export function isRecruitDeleted(id?: string, email?: string, name?: string): boolean {
  const list = getDeletedBlacklist();
  if (list.length === 0) return false;

  const idLower = (id || '').trim().toLowerCase();
  const emailLower = (email || '').trim().toLowerCase();
  const nameLower = (name || '').trim().toLowerCase();

  return list.some(d => {
    const dLower = d.trim().toLowerCase();
    return (idLower && dLower === idLower) ||
           (emailLower && dLower === emailLower) ||
           (nameLower && dLower === nameLower);
  });
}

/**
 * Sync all recruits from Supabase DB (trying direct table read first, then edge function fallback).
 * Falls back to localStorage if the DB is unreachable.
 */
export async function syncRecruitsFromSupabase(): Promise<RecruitCandidate[]> {
  const localRecruits = getLocalRecruits();
  const mergedMap = new Map<string, RecruitCandidate>();

  // 1. Seed with local recruits first so unsynced data is never lost
  localRecruits.forEach(r => {
    const key = (r.id || r.email || '').toLowerCase().trim();
    if (key) mergedMap.set(key, r);
  });

  try {
    let rawRecruits: any[] | null = null;

    // 2. Direct table read first (instant, reliable, no cold start)
    try {
      const { data, error } = await supabase
        .from('hr_recruits')
        .select('*')
        .order('created_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        rawRecruits = data;
      } else if (error) {
        console.warn('Direct hr_recruits select error:', error.message);
      }
    } catch (e) {
      console.warn('Direct hr_recruits select notice:', e);
    }

    // 3. Edge function fallback if direct table failed
    if (rawRecruits === null) {
      try {
        const edgeRes = await invokeEdgeFunctionWithTimeout('manage-auth', {
          action: 'get_recruits'
        }, 3000);
        if (!edgeRes.error && edgeRes.data?.success && Array.isArray(edgeRes.data.data)) {
          rawRecruits = edgeRes.data.data;
        }
      } catch (e) {
        console.warn('Edge function get_recruits notice:', e);
      }
    }

    if (Array.isArray(rawRecruits)) {
      // The database answered, so it is the truth. Drop local copies it no longer has.
      mergedMap.clear();
      // Unpack dossier metadata directly from Supabase
      rawRecruits.forEach(item => {
        const dossier = item.onboarding_tasks?.dossier || {};
        const cleanItem: RecruitCandidate = {
          ...item,
          personal_email: item.personal_email || dossier.personal_email || item.email || '',
          id_type: item.id_type || dossier.id_type || (item.passport_no ? 'passport' : 'civil_id'),
          civil_id: item.civil_id || dossier.civil_id || '',
          passport_no: item.passport_no || dossier.passport_no || '',
          residency_no: item.residency_no || dossier.residency_no || '',
          nationality: item.nationality || dossier.nationality || 'Omani',
          dob: item.dob || dossier.dob || '',
          gender: item.gender || dossier.gender || 'Male',
          marital_status: item.marital_status || dossier.marital_status || 'Single',
          supervisor: item.supervisor || dossier.supervisor || '',
          basic_salary: item.basic_salary !== undefined ? item.basic_salary : (dossier.basic_salary || 0),
          accommodation_status: item.accommodation_status || dossier.accommodation_status || '',
          company_phone: item.company_phone || dossier.company_phone || '',
          allowances: item.allowances || dossier.allowances || { transport: 0, housing: 0, other: 0 },
          education: item.education || dossier.education || [],
          experience: item.experience || dossier.experience || [],
          emergency_contact: item.emergency_contact || dossier.emergency_contact || { name: '', relation: 'Parent', phone: '' }
        };
        const key = (cleanItem.id || cleanItem.email || '').toLowerCase().trim();
        if (key) mergedMap.set(key, cleanItem);
      });
    }
  } catch (e) {
    console.warn('Supabase recruits fetch notice, using local storage:', e);
  }

  const finalRecruits = Array.from(mergedMap.values());
  saveLocalRecruits(finalRecruits, false);
  return finalRecruits;
}

function sanitizeRecruitForDb(candidate: any): any {
  // Guaranteed base schema columns of hr_recruits in Supabase
  const baseKeys = [
    'id', 'name', 'email', 'phone', 'role', 'dept',
    'stage', 'score', 'resume_name', 'resume_url',
    'employment_type', 'placement_status', 'created_at'
  ];

  const sanitized: any = {};
  for (const key of baseKeys) {
    if (key in candidate && candidate[key] !== undefined) {
      sanitized[key] = candidate[key];
    }
  }

  // Ensure mandatory NOT NULL columns have valid defaults
  sanitized.id = candidate.id || crypto.randomUUID();
  sanitized.name = candidate.name || 'Unnamed Candidate';
  sanitized.email = candidate.email || '';
  sanitized.phone = candidate.phone || '';
  sanitized.role = candidate.role || 'Pending Assignment';
  sanitized.dept = candidate.dept || 'Pending Department';
  sanitized.stage = candidate.stage || 'offered';
  sanitized.score = typeof candidate.score === 'number' ? candidate.score : 90;
  sanitized.employment_type = candidate.employment_type || 'Experienced';
  sanitized.placement_status = sanitizePlacementStatus(candidate.placement_status) || 'pending_placement';
  sanitized.created_at = candidate.created_at || new Date().toISOString();

  // Preserve all extra dossier fields safely inside the JSONB onboarding_tasks column
  const baseTasks = typeof candidate.onboarding_tasks === 'object' && candidate.onboarding_tasks !== null
    ? { ...candidate.onboarding_tasks }
    : { contract_signed: false, bank_details_submitted: false, documents_uploaded: false, it_assets_ready: false };

  baseTasks.dossier = {
    personal_email: candidate.personal_email || candidate.email || '',
    id_type: candidate.id_type || (candidate.passport_no ? 'passport' : 'civil_id'),
    civil_id: candidate.civil_id || '',
    passport_no: candidate.passport_no || '',
    residency_no: candidate.residency_no || '',
    nationality: candidate.nationality || 'Omani',
    dob: candidate.dob || null,
    gender: candidate.gender || 'Male',
    marital_status: candidate.marital_status || 'Single',
    supervisor: candidate.supervisor || '',
    basic_salary: Number(candidate.basic_salary || 0),
    accommodation_status: candidate.accommodation_status || candidate.accommodationStatus || '',
    company_phone: candidate.company_phone || '',
    allowances: candidate.allowances || { transport: 0, housing: 0, other: 0 },
    education: candidate.education || [],
    experience: candidate.experience || [],
    emergency_contact: candidate.emergency_contact || { name: '', relation: 'Parent', phone: '' }
  };

  sanitized.onboarding_tasks = baseTasks;
  return sanitized;
}

/**
 * Save a recruit to the database. Throws if the database did not accept it,
 * so the page can show a real error instead of a false "saved".
 */
export async function upsertRecruitToDatabase(candidate: RecruitCandidate): Promise<RecruitCandidate> {
  const sanitized = sanitizeRecruitForDb(candidate);
  let lastError = '';

  for (const onConflict of ['email', 'id']) {
    try {
      const { data, error } = await supabase
        .from('hr_recruits')
        .upsert(sanitized, { onConflict })
        .select()
        .maybeSingle();
      if (!error && data) {
        upsertLocalRecruit(data);
        return data;
      }
      if (error) lastError = error.message;
    } catch (e: any) {
      lastError = e?.message || String(e);
    }
  }

  // Fallback: the server function
  try {
    const edgeRes = await invokeEdgeFunctionWithTimeout('manage-auth', {
      action: 'upsert_recruit',
      recruit: sanitized
    }, 5000);
    if (!edgeRes.error && edgeRes.data?.success && edgeRes.data?.data) {
      upsertLocalRecruit(edgeRes.data.data);
      return edgeRes.data.data;
    }
    if (edgeRes.data?.error) lastError = edgeRes.data.error;
  } catch (e: any) {
    lastError = e?.message || lastError;
  }

  throw new Error(lastError || 'The database did not save this record. You may not have permission.');
}

export async function invokeEdgeFunctionWithTimeout(
  functionName: string,
  payload: any,
  timeoutMs: number = 8000
): Promise<any> {
  const timeoutPromise = new Promise((_, reject) =>
    setTimeout(() => reject(new Error(`Edge function ${functionName} timed out after ${timeoutMs}ms`)), timeoutMs)
  );

  try {
    const res = await Promise.race([
      supabase.functions.invoke(functionName, { body: payload }),
      timeoutPromise
    ]);
    return res;
  } catch (err) {
    console.warn(`Edge function ${functionName} notice:`, err);
    return { data: null, error: err };
  }
}

/**
 * Delete a recruit. The database goes first; the local copy is removed only after it worked.
 * Throws if the record could not be deleted.
 */
export async function deleteRecruitFromDatabase(idOrEmail: string) {
  const { data, error } = await supabase
    .from('hr_recruits')
    .delete()
    .or(`id.eq.${idOrEmail},email.eq.${idOrEmail}`)
    .select('id');

  if (error) {
    const edge = await invokeEdgeFunctionWithTimeout('manage-auth', {
      action: 'delete_recruit', recruit_id: idOrEmail
    }, 8000);
    if (edge.error || !edge.data?.success) {
      throw new Error(error.message || 'The record was not deleted.');
    }
  } else if (!data?.length) {
    // Nothing deleted: either it is already gone, or the database refused (permission).
    const { data: still } = await supabase
      .from('hr_recruits').select('id').or(`id.eq.${idOrEmail},email.eq.${idOrEmail}`).limit(1);
    if (still?.length) throw new Error('Not deleted. You may not have permission.');
  }
  deleteLocalRecruit(idOrEmail);
}

/**
 * Update a recruit's fields. The database goes first; the local copy changes only after it worked.
 * Throws if the update was not saved.
 */
export async function updateRecruitStatus(id: string, updates: Partial<RecruitCandidate>) {
  const sanitizedUpdates = { ...updates };
  if ('placement_status' in sanitizedUpdates) {
    sanitizedUpdates.placement_status = sanitizePlacementStatus(sanitizedUpdates.placement_status);
  }

  const { data, error } = await supabase
    .from('hr_recruits')
    .update(sanitizedUpdates)
    .eq('id', id)
    .select('id');

  if (error || !data?.length) {
    const edge = await invokeEdgeFunctionWithTimeout('manage-auth', {
      action: 'update_recruit', recruit_id: id, updates: sanitizedUpdates
    }, 8000);
    if (edge.error || !edge.data?.success) {
      throw new Error(error?.message || 'Not saved. You may not have permission.');
    }
  }

  const current = getLocalRecruits();
  saveLocalRecruits(current.map(c => (c.id === id ? { ...c, ...updates } : c)));
}
