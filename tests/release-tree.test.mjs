import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { verifyReleaseTree } from "../scripts/verify-release-tree.mjs";
import { dayPage } from "./fixtures/day-page.mjs";

const slug = "current-day";
const day = `days/${slug}`;
const date = "2026-11-27";
const worksheets = "kid-worksheets.pdf";
const answerKey = "parent-answer-key.pdf";
const worksheetLink = `<a href="./pdf/${worksheets}">Worksheets</a>`;
const answerKeyLink = `<a href="./pdf/${answerKey}">Answer key</a>`;
const printMenu = (body) =>
  `<details class="print-menu"><summary>Print</summary>${body}</details>`;
const menu = printMenu(worksheetLink + answerKeyLink);
const runtime = '<script type="module" src="./curiosity.js"></script>';
const jsonType = "application/json";
const embeddedContent = (json) =>
  `<script type="${jsonType}" id="curiosity-content">${json}</script>`;
const lessonData = {
  slug,
  caption: "Corrected caption.",
  sources: [{ title: "A source", href: "https://example.test/updated" }],
  quiz: {
    questions: [
      {
        id: "shape",
        prompt: "Which shape has three sides?",
        choices: ["Circle", "Triangle"],
        answerIndex: 1,
        answer: "Triangle",
      },
    ],
  },
};
const pack = {
  ...lessonData,
  why: "Shape clues help describe an observation.",
};
const lesson = embeddedContent(JSON.stringify(lessonData));
const todayHtml = dayPage(lessonData);
const runtimeSource = "export {};\n";

