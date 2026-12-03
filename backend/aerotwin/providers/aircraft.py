"""Keyless ADSB.lol adapter. Never substitutes synthetic positions on live failure."""

import asyncio
import json
import math
import os
import re
import time
from datetime import UTC, datetime, timedelta
from typing import Protocol

import httpx
from aerotwin.config import DATA
from pydantic import BaseModel, Field, ValidationError


class Aircraft(BaseModel):
    icao24: str
    callsign: str | None = None
    registration: str | None = None
    aircraft_type: str | None = None
    emitter_category: str | None = None
    description: str | None = None
    geometric_altitude_ft: float | None = None
    indicated_airspeed_kt: float | None = None
    true_airspeed_kt: float | None = None
    mach: float | None = None
    magnetic_heading_deg: float | None = None
    true_heading_deg: float | None = None
    geometric_rate_fpm: float | None = None
    selected_altitude_ft: float | None = None
    altimeter_hpa: float | None = None
    squawk: str | None = None
    lat: float = Field(ge=-90, le=90, allow_inf_nan=False)
    lon: float = Field(ge=-180, le=180, allow_inf_nan=False)
    ground_speed_kt: float | None = Field(default=None, ge=0, le=1500, allow_inf_nan=False)
    altitude_ft: float | None = Field(default=None, ge=-2000, le=100000, allow_inf_nan=False)
    ground: bool = False
    track_deg: float | None = Field(default=None, ge=0, le=360, allow_inf_nan=False)
    vertical_rate_fpm: float | None = Field(default=None, allow_inf_nan=False)
    observed_at_utc: str
    received_at_utc: str
    provider: str
    data_age_seconds: float = Field(ge=0, allow_inf_nan=False)


class AircraftProvider(Protocol):
    async def snapshot(self, lat: float, lon: float, radius_nm: float) -> dict: ...


def optional_number(value, low, high):
    if isinstance(value, (int, float)) and not isinstance(value, bool) and low <= value <= high:
        return value
    return None


def parse_response(payload, received=None):
    now = received or datetime.now(UTC)
    rows, rejected = [], 0
    for r in payload.get("ac", []):
        try:
            # seen_pos is the age of position, not the last transponder message.
            age = float(r.get("seen_pos", r.get("seen")))
            if not math.isfinite(age) or not 0 <= age <= 604800:
                raise ValueError("Position age is missing or invalid")
            a = Aircraft(
                icao24=r["hex"],
                callsign=(r.get("flight") or "").strip() or None,
                registration=r.get("r") if isinstance(r.get("r"), str) else None,
                aircraft_type=r.get("t") if isinstance(r.get("t"), str) else None,
                emitter_category=r.get("category")
                if re.fullmatch(r"[A-D][0-7]", str(r.get("category")))
                else None,
                description=r["desc"][:100].strip() if isinstance(r.get("desc"), str) else None,
                geometric_altitude_ft=optional_number(r.get("alt_geom"), -2000, 100000),
                indicated_airspeed_kt=optional_number(r.get("ias"), 0, 1500),
                true_airspeed_kt=optional_number(r.get("tas"), 0, 1500),
                mach=optional_number(r.get("mach"), 0, 5),
                magnetic_heading_deg=optional_number(r.get("mag_heading"), 0, 360),
                true_heading_deg=optional_number(r.get("true_heading"), 0, 360),
                geometric_rate_fpm=optional_number(r.get("geom_rate"), -30000, 30000),
                selected_altitude_ft=optional_number(r.get("nav_altitude_mcp"), -2000, 100000),
                altimeter_hpa=optional_number(r.get("nav_qnh"), 800, 1100),
                squawk=r["squawk"]
                if isinstance(r.get("squawk"), str) and re.fullmatch(r"[0-7]{4}", r["squawk"])
                else None,
                lat=r["lat"],
                lon=r["lon"],
                ground_speed_kt=r.get("gs"),
                altitude_ft=None if r.get("alt_baro") == "ground" else r.get("alt_baro"),
                ground=r.get("alt_baro") == "ground",
                track_deg=r.get("track"),
                vertical_rate_fpm=r.get("baro_rate"),
                provider="ADSB.lol",
                received_at_utc=now.isoformat(),
                observed_at_utc=(now - timedelta(seconds=age)).isoformat(),
                data_age_seconds=age,
            )
            rows.append(a.model_dump())
        except (KeyError, TypeError, ValueError, AttributeError, OverflowError, ValidationError):
            rejected += 1
    return rows, rejected


