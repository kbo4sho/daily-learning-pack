import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { archivePage, packetImageHref } from "../src/archive-render.mjs";
import { esc } from "../src/html.mjs";
import { readLibrary } from "../src/library.mjs";
import { verifyReleaseTree } from "../scripts/verify-release-tree.mjs";
import {
  renderArchive,
  resolvePacketFace,
} from "../scripts/render-archive.mjs";

const KEY_NAMES = /OPENAI_API_KEY|ANTHROPIC_API_KEY|ASTRA_API_KEY/;
const STOCK = /lorem|unsplash|placeholder\.com|picsum/i;
const DEVELOPMENT_NOTES = /DOGFOOD|Visual &amp; asset notes/;
const MORNING_PDFS = [
  "math",
  "reading",
  "writing",
  "kid-worksheets",
  "parent-answer-key",
  "explainer-onepager",
  "explainer-onepager-a4",
];
const dist = fileURLToPath(new URL("../dist", import.meta.url));

async function read(rel) {
  return readFile(new URL(`../${rel}`, import.meta.url), "utf8");
}

async function exists(rel) {
  try {
    await stat(new URL(`../${rel}`, import.meta.url));
    return true;
  } catch {
    return false;
  }
}

async function walkJson(dir, acc = []) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walkJson(path, acc);
    else if (entry.name.endsWith(".json")) acc.push(path);
  }
  return acc;
}

test("committed archive landing and the child’s /today/ are present", async () => {
  for (const path of ["dist/index.html", "dist/archive/index.html"])
    assert.match(
      await read(path),
      /href="\.\/archive\.css\?v=20261012-privacy"/,
    );
  const json = JSON.parse(await read("dist/archive.json"));
  const latest = json.days.find((day) => day.slug === json.latest);
  assert.ok(latest, "archive.json.latest must name a listed day");
  for (const rel of [
    "dist/index.html",
    "dist/today/index.html",
    "dist/archive/index.html",
    `dist/days/${latest.slug}/index.html`,
    "dist/archive.json",
    "dist/.nojekyll",
    "dist/archive.css",
  ])
    assert.equal(await exists(rel), true, rel);
  const landing = await read("dist/index.html");
  assert.match(landing, /Wonder Daily · Mornings/);
  assert.match(landing, /href="\.\/today\/"/);
  assert.match(landing, /Not a Wonder Together marketing page/);
  assert.doesNotMatch(landing, /href="https?:\/\/[^"]*wonder-together/i);
  assert.doesNotMatch(landing, /quiet paper, quiet ink/i);
});

async function assertChildDay(root, page, pack) {
  const childPage = page.split('<footer class="daily-footer">')[0];
  assert.doesNotMatch(childPage, DEVELOPMENT_NOTES);
  for (const [, caption] of childPage.matchAll(
    /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/gi,
  ))
    assert.doesNotMatch(caption, /imagined|pretend|enlarged|not to scale/i);
  if (pack.plates?.length)
    assert.match(page, /About the pictures and numbers\./);
  if (pack.quiz?.questions?.length) {
    assert.match(childPage, /data-quiz-feedback aria-live="polite"/);
    assert.ok(!pack.answers?.some((answer) => answer.label.startsWith("Quiz")));
    const embedded = page.match(
      /<script\b[^>]*\bid="curiosity-content"[^>]*>([\s\S]*?)<\/script>/,
    );
    assert.ok(embedded, "web quiz has an embedded lesson");
    assert.deepEqual(
      JSON.parse(embedded[1]).quiz?.questions?.map(({ answer }) => answer),
      pack.quiz.questions.map(({ answer }) => answer),
      "web quiz uses its canonical answers",
    );
  }
  const pdfs = await readdir(join(root, "pdf"));
  if (
    pdfs.includes("foldable.pdf") ||
    /data-go="foldable"|href="\.\/pdf\/foldable\.pdf"/.test(page)
  ) {
    const foldable = await stat(join(root, "pdf/foldable.pdf"));
    assert.ok(foldable.size < 1_000_000, "foldable PDF must be under 1 MB");
  }
}

