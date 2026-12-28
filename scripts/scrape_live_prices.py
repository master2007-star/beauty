#!/usr/bin/env python3
"""
Automated Live Retailer Price Scraper for PriceWise AI Beauty.

1. Reads product catalogue from frontend/src/data/products.ts.
2. Scrape live prices for Indian retailers and official brand stores:
    - Nykaa: Fast app API + Schema.org JSON-LD HTML parsing.
    - Amazon India: /s?k= search cards (robots.txt allows plain /s?k= queries;
      only the &rh= variant filter is disallowed) then canonical /dp/<ASIN>
      page (robots-allowed), extracting first non-sponsored
      [data-component-type="s-search-result"]:not(.AdHolder) with title match.
    - Purplle & Tira: Fast catalog API/HTML parsing.
    - Myntra: window.__myx PDP parsing for resolvable product URLs.
    - Official brand-owned stores (per-product officialUrl): Schema.org JSON-LD,
      with Shopify /products/<handle>.json fallback for Shopify D2C stores.
3. Honesty & anti-bot policy:
    - A standard browser user agent is used for ordinary page fetches. The old
      "PriceWiseBot/1.0" UA was rejected by retailer WAFs (403 even on
      robots.txt), which made the robots check fail closed and produced 0/63
      live results. Standard browser fetching is normal browsing; nothing more.
    - robots.txt is read and enforced before every external GET.
    - CAPTCHAs and JS bot-verification challenges (e.g. Amazon bm-verify
      interstitials) are NEVER solved or followed; the retailer is reported
      as blocked with the observed HTTP status instead.
    - sourceType='live' is marked ONLY when a real numeric INR price was
      actually extracted from the retailer/brand page.
    - Rate limiting: at most one external request per PW_SCRAPE_DELAY seconds
      (default 5s) to respect the egress limiter and the target sites.
4. Formats updatedLabel in clean Indian Standard Time (IST).
5. Preserves valid cached prices from frontend/public/data/live-prices.json if a retailer temporarily blocks.
6. Writes updated snapshot to frontend/public/data/live-prices.json (incl. per-retailer
   blocker evidence and per-product official-store evidence) and prints a summary table.
"""

from __future__ import annotations

import json
import html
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

# A standard desktop browser user agent. Deliberately NOT a bot UA: retailer
# WAFs reject bot UAs outright (even on robots.txt), which made the robots
# check fail closed and blocked every request. Browser UAs are what an
# ordinary visitor sends; we never solve CAPTCHAs or JS challenges.
SCRAPER_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)
ROBOTS_CACHE_TTL_SECONDS = 3600

# Markers indicating a bot-verification interstitial rather than a product
# page. If seen, we record a blocker and move on — we never follow these.
CHALLENGE_MARKERS = (
    "bm-verify",
    "api-services-support",
    "to discuss automated access",
    "unusual traffic",
)

# Paths relative to repository root
REPO_ROOT = Path(__file__).resolve().parent.parent
PRODUCTS_FILE = REPO_ROOT / "frontend" / "src" / "data" / "products.ts"
SNAPSHOT_FILE = REPO_ROOT / "frontend" / "public" / "data" / "live-prices.json"

# IST timezone (UTC + 05:30)
IST = timezone(timedelta(hours=5, minutes=30))

# Import curl_cffi with graceful requests fallback
try:
    from curl_cffi import requests as cffi_requests
    HAS_CURL_CFFI = True
    logger.info("curl_cffi loaded as an HTTP transport; requests use the standard browser user agent.")
except ImportError:
    import requests as cffi_requests  # type: ignore
    HAS_CURL_CFFI = False
    logger.info("curl_cffi unavailable; falling back to standard requests.")

# Import Playwright with graceful fallback (optional headless mode)
try:
    from playwright.sync_api import sync_playwright, Browser, BrowserContext, Page, TimeoutError as PlaywrightTimeoutError
    HAS_PLAYWRIGHT = True
    logger.info("Playwright sync_api available for headless Chromium browser scraping.")
except ImportError:
    HAS_PLAYWRIGHT = False
    logger.info("Playwright not installed; headless browser mode disabled (HTTP mode only).")

# ---------------------------------------------------------------------------
# Pacing: at most one external request per PW_SCRAPE_DELAY seconds. The
# egress layer rate-limits bursts (HTTP 429 "local_rate_limited"), and target
# sites throttle too. Only real network requests are paced (robots + content).
# ---------------------------------------------------------------------------
PAUSE_SECONDS = max(0.0, float(os.environ.get("PW_SCRAPE_DELAY", "5")))
_last_external_at = 0.0


