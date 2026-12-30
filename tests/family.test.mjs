import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { parse } from "parse5";
import { validateFamily } from "../src/family-contract.mjs";
import { liveElements } from "../src/html.mjs";
import { privacyIssues, scanPrivacy } from "../scripts/privacy-check.mjs";

const root = resolve("dist");
const site = new URL("https://example.test/daily-learning-pack/");
const read = (path) => readFile(resolve(root, path), "utf8");
const json = async (path) => JSON.parse(await read(path));
async function walk(path) {
  const files = [];
  for (const item of await readdir(path, { withFileTypes: true })) {
    const file = resolve(path, item.name);
    files.push(...(item.isDirectory() ? await walk(file) : [file]));
  }
  return files;
}

async function assertReleaseLink(href, from = "") {
  const target = new URL(href, new URL(from, site));
  assert.equal(target.origin, site.origin, href);
  assert.ok(target.pathname.startsWith(site.pathname), href);
  let file = resolve(
    root,
    decodeURIComponent(target.pathname.slice(site.pathname.length)),
  );
  assert.ok(file === root || file.startsWith(root + sep), href);
  if ((await stat(file)).isDirectory()) file = resolve(file, "index.html");
  assert.ok((await stat(file)).isFile(), href);
  if (target.hash && file.endsWith(".html")) {
    const id = decodeURIComponent(target.hash.slice(1));
    const html = parse(await readFile(file, "utf8"));
    assert.ok(
      [...liveElements(html)].some((element) =>
        element.attrs.some((attr) => attr.name === "id" && attr.value === id),
      ),
      `Missing fragment in ${href} from ${from || "family/family.json"}`,
    );
  }
}

async function assertFamilyPageLinks(html, path) {
  for (const node of liveElements(parse(html))) {
    for (const { name, value } of node.attrs) {
      if (name === "href" || name === "src")
        await assertReleaseLink(value, path);
    }
  }
}

async function assertFamilySnapshot(manifest) {
  const [main, little] = validateFamily(manifest);
  const record = await json("today/pack.json");
  assert.equal(main.today.topic, record.topic);
  assert.equal(main.today.why, record.why);
  assert.ok(main.today.pdfs.length <= 6);
  assert.ok(
    main.today.pdfs.some(
      (pdf) =>
        pdf.href === "./today/pdf/explainer-onepager.pdf" &&
        pdf.label === "Print explainer",
    ),
  );

  // A published Little tree keeps its family door. The snapshot may still
  // name an earlier Little pack after a Little-only promotion.
  if (little.today === null) {
    await assert.rejects(
      stat(resolve(root, "little/today/index.html")),
      /ENOENT/,
      "A published Little tree cannot drop the Little Wonderer door.",
    );
  }
  for (const door of [main, little]) {
    await assertReleaseLink(door.archiveHref);
    await assertReleaseLink(door.printHref);
    const { today } = door;
    if (today === null) continue;
    assert.ok(!("skills" in today));
    assert.ok(!("printHref" in today));
    await assertReleaseLink(today.href);
    for (const pdf of today.pdfs) {
      await assertReleaseLink(pdf.href);
      assert.ok((await stat(resolve(root, pdf.href))).size > 0);
    }
  }
  assert.ok((little.today?.pdfs.length ?? 0) <= 1);
}

test("family schema and links accept the last Main-published snapshot", async () => {
  const manifest = await json("family/family.json");
  await assertFamilySnapshot(manifest);
  const fixture = structuredClone(manifest);
  fixture.doors[1].today = {
    href: "./little/today/",
    topic: "Observation",
    why: "Picture clues help describe an observation.",
    date: "2026-11-27",
    pdfs: [],
  };
  assert.doesNotThrow(() => validateFamily(fixture));

  for (const change of [
    (m) => {
      m.doors[0].today.href = "https://example.com/";
    },
    (m) => {
      m.doors[0].today.printHref = m.doors[0].printHref;
    },
    (m) => {
      m.doors[0].today.pdfs.push({
        href: "./today/pdf/math.pdf",
        label: "Math",
      });
    },
    (m) => {
      m.doors[0].today.pdfs.push({
        href: "./today/pdf/quiz-cards.pdf",
        label: "Anything else",
      });
    },
    (m) => {
      m.doors[1].today.pdfs.push({
        href: "./today/pdf/quiz-cards.pdf",
        label: "Quiz cards",
      });
    },
  ]) {
    const bad = structuredClone(fixture);
    change(bad);
    assert.throws(() => validateFamily(bad));
  }
  // Standalone screen-free sheets after the pack PDF are valid, once each.
  const withSheets = structuredClone(fixture);
  withSheets.doors[0].today.pdfs.splice(1);
  withSheets.doors[0].today.pdfs.push(
    { href: "./today/pdf/quiz-cards.pdf", label: "Quiz cards" },
    {
      href: "./today/pdf/quiz-cards-key.pdf",
      label: "Grown-ups: quiz cards answer key",
    },
  );
  assert.equal(validateFamily(withSheets).length, 2);
  withSheets.doors[0].today.pdfs.push(withSheets.doors[0].today.pdfs[1]);
  assert.throws(() => validateFamily(withSheets));
});

