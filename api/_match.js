// api/_match.js: written by build.py from src/shared/match.js. Do not edit by hand.
/* Shared by the site (data.js) and the server (api/_match.js). build.py copies it into both,
 so a search on the site and a part alert or category page on the server match the same way. */

function table(entries) {
  var map = Object.create(null);
  Object.keys(entries).forEach(function (key) { map[key] = entries[key]; });
  return map;
}
var ALIASES = table({
  fiber: 'fibre', rim: 'wheel', rims: 'wheel', alloys: 'wheel', alloy: 'wheel',
  grill: 'grille', grills: 'grille', tire: 'tyre', tires: 'tyre'
});
var STOP = table({ 'for': 1, the: 1, a: 1, an: 1, and: 1, my: 1, 'with': 1, 'in': 1, of: 1, to: 1, on: 1, aed: 1, dhs: 1, dh: 1 });
var CHASSIS_FAMILY = /^[a-z]\d{1,2}x$/;

function normalise(token) {
  if (ALIASES[token]) return ALIASES[token];
  if (token.length > 3 && /[a-z]s$/.test(token) && !/ss$/.test(token)) token = token.slice(0, -1);
  return ALIASES[token] || token;
}

function split(text) {
  return String(text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

function tokensOf(text) {
  var seen = Object.create(null);
  var out = [];
  split(text).forEach(function (raw) {
    var token = normalise(raw);
    if (!seen[token]) { seen[token] = 1; out.push(token); }
  });
  return out;
}

function queryTokens(text) {
  var seen = Object.create(null);
  var out = [];
  split(text).forEach(function (raw) {
    if (STOP[raw]) return;
    var token = normalise(raw);
    if (!seen[token]) { seen[token] = 1; out.push(token); }
  });
  return out;
}

function family(pattern, token) {
  return pattern.length === token.length &&
    pattern.slice(0, -1) === token.slice(0, -1) &&
    /\d/.test(token.slice(-1));
}

/* 3 exact, 2 chassis family (F30 finds F3x and the reverse), 1 starts-with, 0 no match */
function tokenScore(q, t) {
  if (q === t) return 3;
  if (CHASSIS_FAMILY.test(t) && family(t, q)) return 2;
  if (CHASSIS_FAMILY.test(q) && family(q, t)) return 2;
  if (q.length >= 3 && t.length > q.length && t.indexOf(q) === 0) return 1;
  return 0;
}

function bestScore(q, tokens) {
  var best = 0;
  for (var i = 0; i < tokens.length && best < 3; i++) {
    var s = tokenScore(q, tokens[i]);
    if (s > best) best = s;
  }
  return best;
}

/* Every word must match. Returns 0 when the item does not match. */
function scoreItem(item, tokens, titleOnly) {
  var total = 0;
  for (var i = 0; i < tokens.length; i++) {
    var s = bestScore(tokens[i], item.tokens);
    if (!s && !titleOnly) s = bestScore(tokens[i], item.sellerTokens) ? 1 : 0;
    if (!s) return 0;
    total += s;
  }
  return total;
}

var PART_TYPES = [
  ['Coilovers', 'coilover'], ['Carbon fibre', 'carbon fibre'], ['Spoilers', 'spoiler'], ['Downpipes', 'downpipe'],
  ['Intakes', 'intake'], ['Wheels', 'wheel'], ['Exhausts', 'exhaust'], ['Grilles', 'grille'],
  ['Mirror caps', 'mirror cap'], ['Charge pipes', 'charge pipe'], ['Diffusers', 'diffuser'], ['Front lips', 'front lip'],
  ['Side skirts', 'side skirt'], ['Brakes', 'brake'], ['Turbos', 'turbo'], ['Intercoolers', 'intercooler'],
  ['Injectors', 'injector'], ['Tuning', 'tuning']
];

export { normalise, tokensOf, queryTokens, tokenScore, scoreItem, PART_TYPES };
