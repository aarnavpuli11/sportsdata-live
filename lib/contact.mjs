// Contact details shown on the Contact page (#contact). One place to change
// them. Shared by the browser app only; nothing here is sent anywhere.
export const CONTACT_EMAIL = 'aarnav.puli11@gmail.com';
export const CONTACT_PHONE = '602-526-9174';
export const CONTACT_TEL = '+16025269174';
export const TOPICS = ['Feedback', 'Bug report', 'Data correction', 'Feature idea', 'Removal request', 'Other'];

// mailto: link for the composer. Subject and body are percent-encoded, so
// whatever a visitor types can't add headers or recipients.
export function mailto({ topic, name, message }) {
  const subject = `[SportsData Live] ${topic || 'Feedback'}`;
  const body = `${String(message ?? '').trim()}${name ? `\n\n— ${String(name).trim()}` : ''}`;
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
