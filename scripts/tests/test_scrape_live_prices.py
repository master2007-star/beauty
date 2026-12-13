import json
import sys
import unittest
from pathlib import Path

from bs4 import BeautifulSoup

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import scrape_live_prices as slp  # noqa: E402
from scrape_live_prices import (  # noqa: E402
    ScraperClient,
    _parse_purplle_itemlist,
    availability_label,
    brand_store_match_key,
    extract_schema_org_jsonld,
    parse_availability,
    parse_numeric_price,
    resolve_purplle_via_brand_page,
    scrape_brand_store_shopify,
    variant_size_matches,
)


class FakeResponse:
    def __init__(self, status_code: int, text: str = "", json_data=None):
        self.status_code = status_code
        self.text = text
        self._json_data = json_data

    def json(self):
        if self._json_data is None:
            raise ValueError("no json body")
        return self._json_data


class FakeSession:
    def __init__(self, response: FakeResponse):
        self.response = response
        self.calls = 0
        self.headers = {}

    def get(self, *args, **kwargs):
        self.calls += 1
        return self.response


class ScraperPolicyTests(unittest.TestCase):
    def test_explicit_stock_signals_only(self):
        self.assertIs(parse_availability(True), True)
        self.assertIs(parse_availability(False), False)
        self.assertIs(parse_availability("IN_STOCK"), True)
        self.assertIs(parse_availability("sold out"), False)
        self.assertIsNone(parse_availability(None))
        self.assertEqual(availability_label(None), "Availability unknown")

    def test_robots_rules_are_enforced_and_cached(self):
        policy = "\n".join([
            "User-agent: *",
            "Disallow: /private/",
            "Allow: /private/product/",
            "Disallow: /*.pdf$",
        ])
        client = ScraperClient(timeout=2)
        fake = FakeSession(FakeResponse(200, policy))
        client.session = fake

        self.assertFalse(client.can_fetch("https://shop.example.in/private/account"))
        self.assertTrue(client.can_fetch("https://shop.example.in/private/product/item-1"))
        self.assertFalse(client.can_fetch("https://shop.example.in/docs/price-list.pdf"))
        self.assertTrue(client.can_fetch("https://shop.example.in/products/item-1"))
        self.assertEqual(fake.calls, 1)

    def test_robots_404_is_cached_as_allow(self):
        client = ScraperClient(timeout=2)
        fake = FakeSession(FakeResponse(404))
        client.session = fake

        self.assertTrue(client.can_fetch("https://shop.example.in/products/item-1"))
        self.assertTrue(client.can_fetch("https://shop.example.in/products/item-2"))
        self.assertEqual(fake.calls, 1)

    def test_robots_server_error_fails_closed(self):
        client = ScraperClient(timeout=2)
        fake = FakeSession(FakeResponse(503))
        client.session = fake

        self.assertFalse(client.can_fetch("https://shop.example.in/products/item-1"))
        self.assertFalse(client.can_fetch("https://shop.example.in/products/item-2"))
        self.assertEqual(fake.calls, 1)

    def test_schema_price_requires_inr_and_stock_is_unknown_without_signal(self):
        data = {
            "@type": "Product",
            "name": "Test Phone",
            "offers": {
                "@type": "Offer",
                "price": "12999",
                "priceCurrency": "INR",
            },
        }
        soup = BeautifulSoup(
            f'<script type="application/ld+json">{json.dumps(data)}</script>',
            "html.parser",
        )
        result = extract_schema_org_jsonld(soup)
        self.assertIsNotNone(result)
        self.assertEqual(result["price"], 12999)
        self.assertFalse(result["inStock"])
        self.assertEqual(result["stockStatus"], "Availability unknown")

        data["offers"]["priceCurrency"] = "USD"
        soup = BeautifulSoup(
            f'<script type="application/ld+json">{json.dumps(data)}</script>',
            "html.parser",
        )
        self.assertIsNone(extract_schema_org_jsonld(soup))

    def test_indian_number_grouping_parses_correctly(self):
        self.assertEqual(parse_numeric_price("₹1,49,900"), 149900)

    def test_robots_fetch_uses_browser_ua(self):
        # Regression: robots.txt must be fetched with a normal browser UA.
        # Some retailers (Myntra) drop bot UAs, which previously failed
        # closed and skipped every request before it was attempted.
        class RecordingSession(FakeSession):
            def __init__(self, response):
                super().__init__(response)
                self.last_headers = None

            def get(self, *args, **kwargs):
                self.last_headers = kwargs.get("headers") or {}
                return super().get(*args, **kwargs)

        client = ScraperClient(timeout=2)
        client.session = RecordingSession(FakeResponse(200, "User-agent: *\nAllow: /\n"))
        self.assertTrue(client.can_fetch("https://shop.example.in/products/item-1"))
        ua = (client.session.last_headers or {}).get("User-Agent", "")
        self.assertTrue(ua.startswith("Mozilla/5.0"), ua)
        self.assertNotIn("PriceWiseBot", ua)

    def test_myntra_robots_allow_search_and_buy_pages(self):
        # Myntra robots: Allow: / with narrow disallows; /search?q= and
        # product /buy/ pages must be allowed.
        policy = "\n".join([
            "User-agent: *",
            "Allow: /",
            "Disallow: */name/",
            "Disallow: */filters*",
            "Disallow: */search/track/*",
            "Disallow: *captcha*",
        ])
        client = ScraperClient(timeout=2)
        client.session = FakeSession(FakeResponse(200, policy))
        self.assertTrue(client.can_fetch("https://www.myntra.com/search?q=dot+key+sunscreen"))
        self.assertTrue(client.can_fetch("https://www.myntra.com/dot-key-sunscreen/buy/12345"))
        self.assertFalse(client.can_fetch("https://www.myntra.com/search/track/foo"))

    def test_variant_size_matches(self):
        self.assertTrue(variant_size_matches("Dot & Key Sunscreen 50ml", "Dot & Key Sunscreen 50ml"))
        self.assertFalse(variant_size_matches("Dot & Key Sunscreen 50ml", "Dot & Key Sunscreen 80ml"))
        self.assertTrue(variant_size_matches("Dot & Key Sunscreen", "Dot & Key Sunscreen 80ml"))
        self.assertTrue(variant_size_matches("Dot & Key Sunscreen 50ml", "Dot & Key Sunscreen"))
        self.assertFalse(variant_size_matches("Face Wash 100ml", "Face Wash 100g"))
        self.assertTrue(variant_size_matches("Serum 30ml", "Serum 30.0 ml"))

    def test_brand_store_match_key(self):
        self.assertEqual(brand_store_match_key("Dot & Key"), "dotandkey.com")
        self.assertEqual(brand_store_match_key("Minimalist"), "beminimalist.co")
        self.assertEqual(brand_store_match_key("Mamaearth"), "mamaearth.in")
        self.assertEqual(brand_store_match_key("Plum"), "plumgoodness.com")
        self.assertEqual(brand_store_match_key("Swiss Beauty"), "swissbeauty.in")
        self.assertEqual(brand_store_match_key("Kay Beauty"), "kaybeauty.com")
        self.assertIsNone(brand_store_match_key("Some Unknown Brand"))
        self.assertIsNone(brand_store_match_key(""))

    def test_purplle_itemlist_parsing(self):
        html = (
            '<script type="application/ld+json" id="itemlist-jsonld">'
            + json.dumps({
                "@context": "https://schema.org",
                "@type": "ItemList",
                "itemListElement": [
                    {
                        "@type": "ListItem",
                        "position": 1,
                        "item": {
                            "@type": "Product",
                            "name": "Dot & Key Watermelon Cooling Sunscreen SPF 50+ PA++++, 50 gm",
                            "url": "https://www.purplle.com/dot-and-key-watermelon-sunscreen-50-gm",
                            "offers": {
                                "@type": "Offer",
                                "price": "450",
                                "priceCurrency": "INR",
                                "availability": "https://schema.org/InStock",
                            },
                        },
                    },
                    {
                        "@type": "ListItem",
                        "position": 2,
                        "item": {
                            "@type": "Product",
                            "name": "Dot & Key Vitamin C Sunscreen 50g",
                            "url": "https://www.purplle.com/dot-and-key-vitamin-c-sunscreen",
                            "offers": {"@type": "Offer", "price": "499", "priceCurrency": "INR",
                                       "availability": "https://schema.org/OutOfStock"},
                        },
                    },
                ],
            })
            + "</script>"
        )
        entries = _parse_purplle_itemlist(html)
        self.assertEqual(len(entries), 2)
        self.assertEqual(entries[0]["price"], 450)
        self.assertTrue(entries[0]["inStock"])
        self.assertFalse(entries[1]["inStock"])
        self.assertEqual(_parse_purplle_itemlist("<html>no jsonld</html>"), [])

    def test_resolve_purplle_via_brand_page(self):
        html = (
            '<script type="application/ld+json" id="itemlist-jsonld">'
            + json.dumps({
                "@type": "ItemList",
                "itemListElement": [{
                    "@type": "ListItem",
                    "item": {
                        "@type": "Product",
                        "name": "Dot & Key Watermelon Cooling Sunscreen SPF 50+ PA++++, 50 gm",
                        "url": "/dot-and-key-watermelon-sunscreen-50-gm",
                        "offers": {"@type": "Offer", "price": "450", "priceCurrency": "INR",
                                   "availability": "https://schema.org/InStock"},
                    },
                }],
            })
            + "</script>"
        )
        client = ScraperClient(timeout=2)
        client.session = FakeSession(FakeResponse(200, html))
        result = resolve_purplle_via_brand_page(
            client, "Dot & Key", "Watermelon Cooling Sunscreen SPF 50+ PA++++"
        )
        self.assertIsNotNone(result)
        self.assertEqual(result["price"], 450)
        self.assertEqual(result["evidence"], "brand_page_jsonld")
        self.assertIn("purplle.com/dot-and-key-watermelon-sunscreen-50-gm", result["resolvedUrl"])

    def test_shopify_layer_c_exact_variant(self):
        # Feed returns the exact product with 80ml + 50ml variants; the
        # catalogue asks for 80ml, so it must pick the 80ml variant price.
        feed = {
            "products": [{
                "title": "Watermelon Sunscreen SPF 50+ PA++++",
                "handle": "watermelon-cooling-spf-50-face-sunscreen",
                "variants": [
                    {"title": "80ml", "price": "595.00", "compare_at_price": "895.00", "available": True},
                    {"title": "50ml", "price": "445.00", "compare_at_price": "595.00", "available": True},
                ],
            }]
        }
        client = ScraperClient(timeout=2)
        client.session = FakeSession(FakeResponse(200, json_data=feed))
        result = scrape_brand_store_shopify(client, "Dot & Key", "Watermelon Sunscreen SPF 50+ 80ml")
        self.assertIsNotNone(result)
        self.assertEqual(result["price"], 595)
        self.assertEqual(result["originalPrice"], 895)
        self.assertTrue(result["inStock"])
        self.assertEqual(result["layer"], "C")
        self.assertIn("/products/watermelon-cooling-spf-50-face-sunscreen", result["brandStoreUrl"])

    def test_shopify_layer_c_rejects_wrong_size_and_unknown_brand(self):
        feed = {
            "products": [{
                "title": "Watermelon Sunscreen SPF 50+ PA++++",
                "handle": "watermelon-cooling-spf-50-face-sunscreen",
                "variants": [
                    {"title": "50ml", "price": "445.00", "compare_at_price": "595.00", "available": True},
                ],
            }]
        }
        client = ScraperClient(timeout=2)
        client.session = FakeSession(FakeResponse(200, json_data=feed))
        # Catalogue wants 80ml; only a 50ml variant exists -> no offer.
        self.assertIsNone(
            scrape_brand_store_shopify(client, "Dot & Key", "Watermelon Sunscreen SPF 50+ 80ml")
        )
        # Unknown brand -> no store, no network.
        unknown_client = ScraperClient(timeout=2)
        unknown_client.session = FakeSession(FakeResponse(200, json_data=feed))
        self.assertIsNone(scrape_brand_store_shopify(unknown_client, "UnknownBrand", "Anything"))
        self.assertEqual(unknown_client.session.calls, 0)

    def test_shopify_layer_c_skips_gift_clones_and_prefers_best_title(self):
        # Regression (live run, Dec 2026): the feed contains a ₹1 free-gift
        # clone of the Plum toner and a Dot & Key spray listed before the
        # face sunscreen. The resolver must skip clones and pick the best
        # title-overlap product, not the first match.
        feed = {
            "products": [
                {
                    "title": "Green Tea Alcohol-Free Toner 80ml Full Size (Free Gift)",
                    "handle": "green-tea-toner-sca_clone_freegift",
                    "variants": [{"title": "80ml", "price": "1.00", "compare_at_price": "249.00", "available": True}],
                },
                {
                    "title": "Watermelon Cooling Sunscreen Body Spray SPF 50+ PA+++",
                    "handle": "biphasic-sunscreen-spray",
                    "variants": [{"title": "110ml", "price": "595.00", "compare_at_price": "595.00", "available": True}],
                },
                {
                    "title": "Watermelon Sunscreen SPF 50+ PA++++ With New-Age UV Filters",
                    "handle": "watermelon-cooling-spf-50-face-sunscreen",
                    "variants": [{"title": "50ml", "price": "445.00", "compare_at_price": "595.00", "available": True}],
                },
            ]
        }
        client = ScraperClient(timeout=2)
        client.session = FakeSession(FakeResponse(200, json_data=feed))
        # Gift clone only -> None (never the ₹1 price).
        self.assertIsNone(scrape_brand_store_shopify(client, "Plum", "Green Tea Alcohol-Free Toner 80ml"))
        # Spray listed first must not win over the face sunscreen.
        sunscreen = scrape_brand_store_shopify(
            client, "Dot & Key", "Watermelon Cooling Sunscreen SPF 50+ PA++++ 50ml"
        )
        self.assertIsNotNone(sunscreen)
        self.assertEqual(sunscreen["price"], 445)
        self.assertIn("face-sunscreen", sunscreen["brandStoreUrl"])
        self.assertNotIn("_titleOverlap", sunscreen)

    def test_shopify_layer_c_rejects_rupee1_gift_variant(self):
        # Regression (live run): Plum's real toner product carries a ₹1
        # "Default Title" gift variant in the public feed. The floor must
        # skip it and pick the real-priced duplicate-handle product.
        feed = {
            "products": [
                {
                    "title": "Green Tea Alcohol-Free Pore Tightening Face Toner",
                    "handle": "green-tea-toner",
                    "variants": [{"title": "80ml", "price": "1.00", "compare_at_price": "249.00", "available": True}],
                },
                {
                    "title": "Green Tea Alcohol-Free Pore Tightening Face Toner",
                    "handle": "green-tea-toner-1",
                    "variants": [{"title": "80ml", "price": "349.00", "compare_at_price": "420.00", "available": True}],
                },
            ]
        }
        client = ScraperClient(timeout=2)
        client.session = FakeSession(FakeResponse(200, json_data=feed))
        result = scrape_brand_store_shopify(client, "Plum", "Green Tea Alcohol-Free Toner 80ml")
        self.assertIsNotNone(result)
        self.assertEqual(result["price"], 349)
        self.assertIn("green-tea-toner-1", result["brandStoreUrl"])

    def test_myntra_searchdata_uses_productname_not_name(self):
        # Regression: Myntra searchData products have brand + productName;
        # `name` is absent. Simulate the A1 parse decision via the shared
        # helpers to lock the field mapping.
        prods = [
            {"brand": "munchkin pumpkin", "productName": "Boys Printed Co-Ord Set", "price": 499, "mrp": 1499},
            {
                "brand": "Dot & Key",
                "productName": "Watermelon Cooling Sunscreen SPF 50+ PA++++",
                "price": 465, "mrp": 595,
                "landingPageUrl": "dot-key/watermelon/123/buy",
                "inventoryInfo": [{"available": True}],
            },
        ]
        expected = "Dot & Key Watermelon Cooling Sunscreen SPF 50+ PA++++"
        for p in prods:
            self.assertNotIn("name", p)
        best = max(
            prods,
            key=lambda p: len(set(t for t in __import__("re").findall(r"[a-z0-9]+", expected.lower())) &
                             set(t for t in __import__("re").findall(r"[a-z0-9]+", f"{p['brand']} {p['productName']}".lower()))),
        )
        self.assertEqual(best["brand"], "Dot & Key")
        self.assertTrue(
            slp.product_title_matches(expected, f"{best['brand']} {best['productName']}")
        )

    def test_shopify_layer_c_rejects_bundle_sibling(self):
        # Round 2 regression (live): Minimalist duo bundle listed before the
        # single serum must not win; exact single product must be returned.
        feed = {"products": [
            {"title": "Maleic Bond Repair Complex Hair Serum & Shampoo Duo",
             "handle": "maleic-duo",
             "variants": [{"title": "Default Title", "price": "944.00", "compare_at_price": "1049.00", "available": True}]},
            {"title": "Maleic Bond Repair Complex 5% Hair Serum",
             "handle": "maleic-serum",
             "variants": [
                 {"title": "50ml", "price": "449.00", "compare_at_price": "499.00", "available": True},
                 {"title": "10ml Mini", "price": "179.00", "compare_at_price": "199.00", "available": True},
             ]},
        ]}
        client = ScraperClient(timeout=2)
        client.session = FakeSession(FakeResponse(200, json_data=feed))
        result = scrape_brand_store_shopify(client, "Minimalist", "Maleic Bond Repair Complex 5% Hair Serum")
        self.assertIsNotNone(result)
        self.assertEqual(result["price"], 449)
        self.assertIn("maleic-serum", result["brandStoreUrl"])
        # Bundle-only feed -> None, never the bundle price.
        feed2 = {"products": [feed["products"][0]]}
        client2 = ScraperClient(timeout=2)
        client2.session = FakeSession(FakeResponse(200, json_data=feed2))
        self.assertIsNone(scrape_brand_store_shopify(client2, "Minimalist", "Maleic Bond Repair Complex 5% Hair Serum"))

    def test_shopify_layer_c_swiss_beauty_exact(self):
        feed = {"products": [{
            "title": "Ultra Blush Palette",
            "handle": "ultra-blush-palette",
            "variants": [{"title": "Multi-Color-01", "price": "599.00", "compare_at_price": "699.00", "available": True}],
        }]}
        client = ScraperClient(timeout=2)
        client.session = FakeSession(FakeResponse(200, json_data=feed))
        result = scrape_brand_store_shopify(client, "Swiss Beauty", "Ultra Blush Palette - 8 Shades")
        self.assertIsNotNone(result)
        self.assertEqual(result["price"], 599)
        self.assertEqual(result["evidence"], "brand_store_shopify")

    def test_shopify_layer_c_graceful_degradation(self):
        # Non-200s and malformed JSON must degrade to None, never raise.
        for response in (
            FakeResponse(404),
            FakeResponse(500),
            FakeResponse(200, json_data=None),
            FakeResponse(200, json_data={"products": []}),
            FakeResponse(200, json_data={}),
        ):
            client = ScraperClient(timeout=2)
            client.session = FakeSession(response)
            self.assertIsNone(scrape_brand_store_shopify(client, "Dot & Key", "Watermelon Sunscreen"))


if __name__ == "__main__":
    unittest.main()