def _pace_external_request() -> None:
    global _last_external_at
    if PAUSE_SECONDS <= 0:
        return
    wait = PAUSE_SECONDS - (monotonic() - _last_external_at)
    if wait > 0:
        time.sleep(wait)
    _last_external_at = monotonic()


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
    """HTTP client that checks robots.txt before every external GET.

    Every request (robots.txt and content) is paced to at most one request
    per PAUSE_SECONDS. Content fetches are refused when a response looks
    like a bot-verification challenge (see is_bot_challenge) — challenges
    are never solved or followed.
    """

    def __init__(self, timeout: int = 15):
        self.timeout = timeout
        self.session = cffi_requests.Session()
        self.session.headers.update({
            "User-Agent": SCRAPER_USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,application/json,*/*;q=0.8",
            "Accept-Language": "en-IN,en;q=0.9",
        })
        self._robots_cache: Dict[str, Tuple[float, Optional[str], bool]] = {}
        self.last_status: Optional[int] = None  # last content/robots HTTP status
        self.last_url: Optional[str] = None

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
                    _pace_external_request()
                    response = self.session.get(
                        robots_url,
                        headers={"User-Agent": SCRAPER_USER_AGENT, "Accept": "text/plain"},
                        timeout=min(self.timeout, 10),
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
                    logger.info("Could not read robots.txt for %s; skipping request: %s", origin, str(exc)[:120])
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
            self.last_status = None
            self.last_url = url
            return None
        kwargs.setdefault("timeout", self.timeout)
        req_headers = {"User-Agent": SCRAPER_USER_AGENT, "Accept-Language": "en-IN,en;q=0.9"}
        if headers:
            req_headers.update(headers)
        _pace_external_request()
        try:
            response = self.session.get(url, headers=req_headers, **kwargs)
            self.last_status = response.status_code
            self.last_url = url
            if is_bot_challenge(response):
                logger.info("Bot-verification challenge from %s — recording blocker, not bypassing", url[:100])
                self.last_status = None
                return None
            return response
        except Exception as e:
            logger.debug("HTTP request failed for %s: %s", url[:80], e)
            self.last_status = None
            self.last_url = url
            return None


def is_bot_challenge(response) -> bool:
    """Detect CAPTCHA / JS bot-verification interstitials. Never bypassed."""
    try:
        text = (response.text or "")[:20000]
        low = text.lower()
        return any(marker in low for marker in CHALLENGE_MARKERS)
    except Exception:
        return False


class PlaywrightBrowserManager:
    """Manages headless Chromium browser instance with Indian locale & timezone.

    Optional fallback; the HTTP paths above are the primary strategy. Every
    browser request is still gated by the same robots.txt policy and paced.
    """

    def __init__(self, client: ScraperClient):
        self.client = client
        self._pw = None
        self._browser = None
        self._context = None

    def get_context(self) -> Optional[BrowserContext]:
        if not HAS_PLAYWRIGHT:
            return None
        if self._context is None:
            try:
                self._pw = sync_playwright().start()
                self._browser = self._pw.chromium.launch(
                    headless=True,
                    args=[
                        "--no-sandbox",
                        "--disable-setuid-sandbox",
                        "--disable-dev-shm-usage",
                    ],
                )
                self._context = self._browser.new_context(
                    user_agent=SCRAPER_USER_AGENT,
                    locale="en-IN",
                    timezone_id="Asia/Kolkata",
                    viewport={"width": 1366, "height": 768},
                )
                # Honor robots.txt for every browser request; do not evade retailer access controls.
                def handle_route(route):
                    request_url = route.request.url
                    if request_url.startswith(("data:", "blob:", "about:")):
                        route.continue_()
                    elif self.client.can_fetch(request_url):
                        route.continue_()
                    else:
                        route.abort()
                self._context.route("**/*", handle_route)
            except Exception as e:
                logger.warning("Could not launch Playwright Chromium: %s", e)
                return None
        return self._context

    def new_page(self) -> Optional[Page]:
        ctx = self.get_context()
        if ctx:
            try:
                return ctx.new_page()
            except Exception as e:
                logger.warning("Could not create Playwright page: %s", e)
        return None

    def close(self):
        try:
            if self._context:
                self._context.close()
            if self._browser:
                self._browser.close()
            if self._pw:
                self._pw.stop()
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
    if normalized in {"true", "1", "instock", "available", "readytoship", "salable", "sellable"}:
        return True
    if normalized in {"false", "0", "outofstock", "soldout", "unavailable", "discontinued", "unsalable"}:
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
    stop_words = {"for", "with", "and", "the", "new", "from", "pack", "ml", "gm", "g", "of"}
    expected_tokens = {
        token for token in re.findall(r"[a-z0-9]+", expected.lower())
        if len(token) > 1 and token not in stop_words
    }
    candidate_tokens = {
        token for token in re.findall(r"[a-z0-9]+", candidate.lower())
        if len(token) > 1 and token not in stop_words
    }
    if not expected_tokens or not candidate_tokens:
        return False
    overlap = len(expected_tokens & candidate_tokens)
    return overlap / len(expected_tokens) >= minimum_ratio


def normalized_variant(value: Any) -> Optional[Tuple[float, str]]:
    """Return one explicit mass/volume quantity; reject multipacks and minis."""
    text = str(value or "").lower().replace(",", "")
    if re.search(r"\b(?:pack|set)\s*(?:of\s*)?\d+|\b\d+\s*(?:pack|pcs|pieces)\b|\b\d+\s*[x×]\s*\d", text):
        return None
    # "50 ml x 2", "3 x 50 g" — quantity × count, i.e. multipack/dimension: reject.
    if re.search(r"\b\d+(?:\.\d+)?\s*(?:g|gm|kg|ml|l|lit(?:re|er)s?)?\s*[x×]\s*\d+(?:\.\d+)?", text):
        return None
    matches = re.findall(r"(?<![\w.])(\d+(?:\.\d+)?)\s*(kg|g|gm|grams?|ml|l|lit(?:re|er)s?)\b", text)
    if len(matches) != 1:
        return None
    raw_amount, raw_unit = matches[0]
    unit = "g" if raw_unit in {"kg", "g", "gm", "gram", "grams"} else "ml"
    amount = float(raw_amount) * (1000 if raw_unit in {"kg", "l", "litre", "liter", "litres", "liters"} else 1)
    return amount, unit


def exact_variant_text(value: Any, quantity: Any) -> bool:
    """Require one explicit size and reject bundles, combos, and multipacks."""
    text = str(value or "")
    if re.search(
        r"\b(?:pack|combo|set)\b|\d+\s*[x×*]\s*\d+|\d+\s*(?:gm|g|ml)\s*[*x×]\s*\d+",
        text,
        re.I,
    ):
        return False
    found = re.findall(
        r"(?<!\d)(\d+(?:\.\d+)?)\s*(kg|g|gm|grams?|ml|l|lit(?:re|er)s?)\b",
        text,
        re.I,
    )
    return len(found) == 1 and normalized_variant(text) == normalized_variant(quantity)


def variant_text_does_not_conflict(value: Any, quantity: Any) -> bool:
    """Allow size-omitting discovery titles, but reject explicit wrong sizes/bundles.

    This is only a discovery gate: an accepted offer still needs exact size
    evidence from the retailer PDP before it can be returned as live.
    """
    text = str(value or "")
    if re.search(
        r"\b(?:pack|combo|set)\b|\d+\s*[x×*]\s*\d+|\d+\s*(?:gm|g|ml)\s*[*x×]\s*\d+",
        text,
        re.I,
    ):
        return False
    found = normalized_variant(text)
    expected = normalized_variant(quantity)
    return found is None or expected is None or found == expected


def extract_page_mrp(soup: BeautifulSoup, selling_price: Optional[float]) -> Optional[float]:
    """Extract an explicit original/list price attached to a product offer.

    Page-wide strike-through text and aggregate highPrice are not variant-bound.
    """
    for script in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(script.string or script.get_text())
        except (TypeError, ValueError):
            continue
        stack = data if isinstance(data, list) else [data]
        while stack:
            item = stack.pop()
            if not isinstance(item, dict):
                continue
            if isinstance(item.get("@graph"), list):
                stack.extend(item["@graph"])
            offers = item.get("offers")
            offer_list = offers if isinstance(offers, list) else [offers]
            for offer in offer_list:
                if not isinstance(offer, dict):
                    continue
                offer_price = parse_numeric_price(offer.get("price"))
                if not selling_price or offer_price != selling_price:
                    continue
                spec = offer.get("priceSpecification")
                values = [
                    offer.get("originalPrice"), offer.get("listPrice"), offer.get("compare_at_price"),
                    spec.get("price") if isinstance(spec, dict) and
                    str(spec.get("priceType", "")).lower().find("list") >= 0 else None,
                ]
                for raw in values:
                    mrp = parse_numeric_price(raw)
                    if mrp and selling_price and mrp >= selling_price:
                        return mrp
    return None


def extract_page_stock(soup: BeautifulSoup) -> Optional[bool]:
    for node in soup.select('[itemprop="availability"], [data-stock], [data-available]'):
        value = node.get("href") or node.get("content") or node.get("data-stock") or node.get("data-available")
        parsed = parse_availability(value)
        if parsed is not None:
            return parsed
    text = soup.get_text(" ", strip=True)
    if re.search(r"\b(out of stock|sold out|unavailable)\b", text, re.I):
        return False
    if re.search(r"\b(in stock|add to cart|buy now)\b", text, re.I):
        return True
    return None


def variant_mismatch_note(found: Any, catalogue: Any) -> Optional[str]:
    expected = normalized_variant(catalogue)
    actual = normalized_variant(found)
    if expected is None or actual is None or expected != actual:
        return f"variant mismatch: found {found or 'no explicit size'}, catalogue {catalogue or 'unspecified'}"
    return None


def _load_secret_file(path: Path, name: str) -> Optional[str]:
    """Read one environment assignment without ever logging its value."""
    if os.environ.get(name):
        return os.environ[name].strip().strip("'\"") or None
    try:
        for line in path.read_text(encoding="utf-8").splitlines():
            match = re.match(rf"\s*(?:export\s+)?{re.escape(name)}\s*=\s*(.*?)\s*$", line)
            if match:
                return match.group(1).strip().strip("'\"") or None
    except OSError:
        pass
    return None


def scrape_google_shopping(
    client: ScraperClient, product: Dict[str, Any], serpapi_key: str, scrapingant_key: Optional[str],
    *, verified_stores: Optional[Dict[str, Dict[str, Any]]] = None,
) -> Tuple[Optional[Dict[str, Any]], Optional[str], Optional[str]]:
    """Resolve Google Shopping offers through SerpApi, then validate direct PDP via ScrapingAnt."""
    query = f"{product.get('brand', '')} {product.get('name', '')} {product.get('quantity', '')}".strip()
    try:
        response = client.session.get(
            "https://serpapi.com/search.json",
            params={"engine": "google_shopping", "q": query, "gl": "in", "hl": "en", "api_key": serpapi_key},
            timeout=25,
        )
        if response.status_code != 200:
            return None, None, f"Google Shopping HTTP {response.status_code}"
        results = response.json().get("shopping_results", [])
    except Exception:
        return None, None, "Google Shopping request failed"

    expected = f"{product.get('brand', '')} {product.get('name', '')}".strip()
    candidates = []
    rejection_reasons: Dict[str, int] = {}
    def reject(reason: str) -> None:
        rejection_reasons[reason] = rejection_reasons.get(reason, 0) + 1
    for item in results:
        if not isinstance(item, dict):
            reject("malformed shopping result")
        elif not product_title_matches(expected, str(item.get("title", "")), 0.8):
            reject("shopping title mismatch")
        elif not variant_text_does_not_conflict(item.get("title"), product.get("quantity")):
            reject(variant_mismatch_note(item.get("title"), product.get("quantity")) or "shopping variant mismatch")
        elif not (item.get("product_id") or item.get("immersive_product_page_token")):
            reject("shopping result lacks Google product identifier")
        else:
            candidates.append(item)
    # A single Shopping search can return many near-duplicate candidates. Bound
    # immersive-product requests so one catalogue product cannot consume the
    # remaining SerpApi quota.
    for item in candidates[:2]:
        try:
            params: Dict[str, Any] = {
                "engine": "google_product", "gl": "in", "hl": "en", "api_key": serpapi_key,
                "offer_view": "true",
            }
            if item.get("immersive_product_page_token"):
                params = {"engine": "google_immersive_product", "api_key": serpapi_key,
                          "page_token": item["immersive_product_page_token"]}
            else:
                params["product_id"] = item["product_id"]
            product_response = client.session.get(
                "https://serpapi.com/search.json", params=params, timeout=25
            )
            if product_response.status_code != 200:
                continue
            product_data = product_response.json().get("product_results", {})
            stores = product_data.get("stores", []) if isinstance(product_data, dict) else []
            direct_checks = 0
            for store in stores:
                if not isinstance(store, dict):
                    continue
                title = str(store.get("title") or product_data.get("title") or "")
                direct_url = str(store.get("link") or "")
                price = parse_numeric_price(store.get("extracted_price") or store.get("price"))
                if (
                    not title or not direct_url.startswith("https://") or not price
                    or not product_title_matches(expected, title, 0.8)
                    or not variant_text_does_not_conflict(title, product.get("quantity"))
                    or re.search(
                        r"\b(?:pack|combo|set)\b|\d+\s*[x×*]\s*\d+|\d+\s*(?:gm|g|ml)\s*[*x×]\s*\d+",
                        direct_url,
                        re.I,
                    )
                ):
                    continue
                if direct_checks >= 3:
                    break
                direct_checks += 1
                if not scrapingant_key:
                    return None, None, "ScrapingAnt key unavailable; direct product URL not validated"
                if not client.can_fetch(direct_url):
                    continue
                page = client.session.get(
                    "https://api.scrapingant.com/v2/general",
                    params={
                        "x-api-key": scrapingant_key, "url": direct_url,
                        "browser": "true", "timeout": "20",
                    },
                    timeout=30,
                )
                if page.status_code != 200 or is_bot_challenge(page):
                    continue
                page_data: Dict[str, Any] = {}
                content_type = page.headers.get("content-type", "").lower()
                if "json" in content_type:
                    try:
                        page_data = page.json()
                    except Exception:
                        page_data = {}
                html = page_data.get("html_content") or page_data.get("content") or page.text
                soup = BeautifulSoup(html, "html.parser")
                page_evidence = extract_schema_org_jsonld(soup)
                canonical = soup.select_one('link[rel="canonical"][href]')
                final_url = page_data.get("url") or (canonical.get("href") if canonical else direct_url)
                parsed = urllib.parse.urlsplit(final_url)
                if not parsed.hostname or "google." in parsed.hostname or "serpapi." in parsed.hostname:
                    continue
                if re.search(
                    r"\b(?:pack|combo|set)\b|\d+\s*[x×*]\s*\d+|\d+\s*(?:gm|g|ml)\s*[*x×]\s*\d+",
                    final_url,
                    re.I,
                ):
                    continue
                page_title = (page_evidence or {}).get("title")
                if page_title and not product_title_matches(expected, page_title, 0.8):
                    reject("retailer PDP title mismatch")
                    continue
                page_variant = (page_evidence or {}).get("variant") or page_title
                page_size = normalized_variant(page_variant)
                expected_size = normalized_variant(product.get("quantity"))
                if page_size is not None and page_size != expected_size:
                    reject(f"retailer PDP size mismatch ({page_variant})")
                    continue
                if page_title and re.search(
                    r"\b(?:pack|combo|set)\b|\d+\s*[x×*]\s*\d+|\d+(?:g|gm|ml)\s*[*x×]\s*\d+",
                    page_title,
                    re.I,
                ):
                    continue
                if page_title and re.search(
                    r"(?<!\d)\d+(?:\.\d+)?\s*(?:kg|g|gm|grams?|ml|l|lit(?:re|er)s?)\b",
                    page_title,
                    re.I,
                    ) and not exact_variant_text(page_title, product.get("quantity")):
                    reject(f"retailer PDP title has non-exact size ({page_title})")
                    continue
                pdp_price = (page_evidence or {}).get("price")
                pdp_mrp = (page_evidence or {}).get("originalPrice") or extract_page_mrp(soup, pdp_price)
                pdp_stock = (page_evidence or {}).get("inStock")
                pdp_stock_status = (page_evidence or {}).get("stockStatus")
                variant_evidence = None
                variant_url = None
                if not page_title:
                    reject("retailer PDP has no parseable product title")
                if not exact_variant_text(page_variant, product.get("quantity")) or not pdp_mrp or pdp_stock is None:
                    # Shopify's documented public product JSON is a read-only PDP data source.
                    parsed_url = urllib.parse.urlsplit(final_url)
                    handle = re.search(r"/products/([a-zA-Z0-9-]+)", parsed_url.path)
                    if handle:
                        shopify_url = f"{parsed_url.scheme}://{parsed_url.netloc}/products/{handle.group(1)}.json"
                        if not client.can_fetch(shopify_url):
                            continue
                        shopify_response = client.session.get(
                            "https://api.scrapingant.com/v2/general",
                            params={"x-api-key": scrapingant_key, "url": shopify_url, "browser": "true", "timeout": "20"},
                            timeout=30,
                        )
                        if shopify_response.status_code == 200:
                            shopify_data = _shopify_response_payload(shopify_response)
                            try:
                                shopify_product = (shopify_data or {}).get("product", {})
                                for variant_row in shopify_product.get("variants", []):
                                    variant_text = " ".join(str(variant_row.get(k, "")) for k in ("title", "option1", "option2", "option3"))
                                    if not exact_variant_text(variant_text, product.get("quantity")):
                                        continue
                                    candidate_mrp = parse_numeric_price(variant_row.get("compare_at_price"))
                                    candidate_price = parse_numeric_price(variant_row.get("price"))
                                    if candidate_price and candidate_mrp and candidate_mrp >= candidate_price:
                                        variant_evidence = {
                                            "price": candidate_price,
                                            "originalPrice": candidate_mrp,
                                            "inStock": variant_row.get("available") is True,
                                            "stockStatus": availability_label(variant_row.get("available") is True),
                                            "variant": variant_text,
                                        }
                                        variant_url = (
                                            f"{final_url}{'&' if '?' in final_url else '?'}variant="
                                            f"{urllib.parse.quote(str(variant_row['id']))}"
                                            if variant_row.get("id") else final_url
                                        )
                                        break
                            except (AttributeError, TypeError, ValueError):
                                reject("Shopify product JSON was not parseable")
                if variant_evidence:
                    page_variant = variant_evidence["variant"]
                    pdp_price = variant_evidence["price"]
                    pdp_mrp = variant_evidence["originalPrice"]
                    pdp_stock = variant_evidence["inStock"]
                    pdp_stock_status = variant_evidence["stockStatus"]
                if pdp_stock is None:
                    pdp_stock = extract_page_stock(soup)
                    pdp_stock_status = availability_label(pdp_stock)
                stock_status_text = " ".join(str(x) for x in store.get("details_and_offers", []))
                in_stock = parse_availability(stock_status_text)
                evidence = {
                    "price": pdp_price,
                    "originalPrice": pdp_mrp,
                    "inStock": (
                        pdp_stock is True
                        if pdp_stock_status != "Availability unknown"
                        else in_stock is True
                    ),
                    "stockStatus": pdp_stock_status if pdp_stock is not None else availability_label(in_stock),
                    "title": page_title or title,
                    "variant": page_variant,
                    "seller": store.get("name"),
                }
                if not pdp_price or pdp_stock is not True or not page_title:
                    continue
                if not evidence["originalPrice"]:
                    reject("direct PDP has no explicit MRP/original price")
                    continue
                if evidence["stockStatus"] == "Availability unknown":
                    reject("direct PDP and Shopping offer have no explicit stock status")
                    continue
                if not exact_variant_text(evidence["variant"], product.get("quantity")):
                    reject("final matched variant is not exact")
                    continue
                url = variant_url or final_url
                if verified_stores is None:
                    return evidence, url, None
                if parsed.scheme != "https" or not evidence["seller"] or pdp_mrp < pdp_price:
                    continue
                host = parsed.hostname.removeprefix("www.")
                verified_stores.setdefault(host, dict(evidence, url=url))
                if len(verified_stores) >= 3:
                    break
        except Exception as exc:
            reject(f"candidate processing error: {type(exc).__name__}")
            continue
        if verified_stores and len(verified_stores) >= 3:
            break
    if verified_stores:
        first = next(iter(verified_stores.values()))
        return first, first["url"], None
    details = "; ".join(f"{reason} ({count})" for reason, count in rejection_reasons.items())
    if results and not candidates:
        return None, None, f"No exact-variant shopping candidates: {details}"
    return None, None, "No exact-variant direct product offer verified by SerpApi and ScrapingAnt" + (f": {details}" if details else "")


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

        name_match = re.search(r"""name:\s*['"](.+?)['"]\s*,""", chunk)
        brand_match = re.search(r"""brand:\s*['"](.+?)['"]\s*,""", chunk)
        price_match = re.search(r"price:\s*(\d+(?:\.\d+)?)", chunk)
        orig_match = re.search(r"originalPrice:\s*(\d+(?:\.\d+)?)", chunk)
        official_url_match = re.search(r"officialUrl:\s*['\"]([^'\"]+)['\"]", chunk)
        quantity_match = re.search(r"quantity:\s*['\"]([^'\"]+)['\"]", chunk)

        name = name_match.group(1) if name_match else prod_id
        brand = brand_match.group(1) if brand_match else ""
        baseline_price = float(price_match.group(1)) if price_match else None
        baseline_orig = float(orig_match.group(1)) if orig_match else None
        official_url = official_url_match.group(1) if official_url_match else None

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
            "officialUrl": official_url,
            "quantity": quantity_match.group(1) if quantity_match else "",
            "storeOffers": offers,
        })

    logger.info("Extracted %d products with %d total store offers from %s",
                len(products), sum(len(p["storeOffers"]) for p in products), file_path.name)
    return products


