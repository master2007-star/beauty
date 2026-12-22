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
    variant_mismatch_note,
    scrape_google_shopping,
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
        self.assertIn("discovery-only", note)

    def test_variant_matching_normalizes_units_and_rejects_packs(self):
        self.assertEqual(normalized_variant("0.05 kg"), normalized_variant("50 g"))
        self.assertEqual(normalized_variant("30 ml"), (30.0, "ml"))
        self.assertIsNone(normalized_variant("Pack of 2 x 30 ml"))
        self.assertIsNotNone(variant_mismatch_note("Mini 15 ml", "30 ml"))
        self.assertIsNone(variant_mismatch_note("50 g", "0.05 kg"))
        self.assertIn("variant mismatch: found 80g, catalogue 50 g", variant_mismatch_note("80g", "50 g"))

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


if __name__ == "__main__":
    unittest.main()