test("a Little-only promotion can leave the family snapshot pointing to an earlier pack", async () => {
  const manifest = await json("family/family.json");
  manifest.doors[1].today = null;
  await assert.rejects(
    assertFamilySnapshot(manifest),
    /cannot drop the Little Wonderer door/,
  );

  const little = await json("little/archive.json");
  const earlier = little.days.find((day) => day.slug !== little.latest);
  const snapshot = {
    href: "./little/today/",
    topic: earlier.tags.topic,
    why: earlier.why,
    date: earlier.date,
    pdfs: [],
  };
  manifest.doors[1].today = snapshot;
  await assertFamilySnapshot(manifest);

  const pdf = {
    href: `./little/days/${earlier.slug}/little-pack.pdf`,
    label: "Print the pack",
  };
  snapshot.pdfs = [pdf];
  await assertFamilySnapshot(manifest);

  pdf.href = "./little/days/synthetic-missing-day/little-pack.pdf";
  await assert.rejects(
    assertFamilySnapshot(manifest),
    /ENOENT.*little-pack\.pdf/,
  );
});

test("family page links must resolve to files and existing fragments", async () => {
  const path = "family/index.html";
  await assertFamilyPageLinks('<a href="./print/#little">Print</a>', path);
  await assertFamilyPageLinks(
    '<template><a href="./synthetic-missing-page/">Open</a></template>',
    path,
  );
  await assert.rejects(
    assertFamilyPageLinks('<img src="data:,">', path),
    /data:,/,
  );
  await assert.rejects(
    assertFamilyPageLinks("<a href='./print/#missing'>Print</a>", path),
    /Missing fragment/,
  );
  await assert.rejects(
    assertFamilyPageLinks("<a href=./synthetic-missing-page/>Open</a>", path),
    /ENOENT/,
  );
});

test("family pages are unlisted, static, same-origin and usable without scripts", async () => {
  const paths = (await walk(resolve(root, "family")))
    .map((file) => relative(root, file))
    .filter((path) => path.endsWith(".html"));
  for (const required of [
    "family/index.html",
    "family/big/index.html",
    "family/little/index.html",
    "family/print/index.html",
  ])
    assert.ok(paths.includes(required), required);
  for (const path of paths) {
    const html = await read(path);
    assert.match(html, /name="robots" content="noindex,nofollow"/);
    assert.match(html, /connect-src 'none'; form-action 'none'/);
    assert.doesNotMatch(html, /<form|https?:\/\//);
    assert.doesNotMatch(html, /Practice together|class="skills"/);
    if (path === "family/print/index.html") {
      const manifest = await json("family/family.json");
      assert.equal(
        [...html.matchAll(/href="[^"]+\.pdf"/g)].length,
        manifest.doors.reduce(
          (sum, door) => sum + (door.today?.pdfs.length || 0),
          0,
        ),
      );
      assert.doesNotMatch(html, /Next morning/);
      assert.equal(
        [...html.matchAll(/Ready to print/g)].length,
        manifest.doors.filter((door) => door.today?.pdfs.length > 0).length,
      );
    }
    await assertFamilyPageLinks(html, path);
  }
  for (const path of (await walk(root)).filter(
    (file) => file.endsWith(".html") && !file.includes("/family/"),
  ))
    assert.doesNotMatch(
      await readFile(path, "utf8"),
      /href="[^"]*(?:\/|^)family\//,
    );
});

test("family privacy rejects identity and audience labels, including encoded JSON", async () => {
  await scanPrivacy([resolve(root, "family")], { publicOutput: true });
  for (const value of [
    String.fromCharCode(76, 101, 111),
    "Age 4",
    "4–5",
    "4 to 5",
    "6‑8",
    "6-8",
    "four to five",
    '"band":"little"',
    "&#65;ge 4",
  ])
    assert.ok(privacyIssues(value, "dist/family/family.json").length);
  const old = process.env.WD_PRIVATE_NAMES;
  try {
    process.env.WD_PRIVATE_NAMES = "SamplePrivateChild";
    assert.ok(
      privacyIssues("SamplePrivateChild", "dist/family/index.html").length,
    );
  } finally {
    if (old === undefined) delete process.env.WD_PRIVATE_NAMES;
    else process.env.WD_PRIVATE_NAMES = old;
  }
});

test("published day section order is story, why, activities for both doors", async () => {
  for (const path of (await walk(resolve(root, "days")))
    // Every page except a day's own poem page (days/<slug>/poem/), which
    // has no day sections; poem pages are checked in print-browser.
    .filter(
      (file) =>
        file.endsWith("/index.html") &&
        !/^[^/]+\/poem\/index\.html$/.test(
          relative(resolve(root, "days"), file),
        ),
    )
    .concat(resolve(root, "today/index.html"))) {
    const html = await readFile(path, "utf8");
    const story = html.indexOf('<section id="reading"');
    const why = html.indexOf('<section id="curiosity"');
    const activities = html.indexOf('<section id="math"');
    // Complete-layout days open with the explainer, then math, then the story.
    const complete = why >= 0 && why < story;
    assert.ok(
      story >= 0 &&
        (complete ? why < activities : story < why && why < activities),
      path,
    );
  }
  const archive = await json("little/archive.json");
  for (const path of [
    "little/index.html",
    "little/today/index.html",
    ...archive.days.map((day) => `little/days/${day.slug}/index.html`),
  ]) {
    const html = await read(path);
    const story = html.indexOf('class="read"');
    const why = html.indexOf('id="why"');
    const activities = html.indexOf('class="steps"');
    assert.ok(story >= 0 && story < why && why < activities, path);
  }
});
