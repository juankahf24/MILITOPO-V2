const fields = [
  ["participantCount", "Plazas previstas"],
  ["controlCount", "Balizas"],
  ["courseSyncedCount", "Recorridos"],
  ["controlsPerRoute", "Balizas por recorrido"]
];

export function raceFactsHtml(event) {
  const cells = fields.map(([key, label]) => {
    const raw = event?.[key];
    const n = typeof raw === "number" || (typeof raw === "string" && raw.trim()) ? Number(raw) : NaN;
    const value = Number.isSafeInteger(n) && n >= 0 ? n : "—";
    return `<div><dt>${label}</dt><dd>${value}</dd></div>`;
  });
  return `<dl class="orientation-race-facts" aria-label="Características de la carrera">${cells.join("")}</dl>`;
}

export function eventTimestampMs(value) {
  if (value == null) return 0;
  let ms;
  if (typeof value.toMillis === "function") ms = value.toMillis();
  else if (typeof value.seconds === "number") ms = value.seconds * 1000 + (value.nanoseconds || 0) / 1e6;
  else if (value instanceof Date) ms = value.getTime();
  else if (typeof value === "number" || (typeof value === "string" && /^\d+(\.\d+)?$/.test(value))) {
    const n = Number(value);
    ms = n < 1e11 ? n * 1000 : n;
  } else if (typeof value === "string") ms = Date.parse(value);
  return Number.isFinite(ms) && ms > 0 && ms <= 8.64e15 ? ms : 0;
}
