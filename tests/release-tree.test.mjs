import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { verifyReleaseTree } from "../scripts/verify-release-tree.mjs";

test("Pages requires matching release identity, PDF bytes and a worksheet link", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "wd-release-tree-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const slug = "scout-day";
  const day = `days/${slug}`;
  const worksheets = "kid-worksheets.pdf";
  const answerKey = "parent-answer-key.pdf";
  const todayHtml = `<a href="./pdf/${worksheets}">Print today</a>`;
  const put = (path, body) => writeFile(join(root, path), body);
  await mkdir(join(root, day, "pdf"), { recursive: true });
  await mkdir(join(root, "today/pdf"), { recursive: true });
  await put("archive.json", JSON.stringify({ latest: slug, days: [{ slug }] }));
  await put("today/pack.json", JSON.stringify({ slug }));
  await put(`${day}/pack.json`, JSON.stringify({ slug }));
  await put("today/index.html", todayHtml);
  await put(`${day}/pdf/${worksheets}`, "%PDF- worksheets");

  await assert.rejects(
    verifyReleaseTree(root),
    /ENOENT.*today\/pdf\/kid-worksheets\.pdf/,
  );
  await put(`today/pdf/${worksheets}`, "%PDF- worksheetS");
  await assert.rejects(
    verifyReleaseTree(root),
    /kid-worksheets\.pdf does not match/,
  );
  await put(`today/pdf/${worksheets}`, "%PDF- worksheets");
  await verifyReleaseTree(root);

  await put(`${day}/pdf/${answerKey}`, "%PDF- answer key");
  await assert.rejects(
    verifyReleaseTree(root),
    /ENOENT.*today\/pdf\/parent-answer-key\.pdf/,
  );
  await put(`today/pdf/${answerKey}`, "%PDF- answer key");
  await verifyReleaseTree(root);
  await put(`today/pdf/${answerKey}`, "%PDF- Answer key");
  await assert.rejects(
    verifyReleaseTree(root),
    /parent-answer-key\.pdf does not match/,
  );
  await put(`today/pdf/${answerKey}`, "%PDF- answer key");

  await put("today/index.html", `<p>Morning</p><!-- ${todayHtml} -->`);
  await assert.rejects(
    verifyReleaseTree(root),
    /today\/index\.html must link to pdf\/kid-worksheets\.pdf/,
  );
  await put("today/index.html", todayHtml);

  await put(`${day}/pack.json`, JSON.stringify({ slug: "another-day" }));
  await assert.rejects(
    verifyReleaseTree(root),
    /days\/scout-day\/pack\.json\.slug must agree with archive\.latest/,
  );
  await put(`${day}/pack.json`, JSON.stringify({ slug }));

  await put("today/pack.json", JSON.stringify({ slug: "another-day" }));
  await assert.rejects(
    verifyReleaseTree(root),
    /archive\.latest.*today\/pack\.json/,
  );
});
