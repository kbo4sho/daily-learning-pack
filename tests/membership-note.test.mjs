import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

const MEMBERSHIP_HREF = "https://wonder-together.app/";

const escapeRegExp = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test("today keeps the archive latest pack and the quiet grown-up membership note", async () => {
  const html = await read("dist/today/index.html");
  const pack = JSON.parse(await read("dist/today/pack.json"));
  const archive = JSON.parse(await read("dist/archive.json"));
  const latest = archive.days.find((day) => day.slug === archive.latest);
  assert.ok(latest, "archive.json.latest must name a listed day");
  assert.equal(typeof latest.slug, "string");
  assert.ok(latest.slug.length);
  assert.equal(typeof latest.title, "string");
  assert.ok(latest.title.length);
  assert.equal(pack.slug, latest.slug);
  assert.equal(pack.title, latest.title);
  assert.match(
    html,
    new RegExp(`<title>${escapeRegExp(latest.title)} · Wonder Daily</title>`),
  );
  const footer = html.split('<footer class="daily-footer">')[1];
  const kid = html.split('<footer class="daily-footer">')[0];
  assert.match(footer, /<details><summary>For grown-ups/);
  assert.match(html, /<style>\.membership-note\{/);
  assert.match(footer, /class="membership-note"/);
  assert.match(footer, /Today’s learning activities and downloads stay free/);
  assert.match(footer, /\$9 today for a 30-day trial, then \$79 per year/);
  assert.match(footer, /printable pages you can download/);
  assert.match(
    footer,
    /Your payment keeps that learning free for other families/,
  );
  assert.match(footer, new RegExp(`href="${MEMBERSHIP_HREF}"`));
  assert.doesNotMatch(kid, /<aside class="membership-note"/);
  assert.match(html, /\.\/pdf\/kid-worksheets\.pdf/);
  assert.match(html, /Print today/);
  assert.equal((footer.match(/<details/g) || []).length, 1);
});

test("archive day pages stay without the membership note", async () => {
  const html = await read("dist/days/a-mirror/index.html");
  const footer = html.split('<footer class="daily-footer">')[1];
  assert.match(footer, /For grown-ups/);
  assert.doesNotMatch(html, /membership-note/);
  assert.doesNotMatch(html, /wonder-together\.app/);
  assert.match(html, /\.\/pdf\/kid-worksheets\.pdf/);
});
