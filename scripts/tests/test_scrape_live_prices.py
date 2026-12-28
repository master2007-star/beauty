import json
import os
import sys
import unittest
from pathlib import Path

from bs4 import BeautifulSoup
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
# Unit tests must not wait on the production request pacing (5s/request).
os.environ["PW_SCRAPE_DELAY"] = "0"
from scrape_live_prices import (  # noqa: E402
    ScraperClient,
    availability_label,
    extract_schema_org_jsonld,
    parse_availability,
    parse_numeric_price,
    normalized_variant,
    exact_variant_text,
    variant_mismatch_note,
    scrape_google_shopping,
    _shopify_json_fallback,
    _myntra_size_map,
    _myntra_exact_size,
    _amazon_page_variant,
    _amazon_page_mrp,
    extract_page_mrp,
)


class FakeResponse:
    def __init__(self, status_code: int, text: str = ""):
        self.status_code = status_code
        self.text = text


class FakeSession:
    def __init__(self, response: FakeResponse):
        self.response = response
        self.calls = 0
        self.headers = {}

    def get(self, *args, **kwargs):
        self.calls += 1
        return self.response


class ScraperPolicyTests(unittest.TestCase):
    def test_shopping_candidate_immersion_is_capped_per_product(self):
        shopping = Mock(status_code=200)
        shopping.json.return_value = {
            "shopping_results": [
                {"title": "Brand Product 30 ml", "product_id": str(i)}
                for i in range(5)
            ]
        }
        immersed = Mock(status_code=200)
        immersed.json.return_value = {"product_results": {"stores": []}}
        client = Mock()
        client.session.get.side_effect = [shopping, immersed, immersed]

        evidence, url, note = scrape_google_shopping(
            client,
            {"brand": "Brand", "name": "Product", "quantity": "30 ml"},
            "test-key",
            "test-key",
        )

        self.assertIsNone(evidence)
        self.assertIsNone(url)
        self.assertEqual(client.session.get.call_count, 3)  # search + max 2 immersions

    def test_mrp_requires_product_offer_binding_not_pagewide_strikethrough(self):
        cases = [
            '<script type="application/ld+json">{"@type":"Product","offers":{"price":"369","originalPrice":"595","priceCurrency":"INR"}}</script>',
        ]
        for html in cases:
            with self.subTest(html=html):
                self.assertEqual(extract_page_mrp(BeautifulSoup(html, "html.parser"), 369), 595)
        unrelated = [
            '<script type="application/ld+json">{"@type":"Product","offers":{"price":"369","highPrice":"1349","priceCurrency":"INR"}}</script>',
            '<script type="application/ld+json">{"@type":"Product","offers":{"price":"1080","originalPrice":"1349","priceCurrency":"INR"}}</script>',
            '<meta property="product:price:amount" content="369"><span class="mrp">MRP ₹1349</span>',
            '<del>₹1349</del>',
        ]
        for html in unrelated:
            with self.subTest(html=html):
                self.assertIsNone(extract_page_mrp(BeautifulSoup(html, "html.parser"), 369))

    def test_shopping_search_is_not_accepted_without_retailer_page_evidence(self):
        response = Mock(status_code=200)
        response.json.return_value = {
            "shopping_results": [{
                "title": "Brand Product 30 ml",
                "product_link": "https://www.google.com/shopping/product/123",
            }]
        }
        client = Mock()
        client.session.get.return_value = response
        product = {"brand": "Brand", "name": "Product", "quantity": "30 ml"}

        evidence, url, note = scrape_google_shopping(client, product, "not-a-real-key", None)

        self.assertIsNone(evidence)
        self.assertIsNone(url)
        self.assertIn("No exact-variant", note)

    def test_google_product_offer_is_directly_validated_through_scrapingant(self):
        class Response:
            def __init__(self, payload=None, text="", headers=None):
                self.status_code = 200
                self._payload = payload
                self.text = text
                self.headers = headers or {}
            def json(self):
                return self._payload

        title = "Dot & Key Watermelon Cooling Sunscreen SPF 50+ 50 g"
        shopping = Response({"shopping_results": [{
            "title": title, "product_id": "123", "product_link": "https://google.example/item",
        }]})
        product = Response({"product_results": {"stores": [{
            "title": title, "link": "https://shop.example/products/sunscreen",
            "extracted_price": 399, "extracted_old_price": 595, "name": "Example Shop",
            "details_and_offers": ["In stock online"],
        }]}})
        page_html = (
            '<link rel="canonical" href="https://shop.example/products/sunscreen">'
            '<script type="application/ld+json">'
            '{"@type":"Product","name":"Dot & Key Watermelon Cooling Sunscreen SPF 50+ 50 g",'
            '"size":"50 g","offers":{"@type":"Offer","price":"399","originalPrice":"595","priceCurrency":"INR",'
            '"availability":"https://schema.org/InStock"}}'
            "</script>"
        )
        scrapingant = Response(text=page_html, headers={"content-type": "text/html"})
        client = Mock()
        client.session.get.side_effect = [shopping, product, scrapingant]
        result, url, note = scrape_google_shopping(
            client,
            {"brand": "Dot & Key", "name": "Watermelon Cooling Sunscreen SPF 50+", "quantity": "50 g"},
            "test-key",
            "test-key",
        )

        self.assertIsNone(note)
        self.assertEqual(url, "https://shop.example/products/sunscreen")
        self.assertEqual(result["price"], 399)
        self.assertEqual(result["originalPrice"], 595)
        self.assertEqual(result["seller"], "Example Shop")
        self.assertEqual(result["inStock"], True)
        self.assertEqual(client.session.get.call_count, 3)

        # One paid detail response can supply multiple independently checked sellers.
        stores = product.json()["product_results"]["stores"]
        pages = [scrapingant]
        for domain in ["second.example", "third.example"]:
            stores.append(dict(stores[0], name=domain, link=f"https://{domain}/products/sunscreen"))
            pages.append(Response(text=page_html.replace("shop.example", domain), headers=scrapingant.headers))
        client.session.get.side_effect = [shopping, product, *pages]
        verified = {}
        scrape_google_shopping(
            client, {"brand": "Dot & Key", "name": "Watermelon Cooling Sunscreen SPF 50+", "quantity": "50 g"},
            "stub", "stub", verified_stores=verified,
        )
        self.assertEqual(set(verified), {"shop.example", "second.example", "third.example"})

    def test_variant_matching_normalizes_units_and_rejects_packs(self):
        self.assertEqual(normalized_variant("0.05 kg"), normalized_variant("50 g"))
        self.assertEqual(normalized_variant("30 ml"), (30.0, "ml"))
        self.assertIsNone(normalized_variant("Pack of 2 x 30 ml"))
        self.assertIsNone(normalized_variant("50 ml x 2"))
        self.assertIsNotNone(variant_mismatch_note("Mini 15 ml", "30 ml"))
        self.assertIsNone(variant_mismatch_note("50 g", "0.05 kg"))
        self.assertIn("variant mismatch: found 80g, catalogue 50 g", variant_mismatch_note("80g", "50 g"))
        self.assertTrue(exact_variant_text("Sunscreen SPF 50 50g", "50 g"))
        self.assertFalse(exact_variant_text("Sunscreen combo pack of 2 50g", "50 g"))
        self.assertFalse(exact_variant_text("Sunscreen 50 gm*2", "50 g"))
        self.assertFalse(exact_variant_text("Face cream 100g and sunscreen 50g", "50 g"))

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


