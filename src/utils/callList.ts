/**
 * Phone numbers CRM sends to sales people to call. Each one is a lead with `call` in its
 * notes: it stays out of the lead lists until the person shows interest.
 */

export type CallResult = '' | 'no_answer' | 'callback' | 'interested' | 'not_interested';

export interface CallInfo {
  result: CallResult;
  tries: number;
  /** When it was last called */
  at: string;
  /** Who sent the number */
  by: string;
  sentAt: string;
}

export const RESULT_NAMES: Record<CallResult, [string, string]> = {
  '': ['Not called', 'لم يتم الاتصال'],
  no_answer: ['No answer', 'لا يوجد رد'],
  callback: ['Call back', 'معاودة الاتصال'],
  interested: ['Interested', 'مهتم'],
  not_interested: ['Not interested', 'غير مهتم'],
};

/** Still to be called */
export const waitingCall = (call: CallInfo | undefined, stage: string) =>
  !!call && call.result !== 'interested' && call.result !== 'not_interested' && (stage === 'new' || stage === 'contacted');

/** Only a number so far, not a lead: nobody has shown interest */
export const isCallNumber = (call: CallInfo | undefined, stage: string) =>
  !!call && call.result !== 'interested' && ['new', 'contacted', 'lost'].includes(stage);

export const lastDigits = (phone?: string | null) => (phone || '').replace(/\D/g, '').slice(-8);

/** Oman numbers are often written without the country code */
export function tidyPhone(value: string): string {
  const plus = value.trim().startsWith('+');
  const digits = value.replace(/\D/g, '').replace(/^00/, '');
  if (digits.length === 8 && !plus) return `+968 ${digits}`;
  if (digits.length === 11 && digits.startsWith('968')) return `+968 ${digits.slice(3)}`;
  return `+${digits}`;
}

export interface PastedNumber {
  name: string;
  phone: string;
}

export interface Contact {
  name: string;
  phone: string;
  email: string;
}

const EMAIL = /[^\s,;<>|]+@[^\s,;<>|]+\.[^\s,;<>|]+/;

export const validEmail = (value: string) => new RegExp(`^${EMAIL.source}$`).test(value.trim());

/** A pasted list (from Excel or a message): one person a line, with a name, number and email in any order. */
export function parseContacts(text: string): Contact[] {
  return text.split('\n').map(l => l.trim()).filter(Boolean).map(line => {
    const email = line.match(EMAIL)?.[0] || '';
    const rest = email ? line.replace(email, ' ') : line;
    const found = parseNumbers(rest).numbers[0];
    if (found) return { name: found.name === found.phone ? '' : found.name, phone: found.phone, email };
    return { name: rest.replace(/[,;\t|:]+/g, ' ').replace(/\s+/g, ' ').trim(), phone: '', email };
  });
}

/** One number a line, with or without a name, in either order. Excel pastes work too. */
export function parseNumbers(text: string): { numbers: PastedNumber[]; unread: string[] } {
  const numbers: PastedNumber[] = [];
  const unread: string[] = [];
  for (const line of text.split('\n').map(l => l.trim()).filter(Boolean)) {
    const found = (line.match(/\+?\d[\d \-()]*\d/g) || []).find(m => m.replace(/\D/g, '').length >= 8);
    if (!found) {
      unread.push(line);
      continue;
    }
    const name = line.replace(found, ' ').replace(/[,;\t|:]+/g, ' ').replace(/^[\s\-–.]+|[\s\-–.]+$/g, '').replace(/\s+/g, ' ');
    const phone = tidyPhone(found);
    numbers.push({ name: name || phone, phone });
  }
  return { numbers, unread };
}