test("the current child page keeps the caption, grown-ups note, quiz and foldable contracts", async () => {
  await assertChildDay(
    join(dist, "today"),
    await read("dist/today/index.html"),
    JSON.parse(await read("dist/today/pack.json")),
  );
});

test("child page checks follow the features of the current morning", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "wd-child-day-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "pdf"));
  await assertChildDay(root, "<p>A morning.</p>", {});

  const illustration = { plates: [{}] };
  const note = '<p class="grown-up-notes">About the pictures and numbers.</p>';
  await assert.rejects(
    assertChildDay(
      root,
      '<figcaption class="caption">A sketch, not to scale.</figcaption>' + note,
      illustration,
    ),
    /not to scale/,
  );
  await assert.rejects(
    assertChildDay(root, "<figcaption>A sketch.</figcaption>", illustration),
    /About the pictures and numbers/,
  );
  await assertChildDay(
    root,
    "<figcaption>A sketch.</figcaption>" + note,
    illustration,
  );

  const quiz = { questions: [{ answer: "The paper floats." }] };
  const quizPage = '<p data-quiz-feedback aria-live="polite"></p>';
  const quizLesson = (answer) =>
    `${quizPage}<script id="curiosity-content">${JSON.stringify({ quiz: { questions: [{ answer }] } })}</script>`;
  await assert.rejects(
    assertChildDay(root, quizLesson("The paper sinks."), { quiz }),
    /web quiz uses its canonical answers/,
  );
  await assertChildDay(root, quizLesson("The paper floats."), { quiz });

  const foldable = '<a href="./pdf/foldable.pdf">Print the foldable</a>';
  const pdf = join(root, "pdf/foldable.pdf");
  await assert.rejects(
    assertChildDay(root, foldable, {}),
    /ENOENT.*foldable\.pdf/,
  );
  await writeFile(pdf, Buffer.alloc(1_000_000));
  await assert.rejects(
    assertChildDay(root, "<p>A morning.</p>", {}),
    /foldable PDF must be under 1 MB/,
  );
  await writeFile(pdf, Buffer.alloc(999_999));
  await assertChildDay(root, foldable, {});
});