class TestMyntraSizeMap(unittest.TestCase):
    """Myntra _myntra_size_map helper — normalize dict/list containers into {label: entry}.

    The function simply passes entries through; what matters is that the size
    label becomes the dict key and that availability booleans are preserved."""
    def test_dict_sizes(self):
        result = _myntra_size_map({"50 ml": {"available": True}, "15 ml": {"available": False}})
        self.assertIn("50 ml", result)
        self.assertIn("15 ml", result)
        self.assertTrue(result["50 ml"]["available"])
        self.assertFalse(result["15 ml"]["available"])

    def test_list_sizes(self):
        result = _myntra_size_map([
            {"name": "100 ml", "available": True},
            {"name": "50 ml", "available": False},
        ])
        self.assertIn("100 ml", result)
        self.assertIn("50 ml", result)
        self.assertTrue(result["100 ml"]["available"])
        self.assertFalse(result["50 ml"]["available"])

    def test_list_with_size_key(self):
        result = _myntra_size_map([{"size": "200 g", "available": True}])
        self.assertIn("200 g", result)
        self.assertTrue(result["200 g"]["available"])

    def test_mixed(self):
        result = _myntra_size_map(
            {"75 ml": {"available": True}}, [{"size": "25 ml", "available": False}]
        )
        self.assertIn("75 ml", result)
        self.assertIn("25 ml", result)
        self.assertTrue(result["75 ml"]["available"])
        self.assertFalse(result["25 ml"]["available"])


