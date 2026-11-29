"""Price estimates for a listing.

Hemnet doesn't forecast final prices, so two signals are combined:
- bidding: how far over/under asking similar homes in the archive actually sold for;
- area level: Hemnet's average sold kr/m² for similar homes nearby ("Prisutveckling").
"""

import logging
from datetime import timedelta
from statistics import median, quantiles

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import session_scope
from app.hemnet.client import get_client
from app.models import Listing, utcnow
from app.services.boundaries import municipality_of
from app.services.matching import listing_places

log = logging.getLogger(__name__)

TREND_MAX_AGE = timedelta(days=30)
MIN_SALES = 6
SALES_WINDOW = timedelta(days=365)
RECENT_MONTHS = 3


def ensure_trend(listing_id: str) -> None:
    """Fetch Hemnet's area trend for listings archived before it was collected (or stale)."""
    with session_scope() as db:
        listing = db.get(Listing, listing_id)
        if listing is None or listing.status != "active":
            return
        if listing.price_trend_at and utcnow() - listing.price_trend_at < TREND_MAX_AGE:
            return
        slug = listing.slug
    try:
        detail = get_client().detail(slug, listing_id)
    except Exception as e:
        log.warning("Price trend fetch for %s failed: %s", listing_id, e)
        return
    with session_scope() as db:
        listing = db.get(Listing, listing_id)
        if detail.kind == "active":
            listing.price_trend = detail.fields.get("price_trend")
        listing.price_trend_at = utcnow()


def _round(v: float) -> int:
    return int(round(v / 10_000) * 10_000)


def _sold_comparables(db: Session, listing: Listing) -> list[tuple]:
    since = utcnow() - SALES_WINDOW
    q = select(
        Listing.id,
        Listing.asking_price,
        Listing.sold_price,
        Listing.sold_at,
        Listing.rooms,
        Listing.housing_form,
        Listing.districts,
        Listing.area_name,
        Listing.location_description,
        Listing.municipality,
    ).where(
        Listing.status == "sold",
        Listing.sold_price > 0,
        Listing.asking_price > 0,
        Listing.id != listing.id,
    )
    if listing.housing_form:
        q = q.where(Listing.housing_form == listing.housing_form)
    return [r for r in db.execute(q) if r.sold_at is None or r.sold_at >= since]


def bidding_forecast(db: Session, listing: Listing) -> tuple[dict | None, str | None]:
    """Expected final price from how similar sold homes went relative to their asking price."""
    if not listing.asking_price:
        return None, "No asking price to forecast from."
    sales = _sold_comparables(db, listing)
    places = list(dict.fromkeys(listing.districts or [])) or sorted(listing_places(listing))
    municipality = municipality_of(listing)

    def near_rooms(r) -> bool:
        return listing.rooms is None or (
            r.rooms is not None and abs(r.rooms - listing.rooms) <= 0.5
        )

    # Listings carry nested areas (Farsta, Söderort, Stockholm…); try the most specific first,
    # i.e. the one with the fewest sales, and widen only when there are too few.
    by_place = {p: [r for r in sales if p in listing_places(r)] for p in places}
    in_muni = [r for r in sales if municipality and municipality_of(r) == municipality]
    scopes = []
    # sorted() is stable, so ties keep Hemnet's order, which lists the specific area first.
    for place, rows in sorted(by_place.items(), key=lambda kv: len(kv[1])):
        scopes += [([r for r in rows if near_rooms(r)], place, True), (rows, place, False)]
    scopes += [
        ([r for r in in_muni if near_rooms(r)], municipality, True),
        (in_muni, municipality, False),
    ]
    for rows, scope, rooms_matched in scopes:
        if len(rows) < MIN_SALES:
            continue
        ratios = sorted(r.sold_price / r.asking_price for r in rows)
        q1, _, q3 = quantiles(ratios, n=4)
        mid = median(ratios)
        return {
            "low": _round(listing.asking_price * q1),
            "mid": _round(listing.asking_price * mid),
            "high": _round(listing.asking_price * q3),
            "change_low": round((q1 - 1) * 100, 1),
            "change_mid": round((mid - 1) * 100, 1),
            "change_high": round((q3 - 1) * 100, 1),
            "sales": len(rows),
            "scope": scope,
            "rooms_matched": rooms_matched,
        }, None
    return None, f"Fewer than {MIN_SALES} comparable sales archived yet."


def area_level(listing: Listing) -> dict | None:
    trend = listing.price_trend
    if not trend:
        return None
    recent = [m for m in trend["months"] if m.get("sqm_price") and m.get("sales")][-RECENT_MONTHS:]
    out = dict(trend)
    if recent:
        sales = sum(m["sales"] for m in recent)
        sqm = sum(m["sqm_price"] * m["sales"] for m in recent) / sales
        out |= {"recent_sqm_price": round(sqm), "recent_sales": sales, "recent_months": len(recent)}
        if listing.living_area:
            out["value"] = _round(sqm * listing.living_area)
        own = listing.sqm_price or (
            listing.asking_price / listing.living_area
            if listing.asking_price and listing.living_area
            else None
        )
        if own:
            out["asking_vs_area"] = round((own / sqm - 1) * 100, 1)
    return out


def estimate(db: Session, listing: Listing) -> dict:
    forecast, note = bidding_forecast(db, listing)
    return {"forecast": forecast, "forecast_note": note, "area": area_level(listing)}
