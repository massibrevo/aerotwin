import { tx, useLocale } from "./i18n";
import Airports from "./pages/Airports";
import MathMethods from "./pages/MathMethods";
import { memo, useCallback, useEffect, useLayoutEffect, useState } from "react";
import { NavLink, Link, Route, Routes, useLocation } from "react-router-dom";
import {
  Activity,
  BookOpen,
  ChevronRight,
  Compass,
  Database,
  FlaskConical,
  Gauge,
  GitBranch,
  Layers,
  Plane,
  Radio,
  ShieldCheck,
  ArrowRight,
  MapPin,
} from "lucide-react";
import { request, useApi, post } from "./api";
import { Badge } from "./components/UI";
import { presets, worldRegion } from "./presets";
import type {
  Mode,
  Airport,
  Aircraft,
  Snapshot,
  Summary,
  RecordedSession,
} from "./types";
import OverviewView from "./pages/Overview";
import RadarView from "./pages/Radar";
import PulseView from "./pages/Pulse";
import HistoricalView from "./pages/Historical";
import ForecastView from "./pages/Forecast";
import SimulatorView from "./pages/Simulator";
import DataPageView from "./pages/DataPage";
import AboutView from "./pages/About";
import AnalyticsView from "./pages/Analytics";
import GuideView from "./pages/Guide";
import { WorkspaceTools, Tip } from "./components/WorkspaceTools";
import { motion } from "motion/react";
const Overview = memo(OverviewView);
const Radar = memo(RadarView);
const Pulse = memo(PulseView);
const Historical = memo(HistoricalView);
const Forecast = memo(ForecastView);
const Simulator = memo(SimulatorView);
const DataPage = memo(DataPageView);
const About = memo(AboutView);
const Guide = memo(GuideView);
const Analytics = memo(AnalyticsView);
const nav = [
  ["/", "Control tower", Gauge],
  ["/radar", "Live radar", Radio],
  ["/pulse", "Airport pulse", Activity],
  ["/history", "Historical explorer", Layers],
  ["/forecast", "Forecast lab", FlaskConical],
  ["/analytics", "Analytics studio", Activity],
  ["/airports", "Airport explorer", MapPin],
  ["/network", "Disruption simulator", GitBranch],
  ["/data", "Data & experiments", Database],
  ["/about", "Methodology", BookOpen],
  ["/guide", "Guida all’uso", BookOpen],
] as const;
export default function App() {
  const locale = useLocale();
  useEffect(() => {
    document.title =
      locale === "it"
        ? "AeroTwin — Analisi del traffico aereo"
        : "AeroTwin — Aviation Intelligence";
  }, [locale]);
  const [theme, setTheme] = useState(
    () => localStorage.getItem("aerotwin:theme") ?? "light",
  );
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("aerotwin:theme", theme);
  }, [theme]);
  const [recordingNotice, setRecordingNotice] = useState("");
  const [recording, setRecording] = useState<{
    id: string;
    queryKey: string;
  }>();
  const [recordedSession, setRecordedSession] = useState<RecordedSession>();
  const [replayMs, setReplayMs] = useState(1000);
  const [mode, setMode] = useState<Mode>(() => {
    const params = new URLSearchParams(window.location.search);
    return window.location.pathname === "/radar" &&
      params.get("scope") === "world" &&
      params.get("mode") === "live"
      ? "live"
      : "demo";
  });
  const [region, setRegion] = useState<Airport>(() =>
    new URLSearchParams(window.location.search).get("scope") === "world"
      ? worldRegion
      : presets[0],
  );
  const world = region.iata === "WORLD" && (mode === "live" || mode === "demo");
  const [radius, setRadius] = useState(100);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [pendingFocus, setPendingFocus] = useState<string>();
  const [focusError, setFocusError] = useState("");
  const [radarError, setRadarError] = useState("");
  const [selected, setSelected] = useState<Aircraft>();
  const [frame, setFrame] = useState(0);
  const [refresh, setRefresh] = useState(30);
  const [paused, setPaused] = useState(false);
  const [reload, setReload] = useState(0);
  const [dataset, setDataset] = useState("synthetic");
  const [tick, setTick] = useState(Date.now());
  const summary = useApi<Summary>("/historical/summary?dataset=" + dataset);
  const location = useLocation();
  useLayoutEffect(() => {
    setSnapshot(undefined);
    setSelected(undefined);
    setFocusError("");
  }, [mode, region, radius]);
  useEffect(() => {
    setRadarError("");
    const abort = new AbortController();
    const path =
      mode === "recorded" && recordedSession
        ? `/recordings/${recordedSession.id}/frames?index=${frame}`
        : world
          ? `/aircraft/world?mode=${mode}&frame=${frame}`
          : `/aircraft?mode=${mode}&lat=${region.lat}&lon=${region.lon}&radius_nm=${radius}&frame=${frame}${recording && mode === "live" ? `&recording_id=${recording.id}` : ""}`;
    request<Snapshot>(path, { signal: abort.signal })
      .then((data) => {
        if (!abort.signal.aborted)
          setSnapshot({
            ...data,
            query_key: `${mode}:${region.lat}:${region.lon}:${radius}`,
          });
      })
      .catch((e) => {
        if (e.name !== "AbortError") setRadarError(e.message);
      });
    return () => abort.abort();
  }, [world, mode, region, radius, frame, reload, recording, recordedSession]);
  useEffect(() => {
    if (paused) return;
    const id = setInterval(
      () => {
        if (!document.hidden) {
          if (mode === "live") setReload((v) => v + 1);
          else if (mode === "recorded" && recordedSession)
            setFrame((f) => Math.min(f + 1, recordedSession.frames - 1));
          else setFrame((f) => (f + 1) % 20);
        }
      },
      mode === "recorded" ? replayMs : Math.max(30, refresh) * 1000,
    );
    return () => clearInterval(id);
  }, [mode, refresh, paused, replayMs, recordedSession]);
  useEffect(() => {
    const id = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const age =
    mode === "live" && snapshot?.received_at
      ? Math.max(0, (tick - Date.parse(snapshot.received_at)) / 1000)
      : null;
  const stopRecording = useCallback(async () => {
    const key = recording?.id;
    setRecording(undefined);
    if (key) await post(`/recordings/${key}/stop`, {});
  }, [recording]);
  const startRecording = useCallback(
    async (label: string, days: number) => {
      if (world) throw new Error("Choose a region to record.");
      if (mode !== "live") throw new Error("Select Live ADS-B first");
      const created = await post<{ id: string }>("/recordings", {
        label,
        lat: region.lat,
        lon: region.lon,
        radius_nm: radius,
        retention_days: days,
      });
      setRecordingNotice("");
      setRecording({
        id: created.id,
        queryKey: `${region.lat}:${region.lon}:${radius}`,
      });
      setPaused(false);
    },
    [world, mode, region, radius],
  );
  useEffect(() => {
    if (
      recording &&
      (mode !== "live" ||
        world ||
        recording.queryKey !== `${region.lat}:${region.lon}:${radius}`)
    ) {
      void stopRecording().catch(() => {});
    }
  }, [world, mode, region.lat, region.lon, radius, recording, stopRecording]);
  useEffect(() => {
    if (recording && snapshot?.recording_state?.status === "stopped") {
      setRecording(undefined);
      setRecordingNotice(
        snapshot.recording_state.reason ?? "Recording stopped",
      );
    }
  }, [snapshot, recording]);
  const playRecording = useCallback((session: RecordedSession) => {
    setRecordedSession(session);
    setFrame(0);
    setPaused(true);
    setMode("recorded");
    setRegion({
      iata: "CUSTOM",
      name: session.label,
      lat: session.query.lat,
      lon: session.query.lon,
      tz: "UTC",
    });
    setRadius(session.query.radius_nm);
  }, []);
  const locateAircraft = useCallback((a: Aircraft) => {
    setFocusError("");
    setPendingFocus(a.icao24.toLowerCase());
    setMode("live");
    setRegion({
      iata: "CUSTOM",
      name: `Aircraft ${a.callsign ?? a.icao24}`,
      lat: a.lat,
      lon: a.lon,
      tz: "UTC",
    });
  }, []);
  useEffect(() => {
    if (pendingFocus && mode !== "live") {
      setPendingFocus(undefined);
      return;
    }
    if (
      !pendingFocus ||
      !snapshot ||
      snapshot.query_key !== `${mode}:${region.lat}:${region.lon}:${radius}`
    )
      return;
    const found = snapshot.aircraft.find(
      (a) => a.icao24.toLowerCase() === pendingFocus,
    );
    if (found) setSelected(found);
    else
      setFocusError(
        "Coverage moved to the lookup position, but this aircraft was not returned in the new snapshot. It may have moved or the provider is unavailable.",
      );
    setPendingFocus(undefined);
  }, [pendingFocus, snapshot, mode, region.lat, region.lon, radius]);
  useEffect(() => {
    if (
      !paused &&
      mode === "recorded" &&
      recordedSession &&
      frame >= recordedSession.frames - 1
    )
      setPaused(true);
  }, [mode, recordedSession, frame, paused]);
  const title =
    location.pathname === "/math"
      ? "Mathematical methods"
      : (nav.find((n) => n[0] === location.pathname)?.[1] ?? "AeroTwin");
  const refreshNow = useCallback(() => setReload((v) => v + 1), []);
  const props = {
    mode,
    setMode,
    region,
    setRegion,
    radius,
    setRadius,
    snapshot,
    radarError,
    selected,
    setSelected,
    frame,
    setFrame,
    refresh,
    setRefresh,
    paused,
    setPaused,
    age,
    refreshNow,
    recordingId: recording?.id,
    recordingNotice,
    onRecordingDeleted: (key: string) => {
      if (recordedSession?.id === key) {
        setRecordedSession(undefined);
        setMode("demo");
        setFrame(0);
      }
    },
    recordedSession,
    replayMs,
    setReplayMs,
    startRecording,
    stopRecording,
    playRecording,
    locateAircraft,
    focusError,
  };
  return (
    <div
      className={`app-shell ${location.pathname === "/radar" ? "is-radar" : ""} route-${location.pathname.split("/")[1] || "overview"}`}
      data-theme={theme}
    >
      <aside className="sidebar">
        <Link className="brand" to="/">
          <div className="brand-symbol">
            <Plane size={25} />
          </div>
          <span>
            {tx("AeroTwin")}
            <small>{tx("AVIATION INTELLIGENCE")}</small>
          </span>
        </Link>
        <div className="workspace-label">
          {tx("WORKSPACE ")}
          <span>{tx("LOCAL")}</span>
        </div>
        <nav>
          {nav.map(([path, label, Icon], i) => (
            <Tip key={path} label={tx(label)}>
              <NavLink
                aria-label={tx(label)}
                title={tx(label)}
                to={path}
                end={path === "/"}
              >
                <Icon size={18} />
                <span>{tx(label)}</span>
                {i === 1 && <span className="nav-dot" />}
              </NavLink>
            </Tip>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-status">
            <ShieldCheck size={17} />
            <div>
              {tx("Local-first workspace")}
              <small>{tx("No keys. No telemetry.")}</small>
            </div>
          </div>
          <div className="version">
            {tx("AEROTWIN / v0.6.0 ")}
            <span>{tx("RESEARCH")}</span>
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            {tx("Workspace ")}
            <ChevronRight size={13} />
            <span>{tx(title)}</span>
          </div>
          <div className="topbar-right">
            <WorkspaceTools
              theme={theme}
              onTheme={() =>
                setTheme((x) => (x === "light" ? "dark" : "light"))
              }
            />
            <span className="utc-clock">
              {tx(new Date(tick).toISOString().slice(11, 19))} {tx(" UTC")}
            </span>
            <Badge tone={mode === "live" ? "cyan" : "amber"}>
              {tx(
                mode === "demo"
                  ? "SYNTHETIC DEMO"
                  : mode === "recorded"
                    ? "RECORDED · NOT LIVE"
                    : mode === "replay"
                      ? "REPLAY · SYNTHETIC"
                      : snapshot?.status === "live" && !radarError
                        ? recording
                          ? "LIVE · REC"
                          : "LIVE"
                        : snapshot?.status === "choose_area"
                          ? "World radar"
                          : snapshot || radarError
                            ? "LIVE UNAVAILABLE"
                            : "CONNECTING",
              )}
            </Badge>
            <div className="avatar">{tx("AT")}</div>
          </div>
        </header>
        <main>
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                <span className="page-accent-mark" />
                {tx("AEROTWIN /")}
                {tx(" ")}
                {tx(
                  location.pathname === "/"
                    ? "OPERATIONS OVERVIEW"
                    : tx(title).toUpperCase(),
                )}
              </div>
              <h1>
                {tx(
                  location.pathname === "/"
                    ? "Your airspace. In perspective."
                    : title,
                )}
              </h1>
              <p>
                {tx(
                  location.pathname === "/"
                    ? "Observe the skies. Explore the data. Understand the network."
                    : "A transparent workspace for aviation research and reproducible experiments.",
                )}
              </p>
            </div>
            <div className="heading-actions">
              <label className="compact">
                {tx("Historical dataset")}
                <select
                  aria-label={tx("Historical dataset")}
                  value={dataset}
                  onChange={(e) => setDataset(e.target.value)}
                >
                  <option value="synthetic">{tx("Synthetic examples")}</option>
                  <option value="bts">{tx("Imported BTS")}</option>
                </select>
              </label>
            </div>
          </div>
          <div className="mode-banner">
            <Compass size={16} />
            <span>
              {tx(
                mode === "demo"
                  ? `Offline workspace · Aircraft are synthetic examples. Historical dataset: ${dataset === "synthetic" ? "synthetic examples" : "imported BTS"}.`
                  : mode === "recorded"
                    ? "Recorded ADS-B observations · historic capture times, not LIVE. Frame replay speed is not real time."
                    : mode === "replay"
                      ? "Replay · Bundled synthetic BCN snapshots recorded at a fixed example epoch."
                      : "Live ADS-B · Community observations in queried coverage; no verified routes or delay information.",
              )}
            </span>
            <Link to="/about">
              {tx("Read methodology ")}
              <ArrowRight size={13} />
            </Link>
          </div>
          <motion.div
            className="route-content"
            key={location.pathname}
            initial={{ opacity: 0, y: location.pathname === "/radar" ? 0 : 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22 }}
          >
            <Routes>
              <Route
                path="/"
                element={
                  <Overview
                    summary={summary.data}
                    error={summary.error}
                    {...props}
                  />
                }
              />
              <Route path="/radar" element={<Radar {...props} />} />
              <Route
                path="/pulse"
                element={<Pulse {...props} dataset={dataset} />}
              />
              <Route
                path="/history"
                element={<Historical dataset={dataset} setMode={setMode} />}
              />
              <Route path="/forecast" element={<Forecast />} />
              <Route
                path="/analytics"
                element={<Analytics key={dataset} dataset={dataset} />}
              />
              <Route
                path="/network"
                element={<Simulator dataset={dataset} />}
              />
              <Route path="/airports" element={<Airports />} />
              <Route path="/math" element={<MathMethods />} />
              <Route path="/data" element={<DataPage />} />
              <Route path="/about" element={<About />} />
              <Route path="/guide" element={<Guide />} />
              <Route
                path="*"
                element={
                  <div className="notice">
                    {tx("Page not found. ")}
                    <Link to="/">{tx("Return to control tower")}</Link>
                  </div>
                }
              />
            </Routes>
          </motion.div>
          <footer>
            <span>
              <i className="dot" /> {tx(" LOCAL COMPUTE · OPEN SOURCE")}
            </span>
            <span>
              {tx(
                "Research & education only · Not for operational aviation decisions",
              )}
            </span>
          </footer>
        </main>
      </div>
    </div>
  );
}
