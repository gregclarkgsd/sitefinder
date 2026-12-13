import { singleMailbox } from './initial-contact.js';

export const authorHold = 'Inbound sender needs review. Check the original Gmail thread before any further contact.';

// Only accept an unambiguous single address, optionally with a display name.
// Conservative on purpose: never guess between a list, alias or forwarded
// address. A header match is not authentication of the person who wrote it.
export function messageAuthor(headers) {
  if (!Array.isArray(headers)) return '';
  const fields = headers.filter(item => String(item?.name).toLowerCase() === 'from');
  if (fields.length !== 1 || typeof fields[0]?.value !== 'string') return '';
  const value = fields[0].value;
  if (/[\x00-\x1f\x7f]/.test(value)) return '';
  const text = value.trim();
  const angle = /^(?:"[^"<>@]*"|[^"<>,;:@]*)\s*<([^<>"]+)>$/.exec(text);
  const address = (angle?.[1] ?? text).toLowerCase();
  return singleMailbox(address) && !/["()\\]/.test(address) ? address : '';
}

export function matchesBuyer(author, recipient) {
  return Boolean(author) && singleMailbox(recipient) && author === recipient.toLowerCase();
}
