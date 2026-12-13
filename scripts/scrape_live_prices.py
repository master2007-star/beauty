#!/usr/bin/env python3
"""
Automated Live Retailer Price Scraper for PriceWise AI Beauty.

1. Reads product catalogue from frontend/src/data/products.ts.
2. Resolves direct canonical product URLs and scrapes live prices for Indian retailers:
   - Nykaa: Fast API / Preloaded State / Schema.org with Playwright headless Chromium fallback
     (waiting for span.css-1jczs19, [data-testid="pdp-price"], etc.).
   - Amazon India: Fast parsing with Playwright Chromium fallback on search results, extracting
     first non-sponsored [data-component-type="s-search-result"]:not(.AdHolder) with canonical
     https://www.amazon.in/dp/<ASIN> and .a-price-whole price.
   - Purplle & Tira: Fast catalog API/HTML with Playwright Chromium fallback, resolving direct
     /product/... canonical URLs and live prices.
   - Myntra: Fast window.__myx parsing with Playwright Chromium fallback, resolving canonical
     /buy URLs and discounted prices.
   - Canonical search engine fallback (DDG) for when any retailer endpoint is blocked.
3. Formats updatedLabel in clean Indian Standard Time (IST).
4. Strictly marks sourceType='live' ONLY when a real numeric price was actually extracted from the retailer.
5. Preserves valid cached prices from frontend/public/data/live-prices.json if a retailer temporarily blocks.
6. Writes updated snapshot to frontend/public/data/live-prices.json and prints a per-store summary table.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import sys
import time
import urllib.parse
from datetime import datetime, timezone, timedelta
from pathlib import Path
from time import monotonic
from typing import Any, Dict, List, Optional, Tuple

from bs4 import BeautifulSoup

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("scrape_live_prices")
SCRAPER_USER_AGENT = "PriceWiseBot/1.0 (+https://github.com/master2007-star/beauty)"
ROBOTS_CACHE_TTL_SECONDS = 3600

# Paths relative to repository root
REPO_ROOT = Path(__file__).resolve().parent.parent
PRODUCTS_FILE = REPO_ROOT / "frontend" / "src" / "data" / "products.ts"
SNAPSHOT_FILE = REPO_ROOT / "frontend" / "public" / "data" / "live-prices.json"

# IST timezone (UTC + 05:30)
IST = timezone(timedelta(hours=5, minutes=30))

# Rotating User-Agents for layered fallback (Layer A: Retry with different headers)
USER_AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0",
]
_ua_index = 0
def get_next_user_agent() -> str:
    """Rotate through user agents for retry attempts."""
    global _ua_index
    ua = USER_AGENTS[_ua_index % len(USER_AGENTS)]
    _ua_index += 1
    return ua

# Mobile site variants for Layer A fallback
MOBILE_SITE_VARIANTS = {
    "nykaa.com": ["https://m.nykaa.com", "https://www.nykaa.com"],
    "amazon.in": ["https://www.amazon.in", "https://m.amazon.in"],
    "tirabeauty.com": ["https://www.tirabeauty.com"],
    "purplle.com": ["https://www.purplle.com"],
    "myntra.com": ["https://www.myntra.com", "https://m.myntra.com"],
    "flipkart.com": ["https://www.flipkart.com", "https://m.flipkart.com"],
}

# Brand's own store URLs for Layer C fallback (official sources)
BRAND_STORE_URLS = {
    "dotandkey.com": "https://www.dotandkey.com",
    "beminimalist.co": "https://www.beminimalist.co",
    "mamaearth.in": "https://www.mamaearth.in",
    "plumgoodness.com": "https://www.plumgoodness.com",
    "thedermaco.com": "https://www.thedermaco.com",
    "aqualogica.in": "https://www.aqualogica.in",
    "foxtale.in": "https://www.foxtale.in",
    "cetaphil.in": "https://www.cetaphil.in",
    "loreal.com": "https://www.loreal.com/en-in/",
    "lakme.com": "https://www.lakme.com",
    "maybelline.com": "https://www.maybelline.com/en-in",
    # Round 2 (verified live Dec 2026): public Shopify feeds, INR pricing.
    # Excluded after probing: COSRX (cosrx.com), Rare Beauty, Huda Beauty —
    # feeds price in USD with no provable INR currency, so labelling those
    # numbers as INR would invent a price. Clinique/MAC global feeds carry
    # no exact catalogue match in the first 1000 products.
    "swissbeauty.in": "https://www.swissbeauty.in",
    "kaybeauty.com": "https://www.kaybeauty.com",
}

# Import curl_cffi with graceful requests fallback
try:
    from curl_cffi import requests as cffi_requests
    HAS_CURL_CFFI = True
    logger.info("curl_cffi loaded as an HTTP transport; requests use rotating user agents.")
except ImportError:
    import requests as cffi_requests  # type: ignore
    HAS_CURL_CFFI = False
    logger.warning("curl_cffi unavailable; falling back to standard requests.")

# Import Playwright with graceful fallback (async API to avoid sync-in-asyncio issues)
try:
    from playwright.async_api import async_playwright, Browser, BrowserContext, Page, TimeoutError as PlaywrightTimeoutError
    HAS_PLAYWRIGHT = True
    logger.info("Playwright async_api available for headless Chromium browser scraping.")
except ImportError:
    HAS_PLAYWRIGHT = False
    logger.info("Playwright not installed; headless browser mode disabled (HTTP mode only).")


def robots_allows_path(robots_text: str, path_and_query: str, user_agent: str = SCRAPER_USER_AGENT) -> bool:
    """Apply robots.txt group selection and longest-match Allow/Disallow precedence."""
    groups: List[Dict[str, Any]] = []
    current: Optional[Dict[str, Any]] = None

    for raw_line in robots_text.splitlines():
        line = raw_line.split("#", 1)[0].strip()
        if not line or ":" not in line:
            continue
        key, value = line.split(":", 1)
        key = key.strip().lower()
        value = value.strip()
        if key == "user-agent":
            if current is None or current["has_rules"]:
                current = {"agents": [], "rules": [], "has_rules": False}
                groups.append(current)
            current["agents"].append(value.lower())
        elif key in ("allow", "disallow") and current is not None and value:
            current["rules"].append((key, value))
            current["has_rules"] = True

    product_token = user_agent.split("/", 1)[0].lower()
    exact_groups = [
        group for group in groups
        if any(agent == product_token for agent in group["agents"])
    ]
    selected = exact_groups or [group for group in groups if "*" in group["agents"]]
    rules = [rule for group in selected for rule in group["rules"]]
    if not rules:
        return True

    matches: List[Tuple[int, str]] = []
    for rule_type, rule_value in rules:
        anchor_end = rule_value.endswith("$")
        pattern = rule_value[:-1] if anchor_end else rule_value
        escaped = re.escape(pattern).replace(r"\*", ".*")
        regex = re.compile("^" + escaped + ("$" if anchor_end else ""))
        if regex.search(path_and_query):
            specificity = len(rule_value.replace("*", "").replace("$", ""))
            matches.append((specificity, rule_type))

    if not matches:
        return True
    longest = max(length for length, _ in matches)
    return any(rule_type == "allow" for length, rule_type in matches if length == longest)


class ScraperClient:
    """HTTP client that checks robots.txt before every external GET. Supports rotating User-Agents for retries."""

    def __init__(self, timeout: int = 15):
        self.timeout = timeout
        self.session = cffi_requests.Session()
        self.session.headers.update({
            "User-Agent": SCRAPER_USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,application/json,*/*;q=0.8",
            "Accept-Language": "en-IN,en;q=0.9",
        })
        self._robots_cache: Dict[str, Tuple[float, Optional[str], bool]] = {}
        self._ua_index = 0

    def _get_headers(self, custom_ua: Optional[str] = None, extra: Optional[Dict[str, str]] = None) -> Dict[str, str]:
        """Build headers with rotating UA if not provided."""
        ua = custom_ua or USER_AGENTS[self._ua_index % len(USER_AGENTS)]
        self._ua_index += 1
        h = {"User-Agent": ua, "Accept-Language": "en-IN,en;q=0.9"}
        if extra:
            h.update(extra)
        return h

    def can_fetch(self, url: str) -> bool:
        try:
            parsed = urllib.parse.urlsplit(url)
            if parsed.scheme not in ("http", "https") or not parsed.netloc:
                return False
            origin = f"{parsed.scheme}://{parsed.netloc}"
            robots_url = f"{origin}/robots.txt"
            if url.lower().endswith("/robots.txt"):
                return True

            cached = self._robots_cache.get(origin)
            robots_text: Optional[str] = None
            static_decision = False
            if cached and monotonic() - cached[0] < ROBOTS_CACHE_TTL_SECONDS:
                robots_text = cached[1]
                static_decision = cached[2]
            else:
                try:
                    # Fetch robots.txt with a normal browser UA: some retailers
                    # (e.g. Myntra) drop connections from bot UAs, which would
                    # otherwise fail closed and skip every request. The rules
                    # fetched are still fully obeyed below.
                    response = self.session.get(
                        robots_url,
                        headers=self._get_headers(None, {"Accept": "text/plain"}),
                        timeout=min(self.timeout, 5),
                    )
                    if response.status_code == 404:
                        self._robots_cache[origin] = (monotonic(), None, True)
                        return True
                    if response.status_code != 200:
                        logger.info("Robots policy unavailable for %s (HTTP %s); skipping retailer request", origin, response.status_code)
                        self._robots_cache[origin] = (monotonic(), None, False)
                        return False
                    robots_text = response.text
                    self._robots_cache[origin] = (monotonic(), robots_text, True)
                except Exception as exc:
                    logger.info("Could not read robots.txt for %s; skipping request: %s", origin, exc)
                    self._robots_cache[origin] = (monotonic(), None, False)
                    return False

            if robots_text is None:
                return static_decision
            path_and_query = parsed.path or "/"
            if parsed.query:
                path_and_query += "?" + parsed.query
            return robots_allows_path(robots_text, path_and_query, SCRAPER_USER_AGENT)
        except Exception as exc:
            logger.warning("Could not evaluate robots policy for %s: %s", url[:120], exc)
            return False

    def get(self, url: str, headers: Optional[Dict[str, str]] = None, **kwargs) -> Optional[Any]:
        if not self.can_fetch(url):
            logger.info("Robots.txt disallows or does not permit URL: %s", url[:140])
            return None
        kwargs.setdefault("timeout", self.timeout)
        req_headers = self._get_headers(extra=headers)
        try:
            return self.session.get(url, headers=req_headers, **kwargs)
        except Exception as e:
            logger.debug("HTTP request failed for %s: %s", url[:80], e)
            return None

    def get_with_retry(self, url: str, max_retries: int = 3, headers: Optional[Dict[str, str]] = None) -> Optional[Any]:
        """Layer A: Retry with rotating User-Agents."""
        last_error = None
        for attempt in range(max_retries):
            if not self.can_fetch(url):
                logger.info("Robots.txt disallows URL on attempt %d: %s", attempt + 1, url[:140])
                return None
            kwargs = {"timeout": self.timeout}
            req_headers = self._get_headers(extra=headers)
            try:
                resp = self.session.get(url, headers=req_headers, **kwargs)
                if resp and resp.status_code == 200:
                    return resp
                last_error = f"HTTP {resp.status_code}" if resp else "No response"
            except Exception as e:
                last_error = str(e)
            logger.debug("Retry %d/%d for %s: %s", attempt + 1, max_retries, url[:80], last_error)
            time.sleep(0.5 * (attempt + 1))
        logger.warning("All retries failed for %s: %s", url[:80], last_error)
        return None

    def get_mobile_variant(self, url: str, domain: str, headers: Optional[Dict[str, str]] = None) -> Optional[Any]:
        """Layer A: Try mobile site variant."""
        variants = MOBILE_SITE_VARIANTS.get(domain, [])
        for variant_base in variants:
            if variant_base in url:
                continue
            parsed = urllib.parse.urlparse(url)
            mobile_url = parsed._replace(netloc=urllib.parse.urlparse(variant_base).netloc).geturl()
            logger.info("Trying mobile variant: %s", mobile_url[:100])
            resp = self.get(mobile_url, headers=headers)
            if resp and resp.status_code == 200:
                return resp
        return None


class PlaywrightBrowserManager:
    """Manages headless Chromium browser instance with Indian locale & timezone (async API)."""

    def __init__(self, client: ScraperClient):
        self.client = client
        self._pw = None
        self._browser = None
        self._context = None

    async def get_context(self) -> Optional[BrowserContext]:
        if not HAS_PLAYWRIGHT:
            return None
        if self._context is None:
            try:
                self._pw = await async_playwright().start()
                self._browser = await self._pw.chromium.launch(
                    headless=True,
                    args=[
                        "--no-sandbox",
                        "--disable-setuid-sandbox",
                        "--disable-dev-shm-usage",
                    ],
                )
                self._context = await self._browser.new_context(
                    user_agent=SCRAPER_USER_AGENT,
                    locale="en-IN",
                    timezone_id="Asia/Kolkata",
                    viewport={"width": 1366, "height": 768},
                    geolocation={"latitude": 19.0760, "longitude": 72.8777},  # Mumbai, India
                    permissions=["geolocation"],
                )
                # Honor robots.txt for every browser request; do not evade retailer access controls.
                async def handle_route(route):
                    request_url = route.request.url
                    if request_url.startswith(("data:", "blob:", "about:")):
                        await route.continue_()
                    elif self.client.can_fetch(request_url):
                        await route.continue_()
                    else:
                        await route.abort()
                await self._context.route("**/*", handle_route)
            except Exception as e:
                logger.warning("Could not launch Playwright Chromium: %s", e)
                return None
        return self._context

    async def new_page(self) -> Optional[Page]:
        ctx = await self.get_context()
        if ctx:
            try:
                return await ctx.new_page()
            except Exception as e:
                logger.warning("Could not create Playwright page: %s", e)
        return None

    async def close(self):
        try:
            if self._context:
                await self._context.close()
            if self._browser:
                await self._browser.close()
            if self._pw:
                await self._pw.stop()
        except Exception:
            pass


def parse_numeric_price(val: Any) -> Optional[float]:
    """Parse numeric price safely from strings, ints, or floats."""
    if val is None:
        return None
    if isinstance(val, (int, float)):
        return round(float(val), 2)
    s = str(val).replace("\xa0", " ").strip()
    match = re.search(r"[\d,]+(?:\.\d+)?", s)
    if match:
        clean_num = match.group(0).replace(",", "")
        try:
            parsed = float(clean_num)
            return round(parsed, 2) if parsed > 0 else None
        except ValueError:
            return None
    return None


def parse_availability(value: Any) -> Optional[bool]:
    """Return True/False only for explicit stock signals; otherwise None."""
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)) and value in (0, 1):
        return bool(value)
    normalized = str(value or "").strip().lower().replace("_", "").replace("-", "").replace(" ", "")
    # URLs like "https://schema.org/InStock" / ".../OutOfStock" (JSON-LD).
    if "outofstock" in normalized or "discontinued" in normalized:
        return False
    if "instock" in normalized:
        return True
    if normalized in {"true", "1", "available", "readytoship", "salable", "sellable"}:
        return True
    if normalized in {"false", "0", "soldout", "unavailable", "unsalable"}:
        return False
    return None


def availability_label(value: Any) -> str:
    status = parse_availability(value)
    if status is True:
        return "In Stock"
    if status is False:
        return "Out of Stock"
    return "Availability unknown"


def product_title_matches(expected: str, candidate: str, minimum_ratio: float = 0.55) -> bool:
    """Conservative title check to avoid attaching another product's price to a curated item."""
    stop_words = {"for", "with", "and", "the", "new", "from", "pack", "ml", "gm", "g", "of", "shades", "shade"}
    expected_tokens = {
        token for token in re.findall(r"[a-z0-9]+", expected.lower())
        if len(token) > 1 and token not in stop_words and not token.isdigit() and not re.fullmatch(r"\d+(ml|g|gm|kg|ltr|oz)", token)
    }
    candidate_tokens = {
        token for token in re.findall(r"[a-z0-9]+", candidate.lower())
        if len(token) > 1 and token not in stop_words and not token.isdigit() and not re.fullmatch(r"\d+(ml|g|gm|kg|ltr|oz)", token)
    }
    if not expected_tokens or not candidate_tokens:
        return False
    overlap = len(expected_tokens & candidate_tokens)
    return overlap / len(expected_tokens) >= minimum_ratio


