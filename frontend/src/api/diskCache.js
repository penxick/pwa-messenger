const PREFIX = 'penx_visible_cache_v2_';
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const MAX_UNITS = 1000000; // UTF-16 key/value code units, not a browser quota guarantee.
const keyFor = (id, type) => `${PREFIX}${id}_${type}`;

function decode(raw) {
  const value = JSON.parse(raw || 'null');
  return value && Number.isFinite(value.time) && value.time <= Date.now()
    && Date.now() - value.time <= MAX_AGE && Object.hasOwn(value, 'data') ? value : null;
}
export function removeDisk(id, type) {
  try { localStorage.removeItem(keyFor(id, type)); } catch { /* Storage disabled. */ }
}
export function readDisk(id, type) {
  if (!id) return null;
  try {
    const value = decode(localStorage.getItem(keyFor(id, type)));
    if (value) return value.data;
  } catch { /* Missing/corrupt data or disabled Storage. */ }
  removeDisk(id, type);
  return null;
}
export function writeDisk(id, type, data) {
  if (!id) return;
  const key = keyFor(id, type);
  try {
    const raw = JSON.stringify({ time: Date.now(), data });
    if (key.length + raw.length > MAX_UNITS) { removeDisk(id, type); return; }
    const entries = [];
    for (const candidate of Object.keys(localStorage)) {
      if (!candidate.startsWith(PREFIX) || candidate === key) continue;
      const stored = localStorage.getItem(candidate);
      let value;
      try { value = decode(stored); } catch { /* Malformed cache. */ }
      if (!value) localStorage.removeItem(candidate);
      else entries.push({ key: candidate, time: value.time, size: candidate.length + stored.length });
    }
    entries.sort((a, b) => a.time - b.time);
    let total = key.length + raw.length + entries.reduce((sum, entry) => sum + entry.size, 0);
    while (total > MAX_UNITS && entries.length) {
      const oldest = entries.shift();
      localStorage.removeItem(oldest.key);
      total -= oldest.size;
    }
    for (;;) {
      try { localStorage.setItem(key, raw); return; }
      catch (error) {
        if (error.name !== 'QuotaExceededError') return;
        // A stale version must not survive an unsuccessful replacement.
        localStorage.removeItem(key);
        if (!entries.length) return;
        localStorage.removeItem(entries.shift().key);
      }
    }
  } catch { /* Disk is optional; Query data remains available. */ }
}
