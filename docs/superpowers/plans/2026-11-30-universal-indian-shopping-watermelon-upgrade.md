# PriceWise India — Universal Shopping Search, Dynamic Retailers & Watermelon Glassmorphism Plan

> **Goal:** Upgrade PriceWise Beauty into a universal Indian shopping discovery and live INR price comparison platform with zero paid APIs, dynamic Indian retailer discovery, category-aware product matching, restored live Worker price retrieval, and a watermelon glassmorphism design system.

## Architecture & Constraints
- **Preserve:** React 19, Vite 8, React Router 7, Tailwind CSS 3, Framer Motion, FastAPI backend, Cloudflare Worker, Dexie/IndexedDB, Zod, Fuse.js, ZXing, Vitest, GitHub Pages (`GITHUB_PAGES=true` base `/beauty/`).
- **Preserve Checks:** `check:images` (23 catalogue products), `check:categories` (19 category photos), `check:links` (verified official/retailer links).
- **Zero Paid APIs:** No SerpApi, SearchApi, Google Shopping API, Bing API, or paid scraping. Use public HTML/JSON-LD/OpenGraph, public store endpoints, DuckDuckGo/Yahoo public search snippets, and `live-prices.json` snapshot fallback.
- **Honest Data:** Never fabricate prices, ratings, reviews, discounts, availability, or URLs. Never count blocked/inaccessible retailers as successful results.

## Execution Phases
1. **Types & Dynamic Retailer Registry** (`frontend/src/types/index.ts`, `frontend/src/lib/retailers.ts`, `frontend/src/utils/productLinks.ts`)
2. **Category-Aware Matching Engine & Validation** (`frontend/src/lib/matching.ts`, `frontend/src/lib/validation.ts`)
3. **Cloudflare Worker Universal Search & Live Price Engine** (`worker/src/retailers.ts`, `worker/src/index.ts`, `worker/test/edge-api.test.mjs`)
4. **Frontend Universal Search Client & Caching** (`frontend/src/lib/searchEngine.ts`)
5. **Restore Live Price Comparison & Universal Search Modal** (`frontend/src/components/LiveRetailerPriceComparison.tsx`, `frontend/src/components/UniversalSearchModal.tsx`, `frontend/src/pages/CompareProductsPage.tsx`)
6. **Watermelon Glassmorphism Design System & Responsive UI** (`frontend/tailwind.config.js`, `frontend/src/index.css`, `Navbar.tsx`, `Hero.tsx`, `ProductCard.tsx`, `DiscoveryHomePage.tsx`, `Footer.tsx`)
7. **Tests, Verification & Responsive QA** (Vitest unit/component tests, Worker tests, `tsc -b`, `oxlint`, `check:*`, `vite build`, live Worker queries for the 6 target products, viewport inspection)
