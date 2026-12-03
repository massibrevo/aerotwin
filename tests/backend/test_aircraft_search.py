import httpx
import pytest
from aerotwin.providers.aircraft import AdsbLolProvider
from aerotwin.providers.details import AircraftDetails


@pytest.mark.parametrize(
    "kind,query,path",
    [
        ("hex", "0200ea", "/v2/hex/0200EA"),
        ("registration", "CN-RGG", "/v2/reg/CN-RGG"),
        ("callsign", "RAM964Y", "/v2/callsign/RAM964Y"),
    ],
)
async def test_exact_search_uses_fixed_provider_path(kind, query, path):
    seen = []

    def handler(req):
        seen.append(req)
        return httpx.Response(
            200,
            json={
                "ac": [
                    {"hex": "0200ea", "flight": "RAM964Y", "r": "CN-RGG", "lat": 41, "lon": 2, "seen_pos": 1}
                ]
            },
        )

    p = AdsbLolProvider(httpx.MockTransport(handler))
    data = await p.lookup(kind, query)
    assert data["status"] == "live" and data["aircraft"][0]["registration"] == "CN-RGG"
    assert str(seen[0].url.path) == path
    await p.lookup(kind, query)
    assert len(seen) == 1
    with pytest.raises(ValueError):
        await p.lookup(kind, "../evil")


async def test_global_search_failure_never_fabricates_positions():
    p = AdsbLolProvider(httpx.MockTransport(lambda _: httpx.Response(429)))
    data = await p.lookup("hex", "0200ea")
    assert data["status"] == "unavailable" and not data["aircraft"]


async def test_details_match_identity_and_mark_route_unverified():
    def handler(req):
        return httpx.Response(
            200,
            json={"hex": "0200EA", "manufacturer": "Boeing", "registered_owner": "Example owner"}
            if "/aircraft/" in req.url.path
            else {
                "callsign": "RAM964Y",
                "updated_at": "2014-04-20T11:02:19Z",
                "airports": [{"icao": "GMMN", "iata": "CMN"}, {"icao": "LEBL", "iata": "BCN"}],
            },
        )

    p = AircraftDetails(httpx.MockTransport(handler))
    data = await p.lookup("0200ea", "RAM964Y")
    assert data["aircraft"]["manufacturer"] == "Boeing"
    assert data["route_reference"]["verified_for_observation"] is False
    assert data["route_reference"]["updated_at"].startswith("2014")
    assert "owner may differ" in data["caveat"]


async def test_details_bad_identity_bad_route_and_failure_are_safe():
    p = AircraftDetails(
        httpx.MockTransport(
            lambda _: httpx.Response(200, json={"hex": "ffffff", "callsign": "WRONG", "airports": None})
        )
    )
    data = await p.lookup("0200ea", "RAM964Y")
    assert data["aircraft"] is None and data["route_reference"] is None
    p = AircraftDetails(httpx.MockTransport(lambda _: httpx.Response(503)))
    assert (await p.lookup("0200ea"))["status"] == "unavailable"
    with pytest.raises(ValueError):
        await p.lookup("../evil")


async def test_world_feed_is_optional_cached_and_separate_from_public_requests(monkeypatch):
    queries = []

    def handler(req):
        queries.append(req)
        return httpx.Response(
            200, json={"aircraft": [{"hex": "a00001", "lat": -34, "lon": 179.99, "seen_pos": 2}]}
        )

    provider = AdsbLolProvider(httpx.MockTransport(handler))
    monkeypatch.delenv("AEROTWIN_ADSB_FEEDER_KEY", raising=False)
    assert (await provider.world())["status"] == "choose_area"
    assert not queries
    monkeypatch.setenv("AEROTWIN_ADSB_FEEDER_KEY", "fixture-key")
    snap = await provider.world()
    assert snap["status"] == "live" and snap["aircraft"][0]["lon"] == 179.99
    assert (await provider.world())["cached"]
    assert len(queries) == 1
    assert str(queries[0].url) == "https://re-api.adsb.lol/?all_with_pos"
    assert queries[0].headers["x-api-key"] == "fixture-key"
    denied = AdsbLolProvider(httpx.MockTransport(lambda _: httpx.Response(403)))
    unavailable = await denied.world()
    assert unavailable["status"] == "unavailable" and not unavailable["aircraft"]


def test_world_demo_covers_both_hemispheres_with_reproducible_distinct_identities():
    from aerotwin.providers.aircraft import SyntheticProvider

    demo = SyntheticProvider()
    rows = demo.snapshot(0, 0, 0, world=True)["aircraft"]
    assert rows == demo.snapshot(0, 0, 0, world=True)["aircraft"]
    assert len({r["icao24"] for r in rows}) == len(rows) == 42
    assert all(r["provider"] == "SYNTHETIC" for r in rows)
    assert min(r["lon"] for r in rows) < -170 and max(r["lon"] for r in rows) > 170
    assert min(r["lat"] for r in rows) < -65 and max(r["lat"] for r in rows) > 65
    assert rows[0]["lon"] != demo.snapshot(0, 0, 0, 1, world=True)["aircraft"][0]["lon"]


def test_extra_telemetry_preserves_valid_zero_and_omits_malformed_optional_values():
    from aerotwin.providers.aircraft import parse_response

    rows, rejected = parse_response(
        {
            "ac": [
                {
                    "hex": "a00001",
                    "lat": 35,
                    "lon": 12,
                    "seen_pos": 1,
                    "category": "A7",
                    "squawk": "0023",
                    "ias": 0,
                    "tas": "bad",
                    "true_heading": 0,
                    "geom_rate": float("inf"),
                    "nav_altitude_mcp": True,
                }
            ]
        }
    )
    assert rejected == 0
    a = rows[0]
    assert (a["emitter_category"], a["squawk"], a["indicated_airspeed_kt"], a["true_heading_deg"]) == (
        "A7",
        "0023",
        0,
        0,
    )
    assert a["geometric_rate_fpm"] is a["true_airspeed_kt"] is a["selected_altitude_ft"] is None
