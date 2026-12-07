# Product

<!-- impeccable:product-schema 1 -->

Source note: no interview round was run for this file. H asked for the redesign to be carried out on trust ("You are the best at this and i trust you"), so every line below is taken from things H has already stated in earlier work on PartHunter, or from the repository and the live site. Lines marked (inferred) are not H's own words.

## Platform

web

## Users

- Primary: car enthusiasts in the UAE who modify their cars (performance and styling parts). Mostly on a phone, often arriving from Instagram (@parthunter.ae). Their job: find a specific part for a specific car from a UAE seller, see the price in AED, and get to the seller.
- Secondary: owners of UAE parts shops deciding whether to list their stock. Many are fluent non-native English speakers, so the language has to be plain and direct.
- Third: private sellers who want to list one used part.

## Product Purpose

PartHunter.ae is a search engine for car parts sold in the UAE. One search covers the live stock of partner shops plus owner-approved listings from private sellers. Every result links to the seller. PartHunter does not sell parts, hold stock, take payment or take commission.

It exists because H found sourcing performance parts in Dubai slow and scattered.

Success: an enthusiast finds the part and clicks through to the seller. A shop asks to be listed.

## Positioning

Partner stock is read live from each shop's own store feed. PartHunter keeps no copy, so the price and the stock status on screen are the shop's own. No markup, no commission, UAE sellers only.

## Operating Context

- Shoppers otherwise search Instagram DMs, WhatsApp, Dubizzle and individual shop sites one by one.
- Partner shops run their own online stores (Shopify today). A shop joins by sharing its product feed.
- Private listings come in through "Sell a part", wait in a queue, and only appear after H approves them. H can delete any live listing.
- H runs the site alone, uploads files through the GitHub web interface and manages hosting in the Vercel dashboard.

## Capabilities and Constraints

Live today:
- Partner feed aggregation (`api/shops.js`). One partner shop is live: Name-it Performance (name-it.ae).
- Community listings with moderation (`api/submit-listing.js`, `api/moderate.js`, `api/listings.js`). No community listing is approved at the moment.
- BuildAI: a parts plan for a given car, goal and budget, with follow-up questions. It only answers car and parts questions.

Not live, and must not be claimed:
- Dubizzle, OpenSooq, Facebook Marketplace, Instagram sellers and other marketplaces are not searched. Earlier versions of the site implied they were.

Technical constraints:
- Static HTML, CSS and JavaScript with no build step. Vercel serverless functions in `/api`. Listings stored in Redis through Vercel Storage.
- Every file in the repository is publicly served, and the repository itself is public.

Commercial facts:
- Shops: free to join for now, fees will be charged later, partners sign an agreement, no commission is ever taken.
- Contact: partner@parthunter.ae. Instagram: @parthunter.ae.

Undecided:
- The legal operator name and the emirate for governing law have not been stated.

## Brand Commitments

- Name: PartHunter / PartHunter.ae. Crosshair mark. Red #e63b1e. Wordmark PART + HUNTER.
- "FMIC" always means the UAE shop FMIC (fmic.ae), never a front mount intercooler.
- Honest claims only. H has repeatedly removed overclaiming language.
- On 7 December 2026 H dropped his earlier never-list ("forget all rules and never list") and asked for a "fully professional and insane looking" site with animation, pop-ups, proper pictures and 3D. He rejected a light, restrained redesign and a tactical HUD mock, and named the live dark site as the look he likes.
- Still in force because untrue claims hurt him: no fake reviews, metrics or customer counters, and no claim of sources the site does not search.
- A privacy policy page and a terms page must exist before launch.
- House look: black, burgundy (#6D001A) and white, glass cards, Clash Display headlines, Geist text, Geist Mono for data. H set this palette on 7 December and asked for less clutter: no label chips, no scrolling strip, "how it works" folded away.

## Evidence on Hand

- Live partner feed: 323 products from Name-it Performance on 2026-12-06, with real photos, prices in AED and stock status.
- Logo files in the repository: `favicon.svg`, `crosshair.svg`, `logo-horizontal.svg`, `logo-square.svg` and JPG exports.
- Three of H's own photos, supplied 2026-12-07 with leave to regrade them: the Supra at night (hero), the S14 at sunset (closing section), the turbo (BuildAI). Originals are kept outside the site folder.
- Two background pictures (shop shelves, a garage) made with H's Higgsfield account on 2026-12-07. They are illustrations, recoloured to burgundy. They show no real shop, car brand or stock.
- None of these exist and none may be invented: testimonials, reviews, user counts, search counts, press, awards.

## Product Principles

1. Show only what is real. Real stock, real prices, real counts, or nothing.
2. The seller owns the sale. Every result leads to the seller.
3. The search is the page. The tool comes before anything said about the tool, and the show around it never gets in its way.
4. Plain words. Say what it is in the words a car owner or a shop owner would use.
5. Phone first.

## Accessibility & Inclusion

No standard has been set by H. Working baseline (inferred): WCAG 2.2 AA, readable outdoors on a phone, plain English for non-native readers.