test("archived paper boat, fingerprints and zipper retain their day contracts", async () => {
  const json = JSON.parse(await read("dist/archive.json"));
  const paperBoat = "dist/days/a-paper-boat-2026-11-26";
  const boatPack = JSON.parse(await read(`${paperBoat}/pack.json`));
  const fingerprints = json.days.find((day) => day.slug === "fingerprints");
  assert.equal(fingerprints.date, "2026-10-07");
  assert.equal(fingerprints.latest, false);
  const fingerprintsPage = await read("dist/days/fingerprints/index.html");
  assert.doesNotMatch(fingerprintsPage, /data-go="diorama"/);
  const how_a_zipper_works = json.days.find(
    (day) => day.slug === "how-a-zipper-works",
  );
  assert.equal(how_a_zipper_works.date, "2026-09-30");
  assert.equal(how_a_zipper_works.latest, false);
  const how_a_zipper_worksPage = await read(
    "dist/days/how-a-zipper-works/index.html",
  );
  assert.doesNotMatch(how_a_zipper_worksPage, /data-go="diorama"/);
  const boat = await read(`${paperBoat}/index.html`);
  for (const surface of [
    "curiosity",
    "math",
    "reading",
    "quiz",
    "foldable",
    "writing",
  ])
    assert.ok(boat.includes(`data-go="${surface}"`));
  assert.doesNotMatch(boat, /data-go="diorama"|\bdiorama\b/i);
  assert.doesNotMatch(boat, /data-surfaces="six"/);
  const kidBoat = boat.split('<footer class="daily-footer">')[0];
  assert.doesNotMatch(kidBoat, DEVELOPMENT_NOTES);
  assert.deepEqual(
    (await readdir(new URL(`../${paperBoat}/`, import.meta.url))).filter(
      (name) => name.endsWith("-diorama.js"),
    ),
    [],
  );
  assert.equal(boatPack.targetAge, 8);
  assert.equal(boatPack.gradeLevel, 3);
  assert.equal(boatPack.math.tasks.length, 12);
  assert.deepEqual(
    boatPack.math.tasks.map((t) => t.answer),
    [42, 33, 63, 36, 44, 35, 85, 34, 47, 25, 91, 38],
  );
  assert.equal(new Set(boatPack.math.tasks.map((t) => t.answer)).size, 12);
  assert.equal(boatPack.mathTemplate, "story-problems");
  assert.equal(new Set(boatPack.math.tasks.map((t) => t.skill)).size, 2);
  assert.deepEqual(
    boatPack.math.tasks.map(({ skill, operands }) => [skill, ...operands]),
    [
      ["one-step-add", 24, 18],
      ["one-step-subtract", 50, 17],
      ["one-step-add", 36, 27],
      ["one-step-subtract", 81, 45],
      ["one-step-add", 15, 29],
      ["one-step-subtract", 64, 29],
      ["one-step-add", 47, 38],
      ["one-step-subtract", 90, 56],
      ["one-step-add", 28, 19],
      ["one-step-subtract", 73, 48],
      ["one-step-add", 55, 36],
      ["one-step-subtract", 100, 62],
    ],
  );
  assert.equal(boatPack.onRequest, undefined);
  assert.equal(boatPack.surfaces, undefined);
  assert.equal(boatPack.plates.length, 6);
  assert.equal(boatPack.quiz.questions.length, 4);
  assert.equal(
    await exists("dist/days/how-a-bike-chain-works/bike-chain-diorama.js"),
    true,
  );
  assert.equal(
    await exists("dist/days/how-a-bike-chain-works/bike-chain-diorama.css"),
    true,
  );
  const pianoDay = await read("dist/days/how-pianos-work/index.html");
  assert.match(pianoDay, /id="piano-pilot"/);
  assert.doesNotMatch(pianoDay, /data-piano-assets/);
  assert.equal(
    await exists("dist/days/how-code-turns-into-lesson/index.html"),
    true,
  );
  const codeDay = await read("dist/days/how-code-turns-into-lesson/index.html");
  assert.doesNotMatch(codeDay, /id="piano-pilot"/);
});

async function assertPublishedMornings(root, previouslyPublishedSlugs) {
  await verifyReleaseTree(root);
  const archive = JSON.parse(
    await readFile(join(root, "archive.json"), "utf8"),
  );
  assert.equal(archive.todayEntry, "./today/");
  assert.ok(archive.days.length, "archive has approved mornings");
  const slugs = new Set(archive.days.map((day) => day.slug));
  for (const slug of previouslyPublishedSlugs)
    assert.ok(
      slugs.has(slug),
      `Previously published day ${slug} is missing from archive.json`,
    );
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
  }
}

// The previous release: WD_ARCHIVE_BASE_REF when set; in GitHub Actions the
// pull request's base commit or the commit before a push to main (fetched on
// demand, so a shallow checkout works); otherwise origin/main.
function defaultBaselineRef(env = process.env) {
  if (env.WD_ARCHIVE_BASE_REF !== undefined) return env.WD_ARCHIVE_BASE_REF;
  if (!env.GITHUB_EVENT_PATH) return "origin/main";
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
  const sha = event.pull_request?.base?.sha ?? event.before ?? "";
  if (!/^[0-9a-f]{40}$/.test(sha) || /^0+$/.test(sha)) return "";
  const cwd = new URL("../", import.meta.url);
  try {
    execFileSync("git", ["cat-file", "-e", `${sha}^{commit}`], {
      cwd,
      stdio: "ignore",
    });
  } catch {
    execFileSync("git", ["fetch", "--no-tags", "--depth=1", "origin", sha], {
      cwd,
      stdio: "ignore",
    });
  }
  return sha;
}