class AdsbLolProvider:
    def __init__(self, transport=None):
        self.transport = transport
        self.cache = {}
        self.lock = asyncio.Lock()
        self.next_request = 0.0
        self.failures = 0
        self.last_error = None
        self.last_received = None

    async def snapshot(self, lat, lon, radius_nm):
        key = (round(lat, 3), round(lon, 3), round(radius_nm, 1))
        return await self.fetch(key, f"lat/{lat}/lon/{lon}/dist/{radius_nm}")

    async def world(self):
        key = os.environ.get("AEROTWIN_ADSB_FEEDER_KEY", "").strip()
        if not key:
            return {
                "mode": "live",
                "status": "choose_area",
                "source": "ADSB.lol",
                "aircraft": [],
                "received_at": None,
                "attribution": "ADSB.lol · ODbL",
            }
        return await self.fetch(("world",), "", world_key=key)

    async def lookup(self, kind, query):
        patterns = {
            "hex": r"[0-9A-F]{6}",
            "callsign": r"[A-Z0-9]{2,12}",
            "registration": r"[A-Z0-9][A-Z0-9-]{1,15}",
        }
        query = query.strip().upper()
        if kind not in patterns or not re.fullmatch(patterns[kind], query):
            raise ValueError("Use an exact callsign, registration or six-digit ICAO hex code")
        path = "reg" if kind == "registration" else kind
        return await self.fetch(("search", kind, query), f"{path}/{query}")

    async def fetch(self, key, path, *, world_key=None):
        async with self.lock:
            now = time.monotonic()
            if key in self.cache and now - self.cache[key][0] < 30:
                cached = dict(self.cache[key][1])
                cached["cached"] = True
                return cached
            if now < self.next_request and self.last_error is None and self.next_request - now <= 1.1:
                await asyncio.sleep(self.next_request - now)
                now = time.monotonic()
            if now < self.next_request:
                return self.unavailable(
                    "Provider cooldown; retry after the displayed interval.",
                    math.ceil(self.next_request - now),
                )
            try:
                async with httpx.AsyncClient(
                    timeout=10,
                    transport=self.transport,
                    headers={"User-Agent": "AeroTwin/0.4 (+https://github.com/massibrevo/aerotwin)"},
                ) as client:
                    if world_key:
                        response = await client.get(
                            "https://re-api.adsb.lol/?all_with_pos",
                            headers={"x-api-key": world_key},
                        )
                    else:
                        response = await client.get(f"https://api.adsb.lol/v2/{path}")
                if response.status_code == 429:
                    try:
                        retry = min(600, max(30, float(response.headers.get("Retry-After", 60))))
                    except ValueError:
                        retry = 60
                    self.next_request = now + retry
                    self.last_error = "ADSB.lol rate limited (429)."
                    return self.unavailable(self.last_error, retry)
                response.raise_for_status()
                payload = response.json()
                if world_key and isinstance(payload, dict) and "aircraft" in payload:
                    payload = {"ac": payload["aircraft"]}
                if not isinstance(payload, dict) or not isinstance(payload.get("ac"), list):
                    raise ValueError("Unexpected ADSB.lol schema: missing ac array")
                rows, rejected = parse_response(payload)
                self.last_received = datetime.now(UTC).isoformat()
                self.failures, self.last_error = 0, None
                self.next_request = now + 1.1
                result = {
                    "mode": "live",
                    "status": "live",
                    "source": "ADSB.lol",
                    "aircraft": rows,
                    "received_at": self.last_received,
                    "rejected": rejected,
                    "cached": False,
                    "attribution": "ADSB.lol community observations · ODbL",
                    "retry_after_seconds": 30,
                }
                if len(self.cache) >= 32:
                    self.cache.pop(next(iter(self.cache)))
                self.cache[key] = (now, result)
                return result
            except (httpx.HTTPError, ValueError) as exc:
                self.failures += 1
                retry = min(300, 30 * 2 ** min(self.failures - 1, 4)) + 1
                self.next_request = now + retry
                self.last_error = (
                    f"Live observations unavailable ({type(exc).__name__}). Select demo or replay explicitly."
                )
                return self.unavailable(self.last_error, retry)

    def unavailable(self, message, retry):
        return {
            "mode": "live",
            "status": "unavailable",
            "source": "ADSB.lol",
            "aircraft": [],
            "received_at": None,
            "error": message,
            "retry_after_seconds": retry,
            "attribution": "ADSB.lol · ODbL",
        }


