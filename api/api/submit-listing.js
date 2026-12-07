// api/submit-listing.js: PartHunter "Sell a part" intake (Vercel)
//
// A submission is stored as PENDING and is NOT shown on the site until the owner
// approves it on the admin page (/api/moderate?key=…). An email with links to
// approve or reject it goes out if Resend is configured. Each link opens a page
// that shows the listing and one button to confirm.
//
// Env vars (Vercel → Settings → Environment Variables):
//   Redis connection vars: created automatically by Vercel → Storage → Create Database → Redis
//   ADMIN_KEY: secret that unlocks the admin page
//   RESEND_API_KEY: optional, for the notification email

import { createHmac } from 'crypto';
import { db, configured } from './_db.js';
import { readPrice, showPrice, readContact, readLink } from './_listing.js';


function token(id, action) {
  return createHmac('sha256', process.env.ADMIN_KEY || 'no-key').update(`${id}:${action}`).digest('hex').slice(0, 32);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  // Anything can arrive in a request body, so every field is read as text first.
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const text = v => (typeof v === 'string' ? v : v == null ? '' : String(v));
  const title = text(body.title), car = text(body.car), price = text(body.price), condition = text(body.condition);
  const contact = text(body.contact), link = text(body.link), description = text(body.description);

  // The price, the contact and the link are read here exactly as they will be read
  // when the listing is published, so nothing unusable is stored.
  const amount = readPrice(price);
  const contactText = contact.trim().slice(0, 120);
  const reach = readContact(contactText);
  const adLink = link.trim() ? readLink(link) : null;

  const errors = [];
  if (title.trim().length < 3) errors.push('Add a part name.');
  if (car.trim().length < 2) errors.push('Add the car or fitment.');
  if (amount === null) errors.push('Enter the price in AED as one number, for example 3500.');
  if (!reach) errors.push('Enter a phone number with its area or country code, or an email address.');
  if (link.trim() && !adLink) errors.push('The link has to be a full web address that starts with https://');
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });

  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const listing = {
    id,
    title: String(title).trim().slice(0, 120),
    car: String(car).trim().slice(0, 80),
    price: String(amount),
    condition: ['Used', 'New', 'Refurbished'].includes(condition) ? condition : 'Used',
    contact: contactText,
    link: adLink || '',
    description: String(description || '').trim().slice(0, 800),
    status: 'pending',
    submittedAt: new Date().toISOString()
  };

  // ---- store as pending ----
  if (!configured) {
    // The visitor is told it was not saved. Their details are not written to the log.
    console.warn('Sell a part: a listing arrived but no database is connected, so it was not saved.');
    return res.status(200).json({ ok: true, pending: true, note: 'Received, but storage is not configured yet so it was not saved.' });
  }
  try {
    await db.set(`listing:${id}`, JSON.stringify(listing));
    await db.zadd('listings:pending', Date.now(), id);
  } catch (e) {
    console.error('redis error', e);
    return res.status(500).json({ error: 'Could not save the listing. Try again in a moment.' });
  }

  // ---- notify the owner (optional) ----
  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    const base = `https://${req.headers.host}`;
    const approve = `${base}/api/moderate?id=${id}&action=approve&t=${token(id, 'approve')}`;
    const reject = `${base}/api/moderate?id=${id}&action=reject&t=${token(id, 'reject')}`;
    const reachLine = reach.kind === 'whatsapp' ? `WhatsApp chat with ${reach.label}` : reach.kind === 'phone' ? `Call to ${reach.label}` : `Email to ${reach.label}`;
    try {
      const sent = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resendKey}` },
        body: JSON.stringify({
          from: 'PartHunter Listings <listings@mail.parthunter.ae>',
          to: 'partner@parthunter.ae',
          subject: `Pending listing: ${listing.title} (${listing.car})`,
          text:
`A new part is waiting for your approval on PartHunter.ae

Part:       ${listing.title}
Fitment:    ${listing.car}
Price:      ${showPrice(amount)}
Condition:  ${listing.condition}
Contact:    ${listing.contact}
Link:       ${listing.link || 'none'}

${listing.description || '(no description)'}

If you approve it, buyers get this contact link: ${reachLine}

Approve:  ${approve}
Reject:   ${reject}

Each link opens a page with the listing and one button to confirm.
Or open the admin page to review everything pending.`
        })
      });
      // The listing is saved either way. A failed email is written to the log so it is not silent.
      if (!sent.ok) console.error('resend error', sent.status, (await sent.text()).slice(0, 300));
    } catch (e) { console.error('resend error', e); }
  }

  return res.status(200).json({ ok: true, pending: true });
}
