import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertPublishedMornings } from "./archive-assertions.mjs";

const repository = new URL("../", import.meta.url);
const dist = fileURLToPath(new URL("dist", repository));

function git(...args) {
  return execFileSync("git", args, {
    cwd: repository,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function defaultBaselineRef(env = process.env) {
  if (env.GITHUB_ACTIONS !== "true")
    return env.WD_ARCHIVE_BASE_REF ?? "origin/main";
  assert.ok(
    env.GITHUB_EVENT_PATH,
    "Archive retention requires the GitHub event payload.",
  );
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
  let sha;
  switch (env.GITHUB_EVENT_NAME) {
    case "pull_request":
      sha = event?.pull_request?.base?.sha;
      break;
    case "push":
      sha = event?.before;
      break;
    case "workflow_dispatch":
      sha = event?.inputs?.previous_release_sha;
      break;
  }
  assert.ok(
    typeof sha === "string" && /^[0-9a-f]{40}$/.test(sha) && !/^0+$/.test(sha),
    "Archive retention requires a previous-release commit SHA from the GitHub event.",
  );
  try {
    git("cat-file", "-e", `${sha}^{commit}`);
  } catch {
    git("fetch", "--no-tags", "--depth=1", "origin", sha);
  }
  return sha;
}

function readRetentionBaseline(ref = defaultBaselineRef()) {
  try {
    assert.ok(ref, "baseline ref is empty");
    const baseline = git(
      "rev-parse",
      "--verify",
      "--end-of-options",
      `${ref}^{commit}`,
    ).trim();
    assert.notEqual(
      baseline,
      git("rev-parse", "HEAD").trim(),
      `${ref} resolves to HEAD, the release under review. For local review, set WD_ARCHIVE_BASE_REF to the previous release commit.`,
    );
    const source = git("show", `${baseline}:dist/archive.json`);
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
