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

/** The Wonder World invitation is one banner between the header and today's packet. */
export function assertWonderWorldBanner(html, file) {
  const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
  assert.doesNotMatch(
    header,
    /wonder-world-play|Play in Wonder World/,
    `${file} removes the Play in Wonder World header link`,
  );
  assert.doesNotMatch(
    html,
    /<p class="small-note"><a href="https:\/\/kbo4sho\.github\.io\/wonder-world-play\//,
    `${file} drops the old eyebrow link`,
  );
  const between = html.slice(html.indexOf("</header>"), html.indexOf("<main"));
  const banner = between.match(
    /<a class="world-banner" href="(https:\/\/kbo4sho\.github\.io\/wonder-world-play\/)" tabindex="0">([\s\S]*?)<\/a>/,
  );
  assert.ok(
    banner,
    `${file} places the Wonder World banner above today’s packet`,
  );
  assert.equal(
    banner[1],
    "https://kbo4sho.github.io/wonder-world-play/",
    `${file} banner href is Wonder World`,
  );
  assert.match(banner[2], /Play in Wonder World/);
  assert.equal((banner[2].match(/<a\b/g) || []).length, 0);
  assert.doesNotMatch(banner[2], /<(button|input|select|textarea)\b/);
  assert.equal(
    [
      ...html.matchAll(
        /href="https:\/\/kbo4sho\.github\.io\/wonder-world-play\/"/g,
      ),
    ].length,
    1,
    `${file} has one Wonder World link`,
  );
  assert.doesNotMatch(
    html.slice(html.indexOf("<footer")),
    /wonder-world-play/,
    `${file} does not leave Play in Wonder World in the footer`,
  );
}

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
    assertWonderWorldBanner(html, file);
  }
  return archive;
}
