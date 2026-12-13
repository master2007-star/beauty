# Ivory Rose-Gold review

The redesign is proposed on `feat/ivory-rose-gold` in PR #7. It has not been merged or deployed.

## Price contract

The existing search and compare endpoints remain compatible. Search offers add an optional `updatedAt` observation timestamp. Missing timestamps are never replaced with the browser's current time. A Best Price offer needs a direct HTTPS product URL, exact variant match, positive INR selling price, explicit in-stock status, live retailer evidence and an observation no older than 24 hours. MRP and delivery are separate. Unknown prices are hidden. Makeup offers without structured shade evidence remain unverified.

Search filters out retailer category/search URLs. The Worker uses the same direct-product URL rules and excludes stale, snapshot and snippet-only offers from Best Price. Deploying the proposed Worker is required for the new search timestamp field; the frontend conservatively rejects undated offers from the existing deployment.

## Live source checks — 11 December 2026

The deployed Worker returned these offers. The exact retailer pages were opened independently and showed matching selling prices, MRP, sizes and enabled Add To Bag controls. Delivery remains location-dependent. These are observations, not locked future prices.

| Product | Variant | Selling price | MRP | Direct retailer page |
| --- | --- | --- | --- | --- |
| Minimalist Multi-Vitamin SPF 50 | 50 g | ₹359 | ₹399 | [Tira](https://www.tirabeauty.com/product/minimalist-multi-vitamin-spf-50-pa--sunscreen---50g-hc5surz7nn5g) |
| Biore UV Aqua Rich Watery Essence SPF 50+ | 15 g | ₹225 | ₹450 | [Tira](https://www.tirabeauty.com/product/biore-uv-aqua-rich-watery-essence-sunscreen-spf-50-pa-15-g-7598549) |
| Lakme Water Light SPF 50 | 100 ml | ₹287 | ₹669 | [Tira](https://www.tirabeauty.com/product/lakme-sun-expert-spf-50-ultra-matte-lotion-100ml-ucqyou4hlh) |

The first automated product comparison exposed Minimalist's Tira Buy link at ₹359. A later run exposed ₹339 for the same URL, contradicting the direct page check. This uncovered product-page metadata overwriting retailer API evidence for a duplicate URL. The proposed Worker now preserves retailer API evidence, and the frontend refuses Tira page-only evidence. Independently verifying the other two source pages is not equivalent to completing three Buy-button journeys inside the proposed application.

## Performance and visual evidence

[CI run 69](https://github.com/master2007-star/beauty/actions/runs/48725896309) captured eight screenshots: desktop/mobile hero, scroll story, sunscreen results and product comparison. Its `ivory-rose-gold-review` artifact also includes raw Lighthouse JSON and acceptance results.

Same-run mobile Lighthouse: performance **60 → 81**, LCP **4.8 s → 3.9 s**, CLS **0 → 0**. These are single CI measurements, not field performance guarantees. Desktop WebGL rendered; no page exceptions or horizontal overflow were recorded. [Run 70](https://github.com/master2007-star/beauty/actions/runs/48726723341) passed the corrected desktop/mobile refresh checks and returned 39 sunscreen results after excluding category pages.

## Implementation and limitations

- Applied frontend design, UI/UX, Three.js geometry/material/lighting/animation, Tailwind design-system, responsive accessibility and animation-performance guidance. Used existing Framer Motion. Three.js, GSAP/ScrollTrigger and Lenis load as pinned optional CDN enhancements; CSS/native fallbacks remain usable. R3F, Drei, shadcn and Magic UI were not added as dependencies.
- Desktop uses custom WebGL perfume geometry and petals. Mobile uses a CSS bottle; the story becomes a static readable sequence. No postprocessing bloom is implemented.
- The catalogue fallback has eight sunscreen products across six brands. Live breadth depends on retailer availability. Some fallback identities have placeholder imagery.
- Catalogue product URLs survive refresh. Worker-only products are persisted locally and shared URLs carry a recovery query so a fresh browser can rediscover the same stable identity. Recovery depends on retailer availability.
- Favorites and target-price alerts are local-device features. No email delivery, newsletter subscription or cross-device synchronization is claimed.
- Price history shows only observed verified data, not a fabricated 30-day series. It can initially contain a single observation.
- Recently viewed, magnetic buttons, desktop cursor glow, moving brand strip and mobile bottle parallax are implemented. Savings count-up, newsletter delivery and postprocessing bloom are not implemented. Deployment and live checks follow the user-authorized merge.