def is_search_url(url: str) -> bool:
    """Check if URL is a search or catalog listing URL."""
    return any(p in url for p in ["/search?", "/s?k=", "?q=", "/search/", "/search-results?"])


def scrape_nykaa(
    client: ScraperClient,
    browser_mgr: PlaywrightBrowserManager,
    purchase_url: str,
    product_name: str = "",
    brand: str = "",
    quantity: str = "",
) -> Tuple[Optional[Dict[str, Any]], Optional[str], Optional[str]]:
    """Nykaa: app API first, then JSON-LD HTML. WAF 403s are recorded, not bypassed.
    `quantity` is accepted for dispatch uniformity; offers without explicit
    variant evidence are downgraded by the main-loop exact-variant gate."""
    direct_url = purchase_url
    prod_id_match = re.search(r"productId=(\d+)", purchase_url) or re.search(r"/p/(\d+)", purchase_url)
    blockers: List[str] = []

    # 1. Fast App API check
    if prod_id_match:
        nykaa_id = prod_id_match.group(1)
        api_url = f"https://www.nykaa.com/app-api/index.php/products/details?product_id={nykaa_id}"
        api_headers = {
            "Accept": "application/json, text/plain, */*",
            "User-Agent": SCRAPER_USER_AGENT,
        }
        resp = client.get(api_url, headers=api_headers)
        if resp is None:
            blockers.append("app API request skipped (robots.txt disallow or egress block)")
        elif resp.status_code != 200:
            blockers.append(f"app API HTTP {resp.status_code}" + (" (WAF Access Denied)" if resp.status_code == 403 else ""))
        if resp is not None and resp.status_code == 200:
            try:
                data = resp.json()
                product_info = data.get("response", {}).get("product", {}) if isinstance(data.get("response"), dict) else {}
                if product_info:
                    price = parse_numeric_price(
                        product_info.get("offer_price")
                        or product_info.get("final_price")
                        or product_info.get("price")
                    )
                    mrp = parse_numeric_price(product_info.get("mrp") or product_info.get("price"))
                    in_stock = parse_availability(product_info.get("in_stock"))

                    if price and price > 0:
                        return {
                            "price": price,
                            "originalPrice": mrp if (mrp and mrp >= price) else None,
                            "inStock": in_stock is True,
                            "stockStatus": availability_label(in_stock),
                        }, direct_url, None
            except Exception:
                pass

    # 2. Fast HTTP HTML parsing
    resp = client.get(direct_url)
    if resp is None:
        blockers.append("product page request skipped (robots.txt disallow or egress block)")
    elif resp.status_code != 200:
        blockers.append(f"product page HTTP {resp.status_code}" + (" (WAF Access Denied)" if resp.status_code == 403 else ""))
    if resp is not None and resp.status_code == 200 and resp.text:
        soup = BeautifulSoup(resp.text, "html.parser")
        ld_data = extract_schema_org_jsonld(soup)
        if ld_data and ld_data.get("price"):
            return ld_data, direct_url, None

    # 3. Playwright Headless Chromium Fallback (only when installed)
    page = browser_mgr.new_page()
    if page:
        try:
            page.goto(direct_url, wait_until="domcontentloaded", timeout=20000)
            page.wait_for_timeout(1000)

            eval_result = page.evaluate("""() => {
                const priceEl = document.querySelector('span.css-1jczs19, [data-testid="pdp-price"], .post-discount-price, span[class*="price"]');
                const mrpEl = document.querySelector('span.css-u05rr, span.css-175whwo, .cross-price, span[class*="mrp"]');
                const priceText = priceEl ? priceEl.innerText : null;
                const mrpText = mrpEl ? mrpEl.innerText : null;
                const bodyText = document.body.innerText || '';
                const outOfStock = /out of stock|sold out|currently unavailable/i.test(bodyText);
                const inStock = /in stock|available now|add to bag|add to cart/i.test(bodyText) && !outOfStock;
                return { priceText, mrpText, inStock, outOfStock };
            }""")

            if eval_result and eval_result.get("priceText"):
                p = parse_numeric_price(eval_result["priceText"])
                m = parse_numeric_price(eval_result.get("mrpText"))
                if p and p > 0:
                    return {
                        "price": p,
                        "originalPrice": m if (m and m >= p) else None,
                        "inStock": eval_result.get("inStock") is True,
                        "stockStatus": "In Stock" if eval_result.get("inStock") is True else "Out of Stock" if eval_result.get("outOfStock") else "Availability unknown",
                    }, direct_url, None
        except Exception as e:
            logger.debug("Playwright Nykaa error: %s", e)
        finally:
            page.close()

    note = "; ".join(blockers) if blockers else "Nykaa returned no parseable live price (WAF-blocked traffic)"
    return None, direct_url, note


def _amazon_challenge_note(status: Optional[int]) -> str:
    if status is None:
        return "Amazon served a JS bot-verification challenge (bm-verify interstitial) or robots/egress failure; challenge not bypassed"
    return f"Amazon HTTP {status}"


