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
//   BLOB_READ_WRITE_TOKEN: created automatically by Vercel → Storage → Create Database → Blob.
//                          Without it a listing is still saved, just without its photos.

import { createHmac } from 'crypto';
import { db, configured } from './_db.js';
import { readPrice, showPrice, readContact, readLink } from './_listing.js';
import { readPhotos, storePhotos, removePhotos, blobConfigured } from './_photos.js';

// Photo uploads allowed from one connection in an hour. Listings without photos are not limited.
const UPLOADS_PER_HOUR = 6;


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

  // Photos are optional. They are checked before anything is stored.
  const sent = readPhotos(body.photos);
  if (sent.error) return res.status(400).json({ error: sent.error });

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
  // ---- photos ----
  // A listing is never lost over its photos: if they cannot be stored it is saved without them
  // and the seller is told.
  let photosDropped = false;
  if (sent.photos.length) {
    try {
      const who = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
      const key = createHmac('sha256', process.env.ADMIN_KEY || 'no-key').update(`upload:${who}`).digest('hex').slice(0, 24);
      const count = await db.bump(`rate:photos:${key}`, 3600);
      if (count > UPLOADS_PER_HOUR) {
        return res.status(429).json({ error: 'Too many listings with photos were sent from this connection in the last hour. Try again later, or send this one without photos.' });
      }
    } catch (e) { console.error('rate check error', e); }

    // When photos are lost, the reason is kept on the listing so the approvals page can say why.
    if (!blobConfigured()) {
      console.warn('Sell a part: photos arrived but no Blob store is connected, so they were not saved.');
      photosDropped = true;
      listing.photosLost = { sent: sent.photos.length, why: 'no-store' };
    } else {
      try { listing.photos = await storePhotos(id, sent.photos); }
      catch (e) {
        console.error('blob error', e);
        photosDropped = true;
        listing.photosLost = { sent: sent.photos.length, why: 'refused', detail: String((e && e.message) || e).slice(0, 300) };
      }
    }
  }

  try {
    await db.set(`listing:${id}`, JSON.stringify(listing));
    await db.zadd('listings:pending', Date.now(), id);
  } catch (e) {
    console.error('redis error', e);
    if (listing.photos) await removePhotos(listing.photos);
    return res.status(500).json({ error: 'Could not save the listing. Try again in a moment.' });
  }
  const photoCount = listing.photos ? listing.photos.length : 0;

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
Photos:     ${photoCount ? photoCount + ' (you choose which ones to keep when you approve)' : photosDropped ? 'sent, but they could not be stored' : 'none'}

${listing.description || '(no description)'}

If you approve it, buyers get this contact link: ${reachLine}

Approve:  ${approve}
Reject:   ${reject}

Each link opens a page with the listing${photoCount ? ' and its photos' : ''} and one button to confirm.
Or open the admin page to review everything pending.`
        })
      });
      // The listing is saved either way. A failed email is written to the log so it is not silent.
      if (!sent.ok) console.error('resend error', sent.status, (await sent.text()).slice(0, 300));
    } catch (e) { console.error('resend error', e); }
  }

  return res.status(200).json({ ok: true, pending: true, photos: photoCount, photosDropped });
}
