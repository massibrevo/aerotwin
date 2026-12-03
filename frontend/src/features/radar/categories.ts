import type { Aircraft } from "../../types";

// ADS-B emitter groups and exact, commonly encountered ICAO designators.
// A weight category alone cannot distinguish a jet from a turboprop.
export const categories = {
  jet: { label: "Jet aircraft", color: "#ffdb37" },
  heavy: { label: "Heavy aircraft", color: "#eba916" },
  turboprop: { label: "Turboprop", color: "#fb8645" },
  light: { label: "Light aircraft", color: "#4bc684" },
  rotor: { label: "Rotorcraft", color: "#fa7191" },
  glider: { label: "Glider", color: "#48cfde" },
  balloon: { label: "Lighter-than-air", color: "#f0b4de" },
  surface: { label: "Surface vehicle", color: "#bc9a79" },
  other: { label: "Other or unknown", color: "#a9b5c5" },
} as const;
type Kind = keyof typeof categories;
const emitters: Record<string, Kind> = {
  A1: "light",
  A5: "heavy",
  A7: "rotor",
  B1: "glider",
  B2: "balloon",
  C1: "surface",
  C2: "surface",
};
const knownTypes: Record<string, Kind> = {};
for (const [kind, codes] of Object.entries({
  jet: "A318 A319 A320 A321 A19N A20N A21N B712 B732 B733 B734 B735 B736 B737 B738 B739 B37M B38M B39M B752 B753 BCS1 BCS3 E135 E145 E170 E175 E190 E195 E290 E295 CRJ2 CRJ7 CRJ9 CRJX C25A C25B C25C GLF5 GLF6",
  heavy:
    "A306 A310 A332 A333 A338 A339 A342 A343 A345 A346 A359 A35K A388 B742 B744 B748 B762 B763 B764 B772 B773 B77L B77W B788 B789 B78X MD11",
  turboprop:
    "AT43 AT45 AT46 AT72 AT75 AT76 DH8A DH8B DH8C DH8D SF34 JS32 JS41 BE20 B350 PC12 C208 P180",
  light: "C150 C152 C172 C182 C206 P28A P28R SR20 SR22 DA40 DA42",
  rotor: "R22 R44 R66 B06 B407 EC35 EC45 H145 AS50 AW09 A109 A139 S76",
  glider: "GLID",
  balloon: "BALL",
})) {
  for (const code of codes.split(" ")) knownTypes[code] = kind as Kind;
}
export function aircraftKind(a: Aircraft): Kind {
  const reported = emitters[a.emitter_category ?? ""];
  // Small turbine aircraft may also report A1. Prefer the actual propulsion type there.
  const type = knownTypes[a.aircraft_type?.toUpperCase() ?? ""];
  return (
    (reported === "light" ? (type ?? reported) : (reported ?? type)) ?? "other"
  );
}