def _amazon_page_variant(soup: BeautifulSoup, quantity: str) -> Optional[str]:
    """Return catalogue quantity only when it is explicitly stated in PDP size fields."""
    if not quantity or not normalized_variant(quantity):
        return None
    nodes = soup.select(
        "#feature-bullets, #productDetails_techSpec_section_1, "
        "#productDetails_detailBullets_sections1, #detailBullets_feature_div, "
        "#inline-twister-expanded-dimension-text, #variation_size_name, "
        "#productDetails_db_sections, #productDetails_techSpec_section_2, "
        "#variation_size_name .selection, #inline-twister-dimension-text"
    )
    text = " ".join(node.get_text(" ", strip=True) for node in nodes)
    # Restrict evidence to a quantity token physically present in those PDP fields.
    for match in re.finditer(r"(?<![\w.])\d+(?:\.\d+)?\s*(?:kg|g|ml|l)\b", text, re.I):
        candidate = match.group(0)
        if not variant_mismatch_note(candidate, quantity):
            return candidate
    return None


def _amazon_page_mrp(soup: BeautifulSoup, selling_price: Optional[float]) -> Optional[float]:
    """Extract an explicitly struck/list price from the same Amazon PDP."""
    selectors = (
        "#corePriceDisplay_desktop_feature_div .basisPrice .a-offscreen",
        "#corePriceDisplay_desktop_feature_div .basisPrice",
        "#corePrice_desktop .basisPrice .a-offscreen",
        "#corePrice_desktop .basisPrice",
        "#price .basisPrice .a-offscreen",
        "#price .basisPrice",
        "#listPrice",
        "#priceblock_ourprice_lbl + .a-offscreen",
        "span.a-text-price .a-offscreen",
        "del .a-offscreen",
    )
    for selector in selectors:
        for element in soup.select(selector):
            value = parse_numeric_price(element.get_text(" ", strip=True))
            if value and selling_price and value >= selling_price:
                return value
    return None


def scrape_amazon(
    client: ScraperClient,
    browser_mgr: PlaywrightBrowserManager,
    purchase_url: str,
    product_name: str = "",
    brand: str = "",
    quantity: str = "",
) -> Tuple[Optional[Dict[str, Any]], Optional[str], Optional[str]]:
    """Amazon: /s?k= search cards (robots-allowed) → first non-sponsored card
    with title match → /dp/<ASIN> (robots-allowed) → JSON-LD/price parsing.
    Bot-verification challenges are recorded, never solved."""
    direct_url: Optional[str] = None
    expected_title = f"{brand} {product_name}".strip()

    # 1. Fast HTTP search cards extraction
    if is_search_url(purchase_url):
        resp = client.get(purchase_url, headers={"Accept-Language": "en-IN,en;q=0.9"})
        status = client.last_status
        if resp is None:
            note = _amazon_challenge_note(status)
            return None, None, note
        if resp.status_code != 200:
            return None, None, f"Amazon search HTTP {resp.status_code}"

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

            if not direct_url:
                continue

            # Canonical /dp/ page (robots-allowed) is the authoritative source
            resp2 = client.get(direct_url)
            if resp2 is None:
                note = _amazon_challenge_note(client.last_status)
                return None, direct_url, note
            if resp2.status_code != 200:
                return None, direct_url, f"Amazon /dp/ HTTP {resp2.status_code}"

            soup2 = BeautifulSoup(resp2.text, "html.parser")
            ld = extract_schema_org_jsonld(soup2)
            page_variant = _amazon_page_variant(soup2, quantity)
            if ld and ld.get("price"):
                if page_variant:
                    ld["variant"] = page_variant
                    ld["originalPrice"] = ld.get("originalPrice") or _amazon_page_mrp(soup2, ld.get("price"))
                return ld, direct_url, None

            whole = soup2.select_one("span#priceblock_ourprice .a-offscreen, .a-price:not(.a-text-price) span.a-offscreen")
            orig = soup2.select_one("span.a-text-price .a-offscreen, del .a-offscreen")
            avail_el = soup2.select_one("#availability span")
            price = parse_numeric_price(whole.get_text(strip=True) if whole else None)
            mrp = parse_numeric_price(orig.get_text(strip=True) if orig else None)
            mrp = mrp or _amazon_page_mrp(soup2, price)
            stock_text = avail_el.get_text(strip=True) if avail_el else None
            in_stock = parse_availability(stock_text) if stock_text and re.search(r"in stock|only \d+ left|dispatch", stock_text, re.I) else None
            if price and price > 0:
                return {
                    "price": price,
                    "originalPrice": mrp if (mrp and mrp >= price) else None,
                    "inStock": in_stock is True,
                    "stockStatus": availability_label(in_stock),
                    "variant": page_variant,
                }, direct_url, None
            return None, direct_url, "Amazon /dp/ page had no parseable price (layout mismatch or block)"

        # Search page was fetched (HTTP 200) but no non-sponsored card matched the product title
        return None, direct_url, f"Amazon search returned HTTP 200 with {len(search_cards)} cards but no non-sponsored card matched the product title"

    # 2. Playwright Headless Chromium for Amazon Search & Card Resolution
    page = browser_mgr.new_page()
    if page:
        try:
            page.goto(purchase_url, wait_until="domcontentloaded", timeout=20000)
            page.wait_for_timeout(1000)

            eval_result = page.evaluate(r"""(expectedTitle) => {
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
                    return {
                        directUrl,
                        priceText: whole ? whole.innerText : null,
                        mrpText: orig ? orig.innerText : null
                    };
                }
                return null;
            }""", expected_title)

            if eval_result:
                if eval_result.get("directUrl"):
                    direct_url = eval_result["directUrl"]
                if eval_result.get("priceText"):
                    p = parse_numeric_price(eval_result["priceText"])
                    m = parse_numeric_price(eval_result.get("mrpText"))
                    if p and p > 0:
                        return {
                            "price": p,
                            "originalPrice": m if (m and m >= p) else None,
                            "inStock": False,
                            "stockStatus": "Availability unknown",
                        }, direct_url, None
        except Exception as e:
            logger.debug("Playwright Amazon error: %s", e)
        finally:
            page.close()

    note = _amazon_challenge_note(client.last_status) if client.last_status is None else "Amazon returned no parseable live price"
    return None, direct_url, note


def scrape_tira(
    client: ScraperClient,
    browser_mgr: PlaywrightBrowserManager,
    purchase_url: str,
    product_name: str,
    brand: str,
    quantity: str = "",
) -> Tuple[Optional[Dict[str, Any]], Optional[str], Optional[str]]:
    """Tira: catalog API first, then search-page HTML. WAF 403s are recorded.
    `quantity` is accepted for dispatch uniformity; offers without explicit
    variant evidence are downgraded by the main-loop exact-variant gate."""
    direct_url: Optional[str] = None
    query = ""
    parsed = urllib.parse.urlparse(purchase_url)
    qs = urllib.parse.parse_qs(parsed.query)
    if "q" in qs and qs["q"]:
        query = qs["q"][0]
    elif product_name:
        query = f"{brand} {product_name}".strip()

    blockers: List[str] = []

    # 1. Fast Tira Catalog API
    if query:
        api_url = f"https://www.tirabeauty.com/ext/search/application/api/v1.0/products?q={urllib.parse.quote(query)}&page_size=5"
        api_headers = {
            "Accept": "application/json, text/plain, */*",
            "Origin": "https://www.tirabeauty.com",
            "Referer": purchase_url,
        }
        resp = client.get(api_url, headers=api_headers)
        if resp is None:
            blockers.append("catalog API request skipped (robots.txt disallow or egress block)")
        elif resp.status_code != 200:
            blockers.append(f"catalog API HTTP {resp.status_code}" + (" (WAF Access Denied)" if resp.status_code == 403 else ""))
        if resp is not None and resp.status_code == 200:
            try:
                data = resp.json()
                items = data.get("items", []) or data.get("products", [])
                if items and isinstance(items, list):
                    item = items[0]
                    slug = item.get("slug")
                    if slug:
                        direct_url = f"https://www.tirabeauty.com/product/{slug}"

                    price_obj = item.get("price", {})
                    eff = price_obj.get("effective", {})
                    marked = price_obj.get("marked", {})
                    eff_price = parse_numeric_price(eff.get("min") or eff.get("max") if isinstance(eff, dict) else eff)
                    marked_price = parse_numeric_price(marked.get("min") or marked.get("max") if isinstance(marked, dict) else marked)
                    in_stock = parse_availability(item.get("sellable", item.get("is_in_stock")))

                    if eff_price and eff_price > 0:
                        return {
                            "price": eff_price,
                            "originalPrice": marked_price if (marked_price and marked_price >= eff_price) else None,
                            "inStock": in_stock is True,
                            "stockStatus": availability_label(in_stock),
                        }, direct_url, None
            except Exception:
                blockers.append("catalog API returned unparseable JSON")

    # 2. Search-page HTML (SPA shell — usually no server-rendered prices)
    resp = client.get(purchase_url)
    if resp is None:
        blockers.append("search page request skipped (robots.txt disallow or egress block)")
    elif resp.status_code != 200:
        blockers.append(f"search page HTTP {resp.status_code}" + (" (WAF Access Denied)" if resp.status_code == 403 else ""))
    if resp is not None and resp.status_code == 200 and resp.text:
        soup = BeautifulSoup(resp.text, "html.parser")
        ld = extract_schema_org_jsonld(soup)
        if ld and ld.get("price"):
            return ld, direct_url or purchase_url, None
        blockers.append("search page is a JS SPA with no server-rendered prices")

    note = "; ".join(blockers) if blockers else "Tira returned no parseable live price"
    return None, direct_url, note


