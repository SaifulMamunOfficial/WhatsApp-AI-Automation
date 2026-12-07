// How a WhatsApp customer is addressed. Normally by phone number (digits, country code, no "+").
// Users who turned on a WhatsApp username may hide their number; Meta then gives only a
// business-scoped user id (BSUID), e.g. "BD.13491208655302741918" (parent BSUIDs: "BD.ENT...").
// Sending to a BSUID uses the `recipient` field instead of `to` (Meta: "omit the to property").

const PHONE = /^\d{8,15}$/;
const BSUID = /^[A-Z]{2}\.[A-Za-z0-9.]{1,160}$/;

export const isWhatsAppPhone = (id: string): boolean => PHONE.test(id);
export const isBsuid = (id: string): boolean => BSUID.test(id);

/** The addressing part of a Cloud API send request for this customer id. */
export function recipientFields(id: string): { to: string } | { recipient: string } {
  return isWhatsAppPhone(id) ? { to: id } : { recipient: id };
}