SIZE_VALUE_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(ml|g|gm|kg|ltr|litre|litres|l|oz)", re.IGNORECASE)


def extract_size_value(text: str) -> Optional[Tuple[float, str]]:
    """First size token in a title, normalized to (value, unit-family)."""
    if not text:
        return None
    m = SIZE_VALUE_RE.search(text)
    if not m:
        return None
    value = float(m.group(1))
    unit = m.group(2).lower()
    family = "volume" if unit in ("ml", "ltr", "litre", "litres", "l") else "weight" if unit in ("g", "gm", "kg") else unit
    return value, family


def variant_size_matches(expected_title: str, candidate_title: str) -> bool:
    """True when both titles carry the same size, or neither/both lack one.

    Prevents attaching a 50ml price to a 100ml catalogue variant (and vice
    versa). When the catalogue title has no size, any variant is acceptable
    (single-variant products); when both have sizes they must agree within 1%.
    """
    expected_size = extract_size_value(expected_title)
    candidate_size = extract_size_value(candidate_title)
    if expected_size is None or candidate_size is None:
        return True
    if expected_size[1] != candidate_size[1]:
        return False
    exp_val, cand_val = expected_size[0], candidate_size[0]
    return abs(exp_val - cand_val) / max(exp_val, cand_val) <= 0.01


def brand_store_match_key(brand: str) -> Optional[str]:
    """Map a catalogue brand name to its key in BRAND_STORE_URLS (or None)."""
    if not brand:
        return None
    normalized = re.sub(r"[^a-z0-9]", "", brand.lower())
    aliases = {
        "dotkey": "dotandkey.com",
        "dotandkey": "dotandkey.com",
        "minimalist": "beminimalist.co",
        "beminimalist": "beminimalist.co",
        "mamaearth": "mamaearth.in",
        "plum": "plumgoodness.com",
        "plumgoodness": "plumgoodness.com",
        "thedermaco": "thedermaco.com",
        "aqualogica": "aqualogica.in",
        "foxtale": "foxtale.in",
        "cetaphil": "cetaphil.in",
        "lakme": "lakme.com",
        "maybelline": "maybelline.com",
        "loreal": "loreal.com",
        "lorealparis": "loreal.com",
        "swissbeauty": "swissbeauty.in",
        "kaybeauty": "kaybeauty.com",
    }
    if normalized in aliases:
        return aliases[normalized]
    for domain in BRAND_STORE_URLS:
        stem = re.sub(r"[^a-z0-9]", "", domain.rsplit(".", 2)[0].lower())
        if normalized and (normalized in stem or stem in normalized):
            return domain
    return None


