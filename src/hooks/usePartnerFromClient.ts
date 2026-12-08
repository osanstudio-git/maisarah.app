import { useEffect, useMemo, useRef } from 'react';
import { type ClientLite, findExactClient } from '../utils/clientMatch';

interface PartnerFormFields {
  company_name: string;
  cr_number: string;
  b2b_partner_id: string;
  b2b_partner_name: string;
}

/**
 * Fills the DSR's B2B partner from the saved client it is for.
 * A partner chosen by hand is never overwritten.
 * Returns the referrer's name when the client is only a referral (no partner is put on the DSR then).
 */
export function usePartnerFromClient<T extends PartnerFormFields>(
  form: T,
  setForm: (update: (prev: T) => T) => void,
  clients: ClientLite[],
): string {
  const client = useMemo(
    () => findExactClient(form.company_name, form.cr_number, clients),
    [form.company_name, form.cr_number, clients],
  );
  const referredBy = client?.partner_role === 'referral' ? client.b2b_partner_name || '' : '';
  const filled = useRef('');

  useEffect(() => {
    const name = client && !referredBy ? client.b2b_partner_name || '' : '';
    const id = name ? client?.b2b_partner_id || '' : '';
    setForm(prev => {
      const untouched = !prev.b2b_partner_name || prev.b2b_partner_name === filled.current;
      if (!untouched || prev.b2b_partner_name === name) return prev;
      return { ...prev, b2b_partner_id: id, b2b_partner_name: name };
    });
    filled.current = name;
    // Only react to a different client, so removing the partner by hand sticks
  }, [client?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return referredBy;
}
