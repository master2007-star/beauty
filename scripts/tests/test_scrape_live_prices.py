import json
import os
import sys
import unittest
from pathlib import Path

from bs4 import BeautifulSoup

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
# Unit tests must not wait on the production request pacing (5s/request).
os.environ["PW_SCRAPE_DELAY"] = "0"
from scrape_live_prices import (  # noqa: E402
    ScraperClient,
    availability_label,
    extract_schema_org_jsonld,
    parse_availability,
    parse_numeric_price,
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