async function releaseFixture(t) {
  const root = await mkdtemp(join(tmpdir(), "wd-release-tree-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const put = (path, body) => writeFile(join(root, path), body);
  const writeArchive = (days) =>
    put("archive.json", JSON.stringify({ latest: slug, days }));
  await writeArchive([{ slug, date }]);
  for (const path of [day, "today"]) {
    await mkdir(join(root, path, "pdf"), { recursive: true });
    await put(`${path}/pack.json`, JSON.stringify(pack));
    await put(`${path}/index.html`, todayHtml);
    await put(`${path}/curiosity.js`, runtimeSource);
    for (const name of [worksheets, answerKey, "reading.pdf"])
      await put(`${path}/pdf/${name}`, `%PDF- ${name}`);
  }
  return { root, put, writeArchive };
}

test("Pages requires matching release identity", async (t) => {
  const { root, put } = await releaseFixture(t);
  await verifyReleaseTree(root);

  await put(
    `${day}/pack.json`,
    JSON.stringify({ ...pack, slug: "another-day" }),
  );
  await assert.rejects(
    verifyReleaseTree(root),
    /days\/current-day\/pack\.json\.slug must agree with archive\.latest/,
  );
  await put(`${day}/pack.json`, JSON.stringify(pack));

  await put(
    "today/pack.json",
    JSON.stringify({ ...pack, slug: "another-day" }),
  );
  await assert.rejects(
    verifyReleaseTree(root),
    /archive\.latest.*today\/pack\.json/,
  );
});

test("Pages compares the parsed pack metadata even when the slug is unchanged", async (t) => {
  const { root, put } = await releaseFixture(t);
  const {
    sources: [source],
    ...packFields
  } = pack;
  await put(
    "today/pack.json",
    JSON.stringify({
      ...packFields,
      sources: [{ ...source, href: "https://example.test/old" }],
    }),
  );
  await assert.rejects(
    verifyReleaseTree(root),
    /today\/pack\.json does not match/,
  );

  await put(
    "today/pack.json",
    JSON.stringify(
      {
        sources: [{ href: source.href, title: source.title }],
        ...packFields,
      },
      null,
      2,
    ),
  );
  await verifyReleaseTree(root);
});

test("Pages requires embedded lesson content and a runtime on both day pages", async (t) => {
  const { root, put } = await releaseFixture(t);
  for (const file of ["today/index.html", `${day}/index.html`]) {
    await put(file, `<main>${menu}</main>`);
    await assert.rejects(verifyReleaseTree(root), {
      message: `${file} must include the #curiosity-content JSON script.`,
    });

    await put(file, menu + runtime + `<template>${lesson}</template>`);
    await assert.rejects(verifyReleaseTree(root), {
      message: `${file} must include the #curiosity-content JSON script.`,
    });

    await put(file, menu + lesson + `<template>${runtime}</template>`);
    await assert.rejects(verifyReleaseTree(root), {
      message: `${file} must load the ./curiosity.js module.`,
    });
    await put(file, todayHtml.replace("./curiosity.js", "./curiosity.js?v=1"));
    await assert.rejects(verifyReleaseTree(root), {
      message: `${file} must load the ./curiosity.js module.`,
    });
    await put(file, todayHtml);
  }
  await verifyReleaseTree(root);
});

test("Pages rejects missing or empty runtime files on either day page", async (t) => {
  const { root, put } = await releaseFixture(t);
  for (const dir of ["today", day]) {
    const file = `${dir}/curiosity.js`;
    const expected = {
      message: `${file} must be readable and nonempty for ${dir}/index.html.`,
    };
    await rm(join(root, file));
    await assert.rejects(verifyReleaseTree(root), expected);
    await put(file, "");
    await assert.rejects(verifyReleaseTree(root), expected);
    await put(file, runtimeSource);
  }
});

test("Pages compares each embedded lesson with the canonical pack", async (t) => {
  const { root, put } = await releaseFixture(t);
  await put("today/index.html", dayPage({ slug: "previous-day" }));
  await assert.rejects(
    verifyReleaseTree(root),
    /curiosity-content.*archive\.latest/,
  );

  await put("today/index.html", menu + runtime + embeddedContent("{"));
  await assert.rejects(
    verifyReleaseTree(root),
    /curiosity-content.*valid JSON/,
  );

  for (const file of ["today/index.html", `${day}/index.html`]) {
    await put(file, dayPage({ ...lessonData, caption: "First caption." }));
    await assert.rejects(verifyReleaseTree(root), {
      message: `${file} #curiosity-content does not match the lesson in ${day}/pack.json.`,
    });
    await put(file, todayHtml);
  }

  const { caption, ...lessonFields } = lessonData;
  await put(
    "today/index.html",
    todayHtml.replace(
      JSON.stringify(lessonData),
      JSON.stringify({ caption, ...lessonFields }, null, 2),
    ),
  );
  await verifyReleaseTree(root);
});

test("Pages rejects matching embeds with a stale quiz answer index", async (t) => {
  const { root, put } = await releaseFixture(t);
  const staleLesson = structuredClone(lessonData);
  staleLesson.quiz.questions[0].answerIndex = 0;
  for (const dir of ["today", day])
    await put(`${dir}/index.html`, dayPage(staleLesson));
  await assert.rejects(verifyReleaseTree(root), {
    message: `today/index.html #curiosity-content does not match the lesson in ${day}/pack.json.`,
  });
});

test("Pages requires worksheets and answer-key PDFs with identical bytes", async (t) => {
  const { root, put } = await releaseFixture(t);
  for (const name of [worksheets, answerKey]) {
    const todayPath = `today/pdf/${name}`;
    const permanentPath = `${day}/pdf/${name}`;
    await rm(join(root, todayPath));
    await assert.rejects(verifyReleaseTree(root), {
      message: `${todayPath} is required.`,
    });
    await rm(join(root, permanentPath));
    await assert.rejects(verifyReleaseTree(root), {
      message: `${todayPath} is required.`,
    });
    await put(todayPath, "%PDF- stale");
    await assert.rejects(verifyReleaseTree(root), {
      message: `${permanentPath} is required.`,
    });
    await put(permanentPath, `%PDF- ${name}`);
    await assert.rejects(verifyReleaseTree(root), {
      message: `${todayPath} does not match ${permanentPath}.`,
    });
    await put(todayPath, `%PDF- ${name}`);
  }
  await verifyReleaseTree(root);
});

test("Pages compares all PDF filenames and bytes, including reading and extras", async (t) => {
  const { root, put } = await releaseFixture(t);
  await put("today/pdf/reading.pdf", "%PDF- stale");
  await assert.rejects(
    verifyReleaseTree(root),
    /today\/pdf\/reading\.pdf does not match/,
  );
  await rm(join(root, "today/pdf/reading.pdf"));
  await assert.rejects(
    verifyReleaseTree(root),
    /filenames do not match .*missing: reading\.pdf/,
  );
  await put("today/pdf/reading.pdf", "%PDF- reading.pdf");
  await put("today/pdf/extra.pdf", "%PDF- extra");
  await assert.rejects(
    verifyReleaseTree(root),
    /filenames do not match .*extra: extra\.pdf/,
  );
  await put(`${day}/pdf/extra.pdf`, "%PDF- extra");
  await verifyReleaseTree(root);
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

test("Pages requires canonical worksheet and answer-key hrefs inside the Print disclosure", async (t) => {
  const { root, put } = await releaseFixture(t);
  for (const invalidMenu of [
    `<!-- ${menu} -->`,
    `<template>${menu}</template>`,
    `<div class="print-menu">${worksheetLink}${answerKeyLink}</div>`,
    printMenu(`<template>${worksheetLink}</template>${answerKeyLink}`),
    printMenu(`<div inert>${worksheetLink}</div>${answerKeyLink}`),
    printMenu(`<div hidden>${worksheetLink}</div>${answerKeyLink}`),
    printMenu(answerKeyLink) + worksheetLink,
    ...[
      `pdf/${worksheets}`,
      `./pdf/${worksheets}?v=1`,
      `./today/pdf/${worksheets}`,
      `/daily-learning-pack/today/pdf/${worksheets}`,
      `https://example.test/daily-learning-pack/today/pdf/${worksheets}`,
    ].map((href) =>
      printMenu(`<a href="${href}">Worksheets</a>${answerKeyLink}`),
    ),
  ]) {
    await put("today/index.html", invalidMenu + lesson + runtime);
    await assert.rejects(
      verifyReleaseTree(root),
      /must link to .*kid-worksheets\.pdf inside details\.print-menu/,
    );
  }

  for (const invalidMenu of [
    printMenu(worksheetLink),
    printMenu(worksheetLink) + answerKeyLink,
    printMenu(
      worksheetLink + `<a href="./pdf/${answerKey}?v=1">Answer key</a>`,
    ),
  ]) {
    await put("today/index.html", invalidMenu + lesson + runtime);
    await assert.rejects(
      verifyReleaseTree(root),
      /must link to .*parent-answer-key\.pdf inside details\.print-menu/,
    );
  }

  await put(
    "today/index.html",
    todayHtml.replace("<head>", '<head><base href="../">'),
  );
  await assert.rejects(
    verifyReleaseTree(root),
    /must not override its document base/,
  );

  await put("today/index.html", todayHtml);
  await verifyReleaseTree(root);
});

test("Pages requires the permanent day's answer-key link inside its Print disclosure", async (t) => {
  const { root, put } = await releaseFixture(t);
  for (const invalidMenu of [
    printMenu(worksheetLink),
    printMenu(worksheetLink) + answerKeyLink,
  ]) {
    await put(`${day}/index.html`, invalidMenu + lesson + runtime);
    await assert.rejects(verifyReleaseTree(root), {
      message: `${day}/index.html must link to ./pdf/${answerKey} inside details.print-menu.`,
    });
  }
});
