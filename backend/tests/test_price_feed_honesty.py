"""Honesty guarantees at the retailer-feed response boundary."""
from datetime import datetime, timedelta, timezone

import pytest
from pydantic import ValidationError

from src.api.schemas import LiveRetailerOfferSchema, ManualUrlCheckResponse


def complete_offer(**overrides):
    payload = {
        "retailer_name": "Example Shop",
        "store_id": "example",
        "status": "available",
        "listed_price": 799.0,
        "mrp": 999.0,
        "stock_status": "In Stock",
        "in_stock": True,
        "purchase_url": "https://shop.example/products/item-50ml",
        "variant_detected": "50 ml",
        "match_classification": "verified_match",
        "source_type": "verified_live",
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
    }
    payload.update(overrides)
    return payload


def test_complete_fresh_offer_keeps_selling_price_separate_from_mrp():
    offer = LiveRetailerOfferSchema(**complete_offer())
    assert offer.source_type == "verified_live"
    assert offer.listed_price == 799.0
    assert offer.mrp == 999.0
    assert offer.listed_price != offer.mrp


@pytest.mark.parametrize(
    "overrides",
    [
        {"retrieved_at": (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()},
        {"purchase_url": ""},
        {"variant_detected": None},
        {"in_stock": None, "stock_status": None},
    ],
)
def test_incomplete_or_stale_evidence_downgrades_verified_offer(overrides):
    offer = LiveRetailerOfferSchema(**complete_offer(**overrides))
    assert offer.source_type == "unverified"
    assert offer.match_classification == "unverified"
    assert offer.validation_notes


def test_missing_selling_price_and_malformed_price_do_not_verify():
    missing = LiveRetailerOfferSchema(**complete_offer(listed_price=None))
    assert missing.source_type == "unverified"

    with pytest.raises(ValidationError):
        LiveRetailerOfferSchema(**complete_offer(listed_price={"unexpected": "payload"}))


def test_catalogue_defaults_never_claim_live_or_in_stock():
    offer = LiveRetailerOfferSchema(
        retailer_name="Example Shop",
        store_id="example",
        status="catalogue",
        retrieved_at=datetime.now(timezone.utc).isoformat(),
    )
    assert offer.source_type == "catalogue"
    assert offer.match_classification == "unverified"
    assert offer.in_stock is None
    assert offer.stock_status is None


def test_manual_check_cannot_claim_verified_without_variant_field():
    result = ManualUrlCheckResponse(
        retailer_name="Example Shop",
        store_id="example",
        product_url="https://shop.example/item",
        verification_status="verified",
        listed_price=799,
        in_stock=True,
        stock_status="In Stock",
        retrieved_at=datetime.now(timezone.utc).isoformat(),
    )
    assert result.verification_status == "unverified"
    assert "exact variant" in result.validation_notes


def test_live_feed_endpoints_return_honest_unavailable_response():
    # There is no scraper/feed configured; the API must not fabricate offers.
    from fastapi import HTTPException
    from src.api.main import get_auto_live_comparison, check_manual_url
    from src.api.schemas import ManualUrlCheckRequest

    with pytest.raises(HTTPException) as auto_error:
        get_auto_live_comparison(product_id=1, slug=None, force_refresh=False)
    assert auto_error.value.status_code == 409
    with pytest.raises(HTTPException) as manual_error:
        check_manual_url(ManualUrlCheckRequest(url="https://shop.example/product"))
    assert manual_error.value.status_code == 409