class TestMyntraExactSize(unittest.TestCase):
    """Myntra _myntra_exact_size — exact-size matching against catalogue quantity."""

    def test_exact_size_matches(self):
        size_map = {"50 ml": {"available": True}, "15 ml": {"available": False}}
        exact, note = _myntra_exact_size(size_map, "50 ml")
        self.assertEqual(exact, ["50 ml"])
        self.assertIsNone(note)

    def test_no_exact_size_returns_blocker(self):
        size_map = {"15 ml": {"available": True}}
        exact, note = _myntra_exact_size(size_map, "50 ml")
        self.assertEqual(exact, [])
        self.assertIn("catalogue quantity", note)

    def test_no_quantity_cannot_verify(self):
        size_map = {"50 ml": {"available": True}}
        exact, note = _myntra_exact_size(size_map, "")
        self.assertEqual(exact, [])
        self.assertIn("catalogue has no quantity", note)

    def test_empty_size_map(self):
        exact, note = _myntra_exact_size({}, "50 ml")
        self.assertEqual(exact, [])
        self.assertIsNone(note)  # No sizes listed → nothing to compare against; main loop handles

    def test_size_entry_price_is_bound_to_exact_size(self):
        size_map = {
            "15 ml": {"price": {"discounted": "199"}, "available": True},
            "50 ml": {"price": {"discounted": "499", "mrp": "699"}, "available": False},
        }
        exact, _ = _myntra_exact_size(size_map, "50 ml")
        selected = size_map[exact[0]]
        self.assertEqual(selected["price"]["discounted"], "499")
        self.assertFalse(selected["available"])


class TestAmazonPageVariant(unittest.TestCase):
    def test_size_in_product_information_is_explicit_evidence(self):
        soup = BeautifulSoup(
            '<table id="productDetails_techSpec_section_1"><tr><th>Size</th><td>50 ml</td></tr></table>',
            "html.parser",
        )
        self.assertEqual(_amazon_page_variant(soup, "0.05 l"), "50 ml")

    def test_name_or_search_text_is_not_size_evidence(self):
        soup = BeautifulSoup(
            '<title>Brand Serum 50 ml</title><div id="feature-bullets">Hydrating formula</div>',
            "html.parser",
        )
        self.assertIsNone(_amazon_page_variant(soup, "50 ml"))

    def test_mismatch_is_not_accepted(self):
        soup = BeautifulSoup(
            '<div id="feature-bullets">Net Quantity: 30 ml</div>',
            "html.parser",
        )
        self.assertIsNone(_amazon_page_variant(soup, "50 ml"))

    def test_size_in_detail_bullets_is_explicit_evidence(self):
        soup = BeautifulSoup(
            '<div id="detailBullets_feature_div"><li>Item Volume: 100 ml</li></div>',
            "html.parser",
        )
        self.assertEqual(_amazon_page_variant(soup, "100 ml"), "100 ml")

    def test_basis_price_mrp_is_read_only_from_pdp_price_elements(self):
        soup = BeautifulSoup(
            '<div id="corePriceDisplay_desktop_feature_div">'
            '<span class="basisPrice"><span class="a-offscreen">M.R.P.: ₹799.00</span></span>'
            '</div>',
            "html.parser",
        )
        self.assertEqual(_amazon_page_mrp(soup, 409), 799)

    def test_basis_price_below_selling_price_is_rejected(self):
        soup = BeautifulSoup(
            '<span class="basisPrice">₹399</span>',
            "html.parser",
        )
        self.assertIsNone(_amazon_page_mrp(soup, 409))

    def test_unrelated_page_text_is_not_mrp_evidence(self):
        soup = BeautifulSoup('<p>MRP ₹799</p>', "html.parser")
        self.assertIsNone(_amazon_page_mrp(soup, 409))


