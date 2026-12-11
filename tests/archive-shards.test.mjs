import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import {
  ENGINES,
  SAMPLE_PACKET_CAP,
  parseShard,
  planArchiveCases,
  samplePacketIndices,
  selectShard,
  shardsFromWorkflow,
} from "./archive-shards.mjs";

const workflow = await readFile(".github/workflows/check.yml", "utf8");
const packageJson = JSON.parse(await readFile("package.json", "utf8"));
const archive = JSON.parse(await readFile("dist/archive.json", "utf8"));
// Match archive-browser.mjs: the latest door followed by every shelf day.
const packetCount = [
  archive.days.find((day) => day.slug === archive.latest),
  ...archive.days,
].length;
const planned = planArchiveCases(packetCount);

test("workflow declares complete nonduplicated archive shards", () => {
  const declared = shardsFromWorkflow(workflow);
  assert.deepEqual(
    new Set(declared.map(({ engine }) => engine)),
    new Set(ENGINES),
  );

  for (const engine of ENGINES) {
    const shards = declared
      .filter((entry) => entry.engine === engine)
      .map(({ shard }) => parseShard(shard));
    assert.ok(shards.length > 0);
    const totals = new Set(shards.map(({ n }) => n));
    assert.equal(totals.size, 1);
    const [n] = totals;
    assert.deepEqual(
      shards.map(({ k }) => k).sort((a, b) => a - b),
      Array.from({ length: n }, (_, index) => index + 1),
    );
  }

  const archiveSteps = workflow
    .split(/(?=^      - )/m)
    .filter((step) => /^      - name: Archive browser \(/m.test(step));
  assert.equal(archiveSteps.length, declared.length);
  // Every archive run in the workflow is a declared, guarded shard step.
  assert.equal(
    workflow.match(/npm run test:archive\b/g)?.length,
    declared.length,
  );
  assert.doesNotMatch(workflow, /archive-browser\.mjs/);
  for (const step of archiveSteps) {
    const watchdog = Number(
      /^          ARCHIVE_WATCHDOG_MS:\s*(\d+)/m.exec(step)?.[1],
    );
    assert.ok(watchdog > 0 && watchdog <= 840_000);
    assert.match(step, /^        if: \$\{\{ !cancelled\(\) \}\}$/m);
    assert.match(step, /^        run: npm run test:archive$/m);
  }
});

test("declared shards cover every planned archive case once", () => {
  const declared = shardsFromWorkflow(workflow);
  for (const engine of ENGINES) {
    const selected = [];
    for (const { shard } of declared.filter(
      (entry) => entry.engine === engine,
    )) {
      const { k, n } = parseShard(shard);
      const cases = selectShard(planned, k, n);
      assert.ok(cases.length > 0);
      selected.push(...cases);
    }

    const ids = selected.map(({ id }) => id);
    assert.equal(new Set(ids).size, ids.length);
    assert.deepEqual(new Set(ids), new Set(planned.map(({ id }) => id)));
    const selectedById = new Map(selected.map((entry) => [entry.id, entry]));
    assert.deepEqual(
      planned.map(({ id }) => selectedById.get(id)),
      planned,
    );
  }
});

test("archive plan has the expected size and stable unique ids", () => {
  const opened = samplePacketIndices(packetCount);
  assert.equal(opened.length, SAMPLE_PACKET_CAP);
  assert.equal(opened[0], 0);
  assert.equal(opened[1], 1);
  assert.equal(opened.at(-1), packetCount - 1);
  assert.equal(planned.length, 6 * opened.length + 18);
  assert.equal(new Set(planned.map(({ id }) => id)).size, planned.length);
});

test("planned case count stays constant as the archive grows", () => {
  const openedPackets = (packetCount, kind, touch = false) =>
    planArchiveCases(packetCount)
      .filter(
        (entry) =>
          entry.kind === kind &&
          entry.route === "root" &&
          (kind !== "open" || entry.touch === touch),
      )
      .map((entry) => entry.packetIndex);

  for (const packetCount of [30, 300]) {
    const indices = samplePacketIndices(packetCount);
    assert.equal(indices.length, SAMPLE_PACKET_CAP);
    assert.deepEqual(
      indices,
      [...new Set(indices)].sort((a, b) => a - b),
    );
    assert.equal(indices[0], 0);
    assert.equal(indices[1], 1);
    assert.equal(indices.at(-1), packetCount - 1);
    assert.ok(indices.some((index) => index > 1 && index < packetCount - 1));
    assert.deepEqual(openedPackets(packetCount, "open", false), indices);
    assert.deepEqual(openedPackets(packetCount, "open", true), indices);
    assert.deepEqual(openedPackets(packetCount, "no-js"), indices);
    assert.equal(
      planArchiveCases(packetCount).length,
      6 * SAMPLE_PACKET_CAP + 18,
    );
  }
  assert.equal(planArchiveCases(30).length, planArchiveCases(300).length);
  assert.notDeepEqual(samplePacketIndices(30), samplePacketIndices(300));

  const thirty = planArchiveCases(30);
  const threeHundred = planArchiveCases(300);
  for (const kind of ["tab", "layout", "reduced-motion"]) {
    assert.deepEqual(
      thirty.filter((entry) => entry.kind === kind),
      threeHundred.filter((entry) => entry.kind === kind),
    );
  }
  assert.deepEqual(
    thirty.filter((entry) => entry.kind === "tab"),
    planArchiveCases(2).filter((entry) => entry.kind === "tab"),
  );

  for (let packetCount = 1; packetCount <= SAMPLE_PACKET_CAP; packetCount++) {
    assert.deepEqual(
      samplePacketIndices(packetCount),
      Array.from({ length: packetCount }, (_, index) => index),
    );
    assert.equal(planArchiveCases(packetCount).length, 6 * packetCount + 18);
  }
});

test("invalid and empty shards are rejected", () => {
  for (const value of ["0/3", "4/3", "a/b", "", "1/0"]) {
    assert.throws(() => parseShard(value));
  }
  assert.throws(() => selectShard(Array.from({ length: 5 }), 6, 6));
});

test("browser scripts keep non-archive coverage separate", () => {
  assert.doesNotMatch(workflow, /^\s*- run: npm run test:browser\s*$/m);
  const other = packageJson.scripts["test:browser:other"];
  const expected = ["print", "little", "family", "anatomy", "welcome"];
  let previous = -1;
  for (const name of expected) {
    const position = other.indexOf(`tests/${name}-browser.mjs`);
    assert.ok(position > previous, `${name} browser test is present in order`);
    previous = position;
  }
  assert.doesNotMatch(other, /archive-browser/);
});

test("archive-browser fails fast without ARCHIVE_ENGINE", () => {
  const env = { ...process.env };
  delete env.ARCHIVE_ENGINE;
  const result = spawnSync(process.execPath, ["tests/archive-browser.mjs"], {
    env,
    encoding: "utf8",
    timeout: 60_000,
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /ARCHIVE_ENGINE is required/);
  assert.match(result.stderr, /npm run test:archive:all/);
});
