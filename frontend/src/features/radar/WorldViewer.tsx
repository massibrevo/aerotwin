import { useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ScanSearch, RefreshCw } from "lucide-react";
import { categories } from "./categories";
import { tx, useLocale } from "../../i18n";

export default function WorldViewer({
  onBack,
  onInspect,
}: {
  onBack: () => void;
  onInspect: (lat: number, lon: number, radius: number) => void;
}) {
  useLocale();
  const [revision, setRevision] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);
  const [view, setView] = useState<{
    lat: number;
    lon: number;
    zoom: number;
  }>();
  useLayoutEffect(() => {
    const moved = (event: MessageEvent) => {
      if (
        event.origin !== "https://avioadsb.org" ||
        !frame.current ||
        event.source !== frame.current.contentWindow
      )
        return;
      const data = event.data;
      if (data?.source !== "avioadsb-widget" || data.type !== "view") return;
      const { lat, lon, zoom } = data;
      if (
        Number.isFinite(lat) &&
        Math.abs(lat) <= 85.1 &&
        Number.isFinite(lon) &&
        Number.isFinite(zoom) &&
        zoom >= 0 &&
        zoom <= 24
      ) {
        setView({ lat, lon: (((lon % 360) + 540) % 360) - 180, zoom });
      }
    };
    window.addEventListener("message", moved);
    return () => window.removeEventListener("message", moved);
  }, []);
  const inspect = () => {
    if (!view || view.zoom < 4) {
      onBack();
      return;
    }
    // MapLibre uses 512-pixel tiles. Fit the short axis of the visible map to a regional circle.
    const shortAxis = Math.min(
      frame.current?.clientWidth ?? 512,
      frame.current?.clientHeight ?? 512,
    );
    const nmPerPixel =
      (21600 * Math.cos((view.lat * Math.PI) / 180)) / (512 * 2 ** view.zoom);
    onInspect(
      view.lat,
      view.lon,
      Math.max(1, Math.min(250, Math.round((shortAxis * nmPerPixel) / 2))),
    );
  };
  return (
    <section className="world-viewer" aria-label={tx("Worldwide live map")}>
      <header>
        <div>
          <h1>{tx("Worldwide live map")}</h1>
          <small>{tx("AvioADSB receiver network")}</small>
        </div>
        <div className="world-viewer-actions">
          <button type="button" className="inspect-airspace" onClick={inspect}>
            <ScanSearch size={16} />{" "}
            {tx(
              view && view.zoom >= 4
                ? "Inspect this airspace"
                : "Choose airspace for details",
            )}
          </button>
          <button type="button" onClick={onBack}>
            <ArrowLeft size={16} /> {tx("Back to AeroTwin radar")}
          </button>
          <button
            type="button"
            onClick={() => {
              setView(undefined);
              setRevision((n) => n + 1);
            }}
            aria-label={tx("Reload world map")}
            title={tx("Reload world map")}
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </header>
      <iframe
        ref={frame}
        key={revision}
        src={`https://avioadsb.org/embed/map?lat=15&lon=0&zoom=2&theme=dark&accent=${categories.jet.color.slice(1)}`}
        title={tx("AvioADSB world flight tracker")}
        referrerPolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin"
      />
    </section>
  );
}