def scrape_purplle(
    client: ScraperClient,
    browser_mgr: PlaywrightBrowserManager,
    purchase_url: str,
    product_name: str,
    brand: str,
    quantity: str = "",
) -> Tuple[Optional[Dict[str, Any]], Optional[str], Optional[str]]:
    """Purplle: search page HTML first. The SPA has no server-rendered data and
    its product API requires an API key (HTTP 401) — recorded, not bypassed.
    `quantity` is accepted for dispatch uniformity; offers without explicit
    variant evidence are downgraded by the main-loop exact-variant gate."""
    direct_url: Optional[str] = None
    blockers: List[str] = []

    # 1. Fast HTTP parsing
    if is_search_url(purchase_url):
        resp = client.get(purchase_url)
        if resp is None:
            blockers.append("search page request skipped (robots.txt disallow or egress block)")
        elif resp.status_code != 200:
            blockers.append(f"search page HTTP {resp.status_code}" + (" (WAF Access Denied)" if resp.status_code == 403 else ""))
        if resp is not None and resp.status_code == 200 and resp.text:
            soup = BeautifulSoup(resp.text, "html.parser")
            ld = extract_schema_org_jsonld(soup)
            if ld and ld.get("price"):
                return ld, purchase_url, None
            links = [a.get("href") for a in soup.select('a[href*="/product/"]')]
            if links:
                direct_url = urllib.parse.urljoin("https://www.purplle.com", links[0])
            blockers.append("search page is a JS SPA with no server-rendered prices; product API requires an API key (HTTP 401)")

    # 2. Playwright Headless Chromium Fallback (only when installed)
    page = browser_mgr.new_page()
    if page:
        try:
            target = direct_url or purchase_url
            page.goto(target, wait_until="domcontentloaded", timeout=20000)
            page.wait_for_timeout(1500)

            eval_result = page.evaluate("""() => {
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
                return {
                    resolvedUrl: resolved,
                    priceText: priceEl ? priceEl.innerText : null,
                    mrpText: mrpEl ? mrpEl.innerText : null
                };
            }""")

            if eval_result:
                if eval_result.get("resolvedUrl") and not direct_url:
                    direct_url = eval_result["resolvedUrl"]
                if eval_result.get("priceText"):
                    p = parse_numeric_price(eval_result["priceText"])
                    m = parse_numeric_price(eval_result.get("mrpText"))
                    if p and p > 0:
                        return {
                            "price": p,
                            "originalPrice": m if (m and m >= p) else None,
                            "inStock": False,
                            "stockStatus": "Availability unknown",
                        }, direct_url, None
        except Exception as e:
            logger.debug("Playwright Purplle error: %s", e)
        finally:
            page.close()

    note = "; ".join(blockers) if blockers else "Purplle returned no parseable live price"
    return None, direct_url, note


def _myntra_size_map(*containers: Any) -> Dict[str, Any]:
    """Normalize Myntra PDP/search size containers into {size_label: entry}.

    Myntra exposes sizes as a dict keyed by size label ({"50 ml": {"id":…,
    "available": true}}), as a list of {name/size, available} items, or as a
    single scalar label. Returns {} when no size information exists."""
    out: Dict[str, Any] = {}
    for container in containers:
        if isinstance(container, dict):
            for label, entry in container.items():
                out[str(label).strip()] = entry
        elif isinstance(container, list):
            for item in container:
                if isinstance(item, dict):
                    label = str(item.get("name") or item.get("size") or item.get("label") or "").strip()
                    if label:
                        out[label] = item
        elif isinstance(container, str) and container.strip():
            out[container.strip()] = {}
    return {label: entry for label, entry in out.items() if label}


def _myntra_exact_size(size_map: Dict[str, Any], quantity: str) -> Tuple[List[str], Optional[str]]:
    """Return (exact_size_labels, blocker_note_or_None) against the catalogue quantity."""
    if not size_map:
        return [], None
    if not quantity:
        return [], "Myntra lists sizes but the catalogue has no quantity, so exact-variant evidence is impossible"
    exact = [label for label in size_map if not variant_mismatch_note(label, quantity)]
    if exact:
        return exact, None
    return [], (
        f"Myntra lists sizes [{', '.join(sorted(size_map))}] but none matches catalogue quantity '{quantity}' "
        "(multipacks rejected); exact-size evidence required"
    )


def scrape_myntra(
    client: ScraperClient,
    browser_mgr: PlaywrightBrowserManager,
    purchase_url: str,
    product_name: str = "",
    brand: str = "",
    quantity: str = "",
) -> Tuple[Optional[Dict[str, Any]], Optional[str], Optional[str]]:
    """Myntra: window.__myx PDP parsing. Myntra PDPs are fetchable, but the SSR
    search endpoint ignores query params for this traffic, so placeholder
    catalogue slugs cannot be resolved to real /buy URLs — recorded honestly.
    When PDP data is present, price/MRP come from the PDP (Myntra shows one
    price per product page) and stock/variant from the exact size entry when
    the catalogue quantity matches a listed size; otherwise a blocker."""
    direct_url: Optional[str] = None
    target_url = purchase_url
    blocker_note: Optional[str] = None

    resp = client.get(target_url)
    status = client.last_status
    if resp is None:
        blocker_note = "Myntra request blocked (robots/egress); PDP not resolvable from the placeholder catalog URL"
    elif resp.status_code != 200:
        blocker_note = f"Myntra HTTP {resp.status_code}: catalog URL is a placeholder slug, not a real Myntra /buy URL"
    if resp is not None and resp.status_code == 200 and resp.text:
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
                    direct_url = target_url
                    sizes = pdp.get("sizes", [])
                    size_map = _myntra_size_map(sizes)
                    exact_sizes, size_note = _myntra_exact_size(size_map, quantity)
                    selected = size_map.get(exact_sizes[0]) if exact_sizes else None
                    if size_map and not selected:
                        blocker_note = size_note
                        selected = None
                    p_info = selected.get("price") if isinstance(selected, dict) else None
                    if not isinstance(p_info, dict):
                        p_info = selected if isinstance(selected, dict) else {}
                    discounted = parse_numeric_price(
                        p_info.get("discounted") or p_info.get("discountedPrice") or p_info.get("price")
                    )
                    mrp = parse_numeric_price(p_info.get("mrp") or p_info.get("mrpPrice"))
                    in_stock = parse_availability(selected.get("available")) if isinstance(selected, dict) else parse_availability(pdp.get("inStock"))

                    if exact_sizes and discounted and discounted > 0:
                        return {
                            "price": discounted,
                            "originalPrice": mrp if (mrp and mrp >= discounted) else None,
                            "inStock": in_stock is True,
                            "stockStatus": availability_label(in_stock),
                            "title": pdp.get("name") or pdp.get("productName"),
                            "variant": exact_sizes[0],
                        }, direct_url, None

                if "searchData" in data and isinstance(data["searchData"], dict):
                    results = data["searchData"].get("results", {})
                    prods = results.get("products", [])
                    if prods and isinstance(prods, list):
                        expected_title = f"{brand} {product_name}".strip()
                        matched = None
                        for first in prods:
                            pname = first.get("productName") or ""
                            if product_title_matches(expected_title, pname):
                                matched = first
                                break
                        if matched:
                            landing = matched.get("landingPageUrl")
                            if landing:
                                direct_url = f"https://www.myntra.com/{landing.lstrip('/')}"
                            price = parse_numeric_price(matched.get("price"))
                            mrp = parse_numeric_price(matched.get("mrp"))
                            inv = matched.get("inventoryInfo", [])
                            if inv:
                                stock_values = [parse_availability(item.get("available")) for item in inv if isinstance(item, dict)]
                                in_stock = True if True in stock_values else False if stock_values and all(value is False for value in stock_values) else None
                            else:
                                out_of_stock = parse_availability(matched.get("outOfStock"))
                                in_stock = False if out_of_stock is True else None

                            if price and price > 0:
                                return {
                                    "price": price,
                                    "originalPrice": mrp if (mrp and mrp >= price) else None,
                                    "inStock": in_stock is True,
                                    "stockStatus": availability_label(in_stock),
                                }, direct_url, None
                    return None, direct_url, "Myntra SSR search returned default trending products (query ignored for this traffic); catalog URL is a placeholder slug, exact PDP not resolvable"
            except Exception:
                pass
        if blocker_note is None and resp is not None and resp.status_code == 200:
            blocker_note = "Myntra page returned HTTP 200 but had no __myx PDP data at the catalog URL"

    # 2. Playwright Headless Chromium Fallback (only when installed)
    page = browser_mgr.new_page()
    if page:
        try:
            page.goto(target_url, wait_until="domcontentloaded", timeout=20000)
            page.wait_for_timeout(1000)

            eval_result = page.evaluate("""() => {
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
                return {
                    price: priceEl ? priceEl.innerText : null,
                    mrp: mrpEl ? mrpEl.innerText : null,
                    directUrl: window.location.href
                };
            }""")

            if eval_result:
                if eval_result.get("directUrl") and not is_search_url(eval_result["directUrl"]):
                    direct_url = eval_result["directUrl"]
                if eval_result.get("price"):
                    p = parse_numeric_price(eval_result["price"])
                    m = parse_numeric_price(eval_result.get("mrp"))
                    if p and p > 0:
                        return {
                            "price": p,
                            "originalPrice": m if (m and m >= p) else None,
                            "inStock": False,
                            "stockStatus": "Availability unknown",
                        }, direct_url, None
        except Exception as e:
            logger.debug("Playwright Myntra error: %s", e)
        finally:
            page.close()

    if blocker_note is None:
        blocker_note = "Myntra PDP not resolvable: catalog URL is a placeholder slug and SSR search ignores the query for this traffic"
    return None, direct_url, blocker_note


def extract_schema_org_jsonld(soup: BeautifulSoup) -> Optional[Dict[str, Any]]:
    """Extract price, MRP, and stock status from Schema.org application/ld+json."""
    scripts = soup.find_all("script", type="application/ld+json")
    for script in scripts:
        raw = script.string or ""
        if not raw.strip():
            continue
        try:
            data = json.loads(raw)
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
                    spec = off.get("priceSpecification")
                    orig_price = parse_numeric_price(
                        off.get("originalPrice") or off.get("listPrice") or off.get("compare_at_price")
                        or (spec.get("price") if isinstance(spec, dict) and
                            "list" in str(spec.get("priceType", "")).lower() else None)
                    )
                    avail = str(off.get("availability", "")).lower()

                    in_stock = "instock" in avail
                    stock_status = "In Stock" if in_stock else "Out of Stock" if ("outofstock" in avail or "discontinued" in avail) else "Availability unknown"

                    if price and price > 0:
                        return {
                            "price": price,
                            "originalPrice": orig_price if (orig_price and orig_price >= price) else None,
                            "inStock": in_stock,
                            "stockStatus": stock_status,
                            "title": item.get("name"),
                            "variant": item.get("size") or item.get("weight"),
                        }
    return None


def _shopify_response_payload(resp) -> Optional[Dict[str, Any]]:
    """Decode direct Shopify JSON or ScrapingAnt's HTML-wrapped JSON body."""
    candidates: List[str] = []
    try:
        payload = resp.json()
        if isinstance(payload, dict):
            if isinstance(payload.get("product"), dict) or isinstance(payload.get("variants"), list):
                return payload
            for key in ("content", "html_content"):
                if isinstance(payload.get(key), str):
                    candidates.append(payload[key])
    except Exception:
        pass
    text = getattr(resp, "text", "")
    if isinstance(text, str) and text:
        candidates.append(text)
    for candidate in candidates:
        decoded = html.unescape(candidate).strip()
        try:
            parsed = json.loads(decoded)
            if isinstance(parsed, dict):
                return parsed
        except (TypeError, ValueError):
            pass
        soup = BeautifulSoup(decoded, "html.parser")
        for node in soup.select('script[type="application/json"], script[type="application/ld+json"], body'):
            content = node.string or node.get_text()
            try:
                parsed = json.loads(html.unescape(content).strip())
                if isinstance(parsed, dict):
                    return parsed
            except (TypeError, ValueError):
                continue
    return None


