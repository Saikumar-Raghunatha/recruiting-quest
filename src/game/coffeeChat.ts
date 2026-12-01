// Validates coffee chat fields and reads locally stored drafts.
import { parseLocalDateString, toLocalDateString } from '@/utils/dates';

export const coffeeChatOrigins = {
  alumni: 'Alumni',
  referral: 'Referral',
  event: 'Event',
  cold_outreach: 'Cold outreach',
} as const;

export type CoffeeChatOrigin = keyof typeof coffeeChatOrigins;

export type CoffeeChatFields = {
  personName: string;
  company: string;
  chatDate: string;
  role: string;
  howWeMet: CoffeeChatOrigin | null;
  notes: string;
  followUpDate: string | null;
  remindAt?: string;
  thankYouSent: boolean;
};

export function emptyCoffeeChat(today = new Date()): CoffeeChatFields {
  return {
    personName: '', company: '', chatDate: toLocalDateString(today), role: '',
    howWeMet: null, notes: '', followUpDate: null, thankYouSent: false,
  };
}

function isCalendarDay(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && toLocalDateString(parseLocalDateString(value)) === value;
}

export function validateCoffeeChat(fields: Pick<CoffeeChatFields, 'personName' | 'company' | 'chatDate' | 'followUpDate'>, today = new Date()) {
  const errors: Partial<Record<keyof CoffeeChatFields, string>> = {};
  if (!fields.personName.trim()) errors.personName = "Enter the person's name.";
  if (!fields.company.trim()) errors.company = 'Enter a company.';
  if (!isCalendarDay(fields.chatDate)) errors.chatDate = 'Choose a valid chat date.';
  else if (fields.chatDate > toLocalDateString(today)) errors.chatDate = 'Choose today or an earlier date.';
  if (fields.followUpDate !== null && !isCalendarDay(fields.followUpDate)) {
    errors.followUpDate = 'Choose a valid follow-up date.';
  }
  return errors;
}

export function parseCoffeeChatDraft(raw: string | null): CoffeeChatFields | null {
  try {
    const draft: Partial<CoffeeChatFields> | null = raw === null ? null : JSON.parse(raw);
    if (!draft || typeof draft.personName !== 'string' || typeof draft.company !== 'string'
      || typeof draft.role !== 'string' || typeof draft.notes !== 'string'
      || (draft.remindAt !== undefined && (typeof draft.remindAt !== 'string' || !Number.isFinite(Date.parse(draft.remindAt))))
      || typeof draft.thankYouSent !== 'boolean' || !isCalendarDay(draft.chatDate)
      || (draft.followUpDate !== null && !isCalendarDay(draft.followUpDate))
      || (draft.howWeMet !== null && (typeof draft.howWeMet !== 'string'
        || !Object.hasOwn(coffeeChatOrigins, draft.howWeMet)))) return null;
    return {
      personName: draft.personName, company: draft.company, role: draft.role, notes: draft.notes,
      chatDate: draft.chatDate, followUpDate: draft.followUpDate, howWeMet: draft.howWeMet,
      thankYouSent: draft.thankYouSent,
      ...(draft.remindAt ? { remindAt: draft.remindAt } : {}),
    };
  } catch {
    return null;
  }
}
