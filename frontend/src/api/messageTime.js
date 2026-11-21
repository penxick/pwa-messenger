// Backend emits naive ISO LocalDateTime in UTC. Do not interpret as local time.
export function parseServerTime(value) {
  if (!value) return null;
  const raw = String(value);
  const instant = /(?:Z|[+-]\d\d:\d\d)$/.test(raw) ? raw : `${raw}Z`;
  const date = new Date(instant);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatMessageTime(value) {
  const date = parseServerTime(value);
  return date ? date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) : "";
}