def scrape_brand_store_shopify(
    client: ScraperClient,
    brand: str,
    product_name: str,
) -> Optional[Dict[str, Any]]:
    """Layer C: exact-variant price from a brand's public Shopify storefront.

    Most Indian D2C beauty brands run on Shopify, which exposes a public
    ``/products.json`` feed and per-product ``/products/<handle>.json`` with
    per-variant price/compare_at_price/availability. Those are public,
    robots-permitted endpoints, so this is a legitimate direct source.

    Returns a verified-style offer dict (price, MRP separate, stock evidence,
    direct product URL) only on an exact title (>=0.55 overlap) AND size
    (±1%) variant match. Otherwise returns None — never guesses.
    """
    domain_key = brand_store_match_key(brand)
    if not domain_key:
        return None
    store_url = BRAND_STORE_URLS[domain_key].rstrip("/")
    expected_title = f"{brand} {product_name}".strip()

    def _title_overlap(candidate: str) -> float:
        stop_words = {"for", "with", "and", "the", "new", "from", "pack", "ml", "gm", "g", "of", "shades", "shade"}
        expected_tokens = {
            t for t in re.findall(r"[a-z0-9]+", expected_title.lower())
            if len(t) > 1 and t not in stop_words and not t.isdigit() and not re.fullmatch(r"\d+(ml|g|gm|kg|ltr|oz)", t)
        }
        candidate_tokens = {
            t for t in re.findall(r"[a-z0-9]+", (candidate or "").lower())
            if len(t) > 1 and t not in stop_words and not t.isdigit() and not re.fullmatch(r"\d+(ml|g|gm|kg|ltr|oz)", t)
        }
        if not expected_tokens or not candidate_tokens:
            return 0.0
        # Brand tokens (e.g. "swiss beauty") occur in sibling titles too and
        # inflate their score; score on product tokens only so the exact
        # product beats a same-brand sibling.
        brand_tokens = {
            t for t in re.findall(r"[a-z0-9]+", (brand or "").lower())
            if len(t) > 1 and t not in stop_words
        }
        scored_expected = expected_tokens - brand_tokens
        scored_candidate = candidate_tokens - brand_tokens
        if not scored_expected or not scored_candidate:
            scored_expected, scored_candidate = expected_tokens, candidate_tokens
        score = len(scored_expected & scored_candidate) / len(scored_expected)
        # Format mismatch (e.g. candidate is a "spray" while the catalogue
        # item is a face sunscreen): penalize format tokens the candidate
        # carries that the expected title does not.
        format_tokens = {
            "spray", "foam", "gel", "cream", "lotion", "serum", "oil", "mask",
            "cleanser", "wash", "scrub", "toner", "mist", "stick", "balm",
        }
        score -= 0.30 * len((candidate_tokens & format_tokens) - expected_tokens)
        return score

    def _is_gift_clone(product: Dict[str, Any]) -> bool:
        # Shopify feeds contain free-gift/sample clone listings priced at ₹1;
        # attaching those to a catalogue product would be a wrong price.
        blob = f"{product.get('handle', '')} {product.get('title', '')}".lower()
        markers = ("clone", "freegift", "free-gift", "free_gift", "-gift", "sample", "tester")
        return any(marker in blob for marker in markers) and "gift" not in expected_title.lower()

    def _is_bundle_or_mini(product_title: str, variant_title: str) -> bool:
        # Round 2 fix: duo/trio/combo/routine/set listings and mini/travel
        # variants are different SKUs from the single catalogue product.
        # (Live evidence: Minimalist "5% Hair Serum & Shampoo Duo" ₹944 was
        # returned for the single "5% Hair Serum" ₹449; Derma Co 10g mini
        # ₹99 for a size-less catalogue sunscreen.)
        # shortcut: keyword guard, not a full SKU model; upgrade when a
        # catalogue size/quantity field exists.
        expected_l = expected_title.lower()
        blob = f"{product_title} {variant_title}".lower()
        bundle_markers = ("duo", "trio", "combo", "routine", "bundle", "pack of", "set of")
        if any(m in blob for m in bundle_markers) and not any(m in expected_l for m in bundle_markers):
            return True
        if "mini" in (variant_title or "").lower() and "mini" not in expected_l:
            return True
        return False

    def _variant_offer(product: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        title = product.get("title", "")
        if not title or _is_gift_clone(product):
            return None
        if _title_overlap(title) < 0.55 or not product_title_matches(expected_title, title):
            return None
        handle = product.get("handle", "")
        direct_url = f"{store_url}/products/{handle}" if handle else store_url
        variants = product.get("variants") or []

        def _to_offer(variant: Dict[str, Any]) -> Optional[Dict[str, Any]]:
            variant_title = str(variant.get("title") or "")
            # Variant-level gift/sample markers (e.g. a ₹1 "free gift" variant
            # attached to an otherwise real product) must never be sold as
            # the catalogue price.
            lowered = f"{title} {variant_title}".lower()
            if any(m in lowered for m in ("free gift", "freegift", "clone", "sample", "tester")) and "gift" not in expected_title.lower():
                return None
            combined = f"{title} {variant_title}".strip()
            if _is_bundle_or_mini(title, variant_title):
                return None
            if not variant_size_matches(expected_title, combined):
                return None
            price = parse_numeric_price(variant.get("price"))
            mrp = parse_numeric_price(variant.get("compare_at_price"))
            # Absurd-price floor, mirroring frontend isPriceSane (< ₹40).
            # Kills ₹1 gift variants even when unlabelled.
            if not price or price < 40:
                return None
            in_stock = parse_availability(variant.get("available"))
            return {
                "price": price,
                "originalPrice": mrp if (mrp and mrp >= price) else None,
                "inStock": in_stock is True,
                "stockStatus": availability_label(in_stock),
                "evidence": "brand_store_shopify",
                "layer": "C",
                "brandStoreUrl": direct_url,
                "_titleOverlap": _title_overlap(combined),
            }

        # Prefer an available exact-size variant; fall back to any exact-size
        # variant so out-of-stock evidence is still reported honestly.
        fallback: Optional[Dict[str, Any]] = None
        for variant in variants:
            if not isinstance(variant, dict):
                continue
            offer = _to_offer(variant)
            if offer is None:
                continue
            if offer["inStock"]:
                return offer
            fallback = fallback or offer
        return fallback

    # Fast path: per-product JSON via handle derived from the product name.
    handle = re.sub(r"[^a-z0-9]+", "-", product_name.lower()).strip("-")
    if handle:
        resp = client.get_with_retry(f"{store_url}/products/{handle}.json", max_retries=1)
        if resp is not None and getattr(resp, "status_code", None) == 200:
            try:
                product = (resp.json() or {}).get("product", {})
            except Exception:
                product = {}
            offer = _variant_offer(product) if isinstance(product, dict) else None
            if offer:
                offer.pop("_titleOverlap", None)
                return offer

    # Feed path: scan the public catalogue feed (paginated, capped).
    # Collect every match and keep the best title overlap — first-match
    # would attach a sibling product's price (e.g. a spray when the
    # catalogue item is the face sunscreen).
    best_offer: Optional[Dict[str, Any]] = None
    best_score = 0.0
    for page in range(1, 6):
        resp = client.get_with_retry(f"{store_url}/products.json?limit=250&page={page}", max_retries=1)
        if resp is None or getattr(resp, "status_code", None) != 200:
            break
        try:
            products = (resp.json() or {}).get("products", [])
        except Exception:
            break
        if not products:
            break
        for product in products:
            if not isinstance(product, dict):
                continue
            offer = _variant_offer(product)
            if offer is None:
                continue
            score = float(offer.pop("_titleOverlap", 0.0))
            if score > best_score:
                best_offer, best_score = offer, score
        if len(products) < 250:
            break
    return best_offer


def format_ist_label(dt: datetime) -> str:
    """Format datetime in clean Indian Standard Time, e.g. 26 Nov 2026, 06:25 PM IST."""
    dt_ist = dt.astimezone(IST)
    return dt_ist.strftime("%d %b %Y, %I:%M %p IST")


def extract_products_from_ts(file_path: Path) -> List[Dict[str, Any]]:
    """Parse frontend/src/data/products.ts to extract products and storeOffers."""
    if not file_path.exists():
        raise FileNotFoundError(f"products.ts not found at {file_path}")

    text = file_path.read_text(encoding="utf-8")
    products: List[Dict[str, Any]] = []

    chunks = text.split("\n  {\n    id: '")
    if len(chunks) <= 1:
        chunks = text.split('\n  {\n    id: "')

    for chunk in chunks[1:]:
        id_match = re.match(r"^([a-zA-Z0-9_-]+)", chunk)
        if not id_match:
            continue
        prod_id = id_match.group(1)

        name_match = re.search(r"name:\s*['\"]([^'\"]+)['\"]", chunk)
        brand_match = re.search(r"brand:\s*['\"]([^'\"]+)['\"]", chunk)
        price_match = re.search(r"price:\s*(\d+(?:\.\d+)?)", chunk)
        orig_match = re.search(r"originalPrice:\s*(\d+(?:\.\d+)?)", chunk)

        name = name_match.group(1) if name_match else prod_id
        brand = brand_match.group(1) if brand_match else ""
        baseline_price = float(price_match.group(1)) if price_match else None
        baseline_orig = float(orig_match.group(1)) if orig_match else None

        offers: List[Dict[str, Any]] = []
        so_match = re.search(r"storeOffers:\s*\[(.*?)\]\s*,?\n", chunk, re.DOTALL)
        if so_match:
            offers_block = so_match.group(1)
            offer_entries = re.findall(r"\{([^{}]+)\}", offers_block)
            for entry in offer_entries:
                sid_m = re.search(r"storeId:\s*['\"]([^'\"]+)['\"]", entry)
                url_m = re.search(r"purchaseUrl:\s*['\"]([^'\"]+)['\"]", entry)
                sname_m = re.search(r"storeName:\s*['\"]([^'\"]+)['\"]", entry)
                p_m = re.search(r"price:\s*(\d+(?:\.\d+)?)", entry)
                op_m = re.search(r"originalPrice:\s*(\d+(?:\.\d+)?)", entry)
                instock_m = re.search(r"inStock:\s*(true|false)", entry)

                if sid_m and url_m:
                    offers.append({
                        "storeId": sid_m.group(1),
                        "storeName": sname_m.group(1) if sname_m else sid_m.group(1).title(),
                        "purchaseUrl": url_m.group(1),
                        "price": float(p_m.group(1)) if p_m else None,
                        "originalPrice": float(op_m.group(1)) if op_m else None,
                        "inStock": instock_m.group(1) == "true" if instock_m else False,
                    })

        products.append({
            "id": prod_id,
            "name": name,
            "brand": brand,
            "price": baseline_price,
            "originalPrice": baseline_orig,
            "storeOffers": offers,
        })

    logger.info("Extracted %d products with %d total store offers from %s",
                len(products), sum(len(p["storeOffers"]) for p in products), file_path.name)
    return products


def is_search_url(url: str) -> bool:
    """Check if URL is a search or catalog listing URL."""
    return any(p in url for p in ["/search?", "/s?k=", "?q=", "/search/"])


def resolve_via_search_engine(
    client: ScraperClient,
    domain: str,
    brand: str,
    product_name: str,
    canonical_marker: str,
) -> Optional[str]:
    """Search-engine fallback to resolve canonical direct product URL."""
    clean_b = re.sub(r"[^a-zA-Z0-9\s]", " ", brand).strip()
    clean_p = re.sub(r"[^a-zA-Z0-9\s]", " ", product_name).strip()
    query_str = f"site:{domain} {clean_b} {clean_p}"
    ddg_url = f"https://html.duckduckgo.com/html/?q={urllib.parse.quote_plus(query_str)}"

    resp = client.get(ddg_url)
    if not resp or resp.status_code != 200 or not resp.text:
        return None

    soup = BeautifulSoup(resp.text, "html.parser")
    for link in soup.find_all("a", href=True):
        href = link["href"]
        m = re.search(r"uddg=([^&]+)", href)
        target = urllib.parse.unquote(m.group(1)) if m else href

        if domain in target and canonical_marker in target:
            if domain == "amazon.in":
                asin_m = re.search(r"(/dp/[A-Z0-9]{10})", target)
                if asin_m:
                    return f"https://www.amazon.in{asin_m.group(1)}"
            elif domain == "nykaa.com":
                p_m = re.search(r"(https://www\.nykaa\.com/[^?#]*/p/\d+)", target)
                if p_m:
                    return p_m.group(1)
            elif domain == "purplle.com":
                p_m = re.search(r"(https://www\.purplle\.com/product/[^?#]+)", target)
                if p_m:
                    return p_m.group(1)
            elif domain == "myntra.com":
                p_m = re.search(r"(https://www\.myntra\.com/[^?#]*/buy)", target)
                if p_m:
                    return p_m.group(1)
            return target.split("?")[0]

    return None


# ==============================================================================
# Retailer-Specific Scrapers with Playwright Headless Chromium Fallback
# ==============================================================================

async def scrape_nykaa(
    client: ScraperClient,
    browser_mgr: PlaywrightBrowserManager,
    purchase_url: str,
    product_name: str = "",
    brand: str = "",
) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    direct_url = purchase_url
    prod_id_match = re.search(r"productId=(\d+)", purchase_url) or re.search(r"/p/(\d+)", purchase_url)
    domain = "nykaa.com"

    # Resolve direct URL if needed
    if is_search_url(purchase_url) or "/p/" not in purchase_url:
        resolved = resolve_via_search_engine(client, domain, brand, product_name, "/p/")
        if resolved:
            direct_url = resolved
            prod_id_match = re.search(r"productId=(\d+)", direct_url) or re.search(r"/p/(\d+)", direct_url)

    # ===================== LAYER A: Retry with rotating UAs + Mobile + APIs + Structured Data =====================
    
    # Layer A1: Fast App API check (retailer's own API)
    if prod_id_match:
        nykaa_id = prod_id_match.group(1)
        api_url = f"https://www.nykaa.com/app-api/index.php/products/details?product_id={nykaa_id}"
        api_headers = {"Accept": "application/json, text/plain, */*", "Origin": "https://www.nykaa.com", "Referer": "https://www.nykaa.com/"}
        for attempt in range(3):
            resp = client.get_with_retry(api_url, max_retries=1, headers=api_headers)
            if resp and resp.status_code == 200:
                try:
                    data = resp.json()
                    product_info = data.get("response", {}).get("product", {}) if isinstance(data.get("response"), dict) else {}
                    if product_info:
                        price = parse_numeric_price(product_info.get("offer_price") or product_info.get("final_price") or product_info.get("price"))
                        mrp = parse_numeric_price(product_info.get("mrp") or product_info.get("price"))
                        in_stock = parse_availability(product_info.get("in_stock"))
                        if price and price > 0:
                            logger.info("  ✓ [nykaa] Layer A1 (API): ₹%s", price)
                            return {"price": price, "originalPrice": mrp if (mrp and mrp >= price) else None, "inStock": in_stock is True, "stockStatus": availability_label(in_stock), "evidence": "retailer_api", "layer": "A1"}, direct_url
                except Exception:
                    pass
            time.sleep(0.3)

    # Layer A2: Fast HTTP with rotating UA + JSON-LD/OpenGraph/Microdata
    for attempt in range(3):
        resp = client.get_with_retry(direct_url, max_retries=1)
        if resp and resp.status_code == 200 and resp.text:
            structured = extract_structured_data(resp.text)
            if structured and structured.get("price"):
                logger.info("  ✓ [nykaa] Layer A2 (HTTP+%s): ₹%s", structured.get("evidence", "structured"), structured["price"])
                return {**structured, "layer": "A2"}, direct_url
        time.sleep(0.3)

    # Layer A3: Mobile site variant
    mobile_resp = client.get_mobile_variant(direct_url, domain)
    if mobile_resp and mobile_resp.status_code == 200 and mobile_resp.text:
        structured = extract_structured_data(mobile_resp.text)
        if structured and structured.get("price"):
            logger.info("  ✓ [nykaa] Layer A3 (Mobile+%s): ₹%s", structured.get("evidence", "structured"), structured["price"])
            return {**structured, "layer": "A3"}, direct_url

    # Layer A4: Retailer search/suggest API
    api_result = extract_retailer_api_price(client, domain, product_name, brand)
    if api_result and api_result.get("price"):
        logger.info("  ✓ [nykaa] Layer A4 (Search API): ₹%s", api_result["price"])
        return {**api_result, "layer": "A4"}, direct_url

    # ===================== LAYER B: Headless Browser (Playwright) =====================
    page = await browser_mgr.new_page()
    if page:
        try:
            await page.goto(direct_url, wait_until="domcontentloaded", timeout=25000)
            await page.wait_for_timeout(2000)

            eval_result = await page.evaluate("""() => {
                const priceEl = document.querySelector('span.css-1jczs19, [data-testid="pdp-price"], .post-discount-price, span[class*="price"]');
                const mrpEl = document.querySelector('span.css-u05rr, span.css-175whwo, .cross-price, span[class*="mrp"]');
                const priceText = priceEl ? priceEl.innerText : null;
                const mrpText = mrpEl ? mrpEl.innerText : null;
                const bodyText = document.body.innerText || '';
                const outOfStock = /out of stock|sold out|currently unavailable/i.test(bodyText);
                const inStock = /in stock|available now|add to bag|add to cart/i.test(bodyText) && !outOfStock;
                const ldScripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
                let ldPrice = null, ldMrp = null, ldAvail = null;
                for (const s of ldScripts) {
                    try { const d = JSON.parse(s.textContent); 
                        if (d?.offers?.price) { ldPrice = d.offers.price; ldMrp = d.offers.highPrice; ldAvail = d.offers.availability; }
                    } catch {}
                }
                return { priceText, mrpText, inStock, outOfStock, ldPrice, ldMrp, ldAvail };
            }""")

            if eval_result:
                # Prefer JS-rendered DOM price, fallback to JSON-LD from rendered page
                p = parse_numeric_price(eval_result.get("priceText"))
                m = parse_numeric_price(eval_result.get("mrpText"))
                if not p and eval_result.get("ldPrice"):
                    p = parse_numeric_price(eval_result["ldPrice"])
                if not m and eval_result.get("ldMrp"):
                    m = parse_numeric_price(eval_result["ldMrp"])
                in_stock = eval_result.get("inStock") is True or (eval_result.get("ldAvail") and "instock" in str(eval_result["ldAvail"]).lower())
                
                if p and p > 0:
                    logger.info("  ✓ [nykaa] Layer B (Playwright): ₹%s", p)
                    return {"price": p, "originalPrice": m if (m and m >= p) else None, "inStock": in_stock, "stockStatus": "In Stock" if in_stock else "Out of Stock" if eval_result.get("outOfStock") else "Availability unknown", "evidence": "playwright", "layer": "B"}, direct_url
        except Exception as e:
            logger.debug("Playwright Nykaa error: %s", e)
        finally:
            await page.close()

    # ===================== LAYER C: Brand's own store (Shopify) =====================
    brand_offer = scrape_brand_store_shopify(client, brand, product_name)
    if brand_offer:
        logger.info("  ✓ [nykaa] Layer C (Brand Store): ₹%s (%s)", brand_offer["price"], brand_offer.get("brandStoreUrl", ""))
        return brand_offer, brand_offer.get("brandStoreUrl") or direct_url

    logger.warning("  ✗ [nykaa] All layers failed for %s", product_name[:50])
    return None, direct_url


async def scrape_amazon(
    client: ScraperClient,
    browser_mgr: PlaywrightBrowserManager,
    purchase_url: str,
    product_name: str = "",
    brand: str = "",
) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    direct_url: Optional[str] = None
    domain = "amazon.in"
    expected_title = f"{brand} {product_name}".strip()

    # ===================== LAYER A: Retry with rotating UAs + Mobile + APIs + Structured Data =====================
    
    # Layer A1: Fast HTTP search cards with rotating UA
    search_url = purchase_url if is_search_url(purchase_url) else f"https://www.amazon.in/s?k={urllib.parse.quote(expected_title)}"
    for attempt in range(3):
        resp = client.get_with_retry(search_url, max_retries=1, headers={"Accept-Language": "en-IN,en;q=0.9"})
        if resp and resp.status_code == 200 and resp.text:
            soup = BeautifulSoup(resp.text, "html.parser")
            search_cards = soup.select('div[data-component-type="s-search-result"]')
            for card in search_cards:
                classes = " ".join(card.get("class", []))
                if "AdHolder" in classes or card.select_one(".s-sponsored-label-info-icon, .puis-sponsored-label-text"):
                    continue

                title_elem = card.select_one("h2 a span, h2 span")
                card_title = title_elem.get_text(" ", strip=True) if title_elem else ""
                if not product_title_matches(expected_title, card_title):
                    continue

                asin = card.get("data-asin", "").strip()
                if asin and len(asin) == 10:
                    direct_url = f"https://www.amazon.in/dp/{asin}"
                else:
                    link = card.select_one('a.a-link-normal.s-no-outline[href*="/dp/"], h2 a[href*="/dp/"]')
                    if link:
                        href = link.get("href", "")
                        dp_m = re.search(r"(/dp/[A-Z0-9]{10})", href)
                        if dp_m:
                            direct_url = f"https://www.amazon.in{dp_m.group(1)}"

                whole = card.select_one("span.a-price-whole")
                orig_elem = card.select_one("span.a-text-price span.a-offscreen")
                price = parse_numeric_price(whole.get_text(strip=True).rstrip(".")) if whole else None
                mrp = parse_numeric_price(orig_elem.get_text(strip=True)) if orig_elem else None

                if price and price > 0:
                    logger.info("  ✓ [amazon] Layer A1 (Search cards): ₹%s", price)
                    return {"price": price, "originalPrice": mrp if (mrp and mrp >= price) else None, "inStock": False, "stockStatus": "Availability unknown", "evidence": "search_cards", "layer": "A1"}, direct_url
        time.sleep(0.3)

    # Layer A2: Direct product page with structured data extraction (JSON-LD/OpenGraph/Microdata)
    if not direct_url:
        direct_url = f"https://www.amazon.in/s?k={urllib.parse.quote(expected_title)}"
    
    # Try to find canonical product URL first
    canonical_url = resolve_via_search_engine(client, domain, brand, product_name, "/dp/")
    if canonical_url:
        direct_url = canonical_url
    
    for attempt in range(3):
        resp = client.get_with_retry(direct_url, max_retries=1)
        if resp and resp.status_code == 200 and resp.text:
            structured = extract_structured_data(resp.text)
            if structured and structured.get("price"):
                logger.info("  ✓ [amazon] Layer A2 (HTTP+%s): ₹%s", structured.get("evidence", "structured"), structured["price"])
                return {**structured, "layer": "A2"}, direct_url
        time.sleep(0.3)

    # Layer A3: Mobile site variant
    mobile_resp = client.get_mobile_variant(direct_url, domain)
    if mobile_resp and mobile_resp.status_code == 200 and mobile_resp.text:
        structured = extract_structured_data(mobile_resp.text)
        if structured and structured.get("price"):
            logger.info("  ✓ [amazon] Layer A3 (Mobile+%s): ₹%s", structured.get("evidence", "structured"), structured["price"])
            return {**structured, "layer": "A3"}, direct_url

    # Layer A4: Amazon Product Advertising API not available, skip

    # ===================== LAYER B: Headless Browser (Playwright) =====================
    page = await browser_mgr.new_page()
    if page:
        try:
            await page.goto(direct_url, wait_until="domcontentloaded", timeout=25000)
            await page.wait_for_timeout(2000)

            eval_result = await page.evaluate(r"""(expectedTitle) => {
                const normalize = value => (value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
                const expected = normalize(expectedTitle).split(/\s+/).filter(token => token.length > 1);
                const cards = Array.from(document.querySelectorAll('div[data-component-type="s-search-result"]'));
                for (const card of cards) {
                    if (card.classList.contains('AdHolder')) continue;
                    if (card.querySelector('.s-sponsored-label-info-icon, .puis-sponsored-label-text')) continue;
                    const cardTitle = card.querySelector('h2 a span, h2 span')?.innerText || '';
                    const candidate = normalize(cardTitle);
                    const matches = expected.filter(token => candidate.includes(token)).length;
                    if (!expected.length || matches / expected.length < 0.55) continue;
                    const asin = card.getAttribute('data-asin') || '';
                    const link = card.querySelector('a.a-link-normal.s-no-outline[href*="/dp/"], h2 a[href*="/dp/"]');
                    const href = link ? link.getAttribute('href') : '';
                    const whole = card.querySelector('span.a-price-whole');
                    const orig = card.querySelector('span.a-text-price span.a-offscreen');
                    let directUrl = null;
                    if (asin && asin.length === 10) {
                        directUrl = 'https://www.amazon.in/dp/' + asin;
                    } else if (href) {
                        const m = href.match(/\/dp\/[A-Z0-9]{10}/);
                        directUrl = m ? 'https://www.amazon.in' + m[0] : href;
                    }
                    // Also check JSON-LD on search results page
                    let ldPrice = null, ldMrp = null;
                    const ldScripts = card.querySelectorAll('script[type="application/ld+json"]');
                    for (const s of ldScripts) {
                        try { const d = JSON.parse(s.textContent); 
                            if (d?.offers?.price) { ldPrice = d.offers.price; ldMrp = d.offers.highPrice; }
                        } catch {}
                    }
                    return { directUrl, priceText: whole ? whole.innerText : null, mrpText: orig ? orig.innerText : null, ldPrice, ldMrp };
                }
                // Check for JSON-LD on product page
                const ldScripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
                let ldPrice = null, ldMrp = null, ldAvail = null;
                for (const s of ldScripts) {
                    try { const d = JSON.parse(s.textContent); 
                        if (d?.offers?.price) { ldPrice = d.offers.price; ldMrp = d.offers.highPrice; ldAvail = d.offers.availability; }
                    } catch {}
                }
                return { directUrl: window.location.href, ldPrice, ldMrp, ldAvail };
            }""", expected_title)

            if eval_result:
                if eval_result.get("directUrl"):
                    direct_url = eval_result["directUrl"]
                
                # Prefer rendered DOM price, fallback to JSON-LD
                p = parse_numeric_price(eval_result.get("priceText"))
                m = parse_numeric_price(eval_result.get("mrpText"))
                if not p and eval_result.get("ldPrice"):
                    p = parse_numeric_price(eval_result["ldPrice"])
                if not m and eval_result.get("ldMrp"):
                    m = parse_numeric_price(eval_result["ldMrp"])
                in_stock = eval_result.get("ldAvail") and "instock" in str(eval_result["ldAvail"]).lower()
                
                if p and p > 0:
                    logger.info("  ✓ [amazon] Layer B (Playwright): ₹%s", p)
                    return {"price": p, "originalPrice": m if (m and m >= p) else None, "inStock": in_stock, "stockStatus": "In Stock" if in_stock else "Availability unknown", "evidence": "playwright", "layer": "B"}, direct_url
        except Exception as e:
            logger.debug("Playwright Amazon error: %s", e)
        finally:
            await page.close()

    # ===================== LAYER C: Brand's own store =====================
    # Shopify stores first (exact variant feed), then generic JSON-LD on the
    # brand storefront. Both require an exact title (+size) match.
    brand_offer = scrape_brand_store_shopify(client, brand, product_name)
    if brand_offer:
        logger.info("  ✓ [amazon] Layer C (Brand Store): ₹%s (%s)", brand_offer["price"], brand_offer.get("brandStoreUrl", ""))
        return brand_offer, brand_offer.get("brandStoreUrl") or direct_url
    brand_domain = brand_store_match_key(brand)
    if brand_domain:
        store_url = BRAND_STORE_URLS[brand_domain]
        search_url = f"{store_url}/search?q={urllib.parse.quote(product_name)}"
        resp = client.get_with_retry(search_url)
        if resp and resp.status_code == 200 and resp.text:
            soup = BeautifulSoup(resp.text, "html.parser")
            structured = extract_schema_org_jsonld(soup, include_title=True)
            if (
                structured
                and structured.get("price")
                and product_title_matches(f"{brand} {product_name}", structured.get("title", ""))
                and variant_size_matches(f"{brand} {product_name}", structured.get("title", ""))
            ):
                logger.info("  ✓ [amazon] Layer C (Brand Store): ₹%s", structured["price"])
                return {**structured, "layer": "C"}, direct_url

    logger.warning("  ✗ [amazon] All layers failed for %s", product_name[:50])
    return None, direct_url


async def scrape_tira(
    client: ScraperClient,
    browser_mgr: PlaywrightBrowserManager,
    purchase_url: str,
    product_name: str,
    brand: str,
) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    direct_url: Optional[str] = None
    domain = "tirabeauty.com"
    query = ""
    parsed = urllib.parse.urlparse(purchase_url)
    qs = urllib.parse.parse_qs(parsed.query)
    if "q" in qs and qs["q"]:
        query = qs["q"][0]
    elif product_name:
        query = f"{brand} {product_name}".strip()
    expected_title = f"{brand} {product_name}".strip()

    # ===================== LAYER A: Retry with rotating UAs + Mobile + APIs + Structured Data =====================
    
    # Layer A1: Fast Tira Catalog API with retries
    if query:
        api_url = f"https://www.tirabeauty.com/ext/search/application/api/v1.0/products?q={urllib.parse.quote(query)}&page_size=5"
        api_headers = {"Accept": "application/json, text/plain, */*", "Origin": "https://www.tirabeauty.com", "Referer": "https://www.tirabeauty.com/"}
        for attempt in range(3):
            resp = client.get_with_retry(api_url, max_retries=1, headers=api_headers)
            if resp and resp.status_code == 200:
                try:
                    data = resp.json()
                    items = data.get("items", []) or data.get("products", [])
                    if items and isinstance(items, list):
                        for item in items:
                            slug = item.get("slug")
                            if slug:
                                direct_url = f"https://www.tirabeauty.com/product/{slug}"
                            item_name = item.get("name", "")
                            if product_title_matches(expected_title, item_name):
                                price_obj = item.get("price", {})
                                eff = price_obj.get("effective", {})
                                marked = price_obj.get("marked", {})
                                eff_price = parse_numeric_price(eff.get("min") or eff.get("max") if isinstance(eff, dict) else eff)
                                marked_price = parse_numeric_price(marked.get("min") or marked.get("max") if isinstance(marked, dict) else marked)
                                in_stock = parse_availability(item.get("sellable", item.get("is_in_stock")))
                                if eff_price and eff_price > 0:
                                    logger.info("  ✓ [tira] Layer A1 (API): ₹%s", eff_price)
                                    return {"price": eff_price, "originalPrice": marked_price if (marked_price and marked_price >= eff_price) else None, "inStock": in_stock is True, "stockStatus": availability_label(in_stock), "evidence": "retailer_api", "layer": "A1"}, direct_url
                except Exception:
                    pass
            time.sleep(0.3)

    # Layer A2: Direct product page with structured data (JSON-LD/OpenGraph/Microdata)
    if not direct_url and query:
        api_url = f"https://www.tirabeauty.com/ext/search/application/api/v1.0/products?q={urllib.parse.quote(query)}&page_size=1"
        api_headers = {"Accept": "application/json", "Origin": "https://www.tirabeauty.com", "Referer": "https://www.tirabeauty.com/"}
        resp = client.get_with_retry(api_url, max_retries=1, headers=api_headers)
        if resp and resp.status_code == 200:
            try:
                data = resp.json()
                items = data.get("items", []) or data.get("products", [])
                if items and isinstance(items, list) and items[0].get("slug"):
                    direct_url = f"https://www.tirabeauty.com/product/{items[0]['slug']}"
            except Exception:
                pass
    
    if not direct_url:
        direct_url = f"https://www.tirabeauty.com/search?q={urllib.parse.quote(query)}"

    for attempt in range(3):
        resp = client.get_with_retry(direct_url, max_retries=1)
        if resp and resp.status_code == 200 and resp.text:
            structured = extract_structured_data(resp.text)
            if structured and structured.get("price") and product_title_matches(expected_title, structured.get("title", "")):
                logger.info("  ✓ [tira] Layer A2 (HTTP+%s): ₹%s", structured.get("evidence", "structured"), structured["price"])
                return {**structured, "layer": "A2"}, direct_url
        time.sleep(0.3)

    # Layer A3: Mobile site variant
    mobile_resp = client.get_mobile_variant(direct_url, domain)
    if mobile_resp and mobile_resp.status_code == 200 and mobile_resp.text:
        structured = extract_structured_data(mobile_resp.text)
        if structured and structured.get("price") and product_title_matches(expected_title, structured.get("title", "")):
            logger.info("  ✓ [tira] Layer A3 (Mobile+%s): ₹%s", structured.get("evidence", "structured"), structured["price"])
            return {**structured, "layer": "A3"}, direct_url

    # Layer A4: Retailer search/suggest API (already covered in A1)

    # ===================== LAYER B: Headless Browser (Playwright) =====================
    page = await browser_mgr.new_page()
    if page:
        try:
            await page.goto(direct_url, wait_until="domcontentloaded", timeout=25000)
            await page.wait_for_timeout(2000)

            eval_result = await page.evaluate("""() => {
                const links = Array.from(document.querySelectorAll('a[href*="/product/"], a[href*="/p/"]'));
                let resolved = null;
                for (const link of links) {
                    const href = link.getAttribute('href');
                    if (href && !href.startsWith('#')) {
                        resolved = href.startsWith('http') ? href : 'https://www.tirabeauty.com' + href;
                        break;
                    }
                }
                const priceEl = document.querySelector('.selling-price, span[class*="sellingPrice"], span[class*="final-price"]');
                const mrpEl = document.querySelector('.mrp, span[class*="mrp"], span[class*="originalPrice"]');
                // JSON-LD from rendered page
                let ldPrice = null, ldMrp = null, ldAvail = null;
                const ldScripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
                for (const s of ldScripts) {
                    try { const d = JSON.parse(s.textContent); 
                        if (d?.offers?.price) { ldPrice = d.offers.price; ldMrp = d.offers.highPrice; ldAvail = d.offers.availability; }
                    } catch {}
                }
                return { resolvedUrl: resolved, priceText: priceEl ? priceEl.innerText : null, mrpText: mrpEl ? mrpEl.innerText : null, ldPrice, ldMrp, ldAvail };
            }""")

            if eval_result:
                if eval_result.get("resolvedUrl"):
                    direct_url = eval_result["resolvedUrl"]
                p = parse_numeric_price(eval_result.get("priceText"))
                m = parse_numeric_price(eval_result.get("mrpText"))
                if not p and eval_result.get("ldPrice"):
                    p = parse_numeric_price(eval_result["ldPrice"])
                if not m and eval_result.get("ldMrp"):
                    m = parse_numeric_price(eval_result["ldMrp"])
                in_stock = eval_result.get("ldAvail") and "instock" in str(eval_result["ldAvail"]).lower()
                if p and p > 0:
                    logger.info("  ✓ [tira] Layer B (Playwright): ₹%s", p)
                    return {"price": p, "originalPrice": m if (m and m >= p) else None, "inStock": in_stock, "stockStatus": "In Stock" if in_stock else "Availability unknown", "evidence": "playwright", "layer": "B"}, direct_url
        except Exception as e:
            logger.debug("Playwright Tira error: %s", e)
        finally:
            await page.close()

    # ===================== LAYER C: Brand's own store =====================
    brand_offer = scrape_brand_store_shopify(client, brand, product_name)
    if brand_offer:
        logger.info("  ✓ [tira] Layer C (Brand Store): ₹%s (%s)", brand_offer["price"], brand_offer.get("brandStoreUrl", ""))
        return brand_offer, brand_offer.get("brandStoreUrl") or direct_url

    logger.warning("  ✗ [tira] All layers failed for %s", product_name[:50])
    return None, direct_url


def _parse_purplle_itemlist(html: str) -> List[Dict[str, Any]]:
    """Best-matching Product entry from a Purplle ItemList JSON-LD block.

    Purplle brand/search pages embed an ItemList JSON-LD whose entries carry
    exact product name, direct URL, Offer price (INR) and availability.
    Returns [] when no parseable block is present.
    """
    soup = BeautifulSoup(html, "html.parser")
    found: List[Dict[str, Any]] = []
    for script in soup.find_all("script", type="application/ld+json"):
        if not script.string:
            continue
        try:
            data = json.loads(script.string)
        except Exception:
            continue
        items = data.get("itemListElement") if isinstance(data, dict) else None
        if not isinstance(items, list):
            continue
        for entry in items:
            if not isinstance(entry, dict):
                continue
            product = entry.get("item") if isinstance(entry.get("item"), dict) else entry
            if not isinstance(product, dict):
                continue
            name = product.get("name", "")
            offers = product.get("offers") if isinstance(product.get("offers"), dict) else {}
            price = parse_numeric_price(offers.get("price") if isinstance(offers, dict) else None)
            if not name or not price or price <= 0:
                continue
            availability = str(offers.get("availability", "")).lower() if isinstance(offers, dict) else ""
            in_stock = parse_availability(availability)
            found.append({
                "name": name,
                "url": product.get("url", ""),
                "price": price,
                "inStock": in_stock is True,
                "stockStatus": availability_label(in_stock),
            })
    return found


def resolve_purplle_via_brand_page(
    client: ScraperClient,
    brand: str,
    product_name: str,
) -> Optional[Dict[str, Any]]:
    """Resolve a Purplle direct product URL + price from the brand page.

    ``/search*`` is disallowed by Purplle's robots.txt, but brand pages
    (``/brand/<slug>``) are allowed and embed the exact product URL and
    Offer price in ItemList JSON-LD. Only an exact title (>=0.55 overlap)
    AND size (±1%) match is returned; anything else is None.
    """
    slug = re.sub(r"[^a-z0-9]+", "-", brand.lower()).strip("-")
    if not slug:
        return None
    expected_title = f"{brand} {product_name}".strip()
    resp = client.get_with_retry(f"https://www.purplle.com/brand/{slug}", max_retries=1)
    if resp is None or getattr(resp, "status_code", None) != 200 or not getattr(resp, "text", ""):
        return None
    for entry in _parse_purplle_itemlist(resp.text):
        if not product_title_matches(expected_title, entry["name"]):
            continue
        if not variant_size_matches(expected_title, entry["name"]):
            continue
        url = entry.get("url") or ""
        if url and not urllib.parse.urlsplit(url).netloc:
            url = f"https://www.purplle.com{url if url.startswith('/') else '/' + url}"
        return {
            "price": entry["price"],
            "originalPrice": None,
            "inStock": entry["inStock"],
            "stockStatus": entry["stockStatus"],
            "evidence": "brand_page_jsonld",
            "layer": "A2b",
            "resolvedUrl": url or None,
        }
    return None


async def scrape_purplle(
    client: ScraperClient,
    browser_mgr: PlaywrightBrowserManager,
    purchase_url: str,
    product_name: str,
    brand: str,
) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    direct_url: Optional[str] = None
    domain = "purplle.com"
    expected_title = f"{brand} {product_name}".strip()
    query = f"{brand} {product_name}".strip()

    # ===================== LAYER A: Retry with rotating UAs + Mobile + APIs + Structured Data =====================
    
    # Layer A1: Purplle Search API with retries
    api_url = f"https://www.purplle.com/api/v1/search?query={urllib.parse.quote(query)}"
    api_headers = {"Accept": "application/json"}
    for attempt in range(3):
        resp = client.get_with_retry(api_url, max_retries=1, headers=api_headers)
        if resp and resp.status_code == 200:
            try:
                data = resp.json()
                products = data.get("data", {}).get("products", []) or data.get("products", [])
                for item in products:
                    item_name = item.get("name", "")
                    if product_title_matches(expected_title, item_name):
                        price = parse_numeric_price(item.get("price") or item.get("selling_price"))
                        mrp = parse_numeric_price(item.get("mrp") or item.get("original_price"))
                        in_stock = parse_availability(item.get("in_stock") or item.get("is_in_stock"))
                        slug = item.get("slug") or item.get("url_key")
                        if slug:
                            direct_url = f"https://www.purplle.com/product/{slug}"
                        if price and price > 0:
                            logger.info("  ✓ [purplle] Layer A1 (API): ₹%s", price)
                            return {"price": price, "originalPrice": mrp if (mrp and mrp >= price) else None, "inStock": in_stock is True, "stockStatus": availability_label(in_stock), "evidence": "retailer_api", "layer": "A1"}, direct_url
            except Exception:
                pass
        time.sleep(0.3)

    # Layer A1b: Brand-page ItemList JSON-LD (robots-allowed; /search* is not).
    # Yields the exact product URL and Offer price without touching search.
    brand_page_result = resolve_purplle_via_brand_page(client, brand, product_name)
    if brand_page_result and brand_page_result.get("price"):
        logger.info("  ✓ [purplle] Layer A1b (Brand Page JSON-LD): ₹%s", brand_page_result["price"])
        resolved = brand_page_result.pop("resolvedUrl", None)
        return brand_page_result, (resolved or direct_url)

    # Layer A2: Fast HTTP with rotating UA + JSON-LD/OpenGraph/Microdata
    if not direct_url:
        # Try to find canonical URL via search engine
        direct_url = resolve_via_search_engine(client, domain, brand, product_name, "/product/")
    if not direct_url:
        direct_url = f"https://www.purplle.com/search?q={urllib.parse.quote(query)}"

    for attempt in range(3):
        resp = client.get_with_retry(direct_url, max_retries=1)
        if resp and resp.status_code == 200 and resp.text:
            structured = extract_structured_data(resp.text)
            if structured and structured.get("price") and product_title_matches(expected_title, structured.get("title", "")):
                logger.info("  ✓ [purplle] Layer A2 (HTTP+%s): ₹%s", structured.get("evidence", "structured"), structured["price"])
                return {**structured, "layer": "A2"}, direct_url
        time.sleep(0.3)

    # Layer A3: Mobile site variant
    mobile_resp = client.get_mobile_variant(direct_url, domain)
    if mobile_resp and mobile_resp.status_code == 200 and mobile_resp.text:
        structured = extract_structured_data(mobile_resp.text)
        if structured and structured.get("price") and product_title_matches(expected_title, structured.get("title", "")):
            logger.info("  ✓ [purplle] Layer A3 (Mobile+%s): ₹%s", structured.get("evidence", "structured"), structured["price"])
            return {**structured, "layer": "A3"}, direct_url

    # Layer A4: Retailer search/suggest API (already covered in A1)

    # ===================== LAYER B: Headless Browser (Playwright) =====================
    page = await browser_mgr.new_page()
    if page:
        try:
            target = direct_url or f"https://www.purplle.com/search?q={urllib.parse.quote(query)}"
            await page.goto(target, wait_until="domcontentloaded", timeout=25000)
            await page.wait_for_timeout(2000)

            eval_result = await page.evaluate("""() => {
                let resolved = null;
                const links = Array.from(document.querySelectorAll('a[href*="/product/"], a[href*="/p/"]'));
                for (const a of links) {
                    const href = a.getAttribute('href');
                    if (href && !href.includes('google') && !href.startsWith('#')) {
                        resolved = href.startsWith('http') ? href : 'https://www.purplle.com' + href;
                        break;
                    }
                }
                const priceEl = document.querySelector('.pd-price, .actual-price, span[class*="price"]');
                const mrpEl = document.querySelector('.pd-mrp, .cut-price, span[class*="mrp"]');
                // JSON-LD from rendered page
                let ldPrice = null, ldMrp = null, ldAvail = null;
                const ldScripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
                for (const s of ldScripts) {
                    try { const d = JSON.parse(s.textContent); 
                        if (d?.offers?.price) { ldPrice = d.offers.price; ldMrp = d.offers.highPrice; ldAvail = d.offers.availability; }
                    } catch {}
                }
                return { resolvedUrl: resolved, priceText: priceEl ? priceEl.innerText : null, mrpText: mrpEl ? mrpEl.innerText : null, ldPrice, ldMrp, ldAvail };
            }""")

            if eval_result:
                if eval_result.get("resolvedUrl") and not direct_url:
                    direct_url = eval_result["resolvedUrl"]
                p = parse_numeric_price(eval_result.get("priceText"))
                m = parse_numeric_price(eval_result.get("mrpText"))
                if not p and eval_result.get("ldPrice"):
                    p = parse_numeric_price(eval_result["ldPrice"])
                if not m and eval_result.get("ldMrp"):
                    m = parse_numeric_price(eval_result["ldMrp"])
                in_stock = eval_result.get("ldAvail") and "instock" in str(eval_result["ldAvail"]).lower()
                if p and p > 0:
                    logger.info("  ✓ [purplle] Layer B (Playwright): ₹%s", p)
                    return {"price": p, "originalPrice": m if (m and m >= p) else None, "inStock": in_stock, "stockStatus": "In Stock" if in_stock else "Availability unknown", "evidence": "playwright", "layer": "B"}, direct_url
        except Exception as e:
            logger.debug("Playwright Purplle error: %s", e)
        finally:
            await page.close()

    # ===================== LAYER C: Brand's own store =====================
    brand_offer = scrape_brand_store_shopify(client, brand, product_name)
    if brand_offer:
        logger.info("  ✓ [purplle] Layer C (Brand Store): ₹%s (%s)", brand_offer["price"], brand_offer.get("brandStoreUrl", ""))
        return brand_offer, brand_offer.get("brandStoreUrl") or direct_url

    logger.warning("  ✗ [purplle] All layers failed for %s", product_name[:50])
    return None, direct_url


async def scrape_myntra(
    client: ScraperClient,
    browser_mgr: PlaywrightBrowserManager,
    purchase_url: str,
    product_name: str = "",
    brand: str = "",
) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    direct_url: Optional[str] = None
    domain = "myntra.com"
    expected_title = f"{brand} {product_name}".strip()
    query = f"{brand} {product_name}".strip()

    # ===================== LAYER A: Retry with rotating UAs + Mobile + APIs + Structured Data =====================
    
    # Layer A1: Fast HTTP window.__myx check with rotating UA
    for attempt in range(3):
        resp = client.get_with_retry(purchase_url, max_retries=1)
        if resp and resp.status_code == 200 and resp.text:
            html = resp.text
            idx = html.find("window.__myx = ")
            json_str = None
            if idx != -1:
                end = html.find("</script>", idx)
                if end != -1:
                    json_str = html[idx + len("window.__myx = "):end].strip().rstrip(";")
            if json_str:
                try:
                    data = json.loads(json_str)
                    if "pdpData" in data and isinstance(data["pdpData"], dict):
                        pdp = data["pdpData"]
                        direct_url = purchase_url
                        p_info = pdp.get("price", {})
                        discounted = parse_numeric_price(p_info.get("discounted") or p_info.get("price"))
                        mrp = parse_numeric_price(p_info.get("mrp"))
                        sizes = pdp.get("sizes", [])
                        if sizes:
                            stock_values = [parse_availability(size.get("available")) for size in sizes if isinstance(size, dict)]
                            in_stock = True if True in stock_values else False if stock_values and all(value is False for value in stock_values) else None
                        else:
                            in_stock = parse_availability(pdp.get("inStock"))

                        if discounted and discounted > 0 and product_title_matches(expected_title, pdp.get("name", "")):
                            logger.info("  ✓ [myntra] Layer A1 (__myx PDP): ₹%s", discounted)
                            return {"price": discounted, "originalPrice": mrp if (mrp and mrp >= discounted) else None, "inStock": in_stock is True, "stockStatus": availability_label(in_stock), "evidence": "retailer_api", "layer": "A1"}, direct_url

                    if "searchData" in data and isinstance(data["searchData"], dict):
                        results = data["searchData"].get("results", {})
                        prods = results.get("products", [])
                        if prods and isinstance(prods, list):
                            # Myntra searchData products carry brand +
                            # productName (the old code read a `name` field
                            # that no longer exists, so matching always
                            # failed). Scan ALL results and take the best
                            # title overlap — result[0] is often unrelated.
                            def _search_overlap(p: Dict[str, Any]) -> float:
                                cand = f"{p.get('brand', '')} {p.get('productName', '')}".strip()
                                stop_words = {"for", "with", "and", "the", "new", "from", "pack", "ml", "gm", "g", "of"}
                                exp_tokens = {
                                    t for t in re.findall(r"[a-z0-9]+", expected_title.lower())
                                    if len(t) > 1 and t not in stop_words
                                }
                                cand_tokens = {
                                    t for t in re.findall(r"[a-z0-9]+", cand.lower())
                                    if len(t) > 1 and t not in stop_words
                                }
                                if not exp_tokens or not cand_tokens:
                                    return 0.0
                                return len(exp_tokens & cand_tokens) / len(exp_tokens)

                            best: Optional[Dict[str, Any]] = None
                            best_score = 0.0
                            for prod in prods:
                                if not isinstance(prod, dict):
                                    continue
                                cand_title = f"{prod.get('brand', '')} {prod.get('productName', '')}".strip()
                                if not cand_title:
                                    continue
                                # Size guard when the result names a size.
                                sizes_field = prod.get("sizes") or prod.get("size") or ""
                                size_blob = f"{cand_title} {sizes_field}"
                                if not variant_size_matches(expected_title, size_blob):
                                    continue
                                score = _search_overlap(prod)
                                if score > best_score:
                                    best, best_score = prod, score
                            if best is not None and best_score >= 0.55 and product_title_matches(
                                expected_title, f"{best.get('brand', '')} {best.get('productName', '')}".strip()
                            ):
                                landing = best.get("landingPageUrl")
                                if landing:
                                    direct_url = f"https://www.myntra.com/{landing.lstrip('/')}"
                                price = parse_numeric_price(best.get("price"))
                                mrp = parse_numeric_price(best.get("mrp"))
                                inv = best.get("inventoryInfo", [])
                                if inv:
                                    stock_values = [parse_availability(item.get("available")) for item in inv if isinstance(item, dict)]
                                    in_stock = True if True in stock_values else False if stock_values and all(value is False for value in stock_values) else None
                                else:
                                    out_of_stock = parse_availability(best.get("outOfStock"))
                                    in_stock = False if out_of_stock is True else None

                                if price and price > 0:
                                    logger.info("  ✓ [myntra] Layer A1 (__myx Search): ₹%s", price)
                                    return {"price": price, "originalPrice": mrp if (mrp and mrp >= price) else None, "inStock": in_stock is True, "stockStatus": availability_label(in_stock), "evidence": "retailer_api", "layer": "A1"}, direct_url
                except Exception:
                    pass
        time.sleep(0.3)

    # Layer A2: Fast HTTP with rotating UA + JSON-LD/OpenGraph/Microdata
    if not direct_url:
        direct_url = resolve_via_search_engine(client, domain, brand, product_name, "/buy")
    if not direct_url:
        direct_url = f"https://www.myntra.com/search?q={urllib.parse.quote(query)}"

    for attempt in range(3):
        resp = client.get_with_retry(direct_url, max_retries=1)
        if resp and resp.status_code == 200 and resp.text:
            structured = extract_structured_data(resp.text)
            if structured and structured.get("price") and product_title_matches(expected_title, structured.get("title", "")):
                logger.info("  ✓ [myntra] Layer A2 (HTTP+%s): ₹%s", structured.get("evidence", "structured"), structured["price"])
                return {**structured, "layer": "A2"}, direct_url
        time.sleep(0.3)

    # Layer A3: Mobile site variant
    mobile_resp = client.get_mobile_variant(direct_url, domain)
    if mobile_resp and mobile_resp.status_code == 200 and mobile_resp.text:
        structured = extract_structured_data(mobile_resp.text)
        if structured and structured.get("price") and product_title_matches(expected_title, structured.get("title", "")):
            logger.info("  ✓ [myntra] Layer A3 (Mobile+%s): ₹%s", structured.get("evidence", "structured"), structured["price"])
            return {**structured, "layer": "A3"}, direct_url

    # ===================== LAYER B: Headless Browser (Playwright) =====================
    page = await browser_mgr.new_page()
    if page:
        try:
            target = direct_url or f"https://www.myntra.com/search?q={urllib.parse.quote(query)}"
            await page.goto(target, wait_until="domcontentloaded", timeout=25000)
            await page.wait_for_timeout(2000)

            eval_result = await page.evaluate("""() => {
                if (window.__myx && window.__myx.pdpData) {
                    const p = window.__myx.pdpData.price || {};
                    return {
                        price: p.discounted || p.price,
                        mrp: p.mrp,
                        directUrl: window.location.href
                    };
                }
                const priceEl = document.querySelector('.pdp-price strong, .product-discountedPrice');
                const mrpEl = document.querySelector('.pdp-mrp s, .product-strike');
                // JSON-LD from rendered page
                let ldPrice = null, ldMrp = null, ldAvail = null;
                const ldScripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
                for (const s of ldScripts) {
                    try { const d = JSON.parse(s.textContent); 
                        if (d?.offers?.price) { ldPrice = d.offers.price; ldMrp = d.offers.highPrice; ldAvail = d.offers.availability; }
                    } catch {}
                }
                return { price: priceEl ? priceEl.innerText : null, mrp: mrpEl ? mrpEl.innerText : null, directUrl: window.location.href, ldPrice, ldMrp, ldAvail };
            }""")

            if eval_result:
                if eval_result.get("directUrl") and not is_search_url(eval_result["directUrl"]):
                    direct_url = eval_result["directUrl"]
                p = parse_numeric_price(eval_result.get("price"))
                m = parse_numeric_price(eval_result.get("mrp"))
                if not p and eval_result.get("ldPrice"):
                    p = parse_numeric_price(eval_result["ldPrice"])
                if not m and eval_result.get("ldMrp"):
                    m = parse_numeric_price(eval_result["ldMrp"])
                in_stock = eval_result.get("ldAvail") and "instock" in str(eval_result["ldAvail"]).lower()
                if p and p > 0:
                    logger.info("  ✓ [myntra] Layer B (Playwright): ₹%s", p)
                    return {"price": p, "originalPrice": m if (m and m >= p) else None, "inStock": in_stock, "stockStatus": "In Stock" if in_stock else "Availability unknown", "evidence": "playwright", "layer": "B"}, direct_url
        except Exception as e:
            logger.debug("Playwright Myntra error: %s", e)
        finally:
            await page.close()

    # ===================== LAYER C: Brand's own store =====================
    brand_offer = scrape_brand_store_shopify(client, brand, product_name)
    if brand_offer:
        logger.info("  ✓ [myntra] Layer C (Brand Store): ₹%s (%s)", brand_offer["price"], brand_offer.get("brandStoreUrl", ""))
        return brand_offer, brand_offer.get("brandStoreUrl") or direct_url

    logger.warning("  ✗ [myntra] All layers failed for %s", product_name[:50])
    return None, direct_url


def extract_schema_org_jsonld(soup: BeautifulSoup, include_title: bool = False) -> Optional[Dict[str, Any]]:
    """Extract price, MRP, and stock status from Schema.org application/ld+json.

    When ``include_title`` is True the result also carries the product name
    from the same JSON-LD block, so callers doing catalogue matching can
    verify the price belongs to the expected product (not just any price
    found on the page).
    """
    scripts = soup.find_all("script", type="application/ld+json")
    for script in scripts:
        if not script.string:
            continue
        try:
            data = json.loads(script.string)
        except Exception:
            continue

        candidates = []
        if isinstance(data, dict):
            if "@graph" in data and isinstance(data["@graph"], list):
                candidates.extend(data["@graph"])
            else:
                candidates.append(data)
        elif isinstance(data, list):
            candidates.extend(data)

        for item in candidates:
            if not isinstance(item, dict):
                continue
            itype = item.get("@type", "")
            types = itype if isinstance(itype, list) else [itype]
            if any(t in ["Product", "IndividualProduct"] for t in types):
                offers = item.get("offers")
                if not offers:
                    continue

                offer_list = (
                    offers if isinstance(offers, list)
                    else offers.get("offers", [offers]) if isinstance(offers, dict) and offers.get("@type") == "AggregateOffer"
                    else [offers] if isinstance(offers, dict)
                    else []
                )

                for off in offer_list:
                    if not isinstance(off, dict):
                        continue
                    currency = str(off.get("priceCurrency") or item.get("priceCurrency") or "").upper()
                    if currency != "INR":
                        continue
                    price = parse_numeric_price(off.get("price") or off.get("lowPrice"))
                    orig_price = parse_numeric_price(
                        off.get("highPrice")
                        or off.get("originalPrice")
                        or (off.get("priceSpecification", {}).get("price") if isinstance(off.get("priceSpecification"), dict) else None)
                    )
                    avail = str(off.get("availability", "")).lower()

                    in_stock = "instock" in avail
                    stock_status = "In Stock" if in_stock else "Out of Stock" if ("outofstock" in avail or "discontinued" in avail) else "Availability unknown"

                    if price and price > 0:
                        result = {
                            "price": price,
                            "originalPrice": orig_price if (orig_price and orig_price >= price) else None,
                            "inStock": in_stock,
                            "stockStatus": stock_status,
                        }
                        if include_title:
                            result["title"] = item.get("name", "")
                        return result
    return None


def extract_opengraph_metadata(soup: BeautifulSoup) -> Optional[Dict[str, Any]]:
    """Layer A: Extract price and product info from OpenGraph meta tags."""
    og_price = None
    og_mrp = None
    og_title = None
    og_image = None
    og_availability = None
    og_brand = None

    # Product-specific OpenGraph properties
    for meta in soup.find_all("meta"):
        prop = meta.get("property") or meta.get("name")
        content = meta.get("content")
        if not prop or not content:
            continue
        prop = prop.lower()
        if prop in ("og:price:amount", "product:price:amount", "og:price"):
            og_price = parse_numeric_price(content)
        elif prop in ("og:price:currency", "product:price:currency"):
            if content.upper() != "INR":
                og_price = None
        elif prop in ("og:original_price:amount", "product:original_price:amount"):
            og_mrp = parse_numeric_price(content)
        elif prop in ("og:title", "og:product:title"):
            og_title = content.strip()
        elif prop in ("og:image", "og:product:image"):
            og_image = content.strip()
        elif prop in ("og:availability", "product:availability"):
            og_availability = content.lower()
        elif prop in ("og:brand", "product:brand"):
            og_brand = content.strip()

    if og_price and og_price > 0:
        in_stock = og_availability and "instock" in og_availability
        stock_status = "In Stock" if in_stock else "Out of Stock" if og_availability and ("outofstock" in og_availability or "soldout" in og_availability) else "Availability unknown"
        return {
            "price": og_price,
            "originalPrice": og_mrp if (og_mrp and og_mrp >= og_price) else None,
            "title": og_title,
            "imageUrl": og_image,
            "brand": og_brand,
            "inStock": in_stock,
            "stockStatus": stock_status,
        }
    return None


def extract_structured_data(html: str) -> Optional[Dict[str, Any]]:
    """Layer A: Extract product data from all structured data sources (JSON-LD + OpenGraph + Microdata)."""
    soup = BeautifulSoup(html, "html.parser")
    
    # Try JSON-LD first (most reliable)
    jsonld_result = extract_schema_org_jsonld(soup)
    if jsonld_result and jsonld_result.get("price"):
        jsonld_result["evidence"] = "json_ld"
        return jsonld_result
    
    # Try OpenGraph
    og_result = extract_opengraph_metadata(soup)
    if og_result and og_result.get("price"):
        og_result["evidence"] = "opengraph"
        return og_result
    
    # Try Microdata (schema.org in HTML attributes)
    microdata_result = extract_microdata(soup)
    if microdata_result and microdata_result.get("price"):
        microdata_result["evidence"] = "microdata"
        return microdata_result
    
    return None


def extract_microdata(soup: BeautifulSoup) -> Optional[Dict[str, Any]]:
    """Extract price from schema.org microdata (itemprop attributes)."""
    # Find element with itemscope and itemtype Product
    product_el = soup.find(itemtype=lambda x: x and "schema.org/Product" in x)
    if not product_el:
        product_el = soup.find(attrs={"itemscope": True, "itemtype": re.compile(r".*Product.*")})
    
    if not product_el:
        return None
    
    price_el = product_el.find(itemprop="price") or product_el.find(itemprop="lowPrice")
    mrp_el = product_el.find(itemprop="highPrice") or product_el.find(itemprop="priceSpecification") 
    avail_el = product_el.find(itemprop="availability")
    title_el = product_el.find(itemprop="name")
    brand_el = product_el.find(itemprop="brand")
    
    price = parse_numeric_price(price_el.get("content") if price_el else (price_el.get_text() if price_el else None))
    mrp = parse_numeric_price(mrp_el.get("content") if mrp_el else (mrp_el.get_text() if mrp_el else None))
    
    in_stock = False
    if avail_el:
        avail = avail_el.get("content") or avail_el.get("href") or avail_el.get_text()
        in_stock = "instock" in str(avail).lower()
    
    stock_status = "In Stock" if in_stock else "Availability unknown"
    
    if price and price > 0:
        return {
            "price": price,
            "originalPrice": mrp if (mrp and mrp >= price) else None,
            "title": title_el.get("content") if title_el else (title_el.get_text().strip() if title_el else None),
            "brand": brand_el.get("content") if brand_el else (brand_el.get_text().strip() if brand_el else None),
            "inStock": in_stock,
            "stockStatus": stock_status,
        }
    return None


def extract_retailer_api_price(client: ScraperClient, domain: str, product_name: str, brand: str) -> Optional[Dict[str, Any]]:
    """Layer A4: Try retailer's own search/suggest APIs for structured price data."""
    try:
        if domain == "nykaa.com":
            # Nykaa search API
            api_url = f"https://www.nykaa.com/app-api/index.php/products/search?q={urllib.parse.quote(product_name)}&page=1"
            headers = {"Accept": "application/json", "Origin": "https://www.nykaa.com", "Referer": "https://www.nykaa.com/"}
            resp = client.get(api_url, headers=headers)
            if resp and resp.status_code == 200:
                data = resp.json()
                products = data.get("response", {}).get("products", [])
                for item in products:
                    if product_title_matches(f"{brand} {product_name}", item.get("title", "")):
                        price = parse_numeric_price(item.get("final_price") or item.get("offer_price") or item.get("price"))
                        mrp = parse_numeric_price(item.get("mrp"))
                        in_stock = parse_availability(item.get("is_saleable"))
                        if price and price > 0:
                            return {"price": price, "originalPrice": mrp, "inStock": in_stock is True, "evidence": "retailer_api", "layer": "A4"}
        
        elif domain == "tirabeauty.com":
            # Tira catalog API
            api_url = f"https://www.tirabeauty.com/ext/search/application/api/v1.0/products?q={urllib.parse.quote(product_name)}&page_size=5"
            headers = {"Accept": "application/json", "Origin": "https://www.tirabeauty.com", "Referer": "https://www.tirabeauty.com/"}
            resp = client.get(api_url, headers=headers)
            if resp and resp.status_code == 200:
                data = resp.json()
                items = data.get("items", []) or data.get("products", [])
                for item in items:
                    if product_title_matches(f"{brand} {product_name}", item.get("name", "")):
                        eff = item.get("price", {}).get("effective", {})
                        marked = item.get("price", {}).get("marked", {})
                        price = parse_numeric_price(eff.get("min") or eff.get("max"))
                        mrp = parse_numeric_price(marked.get("min") or marked.get("max"))
                        in_stock = parse_availability(item.get("sellable") or item.get("is_in_stock"))
                        if price and price > 0:
                            return {"price": price, "originalPrice": mrp, "inStock": in_stock is True, "evidence": "retailer_api", "layer": "A4"}
        
        elif domain == "purplle.com":
            # Purplle search API
            api_url = f"https://www.purplle.com/api/v1/search?query={urllib.parse.quote(product_name)}"
            headers = {"Accept": "application/json"}
            resp = client.get(api_url, headers=headers)
            if resp and resp.status_code == 200:
                data = resp.json()
                products = data.get("data", {}).get("products", []) or data.get("products", [])
                for item in products:
                    if product_title_matches(f"{brand} {product_name}", item.get("name", "")):
                        price = parse_numeric_price(item.get("price") or item.get("selling_price"))
                        mrp = parse_numeric_price(item.get("mrp") or item.get("original_price"))
                        in_stock = parse_availability(item.get("in_stock") or item.get("is_in_stock"))
                        if price and price > 0:
                            return {"price": price, "originalPrice": mrp, "inStock": in_stock is True, "evidence": "retailer_api", "layer": "A4"}
    
    except Exception as e:
        logger.debug("Retailer API extraction failed for %s: %s", domain, e)
    
    return None


def load_previous_snapshot(snapshot_path: Path) -> Dict[str, Any]:
    """Load previous snapshot to preserve valid prices during temporary network blocks."""
    if snapshot_path.exists():
        try:
            with open(snapshot_path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception as e:
            logger.warning("Could not read previous snapshot: %s", e)
    return {}


# ==============================================================================
# Main Orchestration Loop
# ==============================================================================

async def main() -> None:
    logger.info("=== Starting PriceWise AI Automated Live Price Scraper ===")

    # 1. Load products and baseline catalogue
    products = extract_products_from_ts(PRODUCTS_FILE)
    prev_snapshot = load_previous_snapshot(SNAPSHOT_FILE)
    prev_products = prev_snapshot.get("products", {})

    client = ScraperClient(timeout=15)
    browser_mgr = PlaywrightBrowserManager(client)

    now_utc = datetime.now(timezone.utc)
    updated_at_iso = now_utc.strftime("%Y-%m-%dT%H:%M:%S.%fZ")
    updated_label_ist = format_ist_label(now_utc)
    logger.info("Snapshot timestamp: %s (UTC) | %s (IST)", updated_at_iso, updated_label_ist)

    # Per-store statistics tracker (including layer breakdown)
    store_stats: Dict[str, Dict[str, int]] = {
        "nykaa": {"total": 0, "direct_resolved": 0, "live_scraped": 0, "preserved_cached": 0, "fallback_demo": 0, "layer_A1": 0, "layer_A2": 0, "layer_A3": 0, "layer_A4": 0, "layer_B": 0, "layer_C": 0},
        "amazon": {"total": 0, "direct_resolved": 0, "live_scraped": 0, "preserved_cached": 0, "fallback_demo": 0, "layer_A1": 0, "layer_A2": 0, "layer_A3": 0, "layer_A4": 0, "layer_B": 0, "layer_C": 0},
        "tira": {"total": 0, "direct_resolved": 0, "live_scraped": 0, "preserved_cached": 0, "fallback_demo": 0, "layer_A1": 0, "layer_A2": 0, "layer_A3": 0, "layer_A4": 0, "layer_B": 0, "layer_C": 0},
        "purplle": {"total": 0, "direct_resolved": 0, "live_scraped": 0, "preserved_cached": 0, "fallback_demo": 0, "layer_A1": 0, "layer_A2": 0, "layer_A3": 0, "layer_A4": 0, "layer_B": 0, "layer_C": 0},
        "myntra": {"total": 0, "direct_resolved": 0, "live_scraped": 0, "preserved_cached": 0, "fallback_demo": 0, "layer_A1": 0, "layer_A2": 0, "layer_A3": 0, "layer_A4": 0, "layer_B": 0, "layer_C": 0},
    }

    results: Dict[str, Any] = {}
    total_offers = sum(len(p["storeOffers"]) for p in products)
    total_live_scraped = 0
    total_preserved = 0
    total_fallback = 0

    try:
        for p_idx, prod in enumerate(products, start=1):
            pid = prod["id"]
            pname = prod["name"]
            pbrand = prod["brand"]
            prod_offers_map: Dict[str, Any] = {}
            prod_offers_list: List[Dict[str, Any]] = []

            logger.info("[%d/%d] %s (%s)", p_idx, len(products), pid, pname[:50])

            for offer in prod["storeOffers"]:
                store_id = offer["storeId"]
                store_name = offer.get("storeName", store_id.title())
                purchase_url = offer["purchaseUrl"]

                if store_id not in store_stats:
                    store_stats[store_id] = {"total": 0, "direct_resolved": 0, "live_scraped": 0, "preserved_cached": 0, "fallback_demo": 0, "layer_A1": 0, "layer_A2": 0, "layer_A3": 0, "layer_A4": 0, "layer_B": 0, "layer_C": 0}
                store_stats[store_id]["total"] += 1

                prev_prod_data = prev_products.get(pid, {})
                prev_offer_data = prev_prod_data.get(store_id) or next(
                    (o for o in prev_prod_data.get("offers", []) if o.get("storeId") == store_id),
                    None
                )

                scraped_data: Optional[Dict[str, Any]] = None
                direct_url: Optional[str] = None

                # Dispatch retailer-specific scraper with layered fallbacks
                if store_id == "nykaa":
                    scraped_data, direct_url = await scrape_nykaa(client, browser_mgr, purchase_url, pname, pbrand)
                elif store_id == "tira":
                    scraped_data, direct_url = await scrape_tira(client, browser_mgr, purchase_url, pname, pbrand)
                elif store_id == "purplle":
                    scraped_data, direct_url = await scrape_purplle(client, browser_mgr, purchase_url, pname, pbrand)
                elif store_id == "amazon":
                    scraped_data, direct_url = await scrape_amazon(client, browser_mgr, purchase_url, pname, pbrand)
                elif store_id == "myntra":
                    scraped_data, direct_url = await scrape_myntra(client, browser_mgr, purchase_url, pname, pbrand)
                else:
                    resp = client.get(purchase_url)
                    if resp and resp.status_code == 200 and resp.text:
                        soup = BeautifulSoup(resp.text, "html.parser")
                        scraped_data = extract_schema_org_jsonld(soup)
                        direct_url = purchase_url

                if direct_url and not is_search_url(direct_url):
                    store_stats[store_id]["direct_resolved"] += 1

                checked_at_iso = datetime.now(timezone.utc).isoformat()

                # Strict validation: ONLY mark sourceType='live' if a real numeric price > 0 was scraped
                if scraped_data and scraped_data.get("price") and scraped_data["price"] > 0:
                    total_live_scraped += 1
                    store_stats[store_id]["live_scraped"] += 1
                    layer = scraped_data.get("layer", "unknown")
                    # Map layer to stats key
                    layer_key = f"layer_{layer}"
                    if layer_key in store_stats[store_id]:
                        store_stats[store_id][layer_key] += 1
                    evidence = scraped_data.get("evidence", "unknown")
                    final_offer = {
                        "storeId": store_id,
                        "storeName": store_name,
                        "price": scraped_data["price"],
                        "originalPrice": scraped_data.get("originalPrice"),
                        "inStock": scraped_data.get("inStock") is True,
                        "stockStatus": scraped_data.get("stockStatus", "Availability unknown"),
                        "purchaseUrl": direct_url or purchase_url,
                        "resolvedUrl": direct_url,
                        "sourceType": "live",
                        "evidence": evidence,
                        "layer": layer,
                        "lastChecked": updated_label_ist,
                        "checkedAt": checked_at_iso,
                        "status": "success",
                    }
                    logger.info("  ✓ [%s] Layer %s (%s): ₹%s (MRP: ₹%s) | Direct: %s",
                                store_id, layer, evidence, final_offer["price"], final_offer["originalPrice"], (direct_url or purchase_url)[:60])

                elif prev_offer_data and prev_offer_data.get("price") and prev_offer_data["price"] > 0 and prev_offer_data.get("sourceType") == "live":
                    total_preserved += 1
                    store_stats[store_id]["preserved_cached"] += 1
                    final_offer = dict(prev_offer_data)
                    final_offer["sourceType"] = "cached"
                    final_offer["status"] = "preserved_from_previous"
                    final_offer["preservedFrom"] = prev_offer_data.get("lastChecked", updated_label_ist)
                    final_offer["preservedCheckedAt"] = prev_offer_data.get("checkedAt", updated_at_iso)
                    if direct_url:
                        final_offer["resolvedUrl"] = direct_url
                        final_offer["purchaseUrl"] = direct_url
                    logger.info("  ⟳ [%s] Preserved cached: ₹%s (from %s, checkedAt: %s)",
                                store_id, final_offer["price"], final_offer.get("preservedFrom"), final_offer.get("preservedCheckedAt"))

                else:
                    total_fallback += 1
                    store_stats[store_id]["fallback_demo"] += 1
                    final_offer = {
                        "storeId": store_id,
                        "storeName": store_name,
                        "price": offer.get("price") or prod.get("price"),
                        "originalPrice": offer.get("originalPrice") or prod.get("originalPrice"),
                        "inStock": False,
                        "stockStatus": "Availability unknown",
                        "purchaseUrl": direct_url or purchase_url,
                        "resolvedUrl": direct_url,
                        "sourceType": "demo",
                        "status": "catalog_baseline",
                        "lastChecked": updated_label_ist,
                        "checkedAt": checked_at_iso,
                    }
                    logger.info("  ⚠ [%s] Catalog baseline: ₹%s", store_id, final_offer["price"])

                prod_offers_map[store_id] = final_offer
                prod_offers_list.append(final_offer)
                time.sleep(0.1)

            results[pid] = {
                "productId": pid,
                "productName": pname,
                "brand": pbrand,
                "offers": prod_offers_list,
                **prod_offers_map,
            }
    finally:
        await browser_mgr.close()

    snapshot_output = {
        "updatedAt": updated_at_iso,
        "updatedLabel": updated_label_ist,
        "totalProducts": len(products),
        "totalOffers": total_offers,
        "scrapedSuccessCount": total_live_scraped,
        "preservedCount": total_preserved,
        "fallbackCount": total_fallback,
        "products": results,
    }

    SNAPSHOT_FILE.parent.mkdir(parents=True, exist_ok=True)
    temp_file = SNAPSHOT_FILE.with_suffix(".tmp")
    with open(temp_file, "w", encoding="utf-8") as f:
        json.dump(snapshot_output, f, indent=2, ensure_ascii=False)
    temp_file.replace(SNAPSHOT_FILE)

    print("\n" + "=" * 130)
    print(f" RETAILER LIVE PRICE & DIRECT URL RESOLUTION SUMMARY ({updated_label_ist})")
    print("=" * 130)
    print(f" {'Retailer':<16} {'Total':<8} {'Direct':<8} {'Live':<8} {'Cached':<8} {'Fallback':<10} {'A1':<5} {'A2':<5} {'A3':<5} {'A4':<5} {'B':<5} {'C':<5}")
    print("-" * 130)

    store_display_names = {
        "nykaa": "Nykaa",
        "amazon": "Amazon India",
        "tira": "Tira Beauty",
        "purplle": "Purplle",
        "myntra": "Myntra",
    }

    for sid, sname in store_display_names.items():
        st = store_stats.get(sid, {"total": 0, "direct_resolved": 0, "live_scraped": 0, "preserved_cached": 0, "fallback_demo": 0, "layer_A1": 0, "layer_A2": 0, "layer_A3": 0, "layer_A4": 0, "layer_B": 0, "layer_C": 0})
        print(f" {sname:<16} {st['total']:<8} {st['direct_resolved']:<8} {st['live_scraped']:<8} {st['preserved_cached']:<8} {st['fallback_demo']:<10} {st.get('layer_A1', 0):<5} {st.get('layer_A2', 0):<5} {st.get('layer_A3', 0):<5} {st.get('layer_A4', 0):<5} {st.get('layer_B', 0):<5} {st.get('layer_C', 0):<5}")

    total_direct = sum(s.get('direct_resolved', 0) for s in store_stats.values())
    total_A1 = sum(s.get('layer_A1', 0) for s in store_stats.values())
    total_A2 = sum(s.get('layer_A2', 0) for s in store_stats.values())
    total_A3 = sum(s.get('layer_A3', 0) for s in store_stats.values())
    total_A4 = sum(s.get('layer_A4', 0) for s in store_stats.values())
    total_B = sum(s.get('layer_B', 0) for s in store_stats.values())
    total_C = sum(s.get('layer_C', 0) for s in store_stats.values())
    
    print("-" * 130)
    print(f" {'TOTAL':<16} {total_offers:<8} {total_direct:<8} {total_live_scraped:<8} {total_preserved:<8} {total_fallback:<10} {total_A1:<5} {total_A2:<5} {total_A3:<5} {total_A4:<5} {total_B:<5} {total_C:<5}")
    print("=" * 130 + "\n")

    logger.info("Snapshot written to %s", SNAPSHOT_FILE)
    logger.info("=== Live Price Scraper Completed ===")


if __name__ == "__main__":
    import asyncio
    asyncio.run(main())
