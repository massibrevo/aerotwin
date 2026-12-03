import { useState } from "react";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { tx, useLocale } from "../../i18n";

export default function WorldViewer({ onBack }: { onBack: () => void }) {
  useLocale();
  const [revision, setRevision] = useState(0);
  return (
    <section className="world-viewer" aria-label={tx("Worldwide live map")}>
      <header>
        <div>
          <h1>{tx("Worldwide live map")}</h1>
          <small>{tx("AvioADSB receiver network")}</small>
        </div>
        <div className="world-viewer-actions">
          <button type="button" onClick={onBack}>
            <ArrowLeft size={16} /> {tx("Back to AeroTwin radar")}
          </button>
          <button
            type="button"
            onClick={() => setRevision((n) => n + 1)}
            aria-label={tx("Reload world map")}
            title={tx("Reload world map")}
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </header>
      <iframe
        key={revision}
        src="https://avioadsb.org/embed/map?lat=15&lon=0&zoom=2"
        title={tx("AvioADSB world flight tracker")}
        referrerPolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin"
      />
    </section>
  );
}
