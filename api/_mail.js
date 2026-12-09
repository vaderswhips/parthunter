// api/_mail.js: sending email through Resend.
// (Files starting with "_" in api/ are helpers, not endpoints.)
//
// Env var: RESEND_API_KEY. The sending address is on mail.parthunter.ae, the domain already
// verified in Resend for the listing emails.

export const mailReady = () => !!process.env.RESEND_API_KEY;

// Gives true when Resend accepted the email. Never throws.
export async function sendMail({ to, subject, text, from, headers }) {
  if (!mailReady()) return false;
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
      body: JSON.stringify({ from: from || 'PartHunter <alerts@mail.parthunter.ae>', to, reply_to: 'partner@parthunter.ae', subject, text, headers })
    });
    if (!r.ok) { console.error('resend error', r.status, (await r.text()).slice(0, 300)); return false; }
    return true;
  } catch (e) { console.error('resend error', e && e.message); return false; }
}

// Where links in an email point. The real site, except when the code runs on a developer's machine.
export function origin(req) {
  const host = String((req && req.headers && req.headers.host) || '');
  return /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ? `http://${host}` : 'https://parthunter.ae';
}
