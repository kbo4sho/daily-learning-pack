import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { verifyReleaseTree } from "../scripts/verify-release-tree.mjs";
import { esc } from "../src/html.mjs";
import { readLibrary } from "../src/library.mjs";

export const MORNING_PDFS = [
  "math",
  "reading",
  "writing",
  "kid-worksheets",
  "parent-answer-key",
  "explainer-onepager",
  "explainer-onepager-a4",
];

export function assertRetainedMornings(archive, previousDays) {
  const dates = new Map(archive.days.map(({ slug, date }) => [slug, date]));
  for (const { slug, date } of previousDays)
    assert.equal(
      dates.get(slug),
      date,
      `Previously published day ${slug} (${date}) is missing from archive.json`,
    );
}

export async function assertPublishedMornings(root, previousDays) {
  await verifyReleaseTree(root);
  const archive = JSON.parse(
    await readFile(join(root, "archive.json"), "utf8"),
  );
  assert.equal(archive.todayEntry, "./today/");
  assert.ok(archive.days.length, "archive has approved mornings");
  assertRetainedMornings(archive, previousDays);
  await readLibrary(root);
  for (const day of archive.days) {
    assert.equal(day.latest, day.slug === archive.latest);
    const permanent = join(root, "days", day.slug);
    const html = await readFile(join(permanent, "index.html"), "utf8");
    for (const name of MORNING_PDFS) {
      const file = join(permanent, "pdf", `${name}.pdf`);
      const bytes = await readFile(file);
      assert.equal(bytes.subarray(0, 5).toString(), "%PDF-", file);
      assert.ok(bytes.length > 1_000, file);
      assert.ok(
        html.includes(`./pdf/${name}.pdf`),
        `${day.slug} links ${name}`,
      );
    }
  }

  for (const [file, prefix] of [
    ["index.html", "./"],
    ["archive/index.html", "../"],
  ]) {
    const html = await readFile(join(root, file), "utf8");
    const latest = archive.days[0];
    const [door, shelfMarkup] = html.split('<ol class="packet-shelf">');
    assert.ok(
      door.includes(`href="${prefix}today/"`),
      `${file} links to /today/`,
    );
    assert.ok(
      door.includes(`<h1 id="today-heading">${esc(latest.title)}</h1>`),
      `${file} names the latest morning`,
    );
    const shelf = shelfMarkup?.split("</ol>")[0];
    assert.ok(shelf, `${file} has a shelf`);
    assert.deepEqual(
      [...shelf.matchAll(/href="([^"]+)"/g)].map((match) => match[1]),
      archive.days.map((day) => `${prefix}days/${day.slug}/`),
      `${file} shelf links to every approved morning in archive order`,
    );
    const header = html.split("<main")[0];
    assert.match(
      header,
      /<p class="small-note"><a href="https:\/\/kbo4sho\.github\.io\/wonder-world-play\/" tabindex="0">Play in Wonder World →<\/a><\/p>/,
      `${file} puts Play in Wonder World at the top of the page`,
    );
    assert.doesNotMatch(
      html.slice(html.indexOf("<footer")),
      /wonder-world-play/,
      `${file} does not leave Play in Wonder World in the footer`,
    );
    assert.ok(
      [...html.matchAll(/<a\b[^>]*>/g)].some((match) =>
        /\bhref="https:\/\/kbo4sho\.github\.io\/wonder-world-play\/"/.test(
          match[0],
        ),
      ),
      `${file} has an <a> whose href is exactly https://kbo4sho.github.io/wonder-world-play/`,
    );
  }
  return archive;
}