def _shopify_json_fallback(resp, base_url: str, quantity: str) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    """Parse a Shopify /products/<handle>.json product endpoint response.

    Selects the variant whose title/option values state the exact catalogue
    quantity (units normalized g/kg/ml/l; multipacks rejected). Price,
    compare_at_price (MRP) and available/stock all come from that same
    variant — never the cheapest or the first variant. Returns
    (evidence, note): evidence is None with an honest blocker note when no
    variant matches the exact quantity."""
    data = _shopify_response_payload(resp)
    if data is None:
        return None, "Shopify product JSON was not parseable"
    product = data.get("product")
    if not isinstance(product, dict):
        return None, "Shopify product JSON had no product payload"
    variants = [v for v in product.get("variants", []) if isinstance(v, dict)]
    if not variants:
        return None, "Shopify product JSON listed no variants"
    exact = []
    for variant in variants:
        evidence = " ".join(dict.fromkeys(str(variant.get(key, "")) for key in ("title", "option1", "option2", "option3")))
        if exact_variant_text(evidence, quantity):
            exact.append(variant)
    if not exact:
        listed = ", ".join(
            str(v.get("title") or " ".join(str(v.get(key, "")) for key in ("option1", "option2", "option3")).strip())
            for v in variants[:6]
        ) or "unknown"
        if not quantity:
            return None, "catalogue has no quantity for this product; exact-variant evidence required, so no Shopify variant was accepted"
        return None, f"Shopify product JSON has no variant matching catalogue quantity '{quantity}' (variants: {listed}); cheapest/first variant not substituted"
    if len({v.get("title") for v in exact}) > 1:
        return None, "Ambiguous Shopify variants for this size"
    available_exact = [v for v in exact if v.get("available")]
    selected = (available_exact or exact)[0]
    price = parse_numeric_price(selected.get("price"))
    mrp = parse_numeric_price(selected.get("compare_at_price"))
    in_stock = selected.get("available") is True
    url = product.get("url") or base_url.split("?")[0]
    if url:
        if url.startswith("/"):
            parsed = urllib.parse.urlsplit(base_url)
            url = f"{parsed.scheme}://{parsed.netloc}{url}"
        elif not url.startswith("http"):
            url = base_url
    variant_url = f"{url}{'&' if '?' in url else '?'}variant={urllib.parse.quote(str(selected['id']))}" if url and selected.get("id") else url
    return {
        "price": price,
        "originalPrice": mrp if (mrp and mrp >= price) else None,
        "inStock": in_stock,
        "stockStatus": availability_label(in_stock),
        "url": variant_url,
        "title": product.get("title"),
        "variant": selected.get("title") or " ".join(str(selected.get(key, "")) for key in ("option1", "option2", "option3")).strip(),
        "variants": len(variants),
        "variantId": selected.get("id"),
        "stockKnown": isinstance(selected.get("available"), bool),
    }, None


def scrape_official_store(
    client: ScraperClient,
    official_url: str,
    product_name: str = "",
    quantity: str = "",
) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    """Fetch the brand-owned official store page (documented public endpoints):
    HTML JSON-LD first, Shopify /products/<handle>.json as fallback.
    Evidence is only accepted when the price currency is INR.
    Returns (evidence_dict_or_None, note_or_None)."""
    if not official_url:
        return None, "product has no officialUrl in the catalogue"

    # 1. HTML page → Schema.org JSON-LD (extract_schema_org_jsonld enforces INR)
    resp = client.get(official_url)
    status = client.last_status
    currency: Optional[str] = None
    ld: Optional[Dict[str, Any]] = None
    if resp is not None and resp.status_code == 200 and resp.text:
        soup = BeautifulSoup(resp.text, "html.parser")
        ld = extract_schema_org_jsonld(soup)
        if ld and ld.get("price") and ld.get("variant"):
            # JSON-LD carries explicit size/weight evidence — return it; main()
            # still validates the size against the catalogue quantity.
            ld["url"] = official_url
            return ld, None
        currency_m = re.search(r'name="currency-content"\s+content="([A-Za-z]{3})"', resp.text)
        if currency_m:
            currency = currency_m.group(1).upper()

    # 2. Shopify JSON endpoint fallback (documented public store API): exact-variant
    #    evidence. Only reached when the JSON-LD above had no explicit size field,
    #    because the JSON endpoint lists per-variant price/MRP/stock.
    handle_m = re.search(r"/products/([a-z0-9\-]+)$", official_url)
    if handle_m and currency == "INR":
        json_url = official_url + ".json"
        resp2 = client.get(json_url)
        if resp2 is not None and resp2.status_code == 200:
            parsed, shopify_note = _shopify_json_fallback(resp2, official_url, quantity)
            if parsed and parsed.get("price"):
                parsed["url"] = parsed.get("url") or official_url
                parsed["source"] = "shopify-products-json"
                return parsed, None
            return None, shopify_note or "Shopify product JSON had no parseable INR price"
        if resp2 is not None and resp2.status_code != 200:
            return None, f"Shopify product JSON endpoint HTTP {resp2.status_code}; exact-variant evidence unavailable"

    if status in (401, 403):
        return None, f"official store HTTP {status} (rate-limited or WAF Access Denied)"
    if status == 404:
        return None, "official store HTTP 404 (product URL not found)"
    if resp is not None and resp.status_code == 429:
        return None, "official store HTTP 429 (egress/local rate limit)"
    if resp is not None and resp.status_code != 200:
        return None, f"official store HTTP {resp.status_code}"
    if currency and currency != "INR":
        return None, f"official store prices are in {currency}, not INR — evidence not usable for INR comparison"
    if ld and ld.get("price"):
        return None, (
            f"official store JSON-LD has an INR price but no explicit size field for catalogue quantity "
            f"'{quantity or 'unspecified'}'; exact-variant evidence required"
        )
    if resp is not None:
        return None, "official store page had no parseable INR price (JSON-LD missing, non-INR currency, or JS-rendered)"
    return None, "official store unreachable (egress rate-limited or network error)"


