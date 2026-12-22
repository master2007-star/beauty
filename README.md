# PriceWise

PriceWise is a beauty product discovery and price-comparison frontend focused on Indian retailers. It helps people search the catalogue, inspect product and ingredient information, compare retailer observations, and keep personal watchlists and routines.

**Price honesty:** catalogue and sample prices are labelled as demo/baseline data, not live offers. PriceWise only presents a price as verified when it has evidence for the exact product variant, a direct retailer product link, a separately shown selling price and MRP, and a recorded check. A retailer search link, cached observation, or search-index result is not a verified current offer. Confirm price, seller, stock, size/shade, shipping, and delivery at the retailer before buying.

## Features

- Beauty catalogue browsing and universal product/retailer search.
- Product detail and comparison views, with source and variant distinctions for retailer observations.
- Fake-discount checks that flag suspicious catalogue price/MRP comparisons; these are guidance, not proof of a retailer's pricing history.
- Dupe/alternative finder based on the curated catalogue; displayed baseline prices are not live-verified offers.
- Ingredient checker for general ingredient information and catalogue key-ingredient matches. It is not medical advice and does not evaluate complete formulas unless data is available.
- Routine builder for AM/PM routines, with catalogue baseline estimates clearly labelled.
- Coupon/offer aggregation from offer details already present in the catalogue. Entries may be demo or unverified, and the app does not invent missing codes or promotions.
- Barcode scanning to look for a matching catalogue product; a match does not establish a current retailer offer.
- Scheduled live-price snapshots use SerpApi Google Shopping India plus ScrapingAnt API only; exact-variant direct product-page evidence is required before a result is marked live. Results are cached for six hours by default.
- Watchlist and price-drop targets with in-app/browser-foreground observations. Background monitoring and email/SMS delivery are not available.
- Velune-themed homepage and 3D bottle hero.

## Routes

- `/` — homepage and catalogue discovery
- `/search` — search results
- `/ingredients` — ingredient checker
- `/offers` — offer and coupon index
- `/product/:slugOrId` — product details
- `/compare` — product comparison
- `/watchlist` — saved products and alerts
- `/profile` — beauty profile
- `/routines` — routine builder

## Run locally

Node.js 24 is required. In this environment, add it to `PATH` first:

```bash
export PATH="$HOME/.local/node24/bin:$PATH"
node --version
```

Then run the frontend commands:

```bash
cd frontend
npm install
npm run dev
npm run build
npm test
```

Vite prints the local development URL. `npm run build` performs the TypeScript build and creates the production bundle; `npm test` runs the Vitest suite.

## Project structure

```text
PriceWise/
├── frontend/
│   ├── src/
│   │   ├── App.tsx          # app shell and routes
│   │   ├── pages/           # route-level screens
│   │   ├── components/      # shared UI, scanner, search, comparison
│   │   ├── data/            # curated catalogue and supporting data
│   │   ├── lib/             # search, comparison, offers and beauty tools
│   │   ├── context/         # shared app state
│   │   └── hooks/           # watchlist and price tracking behavior
│   ├── public/              # static assets
│   └── package.json         # frontend scripts and dependencies
├── backend/                 # account and catalogue API
├── worker/                  # retailer discovery/search worker
├── scripts/                 # repository maintenance and data scripts
└── docs/                    # deployment and verification documentation
```

## Known limitations

- The curated catalogue contains demo/sample prices, discounts, reviews, and offer data. Treat these as baselines unless the UI explicitly shows qualifying checked evidence.
- Some retailers block or do not expose comparable product data. Those results may contain only a retailer destination or remain labelled baseline; coverage is not exhaustive.
- PriceWise does not bypass CAPTCHAs or robots.txt restrictions. It does not promise that an indexed or cached amount is current.
- Product matching can be uncertain, especially across size, shade, seller, or formulation. Check the exact variant and direct retailer page yourself.
- Ingredient guidance and dupe matching are limited to local catalogue and rule data; they are not medical or equivalence guarantees.
- Alerts do not run in the background when the browser is closed, and no external alert delivery is configured.
- Account-dependent features require the configured backend. Guest/local data may be limited to the current browser.

For hosting instructions, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). The app's routes and behavior are defined in [frontend/src/App.tsx](frontend/src/App.tsx).

## Live price snapshot

Configure `SERPAPI_KEY` in `~/.config/serpapi.env` and `SCRAPINGANT_KEY` in
`~/.config/scrapingant.env`, then run `python3 scripts/scrape_live_prices.py`.
For the scheduled GitHub Actions job, add those same names as repository
Actions secrets.
Use `PW_PRODUCT_LIMIT=10` for a bounded test run. Set `PW_PRICE_CACHE_TTL=0`
only when intentionally forcing fresh API requests. The synchronizer does not
request retailer pages directly; retailer-page evidence is fetched via
ScrapingAnt. API credentials are never included in logs or snapshots.
