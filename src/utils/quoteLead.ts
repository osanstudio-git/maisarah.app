import { supabase } from '../lib/supabaseClient';
import { encodeLeadNotes, type LeadMetadata } from './salesCrmSync';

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

  // Do not create a second lead for the same company or contact
  const probe = company || contact;
  const { data: same } = await supabase.from('crm_leads').select('id, company_name, contact_name').limit(2000);
  const norm = (v?: string | null) => (v || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const dup = (same || []).find((l: any) => norm(l.company_name || l.contact_name) === norm(probe));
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