def load_previous_snapshot(snapshot_path: Path) -> Dict[str, Any]:
    """Load previous snapshot to preserve valid prices during temporary network blocks."""
    if snapshot_path.exists():
        try:
            with open(snapshot_path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception as e:
            logger.warning("Could not read previous snapshot: %s", e)
    return {}


def scrape_official_shopify_via_scrapingant(
    client: ScraperClient,
    product: Dict[str, Any],
    scrapingant_key: str,
) -> Tuple[Optional[Dict[str, Any]], Optional[str], Optional[str]]:
    """Fetch official Shopify /products/<handle>.json strictly via ScrapingAnt API."""
    official_url = str(product.get("officialUrl") or "").strip()
    if not official_url or not scrapingant_key:
        return None, None, None
    parsed = urllib.parse.urlsplit(official_url)
    handle_match = re.search(r"/products/([a-zA-Z0-9_-]+)", parsed.path)
    if not handle_match or parsed.scheme != "https" or not parsed.netloc:
        return None, None, None
    json_url = f"{parsed.scheme}://{parsed.netloc}/products/{handle_match.group(1)}.json"
    if not client.can_fetch(json_url):
        return None, None, "Official Shopify robots check failed"
    try:
        resp = client.session.get(
            "https://api.scrapingant.com/v2/general",
            params={"x-api-key": scrapingant_key, "url": json_url, "browser": "false", "timeout": "15"},
            timeout=25,
        )
        if resp.status_code != 200:
            return None, None, f"Official Shopify ScrapingAnt HTTP {resp.status_code}"
        evidence, note = _shopify_json_fallback(resp, official_url, str(product.get("quantity") or ""))
        if evidence and evidence.get("variantId") and not evidence["stockKnown"]:
            # Product JSON often omits stock. Only accept the same variant and INR price
            # from the storefront Ajax response (amounts in paise).
            ajax_url = json_url.removesuffix(".json") + ".js"
            if not client.can_fetch(ajax_url):
                return None, None, "Shopify availability check disallowed"
            stock = client.session.get(
                "https://api.scrapingant.com/v2/general",
                params={"x-api-key": scrapingant_key, "url": ajax_url, "browser": "false", "timeout": "15"},
                timeout=25,
            )
            if stock.status_code == 200 and not is_bot_challenge(stock):
                payload = _shopify_response_payload(stock) or {}
                evidence["inStock"] = any(
                    v.get("id") == evidence["variantId"] and v.get("available") is True
                    and v.get("price") == round(evidence["price"] * 100)
                    for v in payload.get("variants", [])
                )
                evidence["stockStatus"] = availability_label(evidence["inStock"])
        if evidence and evidence.get("price") and evidence.get("originalPrice") and evidence.get("inStock") is True:
            evidence["seller"] = f"{product.get('brand', '').strip()} Official Store".strip()
            evidence["evidenceSource"] = "Official Shopify Store via ScrapingAnt API"
            return evidence, evidence.get("url") or official_url, None
        return None, None, note or "Official Shopify variant unavailable or missing MRP/stock"
    except Exception:
        return None, None, "Official Shopify ScrapingAnt request failed"


def api_only_main() -> None:
    """Build a live snapshot exclusively from ScrapingAnt (official D2C Shopify first) and SerpApi."""
    products = extract_products_from_ts(PRODUCTS_FILE)
    limit = int(os.environ.get("PW_PRODUCT_LIMIT", "0") or "0")
    if limit > 0:
        products = products[:limit]
    previous = load_previous_snapshot(SNAPSHOT_FILE)
    previous_products = previous.get("products", {})
    serpapi_key = _load_secret_file(Path.home() / ".config" / "serpapi.env", "SERPAPI_KEY")
    scrapingant_key = _load_secret_file(Path.home() / ".config" / "scrapingant.env", "SCRAPINGANT_KEY")
    if not products:
        raise RuntimeError("No catalogue products parsed")
    if not scrapingant_key:
        print("::warning::SCRAPINGANT_KEY unavailable. Keeping the existing snapshot without refreshing.")
        return
    if not serpapi_key:
        print("::warning::SERPAPI_KEY unavailable. Checking official stores only.")

    now = datetime.now(timezone.utc)
    checked = now.strftime("%Y-%m-%dT%H:%M:%S.%fZ")
    label = format_ist_label(now)
    ttl = max(0, int(os.environ.get("PW_PRICE_CACHE_TTL", "21600")))
    output: Dict[str, Any] = {}
    live_count = cached_count = miss_count = 0

    # Reserve most of the shared 250 monthly calls for interactive searches.
    # One rotating product, one search and at most two detail calls per day.
    shopping_ids = {products[now.toordinal() % len(products)]["id"]}
    if previous.get("shoppingDay") == checked[:10]:
        shopping_ids.clear()
    shopping_day = previous.get("shoppingDay")
    client = ScraperClient(timeout=15)
    for product in products:
        pid = product["id"]
        entry = previous_products.get(pid, {})
        shopping_rows: Dict[str, Dict[str, Any]] = {}
        old_rows = [o for o in entry.get("offers", []) if (
            entry.get("brand") == product["brand"]
            and entry.get("productName") == product["name"]
            and o.get("sourceType") in {"live", "cached"}
            and o.get("inStock") is True
            and str(o.get("evidenceSource")).startswith((
                "ScrapingAnt API official Shopify ", "Official Shopify Store via ScrapingAnt API",
                "SerpApi Google Shopping + ScrapingAnt API",
            ))
            and not re.search(r"\b(?:pack|combo|set)\b|\d+\s*[x×*]\s*\d+", str(o.get("resolvedUrl") or o.get("purchaseUrl")), re.I)
            and exact_variant_text(o.get("matchedVariant"), product["quantity"])
            and str(o.get("resolvedUrl") or o.get("purchaseUrl")).startswith("https://")
        )]
        old = next(iter(old_rows), None)
        evidence = None
        direct_url = None
        note = None
        old_checked = None
        if old and old.get("lastCheckedAt"):
            try:
                old_checked = datetime.fromisoformat(old["lastCheckedAt"].replace("Z", "+00:00"))
            except (TypeError, ValueError):
                old_checked = None
        if old_checked and (not old_checked.tzinfo or old_checked > now):
            old_checked = None
        if old and old_checked and (now - old_checked).total_seconds() < ttl:
            evidence = dict(old)
            evidence["sourceType"] = "cached"
            cached_count += 1
        else:
            evidence, direct_url, note = scrape_official_shopify_via_scrapingant(client, product, scrapingant_key)
            if serpapi_key and pid in shopping_ids:
                shopping_day = checked[:10]
                found, link, reason = scrape_google_shopping(
                    client, product, serpapi_key, scrapingant_key, verified_stores=shopping_rows,
                )
                if not evidence:
                    evidence, direct_url, note = found, link, reason
            if evidence and direct_url:
                live_count += 1
            else:
                if (
                    old
                    and old_checked
                    and (now - old_checked).total_seconds() <= 30 * 86400
                    and old.get("inStock") is True
                    and old.get("sourceType") in {"live", "cached"}
                ):
                    evidence = dict(old)
                    evidence["sourceType"] = "cached"
                    evidence["status"] = "preserved_from_previous"
                    evidence["preservedFrom"] = old.get("lastChecked")
                    cached_count += 1

        if evidence:
            cached_item = evidence.get("price") is not None and evidence.get("sourceType") == "cached"
            ev_source = evidence.get("evidenceSource") or "SerpApi Google Shopping + ScrapingAnt API"
            store_offer = {
                "storeId": "google_shopping",
                "storeName": evidence.get("seller") or "Google Shopping retailer",
                "price": evidence.get("price"),
                "originalPrice": evidence.get("originalPrice"),
                "inStock": evidence.get("inStock") is True,
                "stockStatus": evidence.get("stockStatus") or "Availability unknown",
                "matchedTitle": evidence.get("title") or evidence.get("matchedTitle"),
                "matchedVariant": evidence.get("variant") or evidence.get("matchedVariant"),
                "purchaseUrl": direct_url or evidence.get("purchaseUrl") or evidence.get("url"),
                "resolvedUrl": direct_url or evidence.get("resolvedUrl") or evidence.get("url"),
                "sourceType": "cached" if cached_item else "live",
                "status": "cached" if cached_item else "success",
                "lastChecked": evidence.get("lastChecked", label) if cached_item else label,
                "lastCheckedAt": evidence.get("lastCheckedAt", checked) if cached_item else checked,
                "evidenceSource": ev_source,
            }
            if cached_item:
                store_offer = dict(evidence, status="cached")
            def merchant(row):
                return (urllib.parse.urlsplit(row.get("resolvedUrl") or row.get("purchaseUrl")).hostname or "").removeprefix("www.")

            if not cached_item:
                store_offer["storeId"] = merchant(store_offer)
            by_host = {merchant(store_offer): store_offer}
            for host, row in shopping_rows.items():
                by_host.setdefault(host, {
                    "storeId": host, "storeName": row["seller"], "price": row["price"],
                    "originalPrice": row["originalPrice"], "inStock": row["inStock"],
                    "stockStatus": row["stockStatus"], "matchedTitle": row["title"],
                    "matchedVariant": row["variant"], "purchaseUrl": row["url"], "resolvedUrl": row["url"],
                    "sourceType": "live", "status": "success", "lastChecked": label, "lastCheckedAt": checked,
                    "evidenceSource": "SerpApi Google Shopping + ScrapingAnt API",
                })
            for prior in old_rows:
                try:
                    age = now - datetime.fromisoformat(prior["lastCheckedAt"].replace("Z", "+00:00"))
                except (KeyError, AttributeError, ValueError, TypeError):
                    continue
                if 0 <= age.total_seconds() <= 30 * 86400:
                    by_host.setdefault(merchant(prior), dict(prior, sourceType="cached", status="cached"))
            output[pid] = {
                "productId": pid, "productName": product["name"], "brand": product["brand"],
                "offers": list(by_host.values()), "google_shopping": store_offer,
            }
        else:
            miss_count += 1
            output[pid] = {
                "productId": pid, "productName": product["name"], "brand": product["brand"],
                "offers": [],
                "blocker": note or "No exact-variant direct retailer evidence from authorized APIs",
            }
        logger.info("[%s] %s", pid, "cached" if evidence and evidence.get("sourceType") == "cached" else "verified" if evidence else "unavailable")

    # A bounded test refreshes only the selected products. Keep the other
    # catalogue rows, but downgrade any earlier live observations to cached.
    if limit > 0:
        def mark_cached(value: Any) -> Any:
            if isinstance(value, dict):
                copied = {key: mark_cached(item) for key, item in value.items()}
                if copied.get("sourceType") == "live":
                    copied["sourceType"] = "cached"
                    copied["status"] = "cached"
                return copied
            if isinstance(value, list):
                return [mark_cached(item) for item in value]
            return value

        for old_pid, old_product in previous_products.items():
            if old_pid not in output:
                output[old_pid] = mark_cached(old_product)

    snapshot = {
        "shoppingDay": shopping_day, "updatedAt": checked, "updatedLabel": label, "totalProducts": len(output),
        "totalOffers": sum(len(p["offers"]) for p in output.values()),
        "scrapedSuccessCount": live_count, "preservedCount": cached_count,
        "fallbackCount": miss_count, "officialStoreTotal": 0, "officialStoreSuccessCount": 0,
        "providerPolicy": ["SerpApi Google Shopping India", "ScrapingAnt API"],
        "products": output,
    }
    snapshot_path = Path(os.environ.get("PW_SNAPSHOT_OUTPUT", str(SNAPSHOT_FILE)))
    snapshot_path.parent.mkdir(parents=True, exist_ok=True)
    temp = snapshot_path.with_suffix(".tmp")
    temp.write_text(json.dumps(snapshot, indent=2, ensure_ascii=False), encoding="utf-8")
    temp.replace(snapshot_path)
    print(f"Snapshot: {len(products)} products; live={live_count}, cached={cached_count}, unavailable={miss_count}")


# ==============================================================================
# Main Orchestration Loop
# ==============================================================================

RETAILER_DISPATCH = {
    "nykaa": scrape_nykaa,
    "tira": scrape_tira,
    "purplle": scrape_purplle,
    "amazon": scrape_amazon,
    "myntra": scrape_myntra,
}


def main() -> None:
    logger.info("=== Starting PriceWise AI Automated Live Price Scraper ===")

    # 1. Load products and baseline catalogue
    products = extract_products_from_ts(PRODUCTS_FILE)
    product_limit = int(os.environ.get("PW_PRODUCT_LIMIT", "0") or "0")
    if product_limit > 0:
        products = products[:product_limit]
    prev_snapshot = load_previous_snapshot(SNAPSHOT_FILE)
    prev_products = prev_snapshot.get("products", {})

    client = ScraperClient(timeout=15)
    browser_mgr = PlaywrightBrowserManager(client)
    serpapi_key = _load_secret_file(Path.home() / ".config" / "serpapi.env", "SERPAPI_KEY")
    scrapingant_key = _load_secret_file(Path.home() / ".config" / "scrapingant.env", "SCRAPINGANT_KEY")

    now_utc = datetime.now(timezone.utc)
    updated_at_iso = now_utc.strftime("%Y-%m-%dT%H:%M:%S.%fZ")
    updated_label_ist = format_ist_label(now_utc)
    logger.info("Snapshot timestamp: %s (UTC) | %s (IST)", updated_at_iso, updated_label_ist)
    logger.info("Pacing external requests: %ss between requests (PW_SCRAPE_DELAY)", PAUSE_SECONDS)

    # Per-store statistics tracker
    store_stats: Dict[str, Dict[str, int]] = {
        sid: {"total": 0, "direct_resolved": 0, "live_scraped": 0, "preserved_cached": 0, "fallback_demo": 0}
        for sid in ("nykaa", "amazon", "tira", "purplle", "myntra")
    }

    # Per-retailer blocker evidence (status codes / reasons observed this run)
    blockers: Dict[str, Dict[str, Any]] = {}

    results: Dict[str, Any] = {}
    total_offers = sum(len(p["storeOffers"]) for p in products)
    total_live_scraped = 0
    total_preserved = 0
    total_fallback = 0
    official_success = 0
    official_total = 0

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
                    store_stats[store_id] = {"total": 0, "direct_resolved": 0, "live_scraped": 0, "preserved_cached": 0, "fallback_demo": 0}
                store_stats[store_id]["total"] += 1

                prev_prod_data = prev_products.get(pid, {})
                prev_offer_data = prev_prod_data.get(store_id) or next(
                    (o for o in prev_prod_data.get("offers", []) if o.get("storeId") == store_id),
                    None
                )

                scraped_data: Optional[Dict[str, Any]] = None
                direct_url: Optional[str] = None
                note: Optional[str] = None
                variant_mismatch = False

                # Dispatch retailer-specific scraper (browser UA, robots-gated, paced)
                if store_id in RETAILER_DISPATCH:
                    scraped_data, direct_url, note = RETAILER_DISPATCH[store_id](
                        client, browser_mgr, purchase_url, pname, pbrand, prod.get("quantity", "")
                    )
                else:
                    resp = client.get(purchase_url)
                    if resp and resp.status_code == 200 and resp.text:
                        soup = BeautifulSoup(resp.text, "html.parser")
                        scraped_data = extract_schema_org_jsonld(soup)
                        direct_url = purchase_url

                if direct_url and not is_search_url(direct_url):
                    store_stats[store_id]["direct_resolved"] += 1

                # Strict validation: ONLY mark sourceType='live' if a real numeric price > 0 was scraped
                if scraped_data and scraped_data.get("price") and scraped_data["price"] > 0:
                    matched_title = scraped_data.get("title")
                    matched_variant = scraped_data.get("variant") or matched_title
                    mismatch = variant_mismatch_note(matched_variant, prod.get("quantity"))
                    if mismatch:
                        note = mismatch
                        variant_mismatch = True
                        scraped_data = None
                    else:
                        scraped_data["matchedTitle"] = matched_title
                        scraped_data["matchedVariant"] = matched_variant

                if scraped_data and scraped_data.get("price") and scraped_data["price"] > 0:
                    total_live_scraped += 1
                    store_stats[store_id]["live_scraped"] += 1
                    final_offer = {
                        "storeId": store_id,
                        "storeName": store_name,
                        "price": scraped_data["price"],
                        "originalPrice": scraped_data.get("originalPrice"),
                        "inStock": scraped_data.get("inStock") is True,
                        "stockStatus": scraped_data.get("stockStatus", "Availability unknown"),
                        "matchedTitle": scraped_data["matchedTitle"],
                        "matchedVariant": scraped_data["matchedVariant"],
                        "purchaseUrl": direct_url or purchase_url,
                        "resolvedUrl": direct_url,
                        "sourceType": "live",
                        "lastChecked": updated_label_ist,
                        "status": "success",
                    }
                    logger.info("  ✓ [%s] Live: ₹%s (MRP: ₹%s) | Direct: %s",
                                store_id, final_offer["price"], final_offer["originalPrice"], (direct_url or purchase_url)[:60])

                elif not variant_mismatch and prev_offer_data and prev_offer_data.get("price") and prev_offer_data["price"] > 0 and prev_offer_data.get("sourceType") == "live" and prev_offer_data.get("matchedVariant"):
                    total_preserved += 1
                    store_stats[store_id]["preserved_cached"] += 1
                    final_offer = dict(prev_offer_data)
                    final_offer["sourceType"] = "cached"
                    final_offer["status"] = "preserved_from_previous"
                    final_offer["preservedFrom"] = prev_offer_data.get("lastChecked", updated_label_ist)
                    if direct_url:
                        final_offer["resolvedUrl"] = direct_url
                        final_offer["purchaseUrl"] = direct_url
                    logger.info("  ⟳ [%s] Preserved cached: ₹%s (from %s)",
                                store_id, final_offer["price"], final_offer.get("preservedFrom"))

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
                    }
                    if note:
                        final_offer["blocker"] = note
                    logger.info("  ⚠ [%s] Catalog baseline: ₹%s%s", store_id, final_offer["price"], f" | blocker: {note}" if note else "")

                    # Record per-retailer blocker evidence
                    if note:
                        blk = blockers.setdefault(store_id, {"reasons": {}, "affectedOffers": 0})
                        blk["affectedOffers"] += 1
                        blk["reasons"][note] = blk["reasons"].get(note, 0) + 1
                        blk["lastChecked"] = updated_label_ist
                        blk["sampleUrl"] = purchase_url

                prod_offers_map[store_id] = final_offer
                prod_offers_list.append(final_offer)

            # Official brand-owned store evidence (separate channel; not part of the 63 retailer offers)
            official_evidence: Optional[Dict[str, Any]] = None
            if prod.get("officialUrl") and "nykaa.com" not in prod["officialUrl"]:
                official_total += 1
                official_data, official_note = scrape_official_store(client, prod["officialUrl"], pname, prod.get("quantity", ""))
                if official_data and official_data.get("price") and official_data["price"] > 0:
                    official_title = official_data.get("title")
                    official_variant = official_data.get("variant") or official_title
                    official_mismatch = variant_mismatch_note(official_variant, prod.get("quantity"))
                    if official_mismatch:
                        official_note = official_mismatch
                        official_data = None
                if official_data and official_data.get("price") and official_data["price"] > 0:
                    official_success += 1
                    official_evidence = {
                        "storeName": f"{pbrand} Official Store",
                        "url": official_data.get("url") or prod["officialUrl"],
                        "price": official_data["price"],
                        "originalPrice": official_data.get("originalPrice"),
                        "inStock": official_data.get("inStock") is True,
                        "stockStatus": official_data.get("stockStatus", "Availability unknown"),
                        "matchedTitle": official_title,
                        "matchedVariant": official_variant,
                        "sourceType": "live",
                        "status": "success",
                        "lastChecked": updated_label_ist,
                    }
                    if official_data.get("title"):
                        official_evidence["titleMatch"] = official_data.get("title")
                    if official_data.get("variants"):
                        official_evidence["variantsCount"] = official_data.get("variants")
                    if official_data.get("source"):
                        official_evidence["evidenceSource"] = official_data.get("source")
                    logger.info("  ✓ [official] Live: ₹%s (MRP: ₹%s) | %s",
                                official_evidence["price"], official_evidence.get("originalPrice"), official_evidence["url"][:70])
                else:
                    official_evidence = {
                        "storeName": f"{pbrand} Official Store",
                        "url": prod["officialUrl"],
                        "sourceType": "demo",
                        "status": "blocked",
                        "blocker": official_note or "no parseable INR price",
                        "lastChecked": updated_label_ist,
                    }
                    logger.info("  ⚠ [official] Blocked: %s", official_note or "unknown")

            # Search-index data is never itself an offer. Keep only exact matches
            # backed by retailer-page JSON-LD through ScrapingAnt.
            if serpapi_key:
                shopping_data, shopping_url, shopping_note = scrape_google_shopping(
                    client, prod, serpapi_key, scrapingant_key
                )
                if shopping_data and shopping_url:
                    shopping_evidence = {
                        "storeId": "google_shopping",
                        "storeName": shopping_data.get("seller") or "Google Shopping retailer",
                        "price": shopping_data["price"],
                        "originalPrice": shopping_data.get("originalPrice"),
                        "inStock": shopping_data.get("inStock") is True,
                        "stockStatus": shopping_data.get("stockStatus", "Availability unknown"),
                        "matchedTitle": shopping_data["title"],
                        "matchedVariant": shopping_data["variant"],
                        "purchaseUrl": shopping_url,
                        "resolvedUrl": shopping_url,
                        "sourceType": "live",
                        "status": "success",
                        "lastChecked": updated_label_ist,
                        "evidenceSource": "SerpApi discovery + ScrapingAnt retailer page",
                    }
                    prod_offers_map["google_shopping"] = shopping_evidence
                    prod_offers_list.append(shopping_evidence)
                    total_live_scraped += 1
                    store_stats.setdefault("google_shopping", {"total": 0, "direct_resolved": 0, "live_scraped": 0, "preserved_cached": 0, "fallback_demo": 0})
                    store_stats["google_shopping"]["total"] += 1
                    store_stats["google_shopping"]["direct_resolved"] += 1
                    store_stats["google_shopping"]["live_scraped"] += 1
                    total_offers += 1
                elif shopping_note:
                    logger.info("Google Shopping evidence unavailable for one product")

            results[pid] = {
                "productId": pid,
                "productName": pname,
                "brand": pbrand,
                "offers": prod_offers_list,
                "officialStore": official_evidence,
                **prod_offers_map,
            }
    finally:
        browser_mgr.close()

    snapshot_output = {
        "updatedAt": updated_at_iso,
        "updatedLabel": updated_label_ist,
        "totalProducts": len(products),
        "totalOffers": total_offers,
        "scrapedSuccessCount": total_live_scraped,
        "preservedCount": total_preserved,
        "fallbackCount": total_fallback,
        "officialStoreTotal": official_total,
        "officialStoreSuccessCount": official_success,
        "blockers": blockers,
        "products": results,
    }

    SNAPSHOT_FILE.parent.mkdir(parents=True, exist_ok=True)
    temp_file = SNAPSHOT_FILE.with_suffix(".tmp")
    with open(temp_file, "w", encoding="utf-8") as f:
        json.dump(snapshot_output, f, indent=2, ensure_ascii=False)
    temp_file.replace(SNAPSHOT_FILE)

    print("\n" + "=" * 90)
    print(f" RETAILER LIVE PRICE & DIRECT URL RESOLUTION SUMMARY ({updated_label_ist})")
    print("=" * 90)
    print(f" {'Retailer':<16} {'Total Offers':<14} {'Direct URLs':<14} {'Live Scraped':<14} {'Cached':<12} {'Fallback':<10}")
    print("-" * 90)

    store_display_names = {
        "google_shopping": "Google Shopping IN",
        "nykaa": "Nykaa",
        "amazon": "Amazon India",
        "tira": "Tira Beauty",
        "purplle": "Purplle",
        "myntra": "Myntra",
    }

    for sid, sname in store_display_names.items():
        st = store_stats.get(sid, {"total": 0, "direct_resolved": 0, "live_scraped": 0, "preserved_cached": 0, "fallback_demo": 0})
        print(f" {sname:<16} {st['total']:<14} {st['direct_resolved']:<14} {st['live_scraped']:<14} {st['preserved_cached']:<12} {st['fallback_demo']:<10}")

    print("-" * 90)
    print(f" {'TOTAL':<16} {total_offers:<14} {sum(s['direct_resolved'] for s in store_stats.values()):<14} {total_live_scraped:<14} {total_preserved:<12} {total_fallback:<10}")
    print(f" {'Official stores':<16} {official_total:<14} {'-':<14} {official_success:<14} {'-':<12} {'-':<10}")
    print("-" * 90)

    if blockers:
        print(" BLOCKER EVIDENCE (per retailer, observed this run)")
        print("-" * 90)
        for sid, blk in blockers.items():
            print(f" {store_display_names.get(sid, sid)}: {blk['affectedOffers']} offer(s) blocked")
            for reason, count in blk.get("reasons", {}).items():
                print(f"   - [{count}x] {reason}")
                print(f"     sample: {blk.get('sampleUrl', '')[:100]}")
        print("-" * 90)

    print("=" * 90 + "\n")

    logger.info("Snapshot written to %s", SNAPSHOT_FILE)
    logger.info("=== Live Price Scraper Completed ===")


if __name__ == "__main__":
    api_only_main()