class TestShopifyExactVariant(unittest.TestCase):
    """Exact-variant selection from Shopify /products/<handle>.json — not cheapest."""

    class FakeResp:
        def __init__(self, json_data, status=200):
            self.status_code = status
            self._json = json_data
        def json(self):
            return self._json

    def _shopify(self, variants_data, quantity):
        # Use /products/serum so the url-joins to https://example.com/products/serum
        resp = self.FakeResp({"product": {"title": "Brand Serum", "url": "/products/serum", "variants": variants_data}})
        from scrape_live_prices import _shopify_json_fallback
        evidence, note = _shopify_json_fallback(resp, "https://example.com/products/serum", quantity)
        return evidence, note

    def test_exact_variant_selected_not_cheapest(self):
        variants = [
            {"id": 1, "title": "15 ml", "option1": "15 ml", "price": "200.00", "compare_at_price": "350.00", "available": True},
            {"id": 2, "title": "50 ml", "option1": "50 ml", "price": "500.00", "compare_at_price": "700.00", "available": True},
            {"id": 3, "title": "50 ml x 2", "option1": "50 ml x 2", "price": "900.00", "compare_at_price": "1400.00", "available": True},
        ]
        evidence, note = self._shopify(variants, "50 ml")
        self.assertIsNone(note)
        self.assertEqual(evidence["price"], 500.00)
        self.assertEqual(evidence["originalPrice"], 700.00)
        self.assertEqual(evidence["variant"], "50 ml")
        self.assertEqual(evidence["url"], "https://example.com/products/serum?variant=2")
        self.assertEqual(evidence["inStock"], True)

    def test_multipack_only_returns_honest_blocker(self):
        variants = [
            {"id": 1, "title": "50 ml x 2", "option1": "50 ml x 2", "price": "500.00", "compare_at_price": "800.00", "available": True},
        ]
        evidence, note = self._shopify(variants, "50 ml")
        self.assertIsNotNone(note)
        self.assertIn("no variant matching", note)
        self.assertIsNone(evidence)

    def test_exact_variant_uses_available_preferred(self):
        variants = [
            {"id": 1, "title": "50 ml", "option1": "50 ml", "price": "500.00", "compare_at_price": "700.00", "available": False},
            {"id": 2, "title": "50 ml", "option1": "50 ml", "price": "520.00", "compare_at_price": "720.00", "available": True},
        ]
        evidence, note = self._shopify(variants, "50 ml")
        self.assertIsNone(note)
        self.assertEqual(evidence["price"], 520.00)
        self.assertEqual(evidence["inStock"], True)

    def test_no_quantity_in_catalog_returns_honest_blocker(self):
        variants = [
            {"id": 1, "title": "50 ml", "option1": "50 ml", "price": "500.00", "compare_at_price": "700.00", "available": True},
        ]
        evidence, note = self._shopify(variants, "")
        self.assertIsNone(evidence)
        self.assertIn("catalogue has no quantity", note)

    def test_variant_evidence_binds_price_mrp_stock_and_url_to_one_exact_variant(self):
        variants = [
            {"id": 10, "title": "30 ml", "price": "300", "compare_at_price": "500", "available": True},
            {"id": 11, "title": "50 ml", "price": "450", "compare_at_price": "700", "available": False},
            {"id": 12, "title": "50 ml x 2", "price": "800", "compare_at_price": "1200", "available": True},
        ]
        evidence, note = self._shopify(variants, "50 ml")
        self.assertIsNone(note)
        self.assertEqual(
            (evidence["variant"], evidence["price"], evidence["originalPrice"], evidence["inStock"]),
            ("50 ml", 450.0, 700.0, False),
        )
        self.assertIn("variant=11", evidence["url"])

    def test_scrapingant_html_wrapped_json_is_decoded_without_variant_fallback(self):
        class HtmlWrappedResp:
            status_code = 200
            text = '<html><body>{&quot;product&quot;:{&quot;title&quot;:&quot;Brand Serum&quot;,&quot;url&quot;:&quot;/products/serum&quot;,&quot;variants&quot;:[{&quot;id&quot;:7,&quot;title&quot;:&quot;30 ml&quot;,&quot;price&quot;:&quot;300&quot;,&quot;compare_at_price&quot;:&quot;450&quot;,&quot;available&quot;:true}]}}</body></html>'
            def json(self):
                raise ValueError("response is HTML")
        from scrape_live_prices import _shopify_json_fallback
        evidence, note = _shopify_json_fallback(HtmlWrappedResp(), "https://example.com/products/serum", "30 ml")
        self.assertIsNone(note)
        self.assertEqual((evidence["price"], evidence["originalPrice"], evidence["variant"]), (300.0, 450.0, "30 ml"))
        self.assertIn("variant=7", evidence["url"])

    def test_html_wrapped_payload_keeps_exact_variant_gate(self):
        class HtmlWrappedResp:
            status_code = 200
            text = '<html><body>{"product":{"title":"Brand Serum","variants":[{"id":7,"title":"15 ml","price":"300","compare_at_price":"450","available":true}]}}</body></html>'
            def json(self):
                raise ValueError("response is HTML")
        from scrape_live_prices import _shopify_json_fallback
        evidence, note = _shopify_json_fallback(HtmlWrappedResp(), "https://example.com/products/serum", "30 ml")
        self.assertIsNone(evidence)
        self.assertIn("no variant matching", note)


