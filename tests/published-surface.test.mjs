import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertLittleFamilySurface,
  assertPublishedSurface,
  assertRetainedLittleSurface,
  assertRootPoemLinks,
  readFamilySurface,
} from "../scripts/published-surface.mjs";
import {
  defaultBaselineRef,
  readBaselineFile,
  resolveReleaseBaseline,
} from "./release-baseline.mjs";

const dist = fileURLToPath(new URL("../dist", import.meta.url));

const littleToday = {
  href: "./little/today/",
  topic: "how cats talk",
  why: "Listening helps a child notice sounds.",
  date: "2026-10-21",
  pdfs: [
    {
      href: "./little/days/how-cats-talk/little-pack.pdf",
      label: "Print the pack",
    },
  ],
};

function familyManifest(little) {
  return {
    schemaVersion: 1,
    doors: [
      {
        id: "big",
        label: "Big Wonderer",
        archiveHref: "./archive/",
        printHref: "./family/print/#big",
        today: {
          href: "./today/",
          topic: "acorns",
          why: "Looking closely helps.",
          date: "2026-12-29",
          pdfs: [
            {
              href: "./today/pdf/kid-worksheets.pdf",
              label: "Print the pack",
            },
          ],
        },
      },
      {
        id: "little",
        label: "Little Wonderer",
        archiveHref: "./little/archive/",
        printHref: "./family/print/#little",
        today: little,
      },
    ],
  };
}

const publishedHome =
  '<a class="door-link" href="./little/"><h2>Little Wonderer</h2></a>';
const droppedHome =
  '<div class="door-link"><h2>Little Wonderer</h2><span>Ready by morning</span></div>';
const publishedPrint =
  '<section class="print-door" id="little"><ul class="pdfs"><li><a href="../../little/days/how-cats-talk/little-pack.pdf">Print the pack</a></li></ul></section>';
const droppedPrint =
  '<section class="print-door" id="little"><p>Ready by morning. Printables will appear here when the pack is ready.</p></section>';

async function writeTree(root, files) {
  for (const [path, body] of Object.entries(files)) {
    const file = join(root, path);
    await mkdir(join(file, ".."), { recursive: true });
    await writeFile(file, body);
  }
}

test("current release keeps the Little Wonderer door, print shelf and root poem links", async () => {
  await assertPublishedSurface(dist);
});

test("a previously published Little Wonderer door or print-shelf entry cannot disappear", async () => {
  const baseline = resolveReleaseBaseline(defaultBaselineRef());
  const previous = {
    manifest: JSON.parse(readBaselineFile(baseline, "dist/family/family.json")),
    home: readBaselineFile(baseline, "dist/family/index.html"),
    print: readBaselineFile(baseline, "dist/family/print/index.html"),
  };
  assertRetainedLittleSurface(await readFamilySurface(dist), previous);
});

test("dropping a previously published Little door or print-shelf entry fails", () => {
  const previous = {
    manifest: familyManifest(littleToday),
    home: publishedHome,
    print: publishedPrint,
  };
  assert.throws(
    () =>
      assertRetainedLittleSurface(
        {
          manifest: familyManifest(null),
          home: droppedHome,
          print: droppedPrint,
        },
        previous,
      ),
    /Little Wonderer door disappeared/,
  );
  assert.throws(
    () =>
      assertRetainedLittleSurface(
        {
          manifest: familyManifest({ ...littleToday, pdfs: [] }),
          home: publishedHome,
          print: droppedPrint,
        },
        previous,
      ),
    /print-shelf entry disappeared/,
  );
});

test("a live Little tree cannot ship with a missing family door or print-shelf entry", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "wd-little-surface-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeTree(root, {
    "little/today/index.html": "<p>little</p>",
    "family/family.json": JSON.stringify(familyManifest(null)),
    "family/index.html": droppedHome,
    "family/print/index.html": droppedPrint,
  });
  await assert.rejects(
    assertLittleFamilySurface(root),
    /Little Wonderer door is missing/,
  );

  await writeTree(root, {
    "family/family.json": JSON.stringify(familyManifest(littleToday)),
    "family/index.html": publishedHome,
    "family/print/index.html": droppedPrint,
  });
  await assert.rejects(
    assertLittleFamilySurface(root),
    /print-shelf entry is missing/,
  );
});

test("root /poem/ pack links must resolve under ../today/", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "wd-root-poem-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeTree(root, {
    "today/pack.json": JSON.stringify({ poem: { title: "A poem" } }),
    "today/poem/index.html": "<p>poem</p>",
    "today/index.html": "<p id='curiosity'>today</p>",
    "today/curiosity.css": "body{}",
    "today/pdf/poem.pdf": "%PDF- poem",
    "today/assets/poem.jpg": "jpg",
    "archive/index.html": "<p>archive</p>",
    "icons/favicon-32.png": "png",
    "icons/apple-touch-icon.png": "png",
    "manifest.webmanifest": "{}",
    "poem/index.html":
      '<link rel="stylesheet" href="../today/curiosity.css"><link rel="icon" href="../icons/favicon-32.png"><link rel="apple-touch-icon" href="../icons/apple-touch-icon.png"><link rel="manifest" href="../manifest.webmanifest"><a href="../today/#curiosity">Day</a><a href="../archive/">All mornings</a><img src="../today/assets/poem.jpg"><a href="../today/">Back</a><a href="../today/pdf/poem.pdf">Print</a>',
  });
  await assertRootPoemLinks(root);

  await writeFile(
    join(root, "poem/index.html"),
    '<link rel="stylesheet" href="../curiosity.css"><a href="../pdf/poem.pdf">Print</a><img src="../assets/poem.jpg"><a href="../">Back</a>',
  );
  await assert.rejects(
    assertRootPoemLinks(root),
    /does not resolve under \.\.\/today\//,
  );
});
