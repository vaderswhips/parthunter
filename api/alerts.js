// api/alerts.js: signing up for a part alert, confirming it and stopping it.
//
//   POST { email, q }               a new alert. A confirmation email is sent. Nothing else is
//                                   emailed until the link in it is opened and the button pressed.
//   GET  ?id=&do=confirm|stop&t=    the page that link opens. It only shows a button.
//   POST id, do, t (a form)         the button: turns the alert on, or removes it.
//   GET  ?status=1                  { on: true } when alerts can be used (database and email are set up)
//
// Needs the database (api/_db.js), RESEND_API_KEY and ADMIN_KEY (used to sign the links).

import { createHmac } from 'crypto';
import { db, configured } from './_db.js';
import { queryTokens } from './_match.js';
import { mailReady, sendMail, origin } from './_mail.js';
import { alertToken, loadAlerts, removeAlert } from './_alerts.js';
import { esc, page, send } from './_html.js';

const PER_HOUR = 8;        // sign-ups from one connection
const PER_EMAIL = 10;      // alerts one address can hold
const ready = () => configured && mailReady() && !!process.env.ADMIN_KEY;

function safeEq(a, b) { return typeof a === 'string' && typeof b === 'string' && a.length === b.length && a === b; }

function result(res, status, title, text, extra = '') {
  const body = `<main id="main"><section class="page-hero"><div class="wrap"><h1 class="display">${esc(title)}</h1><p class="lead">${text}</p>${extra}
<div class="page-hero-actions"><a class="pill pill-ghost pill-lg" href="/">Back to search</a></div></div></section></main>`;
  send(res, status, page({ title: `${title} | PartHunter`, description: 'Part alerts on PartHunter.', path: '/', body, noindex: true }), 'no-store');
}

export default async function handler(req, res) {
  const q = req.query || {};
  const body = req.body && typeof req.body === 'object' ? req.body : {};

  if (req.method === 'GET' && q.status) {
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300');
    return res.status(200).json({ on: ready() });
  }

  // ---- the link from an email: show one button, change nothing ----
  const id = String(body.id || q.id || '').slice(0, 40);
  const act = String(body.do || q.do || '');
  const t = String(body.t || q.t || '');
  if (id || act) {
    if (!ready()) return result(res, 503, 'Alerts are not available right now.', 'Try the link again later.');
    if (!/^[a-z0-9]+$/.test(id) || !['confirm', 'stop'].includes(act) || !safeEq(t, alertToken(id, act))) {
      return result(res, 400, 'This link does not work.', 'It may have been cut off when it was copied. Open it again from the email.');
    }
    let alert = null;
    try { const raw = await db.get(`alert:${id}`); alert = raw ? JSON.parse(raw) : null; }
    catch (e) { console.error('alerts: read failed', e); return result(res, 500, 'That did not work.', 'Try the link again in a moment.'); }
    if (!alert) return result(res, 404, 'This alert is already off.', 'It was stopped, or it was never confirmed and has expired.');

    if (req.method !== 'POST') {
      const form = `<form class="confirm-form" method="post" action="/api/alerts"><input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="do" value="${esc(act)}"><input type="hidden" name="t" value="${esc(t)}">
<button class="btn btn-action" type="submit">${act === 'confirm' ? 'Yes, email me' : 'Stop this alert'}</button></form>`;
      if (act === 'confirm') {
        return result(res, 200, alert.confirmed ? 'This alert is already on.' : 'Turn this alert on?', `PartHunter will email <strong>${esc(alert.email)}</strong> when a part matching <strong>${esc(alert.q)}</strong> is listed or comes back in stock. Every email has a link to stop it.`, alert.confirmed ? '' : form);
      }
      return result(res, 200, 'Stop this alert?', `You will get no more emails about <strong>${esc(alert.q)}</strong>, and PartHunter deletes your email address for this alert.`, form);
    }

    try {
      if (act === 'confirm') {
        if (!alert.confirmed) {
          alert.confirmed = true;
          alert.confirmedAt = new Date().toISOString();
          await db.set(`alert:${id}`, JSON.stringify(alert));
          await db.zadd('alerts:on', Date.now(), id);
        }
        return result(res, 200, 'Alert is on.', `You will get an email when a part matching <strong>${esc(alert.q)}</strong> is listed or comes back in stock. Shop stock is checked once a day, private listings the moment they are approved.`);
      }
      await removeAlert(id);
      return result(res, 200, 'Alert stopped.', `No more emails about <strong>${esc(alert.q)}</strong>. Your email address for this alert is deleted.`);
    } catch (e) {
      console.error('alerts: change failed', e);
      return result(res, 500, 'That did not work.', 'Try the link again in a moment.');
    }
  }

  // ---- a new alert ----
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!ready()) return res.status(503).json({ error: 'Alerts are not switched on yet. Try again later.' });

  const email = String(body.email || '').trim().toLowerCase();
  const words = String(body.q || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const tokens = queryTokens(words);
  if (!/^[^\s@<>"',;:\\]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(email) || email.length > 254) return res.status(400).json({ error: 'Enter your email address, like name@example.com.' });
  if (!tokens.length || tokens.length > 8) return res.status(400).json({ error: 'Search for a part first, for example "coilovers f30".' });

  try {
    const who = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
    const key = createHmac('sha256', process.env.ADMIN_KEY).update(`alerts:${who}`).digest('hex').slice(0, 24);
    if (await db.bump(`rate:alerts:${key}`, 3600) > PER_HOUR) return res.status(429).json({ error: 'Too many alerts were set from this connection in the last hour. Try again later.' });
  } catch (e) { console.error('alerts: rate check failed', e); }

  // The answer is the same whether or not this address already has alerts, so nobody can use
  // this form to find out who signed up.
  const done = () => res.status(200).json({ ok: true });
  try {
    const mine = (await loadAlerts('alerts:all')).filter(a => a.email === email);
    const same = mine.find(a => (a.tokens || []).slice().sort().join(' ') === tokens.slice().sort().join(' '));
    if (same && same.confirmed) return done();
    if (!same && mine.length >= PER_EMAIL) return done();
    const alert = same || { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, email, q: words, tokens, createdAt: new Date().toISOString(), confirmed: false };
    if (!same) {
      await db.set(`alert:${alert.id}`, JSON.stringify(alert));
      await db.zadd('alerts:all', Date.now(), alert.id);
    }
    const site = origin(req);
    const link = `${site}/api/alerts?id=${alert.id}&do=confirm&t=${alertToken(alert.id, 'confirm')}`;
    const ok = await sendMail({
      to: email,
      subject: `Confirm your PartHunter alert for "${words}"`,
      text: `Someone, hopefully you, asked PartHunter to email this address when "${words}" is listed.\n\n` +
        `To turn the alert on, open this link and press the button:\n${link}\n\n` +
        `If this was not you, do nothing. No alert is set and this address is deleted within a week.\n`
    });
    if (!ok) {
      if (!same) await removeAlert(alert.id);
      return res.status(502).json({ error: 'The confirmation email could not be sent. Check the address and try again.' });
    }
    return done();
  } catch (e) {
    console.error('alerts: sign-up failed', e);
    return res.status(500).json({ error: 'The alert could not be saved. Try again in a moment.' });
  }
}
