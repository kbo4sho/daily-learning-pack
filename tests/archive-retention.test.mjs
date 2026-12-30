import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertPublishedMornings } from "./archive-assertions.mjs";
import {
  defaultBaselineRef,
  git,
  readBaselineFile,
  resolveReleaseBaseline,
} from "./release-baseline.mjs";

const dist = fileURLToPath(new URL("../dist", import.meta.url));

function readRetentionBaseline(ref = defaultBaselineRef()) {
  try {
    const baseline = resolveReleaseBaseline(ref);
    const source = readBaselineFile(baseline, "dist/archive.json");
    const { days } = JSON.parse(source);
    assert.ok(
      Array.isArray(days) && days.length,
      "baseline has published mornings",
    );
    return days.map((day) => {
      assert.equal(typeof day.slug, "string");
      assert.ok(day.slug.length);
      assert.ok(
        typeof day.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day.date),
        "baseline morning has a publication date",
      );
      return { slug: day.slug, date: day.date };
    });
  } catch (cause) {
    throw new Error(
      `Cannot read the previous release archive from ${ref}:dist/archive.json. ${cause.message}`,
      { cause },
    );
  }
}

test("committed mornings satisfy the archive, library, shelf and print contract", () =>
  assertPublishedMornings(dist, readRetentionBaseline()));

test("archive retention requires a readable previous release", () => {
  for (const ref of ["", "refs/heads/synthetic-missing-release"])
    assert.throws(
      () => readRetentionBaseline(ref),
      /Cannot read the previous release archive/,
    );
  assert.throws(
    () => readRetentionBaseline("HEAD"),
    /HEAD resolves to HEAD.*Set WD_ARCHIVE_BASE_REF/i,
  );
});

test("local archive retention honors the override even with a saved event path", () => {
  const env = { GITHUB_EVENT_PATH: "saved-event.json" };
  assert.equal(defaultBaselineRef(env), "origin/main");
  assert.equal(
    defaultBaselineRef({ ...env, WD_ARCHIVE_BASE_REF: "previous-release" }),
    "previous-release",
  );
});

test("Actions archive retention requires the baseline field for the current event", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "wd-retention-event-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const eventPath = join(dir, "event.json");
  const sha = git("rev-parse", "HEAD").trim();
  const env = {
    GITHUB_ACTIONS: "true",
    WD_ARCHIVE_BASE_REF: "previous-release",
  };
  assert.throws(
    () => defaultBaselineRef(env),
    /requires the GitHub event payload/,
  );

  const fields = {
    pull_request: { pull_request: { base: { sha } } },
    push: { before: sha },
    workflow_dispatch: { inputs: { previous_release_sha: sha } },
  };
  for (const [name, field] of Object.entries(fields)) {
    const eventEnv = {
      ...env,
      GITHUB_EVENT_NAME: name,
      GITHUB_EVENT_PATH: eventPath,
    };
    await writeFile(eventPath, JSON.stringify(field));
    assert.equal(defaultBaselineRef(eventEnv), sha, name);

    const otherFields = Object.entries(fields)
      .filter(([event]) => event !== name)
      .map(([, baseline]) => baseline);
    await writeFile(
      eventPath,
      JSON.stringify(Object.assign({}, ...otherFields)),
    );
    assert.throws(
      () => defaultBaselineRef(eventEnv),
      /requires a previous-release commit SHA/,
      name,
    );
  }
});
