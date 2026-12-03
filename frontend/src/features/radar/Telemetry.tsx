import { tx, useLocale } from "../../i18n";
import { useUnits } from "../../units";
import type { Aircraft } from "../../types";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import type { TrackPoint } from "./geometry";
import { num } from "../../components/UI";

export default function Telemetry({
  aircraft: a,
  trail,
}: {
  aircraft: Aircraft;
  trail: TrackPoint[];
}) {
  useLocale();
  const units = useUnits();
  const fields: [string, string | undefined | null][] = [
    ["Aircraft model", a.description ?? a.aircraft_type],
    ["Registration", a.registration],
    ["Emitter category", a.emitter_category],
    ["Transponder code", a.squawk],
    [
      "Geometric altitude",
      a.geometric_altitude_ft != null
        ? units.format(a.geometric_altitude_ft, "altitude")
        : null,
    ],
    [
      "Selected altitude (MCP)",
      a.selected_altitude_ft != null
        ? units.format(a.selected_altitude_ft, "altitude")
        : null,
    ],
    [
      "Indicated airspeed",
      a.indicated_airspeed_kt != null
        ? units.format(a.indicated_airspeed_kt, "speed")
        : null,
    ],
    [
      "True airspeed",
      a.true_airspeed_kt != null
        ? units.format(a.true_airspeed_kt, "speed")
        : null,
    ],
    ["Mach number", a.mach != null ? num(a.mach, 3) : null],
    [
      "True heading",
      a.true_heading_deg != null ? num(a.true_heading_deg, 1) + "°" : null,
    ],
    [
      "Magnetic heading",
      a.magnetic_heading_deg != null
        ? num(a.magnetic_heading_deg, 1) + "°"
        : null,
    ],
    [
      "Geometric vertical rate",
      a.geometric_rate_fpm != null
        ? units.format(a.geometric_rate_fpm, "vertical")
        : null,
    ],
    [
      "Altimeter setting",
      a.altimeter_hpa != null ? num(a.altimeter_hpa, 1) + " hPa" : null,
    ],
  ];
  const profile = trail.map((p) => ({
    time: Date.parse(p.at),
    altitude:
      p.altitudeFt == null ? null : units.convert(p.altitudeFt, "altitude"),
  }));
  const timeLabel = (t: number) => new Date(t).toISOString().slice(11, 19);
  const available = fields.filter(([, value]) => value != null && value !== "");
  return (
    <section className="flight-telemetry" aria-label={tx("Aircraft telemetry")}>
      <h3>{tx("Aircraft telemetry")}</h3>
      {available.length ? (
        <dl>
          {available.map(([label, value]) => (
            <div key={label}>
              <dt>{tx(label)}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p>{tx("No additional telemetry in this observation.")}</p>
      )}
      {profile.filter((p) => p.altitude != null).length > 1 && (
        <figure className="flight-profile">
          <figcaption>
            {tx("Observed altitude profile")} · {units.label("altitude")}
          </figcaption>
          <ResponsiveContainer width="100%" height={90}>
            <LineChart
              data={profile}
              margin={{ left: 4, right: 8, top: 8, bottom: 0 }}
            >
              <XAxis
                type="number"
                dataKey="time"
                domain={["dataMin", "dataMax"]}
                hide
              />
              <YAxis
                domain={["auto", "auto"]}
                width={44}
                tickFormatter={(v) => num(v)}
                tick={{ fontSize: 9 }}
              />
              <Tooltip
                labelFormatter={(t) => timeLabel(Number(t)) + " UTC"}
                formatter={(v) => [
                  num(Number(v)) + " " + units.label("altitude"),
                  tx("Altitude"),
                ]}
              />
              <Line
                dataKey="altitude"
                type="linear"
                stroke="var(--accent)"
                dot={{ r: 2 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
          <small>
            {timeLabel(profile[0].time)} –{" "}
            {timeLabel(profile[profile.length - 1].time)} UTC
          </small>
        </figure>
      )}
    </section>
  );
}
