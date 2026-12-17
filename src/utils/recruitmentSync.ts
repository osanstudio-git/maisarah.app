import { supabase } from '../lib/supabaseClient';

/*
 * Candidates and new hires (table hr_recruits). The database is the only source: nothing is kept in the browser.
 * Fields that have no column of their own (ID numbers, nationality, ...) are kept inside onboarding_tasks.dossier.
 */

export interface RecruitCandidate {
  id: string;
  name: string;
  role: string;
  dept: string;
  stage: 'cv_received' | 'shortlisted' | 'interview_scheduled' | 'interview_done' | 'offered' | 'on_hold' | 'rejected';
  score?: number;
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
  allowances?: { transport: number; housing: number; other: number };
  education?: any[];
  experience?: any[];
  emergency_contact?: { name: string; relation: string; phone: string };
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

/** Sanitize placement_status to only what Postgres check constraint allows */
function sanitizePlacementStatus(status?: string | null): 'pending_placement' | 'placed' | null {
  if (status === 'pending_placement' || status === 'placed') return status;
  return null;
}

/** Puts the dossier fields back at the top level of a database row */
export function unpackRecruit(item: any): RecruitCandidate {
  const dossier = item.onboarding_tasks?.dossier || {};
  return {
    ...item,
    personal_email: item.personal_email || dossier.personal_email || item.email || '',
    id_type: item.id_type || dossier.id_type || (item.passport_no || dossier.passport_no ? 'passport' : 'civil_id'),
    civil_id: item.civil_id || dossier.civil_id || '',
    passport_no: item.passport_no || dossier.passport_no || '',
    residency_no: item.residency_no || dossier.residency_no || '',
    nationality: item.nationality || dossier.nationality || '',
    dob: item.dob || dossier.dob || '',
    gender: item.gender || dossier.gender || '',
    marital_status: item.marital_status || dossier.marital_status || '',
    supervisor: item.supervisor || dossier.supervisor || '',
    basic_salary: item.basic_salary !== undefined && item.basic_salary !== null ? item.basic_salary : (dossier.basic_salary || 0),
    accommodation_status: item.accommodation_status || dossier.accommodation_status || '',
    company_phone: item.company_phone || dossier.company_phone || '',
    allowances: item.allowances || dossier.allowances || { transport: 0, housing: 0, other: 0 },
    education: item.education || dossier.education || [],
    experience: item.experience || dossier.experience || [],
    emergency_contact: item.emergency_contact || dossier.emergency_contact || { name: '', relation: 'Parent', phone: '' },
  };
}

/** Reads every recruit from the database. Throws with the reason when it cannot. */
export async function syncRecruitsFromSupabase(): Promise<RecruitCandidate[]> {
  const { data, error } = await supabase.from('hr_recruits').select('*').order('created_at', { ascending: false });
  if (error) {
    const edgeRes = await invokeEdgeFunctionWithTimeout('manage-auth', { action: 'get_recruits' }, 5000);
    if (!edgeRes.error && edgeRes.data?.success && Array.isArray(edgeRes.data.data)) return edgeRes.data.data.map(unpackRecruit);
    throw new Error(error.message);
  }
  return (data || []).map(unpackRecruit);
}

/** Builds the row that is written to the database (only the columns that exist) */
function buildRow(candidate: any): any {
  const row: any = {
    id: candidate.id || crypto.randomUUID(),
    name: (candidate.name || '').trim(),
    email: (candidate.email || '').trim(),
    phone: candidate.phone || '',
    role: candidate.role || '',
    dept: candidate.dept || '',
    stage: candidate.stage || 'cv_received',
    employment_type: candidate.employment_type || 'Experienced',
    placement_status: sanitizePlacementStatus(candidate.placement_status),
    created_at: candidate.created_at || new Date().toISOString(),
  };
  if (typeof candidate.score === 'number') row.score = candidate.score;
  if (candidate.resume_name !== undefined) row.resume_name = candidate.resume_name;
  if (candidate.resume_url !== undefined) row.resume_url = candidate.resume_url;

  const tasks = typeof candidate.onboarding_tasks === 'object' && candidate.onboarding_tasks !== null
    ? { ...candidate.onboarding_tasks }
    : { contract_signed: false, bank_details_submitted: false, documents_uploaded: false, it_assets_ready: false };
  const old = tasks.dossier || {};
  const pick = (key: string, fallback: any = '') => (candidate[key] !== undefined && candidate[key] !== null ? candidate[key] : (old[key] !== undefined ? old[key] : fallback));
  tasks.dossier = {
    personal_email: pick('personal_email', candidate.email || ''),
    id_type: pick('id_type', candidate.passport_no ? 'passport' : 'civil_id'),
    civil_id: pick('civil_id'),
    passport_no: pick('passport_no'),
    residency_no: pick('residency_no'),
    nationality: pick('nationality'),
    dob: pick('dob', null) || null,
    gender: pick('gender'),
    marital_status: pick('marital_status'),
    supervisor: pick('supervisor'),
    basic_salary: Number(pick('basic_salary', 0) || 0),
    accommodation_status: pick('accommodation_status'),
    company_phone: pick('company_phone'),
    allowances: pick('allowances', { transport: 0, housing: 0, other: 0 }),
    education: pick('education', []),
    experience: pick('experience', []),
    emergency_contact: pick('emergency_contact', { name: '', relation: 'Parent', phone: '' }),
  };
  row.onboarding_tasks = tasks;
  return row;
}

/** Adds a new recruit. Throws when the database did not accept it (never overwrites an existing one). */
export async function insertRecruit(candidate: RecruitCandidate): Promise<RecruitCandidate> {
  const row = buildRow(candidate);
  const { data, error } = await supabase.from('hr_recruits').insert(row).select().maybeSingle();
  if (!error && data) return unpackRecruit(data);
  if (error?.code === '23505') throw new Error('This email is already registered.');

  // The server function can write when direct writes are refused
  const edgeRes = await invokeEdgeFunctionWithTimeout('manage-auth', { action: 'upsert_recruit', recruit: row }, 8000);
  if (!edgeRes.error && edgeRes.data?.success && edgeRes.data?.data) return unpackRecruit(edgeRes.data.data);
  throw new Error(error?.message || edgeRes.data?.error || 'The database did not save this record. You may not have permission.');
}

/**
 * Save a recruit to the database (insert or update by email, then id).
 * Used by Employee Files. Throws if the database did not accept it.
 */
export async function upsertRecruitToDatabase(candidate: RecruitCandidate): Promise<RecruitCandidate> {
  const sanitized = buildRow({
    ...candidate,
    name: candidate.name || 'Unnamed Candidate',
    role: candidate.role || 'Pending Assignment',
    dept: candidate.dept || 'Pending Department',
    stage: candidate.stage || 'offered',
    placement_status: candidate.placement_status || 'pending_placement',
  });
  let lastError = '';

  for (const onConflict of ['email', 'id']) {
    try {
      const { data, error } = await supabase
        .from('hr_recruits')
        .upsert(sanitized, { onConflict })
        .select()
        .maybeSingle();
      if (!error && data) return unpackRecruit(data);
      if (error) lastError = error.message;
    } catch (e: any) {
      lastError = e?.message || String(e);
    }
  }

  const edgeRes = await invokeEdgeFunctionWithTimeout('manage-auth', { action: 'upsert_recruit', recruit: sanitized }, 5000);
  if (!edgeRes.error && edgeRes.data?.success && edgeRes.data?.data) return unpackRecruit(edgeRes.data.data);
  if (edgeRes.data?.error) lastError = edgeRes.data.error;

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

/** Delete a recruit. Throws if the record could not be deleted. */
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
}

/** Update a recruit's fields. Throws if the update was not saved. */
export async function updateRecruitStatus(id: string, updates: Partial<RecruitCandidate>) {
  const sanitizedUpdates: any = { ...updates };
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
}