function readRetentionBaseline(ref) {
  try {
    if (ref === undefined) ref = defaultBaselineRef();
    assert.ok(ref, "baseline ref is empty");
    const source = execFileSync("git", ["show", `${ref}:dist/archive.json`], {
      cwd: new URL("../", import.meta.url),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const { days } = JSON.parse(source);
    assert.ok(
      Array.isArray(days) && days.length,
      "baseline has published mornings",
    );
    return days.map((day) => {
      assert.equal(typeof day.slug, "string");
      assert.ok(day.slug.length);
      return day.slug;
    });
  } catch (cause) {
    throw new Error(
      `Cannot read the previous release archive from ${ref}:dist/archive.json.`,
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
});

function dayHtml(lesson, pdfs = MORNING_PDFS) {
  const printLinks = pdfs
    .map((name) => `<a href="./pdf/${name}.pdf">${name}</a>`)
    .join("\n");
  const jsonType = "application/json";
  return `<!doctype html><html><head></head><body>
<details class="print-menu"><summary>Print</summary>${printLinks}</details>
<script type="${jsonType}" id="curiosity-content">${JSON.stringify(lesson)}</script>
<script type="module" src="./curiosity.js"></script>
</body></html>`;
}

test("the archive renderer promotes a new morning and the contract retains earlier releases", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "wd-promotion-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const writeJson = (file, value) =>
    writeFile(join(root, file), JSON.stringify(value));
  const date = "2026-11-27";
  const slug = "scout-new-morning";
  const previous = {
    slug: "scout-previous-morning",
    date,
    title: "Previous morning",
    teaser: "An earlier observation.",
  };
  const promoted = {
    ...previous,
    slug,
    title: "New morning",
    teaser: "Another observation.",
  };
  const tags = {
    band: "6-8",
    skills: ["reading", "counting", "drawing"],
    format: "curiosity-day",
  };
  const lesson = { topic: "observation", tags };
  const pack = {
    ...lesson,
    why: "Pictures help make an observation clear.",
  };

  async function writeDay(day) {
    const path = join(root, "days", day.slug);
    await mkdir(join(path, "pdf"), { recursive: true });
    await writeJson(`days/${day.slug}/pack.json`, { ...pack, slug: day.slug });
    await writeFile(
      join(path, "index.html"),
      dayHtml({ ...lesson, slug: day.slug }),
    );
    await writeFile(join(path, "curiosity.js"), "export {};\n");
    for (const name of MORNING_PDFS)
      await copyFile(
        join(dist, "today", "pdf", `${name}.pdf`),
        join(path, "pdf", `${name}.pdf`),
      );
  }

  async function writeManifests(days) {
    const latest = days[0].slug;
    await writeJson("archive.json", {
      latest,
      todayEntry: "./today/",
      days: days.map((day) => ({ ...day, latest: day.slug === latest })),
    });
    await writeJson("library/6-8.json", {
      schemaVersion: 1,
      entries: days.map((day) => ({
        id: day.slug,
        date: day.date,
        topic: pack.topic,
        why: pack.why,
        ...tags,
        status: "published",
        hidden: false,
      })),
    });
  }

  await mkdir(join(root, "library"));
  await writeDay(previous);
  await writeManifests([previous]);
  await cp(join(root, "days", previous.slug), join(root, "today"), {
    recursive: true,
  });
  await renderArchive(root);
  const previousRelease = JSON.parse(
    await readFile(join(root, "archive.json"), "utf8"),
  );
  const previouslyPublished = previousRelease.days.map((day) => day.slug);

  // Same-date rows keep their published shelf order.
  await writeDay(promoted);
  await writeManifests([promoted, previous]);
  await assert.rejects(renderArchive(root), /archive\.latest/);
  await cp(join(root, "days", slug), join(root, "today"), { recursive: true });
  await renderArchive(root);
  await assertPublishedMornings(root, previouslyPublished);

  await writeJson("library/6-8.json", { schemaVersion: 1, entries: [] });
  await assert.rejects(renderArchive(root), /every published day/);

  await rm(join(root, "days", previous.slug), { recursive: true });
  await writeManifests([promoted]);
  await renderArchive(root);
  await assertPublishedMornings(root, []);
  await assert.rejects(
    assertPublishedMornings(root, previouslyPublished),
    /Previously published day scout-previous-morning is missing/,
  );
});

test("every curiosity day ships the direct-draw foldable runtime", async () => {
  const paths = [
    "dist/today/zine.js",
    "dist/days/how-rhythm-is-math/zine.js",
    "dist/days/curiosity-inchworms/zine.js",
    "dist/days/diamond/zine.js",
    "dist/days/curiosity-bean/zine.js",
    "dist/days/how-pianos-work/zine.js",
  ];
  const runtimes = await Promise.all(paths.map(read));
  for (const [index, runtime] of runtimes.entries()) {
    assert.doesNotMatch(runtime, /\.embedPages\s*\(/, paths[index]);
    assert.doesNotMatch(runtime, /\.drawPage\s*\(/, paths[index]);
    assert.match(runtime, /pushGraphicsState\(\)/, paths[index]);
    assert.match(runtime, /rotateDegrees\(slot\.rotation\)/, paths[index]);
  }
  const neutralComment =
    "// Foldable zine layout runtime. Daily binds its own pack/plate registry.\n";
  for (const runtime of runtimes.slice(0, 2))
    assert.ok(runtime.startsWith(neutralComment));
  const withoutComment = (runtime) => runtime.replace(/^\/\/[^\n]*\n/, "");
  for (const runtime of runtimes.slice(1))
    assert.equal(withoutComment(runtime), withoutComment(runtimes[0]));
});

test("committed pack JSON never includes API key names", async () => {
  const files = await walkJson(new URL("../dist", import.meta.url).pathname);
  assert.ok(files.some((f) => f.endsWith("pack.json")));
  for (const file of files) {
    const raw = await readFile(file, "utf8");
    assert.doesNotMatch(raw, KEY_NAMES, file);
    const data = JSON.parse(raw);
    assert.equal(data.authoring?.apiKeyPresent, undefined, file);
  }
});

test("generator commands are stubs that point at the private repo", async () => {
  const stub = await read("scripts/moved.mjs");
  assert.match(stub, /daily-learning-generators/);
  assert.match(stub, /view\/display layer/);
  const pkg = JSON.parse(await read("package.json"));
  for (const name of ["build", "generate", "site", "overnight", "author"])
    assert.match(pkg.scripts[name], /moved\.mjs/);
  assert.match(pkg.scripts.archive, /render-archive\.mjs/);
  assert.equal(await exists("scripts/build.mjs"), false);
  assert.equal(await exists("src/pack.mjs"), false);
  assert.equal(await exists("queue/standby.json"), false);
});

test("public view owns seed-packet archive chrome", async () => {
  for (const rel of [
    "src/archive.css",
    "src/archive-render.mjs",
    "src/archive.js",
    "src/html.mjs",
    "src/fonts/newsreader-latin-400-normal.woff2",
    "src/fonts/inter-latin-400-normal.woff2",
    "src/fonts/inter-latin-600-normal.woff2",
    "scripts/render-archive.mjs",
    "dist/fonts/newsreader-latin-400-normal.woff2",
    "dist/archive/fonts/newsreader-latin-400-normal.woff2",
  ])
    assert.equal(await exists(rel), true, rel);
  const render = await read("src/archive-render.mjs");
  assert.match(render, /export function archivePage/);
  assert.match(render, /seed-packet/);
  assert.match(render, /today-door/);
  assert.match(render, /packet-shelf/);
  assert.match(render, /packet-seal/);
  assert.match(render, /seed-packet-link/);
  assert.match(render, /archive\.js/);
  assert.match(render, /requires latest/);
  assert.doesNotMatch(render, /from "\.\/archive\.mjs"/);
  assert.doesNotMatch(render, /from "\.\/pack\.mjs"/);
  const css = await read("src/archive.css");
  assert.match(css, /archive-shell|today-door/);
  assert.match(css, /packet-shelf/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /seed-packet-link/);
  assert.match(css, /url\("\.\/fonts\/newsreader-latin-400-normal\.woff2"\)/);
  assert.match(css, /url\("\.\/fonts\/inter-latin-400-normal\.woff2"\)/);
  assert.equal(await exists("dist/pack.json"), false);
  assert.equal(await exists("dist/app.js"), false);
  assert.equal(await exists("dist/archive/archive.json"), false);
  assert.equal(await exists("dist/archive.js"), true);
  assert.equal(await exists("dist/archive/archive.js"), true);
});

test("landing packets use that day's story plate, not stock", async () => {
  const json = JSON.parse(await read("dist/archive.json"));
  const latest = json.days.find((day) => day.slug === json.latest);
  const landing = await read("dist/index.html");
  assert.match(landing, /seed-packet-link door-packet/);
  assert.equal(landing.match(/class="packet-mark"/g)?.length, 1);
  assert.match(landing, /href="\.\/today\/"/);
  assert.doesNotMatch(landing, STOCK);
  const nested = await read("dist/archive/index.html");
  assert.match(nested, /href="\.\.\/today\/"/);
  assert.doesNotMatch(nested, STOCK);
  const root = new URL("../dist", import.meta.url).pathname;
  const face = await resolvePacketFace(latest, root, "./");
  if (face?.src) {
    assert.match(face.src, new RegExp(`days/${latest.slug}/`));
    assert.match(
      landing,
      new RegExp(face.src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    );
    assert.match(
      nested,
      new RegExp(
        face.src.replace("./", "../").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      ),
    );
  } else {
    assert.match(landing, /packet-window is-typeface/);
  }
});

test("every packet is one named native link without ritual chrome", async () => {
  const { days, latest } = JSON.parse(await read("dist/archive.json"));
  // The door opens /today/; the shelf then carries every day, today included.
  const ordered = [days.find((day) => day.slug === latest), ...days];
  for (const [file, prefix] of [
    ["dist/index.html", "./"],
    ["dist/archive/index.html", "../"],
  ]) {
    const html = await read(file);
    const packets = [
      ...html.matchAll(/<a class="seed-packet-link[^"]*"[\s\S]*?<\/a>/g),
    ].map(([packet]) => packet);
    assert.equal(packets.length, days.length + 1);
    assert.equal(
      (html.match(/<a /g) || []).length,
      days.length + 2,
      "only the skip-to-content link is outside the packets",
    );
    for (const [i, packet] of packets.entries()) {
      const day = ordered[i];
      const title = day.title.replace(/\.$/, "");
      const date = new Intl.DateTimeFormat("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })
        .format(new Date(`${day.date}T12:00:00Z`))
        .replace(",", "");
      const escape = (text) =>
        text
          .replaceAll("&", "&amp;")
          .replaceAll('"', "&quot;")
          .replaceAll("'", "&#39;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;");
      assert.ok(
        packet.includes(
          `href="${prefix}${i === 0 ? "today" : `days/${day.slug}`}/"`,
        ),
      );
      const label =
        i === 0
          ? `Open today’s pack: ${title}, ${date}`
          : `Open ${title}, ${date}`;
      assert.ok(packet.includes(`aria-label="${escape(label)}"`));
      assert.ok(
        packet.includes(`class="packet-cultivar">${escape(title)}</span>`),
      );
      assert.equal((packet.match(/<a /g) || []).length, 1);
      assert.doesNotMatch(packet, /<(button|input|select|textarea)\b/);
      assert.equal((packet.match(/tabindex="0"/g) || []).length, 1);
      for (const [img] of packet.matchAll(/<img [^>]+>/g))
        assert.match(img, /alt=""/);
      const pack = JSON.parse(await read(`dist/days/${day.slug}/pack.json`));
      assert.ok(packet.includes(`Ages ${pack.tags.band}`));
      assert.doesNotMatch(packet, /Grade/);
    }
    assert.match(html, /name="robots" content="noindex, nofollow"/);
    assert.doesNotMatch(
      html,
      /packet-ritual|data-packet-|packet-step|packet-skip|packet-perforation|tear.strip|aria-live|role="status"|[123] of 3|Open this morning|Press packet/i,
    );
  }
});

test("reduced motion disables transforms and transitions; JS only adds Space", async () => {
  const css = await read("src/archive.css");
  const reduced = css.slice(
    css.indexOf("@media (prefers-reduced-motion: reduce)"),
  );
  assert.match(reduced, /transform: none !important/);
  assert.match(reduced, /transition: none !important/);
  const linkRule = css.match(/\.seed-packet-link \{([^}]+)\}/)[1];
  assert.doesNotMatch(linkRule, /clip-path|mask|overflow:\s*hidden/);
  const js = await read("src/archive.js");
  assert.match(js, /event\.key === " "/);
  assert.match(js, /event\.target\.click\(\)/);
  assert.doesNotMatch(
    js,
    /dataset|matchMedia|classList|setTimeout|addEventListener\("click"/,
  );
});

test("packet faces fail soft to type; archivePage requires latest", () => {
  assert.equal(packetImageHref("./", "sample-day", "https://x/a.jpg"), "");
  assert.equal(packetImageHref("./", "sample-day", "../secret.jpg"), "");
  const day = {
    slug: "no-plate-day",
    date: "2026-09-22",
    title: "A title only.",
    teaser: "No art on this row.",
  };
  assert.throws(
    () => archivePage([day], { homePrefix: "./" }),
    /requires latest/,
  );
  const html = archivePage([day], { latest: day, homePrefix: "./" });
  assert.match(html, /packet-window is-typeface/);
  assert.match(html, /A title only/);
  assert.doesNotMatch(html, /<img /);
  const previous = {
    slug: "earlier-day",
    date: "2026-09-21",
    title: "An earlier title.",
    teaser: "Back on the shelf.",
  };
  const history = archivePage([day, previous], {
    latest: day,
    homePrefix: "./",
  });
  assert.match(history, /class="packet-shelf"/);
  assert.match(history, /href="\.\/days\/earlier-day\/"/);
  assert.match(history, /Open An earlier title, Monday 21 September 2026/);
  assert.equal(history.match(/class="packet-mark"/g)?.length, 1);
});

test("resolvePacketFace reads plates from that day's folder", async () => {
  const json = JSON.parse(await read("dist/archive.json"));
  const latest = json.days.find((day) => day.slug === json.latest);
  const root = new URL("../dist", import.meta.url).pathname;
  const face = await resolvePacketFace(latest, root, "./");
  if (!face?.src) return;
  assert.match(face.src, new RegExp(`^\\./days/${latest.slug}/`));
  assert.doesNotMatch(face.src, /^https?:/i);
  assert.equal(await exists(`dist/${face.src.replace("./", "")}`), true);
});

test("archive rows cannot override packet faces with declared image fields", async () => {
  const json = JSON.parse(await read("dist/archive.json"));
  const latest = json.days.find((day) => day.slug === json.latest);
  const root = new URL("../dist", import.meta.url).pathname;
  const face = await resolvePacketFace(
    {
      ...latest,
      image: "assets/declared.jpg",
      cover: "assets/declared.jpg",
      plateSrc: "assets/declared.jpg",
    },
    root,
    "./",
  );
  if (!face?.src) return;
  assert.doesNotMatch(face.src, /declared\.jpg/);
  assert.match(face.src, new RegExp(`^\\./days/${latest.slug}/`));
});

test("renderArchive fails closed when latest is missing from days", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wd-archive-"));
  await writeFile(
    `${dir}/archive.json`,
    JSON.stringify({
      latest: "ghost-day",
      days: [
        {
          slug: "listed-day",
          date: "2026-09-23",
          title: "Listed.",
          teaser: "On the shelf.",
        },
      ],
    }),
  );
  await assert.rejects(
    () => renderArchive(dir),
    /latest “ghost-day” must match a days\[\]\.slug/,
  );
});

test("renderArchive uses validated library bands instead of a pack's grade", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "wd-packet-bands-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const day = {
    slug: "sample",
    date: "2026-10-19",
    title: "Sample.",
    topic: "sample",
    teaser: "A discovery.",
  };
  const tags = {
    band: "6-8",
    skills: ["reading", "counting", "drawing"],
    format: "curiosity-day",
  };
  await mkdir(`${dir}/days/sample/pdf`, { recursive: true });
  await mkdir(`${dir}/today/pdf`, { recursive: true });
  await mkdir(`${dir}/library`);
  await writeFile(
    `${dir}/archive.json`,
    JSON.stringify({ latest: day.slug, days: [day] }),
  );
  const lesson = {
    slug: day.slug,
    topic: "sample",
    gradeLevel: 9,
    tags,
  };
  const pack = JSON.stringify({
    ...lesson,
    why: "Picture clues help a child explain an idea.",
  });
  const pdfs = ["kid-worksheets", "parent-answer-key"];
  for (const path of ["days/sample", "today"]) {
    await writeFile(`${dir}/${path}/pack.json`, pack);
    await writeFile(`${dir}/${path}/index.html`, dayHtml(lesson, pdfs));
    await writeFile(`${dir}/${path}/curiosity.js`, "export {};\n");
    for (const name of pdfs)
      await copyFile(
        join(dist, "today/pdf", `${name}.pdf`),
        `${dir}/${path}/pdf/${name}.pdf`,
      );
  }
  const row = {
    id: day.slug,
    band: tags.band,
    topic: day.topic,
    why: "Picture clues help a child explain an idea.",
    skills: tags.skills,
    date: day.date,
    format: tags.format,
    status: "published",
    hidden: false,
  };
  await writeFile(
    `${dir}/library/6-8.json`,
    JSON.stringify({ schemaVersion: 1, entries: [row] }),
  );
  await renderArchive(dir);
  for (const file of ["index.html", "archive/index.html"]) {
    const html = await readFile(`${dir}/${file}`, "utf8");
    assert.match(html, /Ages 6-8/);
    assert.doesNotMatch(html, /Grade/);
    assert.match(html, /is-typeface/);
  }
  // A missing row must not silently drop a published day from the library.
  await writeFile(
    `${dir}/library/6-8.json`,
    JSON.stringify({ schemaVersion: 1, entries: [] }),
  );
  await assert.rejects(renderArchive(dir), /every published day/);
  await writeFile(
    `${dir}/library/6-8.json`,
    JSON.stringify({ schemaVersion: 1, entries: [row] }),
  );
  await writeFile(
    `${dir}/days/sample/pack.json`,
    JSON.stringify({ topic: "sample", tags: { ...tags, band: "4-5" } }),
  );
  await assert.rejects(renderArchive(dir), /disagrees/);
});

test("archivePage shelves today's own /days/ link beside the /today/ door", () => {
  const today = {
    slug: "today-day",
    date: "2026-10-16",
    title: "Today.",
    teaser: "Fresh this morning.",
  };
  const earlier = {
    slug: "earlier-day",
    date: "2026-10-15",
    title: "Earlier.",
    teaser: "Yesterday.",
  };
  for (const entries of [[today], [today, earlier]]) {
    const html = archivePage(entries, { latest: today, homePrefix: "../" });
    const [door, shelf] = html.split('<ol class="packet-shelf">');
    assert.match(door, /href="\.\.\/today\/"/);
    for (const entry of entries)
      assert.ok(shelf.includes(`href="../days/${entry.slug}/"`), entry.slug);
    assert.equal(html.match(/class="packet-mark"/g)?.length, 1);
    const labels = [...html.matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(labels).size, labels.length, "link names are unique");
  }
});
