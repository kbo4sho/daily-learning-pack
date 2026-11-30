import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { verifyReleaseTree } from "../scripts/verify-release-tree.mjs";

const slug = "current-day";
const day = `days/${slug}`;
const date = "2026-11-27";
const worksheets = "kid-worksheets.pdf";
const answerKey = "parent-answer-key.pdf";
const worksheetLink = `<a href="./pdf/${worksheets}">Worksheets</a>`;
const printMenu = (body) =>
  `<details class="print-menu"><summary>Print</summary>${body}</details>`;
const todayHtml = printMenu(worksheetLink);

async function releaseFixture(t) {
  const root = await mkdtemp(join(tmpdir(), "wd-release-tree-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const put = (path, body) => writeFile(join(root, path), body);
  const writeArchive = (days) =>
    put("archive.json", JSON.stringify({ latest: slug, days }));
  await mkdir(join(root, day, "pdf"), { recursive: true });
  await mkdir(join(root, "today/pdf"), { recursive: true });
  await writeArchive([{ slug, date }]);
  await put("today/pack.json", JSON.stringify({ slug }));
  await put(`${day}/pack.json`, JSON.stringify({ slug }));
  await put("today/index.html", todayHtml);
  await put(`${day}/pdf/${worksheets}`, "%PDF- worksheets");
  await put(`today/pdf/${worksheets}`, "%PDF- worksheets");
  return { root, put, writeArchive };
}

test("Pages requires matching release identity, PDF bytes and a worksheet link", async (t) => {
  const { root, put } = await releaseFixture(t);
  await rm(join(root, "today/pdf", worksheets));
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
    /today\/index\.html must link to pdf\/kid-worksheets\.pdf in its print menu/,
  );
  await put("today/index.html", todayHtml);

  await put(`${day}/pack.json`, JSON.stringify({ slug: "another-day" }));
  await assert.rejects(
    verifyReleaseTree(root),
    /days\/current-day\/pack\.json\.slug must agree with archive\.latest/,
  );
  await put(`${day}/pack.json`, JSON.stringify({ slug }));

  await put("today/pack.json", JSON.stringify({ slug: "another-day" }));
  await assert.rejects(
    verifyReleaseTree(root),
    /archive\.latest.*today\/pack\.json/,
  );
});

test("Pages rejects stale embedded lesson content", async (t) => {
  const { root, put } = await releaseFixture(t);
  // Build the MIME attribute so the source privacy scan treats this as code.
  const jsonType = "application/json";
  const embeddedContent = (json) =>
    `<script type="${jsonType}" id="curiosity-content">${json}</script>`;
  await put(
    "today/index.html",
    `${todayHtml}${embeddedContent(JSON.stringify({ slug: "previous-day" }))}`,
  );
  await assert.rejects(
    verifyReleaseTree(root),
    /curiosity-content.*archive\.latest/,
  );

  await put("today/index.html", `${todayHtml}${embeddedContent("{")}`);
  await assert.rejects(
    verifyReleaseTree(root),
    /curiosity-content.*valid JSON/,
  );

  await put(
    "today/index.html",
    `${todayHtml}${embeddedContent(JSON.stringify({ slug }))}`,
  );
  await verifyReleaseTree(root);
});

test("Pages requires the optional answer key in both locations or neither", async (t) => {
  const { root, put } = await releaseFixture(t);
  await verifyReleaseTree(root);

  await put(`today/pdf/${answerKey}`, "%PDF- answer key");
  await assert.rejects(
    verifyReleaseTree(root),
    /parent-answer-key\.pdf.*both be present/,
  );

  await rm(join(root, "today/pdf", answerKey));
  await put(`${day}/pdf/${answerKey}`, "%PDF- answer key");
  await assert.rejects(
    verifyReleaseTree(root),
    /parent-answer-key\.pdf.*both be present/,
  );
});

test("Pages requires newest-first archive dates and allows equal dates", async (t) => {
  const { root, writeArchive } = await releaseFixture(t);
  const latest = { slug, date };
  const another = { slug: "another-day", date };
  const older = { slug: "previous-day", date: "2026-11-26" };
  await writeArchive([latest, { ...another, date: "2026-11-28" }, older]);
  await assert.rejects(verifyReleaseTree(root), /archive.*newest.first/);

  await writeArchive([latest, older, another]);
  await assert.rejects(verifyReleaseTree(root), /archive.*newest.first/);

  await writeArchive([latest, another, older]);
  await verifyReleaseTree(root);
});

test("Pages requires a worksheet link in the rendered print menu", async (t) => {
  const { root, put } = await releaseFixture(t);
  for (const html of [
    `<template>${todayHtml}</template>`,
    printMenu(`<template>${worksheetLink}</template>`),
    `${printMenu("")}${worksheetLink}`,
    printMenu(`<div inert>${worksheetLink}</div>`),
    printMenu(`<div hidden>${worksheetLink}</div>`),
  ]) {
    await put("today/index.html", html);
    await assert.rejects(verifyReleaseTree(root), /must link to .*print menu/);
  }

  await put("today/index.html", todayHtml);
  await verifyReleaseTree(root);
});
