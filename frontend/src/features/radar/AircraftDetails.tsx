import { tx, useLocale, numberLocale } from "../../i18n";
import { useEffect, useState } from "react";
import { request } from "../../api";
import type { Aircraft } from "../../types";
type Details = {
  aircraft: {
    registration: string | null;
    manufacturer: string | null;
    type: string | null;
    registered_owner: string | null;
    operator_flag_code: string | null;
  } | null;
  route_reference: {
    airports: { icao: string; iata: string | null; name: string | null }[];
    updated_at: string | null;
    verified_for_observation: false;
  } | null;
  retrieved_at: string;
  caveat: string;
};
export default function AircraftDetails({
  aircraft,
  live,
}: {
  aircraft: Aircraft;
  live: boolean;
}) {
  useLocale();
  const [data, setData] = useState<Details>();
  const [loading, setLoading] = useState(false);
  const eligible =
    live &&
    aircraft.provider === "ADSB.lol" &&
    /^[a-f\d]{6}$/i.test(aircraft.icao24);
  useEffect(() => {
    if (!eligible) return;
    const abort = new AbortController();
    setLoading(true);
    setData(undefined);
    const callsign =
      aircraft.callsign && /^[a-z\d]{2,12}$/i.test(aircraft.callsign)
        ? `?callsign=${encodeURIComponent(aircraft.callsign)}`
        : "";
    request<Details>(`/aircraft/${aircraft.icao24}/details${callsign}`, {
      signal: abort.signal,
    })
      .then((d) => {
        if (!abort.signal.aborted) setData(d);
      })
      .catch(() => {})
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [eligible, aircraft.icao24, aircraft.callsign]);
  if (!eligible)
    return (
      <p className="reference-note">
        {tx(
          aircraft.provider === "ADSB.lol"
            ? "Recorded observation · no live metadata request."
            : "Synthetic aircraft · no real identity or route lookup.",
        )}
      </p>
    );
  const conflict =
    data?.aircraft?.registration &&
    aircraft.registration &&
    data.aircraft.registration !== aircraft.registration;
  return (
    <section
      className="aircraft-reference"
      aria-label={tx("Aircraft database details")}
    >
      <h3>
        {tx("Aircraft details")}
        {tx(" ")}
        <a href="https://hexdb.io/" target="_blank" rel="noreferrer">
          {tx("HexDB ↗")}
        </a>
      </h3>
      {loading ? (
        <p role="status">{tx("Loading database reference…")}</p>
      ) : (
        <>
          {data?.route_reference ? (
            <div className="route-reference">
              <strong>{tx("Unverified route reference")}</strong>
              <ol className="route-stops">
                {data.route_reference.airports.map((airport, index) => (
                  <li key={index}>
                    <b>{airport.iata ?? airport.icao}</b>
                    <span>{airport.name ?? airport.icao}</span>
                  </li>
                ))}
              </ol>
              <small>
                {tx("Database update: ")}
                {tx(data.route_reference.updated_at ?? "Unknown")}
                {tx(". Callsign association; not confirmed for this flight.")}
              </small>
            </div>
          ) : (
            <p className="reference-note">
              {tx("Verified route / schedule: unavailable.")}
            </p>
          )}
          {data?.aircraft ? (
            <dl>
              {Object.entries({
                Manufacturer: data.aircraft.manufacturer,
                Model: data.aircraft.type,
                "Registered owner": data.aircraft.registered_owner,
                "Operator code": data.aircraft.operator_flag_code,
                "Database registration": data.aircraft.registration,
              }).map(([label, value]) => (
                <div key={label}>
                  <dt>{tx(label)}</dt>
                  <dd>{tx(value ?? "Not provided")}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p>{tx("Aircraft database details unavailable.")}</p>
          )}
          {conflict && (
            <p role="alert">
              {tx(
                "Registration differs from the observation. Treat this database identity as uncertain.",
              )}
            </p>
          )}
          <p className="reference-note">
            {tx(
              "Scheduled times, gate and ETA are unavailable from this feed.",
            )}
          </p>
          <p className="reference-note">
            {tx(
              data?.caveat ??
                "Optional database unavailable; live observations are unaffected.",
            )}
          </p>
          {data && (
            <small>
              {tx("Retrieved ")}
              {tx(
                new Date(data.retrieved_at).toLocaleString(numberLocale()),
              )}{" "}
              {tx(" · database lookup time, not record freshness")}
            </small>
          )}
        </>
      )}
    </section>
  );
}