class SyntheticProvider:
    def snapshot(self, lat, lon, radius_nm, frame=0, *, world=False):
        # Epoch is deliberately fixed. Timestamps cannot be mistaken for current observations.
        epoch = datetime(2025, 1, 1, 12, tzinfo=UTC) + timedelta(seconds=frame * 30)
        rows = []
        for i in range(42):
            angle = i * 2.39996 + frame * 0.012
            type_code, emitter, speed_limit, altitude_limit = (
                ("A320", "A3", 480, 39000),
                ("B738", "A3", 480, 39000),
                ("B77W", "A5", 480, 39000),
                ("AT76", "A2", 275, 24000),
                ("C172", "A1", 125, 10000),
                ("R44", "A7", 110, 6500),
            )[i % 6]
            speed = min(speed_limit, 180 + (i * 37) % 300)
            if world:
                # A deterministic equal-area distribution. Each frame moves the same identities.
                y = math.degrees(math.asin(2 * (i + 0.5) / 42 - 1))
                east_nm = speed * frame / 120
                longitude = math.degrees(i * 2.39996) + east_nm / (60 * math.cos(math.radians(y)))
                x = (longitude + 180) % 360 - 180
            else:
                distance = radius_nm * (0.15 + 0.8 * ((i * 17 % 43) / 43))
                y = max(-89.9, min(89.9, lat + math.cos(angle) * distance / 60))
                x = (
                    (lon + math.sin(angle) * distance / (60 * max(0.05, math.cos(math.radians(lat))))) + 180
                ) % 360 - 180
            rows.append(
                Aircraft(
                    icao24=f"{(0xB00000 if world else 0xA00000) + i:06x}",
                    callsign=f"SYN{i + (201 if world else 101)}",
                    aircraft_type=type_code,
                    emitter_category=emitter,
                    lat=y,
                    lon=x,
                    ground_speed_kt=speed,
                    altitude_ft=min(altitude_limit, 2000 + (i * 1300) % 38000),
                    track_deg=90 if world else (math.degrees(angle) + 90) % 360,
                    vertical_rate_fpm=[-800, 0, 900][i % 3],
                    observed_at_utc=epoch.isoformat(),
                    received_at_utc=epoch.isoformat(),
                    provider="SYNTHETIC",
                    data_age_seconds=0,
                ).model_dump()
            )
        return {
            "mode": "demo",
            "status": "synthetic",
            "source": "SYNTHETIC DEMO",
            "aircraft": rows,
            "received_at": epoch.isoformat(),
            "frame": frame,
            "attribution": "Seeded AeroTwin examples · MIT",
        }


class RecordedReplayProvider:
    def snapshot(self, frame=0):
        path = DATA / "demo" / "replay.json"
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(
                json.dumps([SyntheticProvider().snapshot(41.297, 2.078, 100, n) for n in range(20)])
            )
        frames = json.loads(path.read_text())
        result = dict(frames[frame % len(frames)])
        result.update(
            mode="replay",
            status="replay",
            source="REPLAY · SYNTHETIC BCN RECORDING",
            frame=frame % len(frames),
        )
        return result
