import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const repository = new URL("../", import.meta.url);

export function git(...args) {
  return execFileSync("git", args, {
    cwd: repository,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function defaultBaselineRef(env = process.env) {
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

export function resolveReleaseBaseline(ref = defaultBaselineRef()) {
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
  return baseline;
}

export function readBaselineFile(baseline, path) {
  return git("show", `${baseline}:${path}`);
}
