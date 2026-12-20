import { useCallback, useEffect } from 'react';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from './useAuth';

export interface WhatsAppRouteOptions {
  serviceId?: string;
  serviceName: string;
  mode: 'presales' | 'operational';
  companyName?: string;
  contactName?: string;
  leadId?: string;
  customMessage?: string;
  onSuccess?: () => void;
}

export const CENTRAL_SALES_PHONE = '96872596534'; // Central CRM & Field Sales Hotline
export const CENTRAL_OPS_PHONE = '96872596534';   // Central Operations & Audit Desk

/** The company of a signed-in client, and the staff member who looks after it */
export interface ClientContact { clientId: string; companyName: string; name: string; phone: string }

// Read before any tap: an iPhone opens WhatsApp only when nothing is waited for after the tap
let contact: { userId: string; promise: Promise<ClientContact | null>; value: ClientContact | null } | null = null;

async function readContact(companyId?: string): Promise<ClientContact | null> {
  const clientId = companyId || (await supabase.rpc('my_client_record')).data;
  if (!clientId) return null;
  const { data: company, error } = await supabase.from('clients').select('company_name, assigned_employee_id').eq('id', clientId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!company) return null;
  let person: { full_name?: string | null; phone?: string | null } = {};
  if (company.assigned_employee_id) {
    const read = (columns: string) => supabase.from('profiles').select(columns).eq('id', company.assigned_employee_id).maybeSingle();
    const full = await read('full_name, phone');
    person = ((full.error ? (await read('full_name')).data : full.data) || {}) as typeof person;
  }
  return {
    clientId: String(clientId),
    companyName: company.company_name || '',
    name: person.full_name?.trim() || '',
    phone: (person.phone || '').replace(/\D/g, ''),
  };
}

/** One read per person, shared by the client portal and the WhatsApp buttons */
export function loadClientContact(userId: string, companyId?: string): Promise<ClientContact | null> {
  if (contact?.userId === userId && (!companyId || contact.value?.clientId === companyId)) return contact.promise;
  const entry: NonNullable<typeof contact> = { userId, promise: Promise.resolve(null), value: null };
  entry.promise = readContact(companyId)
    .then(value => { entry.value = value; return value; })
    .catch(err => {
      console.warn('Client contact:', err.message);
      if (contact === entry) contact = null; // try again next time
      return null;
    });
  contact = entry;
  return entry.promise;
}

// A second tap on the same service within ten minutes reopens the chat without another request
const REPEAT_MS = 10 * 60 * 1000;
const requestKey = (userId: string | undefined, serviceId: string) => `maisarah_service_request:${userId || 'visitor'}:${serviceId}`;

/** The WhatsApp link of a request already sent for this service in the last ten minutes, or '' */
export function recentServiceRequest(userId: string | undefined, serviceId: string): string {
  try {
    const saved = JSON.parse(sessionStorage.getItem(requestKey(userId, serviceId)) || 'null');
    return saved && Date.now() - saved.at < REPEAT_MS ? saved.url : '';
  } catch {
    return '';
  }
}

const getUtmParams = () => {
  const urlParams = new URLSearchParams(window.location.search);
  return {
    utm_source: urlParams.get('utm_source') || 'direct_web',
    utm_medium: urlParams.get('utm_medium') || 'catalog_cta',
    utm_campaign: urlParams.get('utm_campaign') || 'services_funnel',
    utm_content: urlParams.get('utm_content') || undefined,
    ref: urlParams.get('ref') || undefined,
  };
};

export function useWhatsAppRouter() {
  const { user, role } = useAuth();
  const clientUserId = role === 'client' ? user?.id : undefined;

  useEffect(() => { if (clientUserId) void loadClientContact(clientUserId); }, [clientUserId]);

  /**
   * Opens WhatsApp at once and records the click behind it. A browser may still block the
   * window without saying so, so callers show `whatsappUrl` as a link as well.
   */
  const routeWhatsApp = useCallback((options: WhatsAppRouteOptions) => {
    const operational = options.mode === 'operational';
    const repeated = operational && options.serviceId ? recentServiceRequest(user?.id, options.serviceId) : '';
    const trackingRef = `MS-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
    const utms = getUtmParams();

    const known = contact && contact.userId === user?.id ? contact.value : null;
    const toContact = operational && !!known?.phone;
    const targetPhone = toContact ? known!.phone : operational ? CENTRAL_OPS_PHONE : CENTRAL_SALES_PHONE;
    const routedRole = toContact ? 'operations_lead' : operational ? 'operations_central' : 'crm_sales';

    const company = options.companyName || known?.companyName || user?.user_metadata?.company_name || '';
    const person = options.contactName || user?.user_metadata?.full_name || '';
    // Only what is known: no "My Company" lines
    const details = [
      company && `🏢 Company: ${company}`,
      person && `👤 Contact: ${person}`,
      `🔖 Ref: ${trackingRef}`,
    ].filter(Boolean).join('\n');

    const message = options.customMessage
      ? `${options.customMessage}\n\n[Ref: ${trackingRef}]`
      : operational
        ? `Hello ${toContact && known!.name ? known!.name : 'Maisarah Team'},\nI would like to request this service: *${options.serviceName}*.\n\n${details}`
        : `Hello Maisarah Team,\nI would like to know more about *${options.serviceName}*.\n\n${details}`;

    const whatsappUrl = repeated || `https://wa.me/${targetPhone}?text=${encodeURIComponent(message)}`;
    window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
    const result = { trackingRef, targetPhone, routedRole, whatsappUrl };
    if (repeated) return result;

    if (operational && options.serviceId) {
      try {
        sessionStorage.setItem(requestKey(user?.id, options.serviceId), JSON.stringify({ at: Date.now(), url: whatsappUrl }));
      } catch { /* private mode */ }
    }

    void supabase.from('lead_activity_logs').insert({
      service_id: options.serviceId || null,
      lead_id: options.leadId || null,
      client_id: operational ? known?.clientId || null : null,
      event_type: operational ? 'whatsapp_ops_click' : 'whatsapp_presales_click',
      source_url: window.location.href,
      utm_source: utms.utm_source,
      utm_medium: utms.utm_medium,
      utm_campaign: utms.utm_campaign,
      utm_content: utms.utm_content,
      routed_to_phone: targetPhone,
      routed_to_role: routedRole,
      metadata: {
        trackingRef,
        serviceName: options.serviceName,
        companyName: company,
        contactName: person,
        refCode: utms.ref,
        prefilledMessage: message,
      },
    }).then(({ error }) => { if (error) console.warn('WhatsApp log:', error.message); });

    if (operational) {
      void supabase.from('notifications').insert({
        title: `New service request: ${options.serviceName}`,
        message: `${company || person || 'A visitor'} asked for ${options.serviceName} on WhatsApp (Ref: ${trackingRef})`,
        type: 'general',
        recipient_role: 'manager',
        is_read: false,
      }).then(({ error }) => { if (error) console.warn('Request notice:', error.message); });
    }

    options.onSuccess?.();
    return result;
  }, [user]);

  return { routeWhatsApp, getUtmParams };
}
