export const ENGINES = ["chromium", "webkit"];

// At most 6 packets, so nightly days do not grow this suite. Packets are
// [door, ...shelf] with the shelf newest-first. Always keep the door
// (index 0), the newest shelf day (index 1) and the oldest (last index).
// Remaining slots are evenly spaced shelf indices (Math.round). Six or
// fewer packets are kept whole.
export const SAMPLE_PACKET_CAP = 6;

export function samplePacketIndices(packetCount) {
  if (packetCount <= SAMPLE_PACKET_CAP) {
    return Array.from({ length: packetCount }, (_, index) => index);
  }
  const shelfCount = packetCount - 1;
  const shelfSlots = SAMPLE_PACKET_CAP - 1;
  const indices = new Set([0]);
  for (let slot = 0; slot < shelfSlots; slot++) {
    const shelfPos = Math.round((slot * (shelfCount - 1)) / (shelfSlots - 1));
    indices.add(shelfPos + 1);
  }
  return [...indices].sort((a, b) => a - b);
}

export function planArchiveCases(packetCount) {
  const sampled = samplePacketIndices(packetCount);
  const cases = [];
  for (const route of ["root", "archive"]) {
    for (const touch of [false, true]) {
      for (const packetIndex of sampled) {
        cases.push({
          id: `${route}:open:${touch ? "tap" : "click"}:${packetIndex}`,
          route,
          kind: "open",
          packetIndex,
          touch,
        });
      }
    }
    for (const packetIndex of [0, 1]) {
      for (const key of ["Enter", "Space"]) {
        cases.push({
          id: `${route}:tab:${packetIndex}:${key}`,
          route,
          kind: "tab",
          packetIndex,
          key,
        });
      }
    }
    for (const width of [320, 390, 820, 1440]) {
      cases.push({
        id: `${route}:layout:${width}`,
        route,
        kind: "layout",
        width,
      });
    }
    cases.push({
      id: `${route}:reduced-motion`,
      route,
      kind: "reduced-motion",
    });
    for (const packetIndex of sampled) {
      cases.push({
        id: `${route}:no-js:${packetIndex}`,
        route,
        kind: "no-js",
        packetIndex,
      });
    }
  }
  return cases;
}

export function parseShard(value) {
  const match = /^(\d+)\/(\d+)$/.exec(value);
  if (!match) throw new Error(`Invalid archive shard: ${value}`);
  const k = Number(match[1]);
  const n = Number(match[2]);
  if (!Number.isSafeInteger(k) || !Number.isSafeInteger(n) || k < 1 || k > n) {
    throw new Error(`Invalid archive shard: ${value}`);
  }
  return { k, n };
}

export function selectShard(cases, k, n) {
  const selected = cases.filter((_, index) => (index % n) + 1 === k);
  if (selected.length === 0) {
    throw new Error(`Archive shard ${k}/${n} selects no cases`);
  }
  return selected;
}

export function shardsFromWorkflow(yamlText) {
  const steps = yamlText.split(/(?=^      - )/m);
  return steps
    .filter((step) => /^      - name: Archive browser \(/m.test(step))
    .map((step) => {
      const engine = /^          ARCHIVE_ENGINE:\s*([^\s#]+)/m.exec(step)?.[1];
      const shard = /^          ARCHIVE_SHARD:\s*([^\s#]+)/m.exec(step)?.[1];
      const watchdogMs = /^          ARCHIVE_WATCHDOG_MS:\s*([^\s#]+)/m.exec(
        step,
      )?.[1];
      if (!engine || !shard || !watchdogMs) {
        throw new Error(
          "Archive workflow step is missing engine, shard or watchdog env",
        );
      }
      return { engine, shard, watchdogMs };
    });
}