class TestVariantDiscoveryGate(unittest.TestCase):
    def test_size_omission_is_only_discovery_compatible(self):
        from scrape_live_prices import variant_text_does_not_conflict, exact_variant_text
        self.assertTrue(variant_text_does_not_conflict("Aqualogica Radiance+ Dewy Sunscreen", "50 g"))
        self.assertFalse(exact_variant_text("Aqualogica Radiance+ Dewy Sunscreen", "50 g"))

    def test_explicit_wrong_size_and_multipack_are_rejected(self):
        from scrape_live_prices import variant_text_does_not_conflict
        self.assertFalse(variant_text_does_not_conflict("Sunscreen 80 g", "50 g"))
        self.assertFalse(variant_text_does_not_conflict("Sunscreen 50 g pack of 2", "50 g"))


class TestVariantEvidenceBlockers(unittest.TestCase):
    """Test that variant mismatch notes propagate correctly."""

    def test_shopify_no_variant_when_quantity_missing(self):
        from scrape_live_prices import _shopify_json_fallback
        class FakeResp:
            def __init__(self, data):
                self.status_code = 200
                self._data = data
            def json(self):
                return self._data
        resp = FakeResp({"product": {"title": "X", "url": "/p", "variants": [{"id": 1, "title": "15 ml", "option1": "15 ml", "price": "100", "compare_at_price": "150", "available": True}]}})
        evidence, note = _shopify_json_fallback(resp, "https://x.com/p", "")
        self.assertIsNone(evidence)
        self.assertIn("catalogue has no quantity", note)


class SnapshotRefreshTest(unittest.TestCase):
    def test_ajax_stock_must_match_variant_and_price(self):
        import scrape_live_prices as scraper
        client = Mock()
        product = next(p for p in scraper.extract_products_from_ts(scraper.PRODUCTS_FILE) if p["id"] == "prod-03")
        row = {"id": 123, "title": product["quantity"], "price": "569", "compare_at_price": "599"}
        for variant, price, accepted in [(124, 56900, False), (123, 569, False), (123, 56900, True)]:
            details, stock = Mock(status_code=200), Mock(status_code=200, text="")
            details.json.return_value = {"product": {"title": product["name"], "variants": [row]}}
            stock.json.return_value = {"variants": [{"id": variant, "price": price, "available": True}]}
            client.session.get.side_effect = [details, stock]
            evidence, _, _ = scraper.scrape_official_shopify_via_scrapingant(client, product, "stub")
            self.assertEqual(bool(evidence), accepted)

    def test_provider_misses_keep_original_observations_and_limit_shopping(self):
        import scrape_live_prices as scraper
        from datetime import datetime
        from tempfile import TemporaryDirectory
        from unittest.mock import patch

        fixture = scraper.SNAPSHOT_FILE.parents[2] / "src/test/snapshot-2026-12-24.json"
        snapshot = json.loads(fixture.read_text())
        checked = datetime.fromisoformat(snapshot["updatedAt"].replace("Z", "+00:00"))
        with TemporaryDirectory() as directory, (
            patch.object(scraper, "_load_secret_file", return_value="stub")
        ), patch.object(scraper, "SNAPSHOT_FILE", fixture), patch.object(scraper, "ScraperClient"), patch.object(
            scraper, "scrape_official_shopify_via_scrapingant", return_value=(None, None, None)
        ), patch.object(
            scraper, "scrape_google_shopping", return_value=(None, None, None)
        ) as shopping, patch.object(scraper, "datetime", wraps=datetime) as clock:
            output = Path(directory) / "snapshot.json"
            clock.now.return_value = checked + scraper.timedelta(days=4)
            with patch.dict(os.environ, PW_SNAPSHOT_OUTPUT=str(output), PW_PRODUCT_LIMIT="0"):
                scraper.api_only_main()
            result = json.loads(output.read_text())
            self.assertLessEqual(shopping.call_count, 1)
            self.assertEqual(result["preservedCount"], snapshot["totalOffers"])
            for pid, entry in snapshot["products"].items():
                for old in entry["offers"]:
                    cached = result["products"][pid]["offers"][0]
                    self.assertEqual(cached, dict(old, sourceType="cached", status="cached",
                                                  preservedFrom=old["lastChecked"]))


if __name__ == "__main__":
    unittest.main()
