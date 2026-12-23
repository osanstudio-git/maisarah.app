import { supabase } from '../lib/supabaseClient';
import { encodeLeadNotes, parseLeadNotes, type LeadMetadata } from './salesCrmSync';
import { coreName } from './clientMatch';

export interface OpenLeadMatch {
  id: string;
  name: string;
  owner: string;
}

const lastDigits = (v?: string | null) => (v || '').replace(/\D/g, '').slice(-8);

/**
 * The open lead (not converted, won or lost) a new quotation most likely belongs to:
 * same company or person name (capital/small letters, punctuation and LLC/Trading ignored),
 * or the same phone. Null when there is none.
 */
export async function findOpenLeadFor(p: { company?: string; contact?: string; phone?: string }): Promise<OpenLeadMatch | null> {
  const names = [p.company, p.contact].map(v => (v || '').trim()).filter(v => v.length >= 3).map(coreName).filter(Boolean);
  const phone = lastDigits(p.phone);
  if (!names.length && phone.length < 8) return null;

  const { data, error } = await supabase
    .from('crm_leads')
    .select('id, company_name, contact_name, phone, status, notes, converted_client_id, created_at')
    .is('converted_client_id', null)
    .not('status', 'in', '(accepted,rejected,won,lost,converted)')
    .order('created_at', { ascending: true })
    .limit(3000);
  if (error || !data) return null;

  const scored = (data as any[])
    .map(l => {
      const sameName = [l.company_name, l.contact_name].some(n => n && names.includes(coreName(n)));
      const samePhone = phone.length === 8 && lastDigits(l.phone) === phone;
      return { l, score: (sameName ? 2 : 0) + (samePhone ? 1 : 0) };
    })
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score);
  const best = scored[0]?.l;
  if (!best) return null;
  return {
    id: best.id,
    name: [best.company_name, best.contact_name].filter(Boolean).join(' · '),
    owner: parseLeadNotes(best.notes).meta.owner || '',
  };
}

/** Marks a lead as quoted when a quotation or engagement letter is sent for it */
export async function markLeadQuotedById(leadId: string, value: number): Promise<void> {
  const { error } = await supabase
    .from('crm_leads')
    .update({ status: 'quoted', ...(value > 0 ? { estimated_value: value } : {}), updated_at: new Date().toISOString() })
    .eq('id', leadId)
    .is('converted_client_id', null);
  if (error) console.warn('Lead not marked as quoted:', error.message);
}

/**
 * A quotation made for someone who is neither a lead nor a registered client
 * gets a lead in the "quoted" stage, so every quotation is in the pipeline.
 * Returns the new lead id, or null when nothing was created.
 */
export async function createLeadForQuote(p: {
  contactName: string;
  companyName?: string;
  phone?: string;
  email?: string;
  services?: string[];
  value?: number;
  owner?: string;
  userId?: string | null;
}): Promise<string | null> {
  const contact = (p.contactName || '').trim();
  const company = (p.companyName || '').trim();
  if (!contact && !company) return null;

  // Do not create a second lead for the same company or contact (capital/small letters,
  // punctuation and LLC/Trading ignored), or the same phone
  const probe = coreName(company || contact);
  const phone = lastDigits(p.phone);
  const { data: same } = await supabase.from('crm_leads').select('id, company_name, contact_name, phone').limit(3000);
  const dup = (same || []).find((l: any) =>
    coreName(l.company_name || l.contact_name || '') === probe || (phone.length === 8 && lastDigits(l.phone) === phone));
  if (dup) return dup.id;

  const services = (p.services || []).filter(Boolean);
  const meta: LeadMetadata = {
    probability: 40,
    services,
    owner: p.owner || '',
    b2b_partner: 'None, direct client',
    activity_log: [{
      id: `log_${Date.now()}`,
      timestamp: new Date().toISOString(),
      action: 'Lead created automatically from a quotation',
      author: p.owner || 'Staff',
    }],
  };

  const row: Record<string, any> = {
    contact_name: contact || company,
    company_name: company || null,
    phone: (p.phone || '').trim() || null,
    email: (p.email || '').trim() || null,
    source: 'Direct',
    interested_service: services[0] || 'Quotation',
    estimated_value: p.value || 0,
    priority: 'medium',
    status: 'quoted',
    assigned_to: p.userId || null,
    notes: encodeLeadNotes('Created from a quotation', meta),
  };

  const { data, error } = await supabase.from('crm_leads').insert([row]).select('id').maybeSingle();
  if (error) {
    console.warn('Lead for quotation not created:', error.message);
    return null;
  }
  return data?.id || null;
}
