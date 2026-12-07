# PartHunter design rules (v4.2, 7 December 2026)

This is the rulebook for the look that is in the "site" folder. Keep it for future work. Do not upload it: the repository is public.

## The world

A private garage at night. Pure black, one burgundy light off to the side, parts lit like exhibits. Three colours only: black, burgundy, white. H asked for less clutter on 7 December, so every screen carries as few labels as it can. Glass cards sit in hairline shells. A radar reticle is the brand mark and the recurring motif. The site should feel like the live v3 site H liked, with more depth and more motion.

Surface mode: the home page persuades, the search and forms operate. The show never blocks a task.

## Colour

| Name | Value | Use |
|---|---|---|
| Black | #000000 | Page |
| Card core | #0a0a0a | Inside of cards |
| Card raised | #111111 | Menus, selects |
| Hairline | rgba(255,255,255,.12) and .07 | Borders |
| White | #ffffff | Main text, focus ring, light pills |
| Grey 2 | #a6a6a6 | Supporting text (white turned down) |
| Grey 3 | #8f8f8f | Labels, numerals, captions (5.8:1 or better on every card) |
| Burgundy | #6d001a | Buttons, the logo badge, selected states, glows (white text 12.6:1) |
| Burgundy up | #86001f | Hover on burgundy |
| Burgundy line | #b3183c | Thin lines only: list markers, the light trace |

Burgundy is too dark to be text on black (1.7:1), so it is only ever a fill or a glow. Anything that must be read is white or grey. There is no second accent: shops and private sellers are marked with white, not amber. Product photos stay on white plates. Errors use #ff8fa3.

## Type

- Clash Display 500 to 700: headlines, prices, big numbers. Tight tracking (-0.03em), leading 0.93 to 1.05. Loaded from Fontshare, as the live site already did.
- Geist: all text and controls. Self-hosted.
- Geist Mono: data, labels, the search console. Self-hosted.
- Second sentence of a two-part headline fades to grey with a vertical gradient.

## Shape

- Double bezel: a shell (1px hairline, 2rem radius, 0.4rem padding) around a core (1.6rem radius, inner top highlight).
- Pills for every button. Primary pills carry a round arrow chip inside.
- Floating glass island for the header.
- No label chips above headings. The heading speaks for itself.
- The logo mark is a burgundy badge with a white reticle.

## Motion

One spring curve everywhere: cubic-bezier(.32,.72,0,1).

- First visit: the reticle locks on, then the page opens (under a second).
- Hero: headline builds word by word, the photo drifts slowly, the search box types example hunts that are real searches.
- A line of light runs round the search console. Red pills catch a sheen every few seconds.
- "On the radar": a 3D ring of real in-stock parts. Turns by itself, spins with a swipe or the arrow buttons, pauses off screen.
- Tapping a part opens a pop-up: sheet from the bottom on phones, centred card on desktop. Back button, Escape, the close button, the backdrop and a downward drag all close it.
- Parts wall: cards rise in a stagger. With a mouse they tilt in 3D and catch a highlight.
- "Three moves and you're sourcing" is a closed drop-down. It opens to three numbered steps.
- Sections reveal once as they are reached.
- Entrance animations use opacity and transform only. Blur in an entrance crashed WebKit in testing, so it is not used.
- Reduced motion: no intro, no typing, no spinning, no drift. Everything still works.

## Pictures

- Product photos come from the shop's own store, sized by its image network.
- Three pictures are H's own photos, graded to the palette (everything red becomes burgundy, everything else goes to grey, originals untouched):
  - hero.webp: the Supra at night. Tall. On phones it runs full width and the headline starts under the car. On wide screens it is a panel over the search console and the headline stops short of it.
  - closer.webp: the S14 at sunset, pulled down to a burgundy dusk. The words sit over the sky, the car under them.
  - build.webp: the turbo, black and white with a faint wine cast. On the BuildAI card and behind the BuildAI page heading.
- Two pictures are still illustrations made with Higgsfield, recoloured to burgundy: shop.webp (shops card and For shops page) and garage-tall.webp (Sell a part page). Replace them with real photos when H has some.
- Nothing is drawn over a photo with people in it. The radar overlay is gone from the hero for that reason.
- Photos sit behind text with a dark scrim, never as proof of anything.

## Honesty rules that outrank the look

- Numbers on the page are read from the stock feed: parts listed, the time the stock was read. "0%" is the commission. A sentence about the stock appears under the search box only when something is wrong (no stock, shop unreachable).
- No sources, counts, reviews or partners that do not exist.
- The pop-up says who you buy from. PartHunter never looks like the seller.

## Accessibility floor

- Contrast 4.5:1 for text. Focus ring on everything. Targets 44px.
- The pop-up is a real dialog: focus moves in and returns.
- The ring has arrow buttons, and edge-on cards are hidden from touch and keyboard.
- No sideways scroll from 320px up.

## Photos on listings and the approvals page (added 7 December 2026)

- **Photo picker (Sell a part).** Up to four square tiles in one row on desktop, two by two on a phone. The last slot is a dashed "Add photos" tile. Each photo tile has a round remove button in the top right corner with a full-size tap area, and the first tile carries a small mono tag, "On the card". No drag handles, no captions.
- **Seller photos on cards.** A private seller's photo fills its tile (`.plate-photo`, cover, no padding). Shop product shots stay whole on a white tile. The two must never be mixed.
- **Part pop-up gallery.** One large photo, then up to four small square buttons under it. The current one has a white edge. No arrows, no dots, no autoplay.
- **Approvals page (`/api/moderate`).** A working screen, not a showpiece: same black, card grey, white text and burgundy, Clash Display for the page title and listing names, Geist for everything else, Geist Mono for prices, counts and dates. One burgundy button per card (Approve). Reject, Delete and Remove photo are quiet outline buttons that ask before they act. Each waiting photo has a Keep tick under it; an unticked photo goes grey with a dashed edge and the words "Will be deleted". No animation beyond state changes.

