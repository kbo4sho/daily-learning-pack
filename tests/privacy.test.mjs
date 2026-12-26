import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  littleIssues,
  privacyIssues,
  processNoteIssues,
  publicPack,
  scanPrivacy,
} from "../scripts/privacy-check.mjs";
import { renderArchive } from "../scripts/render-archive.mjs";
import { dayPage } from "./fixtures/day-page.mjs";

const SYNTHETIC_PROCESS_FIXTURES = "tests/fixtures/leaked-process";

test("the CLI can require a configured privacy denylist", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "wd-denylist-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "pack.json");
  const sentinel = "ScoutPrivacyToken";
  const env = { ...process.env };
  delete env.WD_PRIVATE_NAMES;
  delete env.WD_PRIVACY_REQUIRE_DENYLIST;
  const scan = (...args) =>
    execFileSync(
      process.execPath,
      ["scripts/privacy-check.mjs", ...args, path],
      {
        env,
        stdio: "pipe",
      },
    );
  const stderrMatches = (pattern) => (error) =>
    pattern.test(error.stderr?.toString());

  await writeFile(path, JSON.stringify({ title: sentinel }));
  assert.doesNotThrow(() => scan());
  assert.throws(
    () => scan("--require-denylist"),
    stderrMatches(/requires a nonempty WD_PRIVATE_NAMES/),
  );
  env.WD_PRIVATE_NAMES = "  , ,";
  env.WD_PRIVACY_REQUIRE_DENYLIST = "1";
  assert.throws(
    () => scan(),
    stderrMatches(/requires a nonempty WD_PRIVATE_NAMES/),
  );
  env.WD_PRIVATE_NAMES = sentinel;
  assert.throws(() => scan(), stderrMatches(/pack\.json: PRIVATE_NAME/));
  await writeFile(path, JSON.stringify({ title: "A clean morning" }));
  assert.doesNotThrow(() => scan());
});

test("privacy guard rejects private copy, including escaped JSON, and keeps word boundaries", async () => {
  const forbidden = String.fromCharCode(76, 101, 111);
  assert.equal(
    privacyIssues(`${forbidden} ${forbidden}'s ${forbidden}’s`).length,
    3,
  );
  assert.equal(privacyIssues(forbidden.toUpperCase()).length, 1);
  assert.equal(
    privacyIssues(`${forbidden}nardo leopard oleo geology`).length,
    0,
  );
  const token = forbidden.toLowerCase();
  for (const value of [
    `${token}-door`,
    `door-${token}`,
    `wd-${token}-copy`,
    `${token}Entry`,
    `some${forbidden}Entry`,
    `some${forbidden}`,
    `${token}_entry`,
    `entry_${token}`,
  ]) {
    for (const label of ["page.html", "style.css", "app.js", "pack.json"])
      assert.match(privacyIssues(value, label).join("\n"), /IDENTIFIER/);
  }
  assert.equal(
    privacyIssues(`${token}pard ${token}nardo ${token}entry`).length,
    0,
  );
  assert.equal(
    privacyIssues(`data:image/png;base64,AAA${token}EntryAAA==`, "page.html")
      .length,
    0,
  );
  assert.equal(
    privacyIssues(`const ${token}Entry=1`, "vendor/library.min.js").length,
    0,
  );
  // Exceptions are narrow: copy and paths still fail inside third-party code.
  assert.match(
    privacyIssues(forbidden, "vendor/library.min.js").join(),
    /NAME/,
  );
  assert.match(
    privacyIssues("/Us" + "ers/example", "vendor/library.min.js").join(),
    /LOCAL/,
  );
  assert.match(
    privacyIssues(`const ${token}Entry=1`, "app.min.js").join(),
    /IDENTIFIER/,
  );
  for (const value of [
    "/Us" + "ers/example/file",
    "~" + "/file",
    "$" + "HOME/file",
    "$" + "{HOME}/file",
    "https://brick-2" + ".local/file",
    "@morty" + ".local",
    " host-name" + ".local",
  ])
    assert.ok(privacyIssues(value).length);
  assert.equal(
    privacyIssues("e" + ".local", "vendor/fontkit.umd.min.js").length,
    0,
  );
  const dir = await mkdtemp(join(tmpdir(), "privacy-proof-"));
  try {
    const file = join(dir, "pack.json");
    await writeFile(file, '{"reader":"\\u004c\\u0065\\u006f"}');
    await assert.rejects(scanPrivacy([dir]), /NAME/);
    await writeFile(file, JSON.stringify({ path: "/Us" + "ers/example/file" }));
    await assert.rejects(scanPrivacy([dir]), /LOCAL/);
    await writeFile(file, JSON.stringify({ reader: forbidden.toUpperCase() }));
    await assert.rejects(scanPrivacy([dir]), /NAME/);
    await writeFile(file, JSON.stringify({ [`${token}Entry`]: "today" }));
    await assert.rejects(scanPrivacy([dir]), /IDENTIFIER/);
    await writeFile(file, '{"reader":"your reader"}');
    await scanPrivacy([dir]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("privacy guard matches hostname case without broadening personal-name case", async () => {
  const dir = await mkdtemp(join(tmpdir(), "privacy-host-case-"));
  try {
    const file = join(dir, "record.json");
    for (const hostname of [
      "Morty" + ".local",
      "brick-2" + ".LOCAL",
      "https://MoRtY" + ".LoCaL/image.png",
      "@BRICK-2" + ".LOCAL",
    ]) {
      assert.match(privacyIssues(hostname).join("\n"), /LOCAL/);
      await writeFile(file, JSON.stringify({ source: hostname }));
      await assert.rejects(scanPrivacy([file]), /LOCAL/);
    }
    for (const value of ["Morty" + ".locality", "object.Morty" + ".LOCAL"])
      assert.deepEqual(privacyIssues(value), []);
    assert.deepEqual(
      privacyIssues("e" + ".LOCAL", "vendor/fontkit.umd.min.js"),
      [],
    );
    const spelling = String.fromCharCode(76, 101, 111);
    for (const value of [spelling, spelling.toUpperCase()])
      assert.match(privacyIssues(value, "copy.txt").join("\n"), /NAME/);
    for (const value of [
      spelling.toLowerCase(),
      spelling[0] + spelling[1].toUpperCase() + spelling[2],
    ])
      assert.deepEqual(privacyIssues(value, "copy.txt"), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("privacy guard scans decoded nested JSON strings and keys before serialization", async () => {
  const dir = await mkdtemp(join(tmpdir(), "privacy-decoded-"));
  const spelling = String.fromCharCode(76, 101, 111);
  try {
    for (const name of [spelling, spelling.toUpperCase()]) {
      for (const value of [
        { prompts: [{ text: `first line\n${name}` }] },
        { [name]: "generic value" },
        { [`first line\n${name}`]: "generic value" },
      ]) {
        // Escape the name too, so only decoded inspection can find it.
        const json = JSON.stringify(value).replaceAll(
          name,
          [...name]
            .map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)
            .join(""),
        );
        for (const [file, text] of [
          ["record.json", json],
          [
            "index.html",
            `<${"script"} type="application/json">${json}</script>`,
          ],
        ]) {
          const path = join(dir, file);
          await writeFile(path, text);
          await assert.rejects(scanPrivacy([path]), /decoded JSON.*NAME/);
        }
      }
    }
    const clean = join(dir, "clean.json");
    await writeFile(
      clean,
      JSON.stringify({
        prompts: ["first line\nyour reader"],
        count: 1,
        optional: null,
      }),
    );
    await scanPrivacy([clean]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("privacy guard scans decoded image metadata strings with newlines", async () => {
  const dir = await mkdtemp(join(tmpdir(), "privacy-metadata-"));
  const image = join(dir, "proof.jpg");
  const spelling = String.fromCharCode(76, 101, 111);
  try {
    await copyFile(
      "dist/days/a-kitchen-sponge/assets/a-kitchen-sponge/01-wake.jpg",
      image,
    );
    await scanPrivacy([image]); // Also provisions the guard's CI metadata tools.
    for (const name of [spelling, spelling.toUpperCase()]) {
      execFileSync(
        "exiftool",
        ["-overwrite_original", `-Comment=first line\n${name}`, image],
        { stdio: "pipe" },
      );
      await assert.rejects(scanPrivacy([image]), /image metadata.*NAME/);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("all committed public output, README and tests pass privacy", async () => {
  await scanPrivacy(["dist"], { publicOutput: true });
  await scanPrivacy(
    ["README.md", "tests", "src", "scripts", "docs", "DESIGN.md", "OUTCOME.md"],
    { excludePaths: [SYNTHETIC_PROCESS_FIXTURES] },
  );
});

test("the repo privacy exclusion covers only the synthetic leak fixture directory", async () => {
  assert.equal(SYNTHETIC_PROCESS_FIXTURES, "tests/fixtures/leaked-process");
  const root = await mkdtemp(join(tmpdir(), "privacy-exclusion-"));
  const excluded = join(root, SYNTHETIC_PROCESS_FIXTURES);
  const sibling = `${excluded}-neighbor`;
  try {
    for (const dir of [excluded, sibling]) {
      await mkdir(dir, { recursive: true });
      await writeFile(
        join(dir, "pack.json"),
        JSON.stringify({ title: "Synthetic", authoring: {} }),
      );
    }
    await assert.rejects(
      scanPrivacy([root], { excludePaths: [excluded] }),
      /leaked-process-neighbor[\\/]pack\.json \(pack JSON\): PROCESS FIELD/,
    );
    await rm(sibling, { recursive: true });
    assert.equal(await scanPrivacy([root], { excludePaths: [excluded] }), 0);
    await assert.rejects(
      scanPrivacy([excluded]),
      /leaked-process[\\/]pack\.json \(pack JSON\): PROCESS FIELD/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("archive publishing preserves existing dist when validation fails", async () => {
  const root = await mkdtemp(join(tmpdir(), "archive-privacy-"));
  const output = join(root, "dist");
  async function hashes(dir) {
    const result = {};
    async function visit(relative = "") {
      for (const entry of await readdir(join(dir, relative), {
        withFileTypes: true,
      })) {
        const path = join(relative, entry.name);
        if (entry.isDirectory()) await visit(path);
        else
          result[path] = createHash("sha256")
            .update(await readFile(join(dir, path)))
            .digest("hex");
      }
    }
    await visit();
    return result;
  }
  try {
    await mkdir(join(output, "archive"), { recursive: true });
    await writeFile(join(output, "index.html"), "existing landing");
    await writeFile(join(output, "archive/index.html"), "existing archive");
    await writeFile(join(output, "pack.json"), '{"legacy":true}');
    await writeFile(join(output, "keep.txt"), "existing output");
    const data = {
      latest: "sample",
      days: [
        { slug: "sample", date: "2026-10-12", title: "A morning.", teaser: "" },
      ],
    };
    await mkdir(join(output, "library"));
    await mkdir(join(output, "days/sample"), { recursive: true });
    const tags = {
      band: "6-8",
      skills: ["reading", "counting", "drawing"],
      format: "curiosity-day",
    };
    const lesson = { slug: "sample", topic: "sample", tags };
    await writeFile(
      join(output, "days/sample/pack.json"),
      JSON.stringify({
        ...lesson,
        why: "Picture clues help a child explain an idea.",
      }),
    );
    await mkdir(join(output, "today/pdf"), { recursive: true });
    await mkdir(join(output, "days/sample/pdf"));
    await copyFile(
      join(output, "days/sample/pack.json"),
      join(output, "today/pack.json"),
    );
    const dayHtml = dayPage(lesson);
    for (const path of ["days/sample", "today"]) {
      await writeFile(join(output, path, "index.html"), dayHtml);
      await writeFile(join(output, path, "curiosity.js"), "export {};\n");
    }
    const permanentWorksheet = join(
      output,
      "days/sample/pdf/kid-worksheets.pdf",
    );
    const todayWorksheet = join(output, "today/pdf/kid-worksheets.pdf");
    await copyFile(
      new URL("../dist/today/pdf/kid-worksheets.pdf", import.meta.url),
      permanentWorksheet,
    );
    await copyFile(permanentWorksheet, todayWorksheet);
    for (const path of ["days/sample", "today"])
      await copyFile(
        new URL("../dist/today/pdf/parent-answer-key.pdf", import.meta.url),
        join(output, path, "pdf/parent-answer-key.pdf"),
      );
    await writeFile(
      join(output, "library/6-8.json"),
      JSON.stringify({
        schemaVersion: 1,
        entries: [
          {
            id: "sample",
            band: tags.band,
            topic: "sample",
            why: "Picture clues help a child explain an idea.",
            skills: tags.skills,
            date: "2026-10-12",
            format: tags.format,
            status: "published",
            hidden: false,
          },
        ],
      }),
    );
    for (const [copy, kind] of [
      [String.fromCharCode(76, 101, 111), "NAME"],
      ["/Us" + "ers/example/image.png", "LOCAL"],
    ]) {
      data.days[0].teaser = copy;
      await writeFile(join(output, "archive.json"), JSON.stringify(data));
      const before = await hashes(output);
      await assert.rejects(
        renderArchive(output),
        new RegExp(`Privacy guard failed:[\\s\\S]*${kind}`),
      );
      assert.deepEqual(await hashes(output), before);
      assert.deepEqual(await readdir(root), ["dist"]);
    }
    data.days[0].teaser = "/Us" + "ers/example/image.png";
    await writeFile(join(output, "archive.json"), JSON.stringify(data));
    await writeFile(
      todayWorksheet,
      Buffer.concat([await readFile(permanentWorksheet), Buffer.from("\n")]),
    );
    const before = await hashes(output);
    await assert.rejects(
      renderArchive(output),
      /today\/pdf\/kid-worksheets\.pdf does not match/,
    );
    assert.deepEqual(await hashes(output), before);
    assert.deepEqual(await readdir(root), ["dist"]);

    await copyFile(permanentWorksheet, todayWorksheet);
    data.days[0].teaser = "A small discovery.";
    await writeFile(join(output, "archive.json"), JSON.stringify(data));
    await renderArchive(output);
    assert.match(
      await readFile(join(output, "index.html"), "utf8"),
      /A small discovery\./,
    );
    assert.equal(
      await readFile(join(output, "keep.txt"), "utf8"),
      "existing output",
    );
    assert.ok(
      !(await readdir(output)).includes("pack.json"),
      "clean publication still removes obsolete root runtime",
    );
    assert.deepEqual(await readdir(root), ["dist"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("pack JSON guard rejects relay/process notes, model names, dates, ages and internal fields", async () => {
  const leaks = {
    RELAY: [
      "Captain theme (relayed by Firstmate Sun 10/11 8:07 PM CT)",
      "Skipped per captain ship word for task 99",
      "relay note",
    ],
    MODEL: [
      "Astra plates; Skia foldable",
      "made with gpt-image-1",
      "DALL-E 3 art",
      "Midjourney v6",
      "codex exec",
      "GPT 5 draft",
    ],
    DATE: [
      "Pack for Mon 2026-10-12.",
      "Pack for 2026-10-12",
      "pack for Tuesday",
      "Pack for October 12, 2026",
      "Pack for\n2026-10-12",
    ],
    AGE: ["safe for a 7-year-old", "for 8 year olds", "a 7\u2011year\u2011old"],
  };
  for (const [kind, values] of Object.entries(leaks))
    for (const value of values) {
      const issues = processNoteIssues({ title: "Clean", copy: value });
      assert.match(issues.join("\n"), new RegExp(`PROCESS ${kind}`), value);
    }
  // Keys are checked as well as values.
  assert.match(processNoteIssues({ firstmate: "x" }).join(), /PROCESS RELAY/);
  assert.match(processNoteIssues({ firstmateNote: "x" }).join(), /RELAY/);
  assert.match(processNoteIssues({ relay_note: "x" }).join(), /RELAY/);
  // Internal fields fail at any depth, including inside arrays.
  assert.match(
    processNoteIssues({ data: { authoring: {} } }).join(),
    /FIELD \.data\.authoring/,
  );
  assert.match(processNoteIssues([{ visualNotes: {} }]).join(), /FIELD/);
  assert.deepEqual(
    processNoteIssues(
      { data: { reading: { outline: "D" }, sources: [{ note: "C" }] } },
      "p",
    ),
    [
      "p: PROCESS FIELD .data.reading.outline",
      "p: PROCESS FIELD .data.sources[0].note",
    ],
  );
  for (const key of ["ChatGPT", "OpenAI", "RELAYNote"])
    assert.match(processNoteIssues({ [key]: "x" }).join(), /PROCESS/, key);
  for (const value of [
    "Pack for October 12th, 2026",
    "Pack for 12 October 2026",
  ])
    assert.match(processNoteIssues({ c: value }).join(), /PROCESS DATE/, value);
  // Lesson copy is not phrase-checked; internal and non-lesson fields are.
  assert.deepEqual(
    processNoteIssues({
      title: "How relays work",
      reading: { passage: "An electrical relay opens the circuit." },
      curiosity: { caption: "Gemini is a constellation." },
      plates: [{ alt: "A relay and a Gemini star map" }],
    }),
    [],
  );
  assert.match(
    processNoteIssues({ reading: { outline: { arc: "Astra plates" } } }).join(),
    /PROCESS MODEL "Astra" at \.reading\.outline\.arc/,
  );
  assert.match(
    processNoteIssues({
      sources: [{ label: "S", note: "captain said" }],
    }).join(),
    /PROCESS RELAY "captain" at \.sources\[0\]\.note/,
  );
  assert.match(
    processNoteIssues({ craft: "built-in image_gen" }).join(),
    /PROCESS MODEL "image_gen"/,
  );
  // Root arrays and o-series model names are checked too.
  assert.match(
    processNoteIssues(["built-in image_gen", "relayed by Firstmate"]).join(),
    /PROCESS MODEL[\s\S]*PROCESS RELAY/,
  );
  assert.match(processNoteIssues({ pipeline: "made with o3" }).join(), /MODEL/);
  // A lesson key below a non-lesson field, or an unknown key inside a lesson
  // field, is not lesson copy.
  assert.match(
    processNoteIssues({ pipeline: { title: "built-in image_gen" } }).join(),
    /PROCESS MODEL "image_gen" at \.pipeline\.title/,
  );
  assert.match(
    processNoteIssues({
      reading: { generationNotes: "relayed by Firstmate" },
    }).join(),
    /PROCESS RELAY "relayed" at \.reading\.generationNotes/,
  );
  // Ordinary words near the date pattern are not dates.
  assert.deepEqual(
    processNoteIssues({ c: "Pack for sunlight experiments" }),
    [],
  );
  // Internal fields fail even when their text looks harmless.
  const internal = {
    title: "T",
    authoring: { status: "authored" },
    visualNotes: { intent: "Scenes." },
    reading: { title: "R", outline: { arc: "A" } },
    sources: [{ label: "S", url: "https://example.com", note: "craft" }],
  };
  assert.deepEqual(
    processNoteIssues(internal, "p").filter((i) => /FIELD/.test(i)),
    [
      "p: PROCESS FIELD .authoring",
      "p: PROCESS FIELD .visualNotes",
      "p: PROCESS FIELD .reading.outline",
      "p: PROCESS FIELD .sources[0].note",
    ],
  );
  const stripped = publicPack(internal);
  assert.deepEqual(stripped, {
    title: "T",
    reading: { title: "R" },
    sources: [{ label: "S", url: "https://example.com" }],
  });
  assert.equal(internal.authoring.status, "authored", "input not mutated");
  assert.deepEqual(processNoteIssues(stripped), []);
  // Ordinary lesson copy stays clean: magnetic flux, an atom model, Age 8.
  assert.deepEqual(
    processNoteIssues({
      a: "changes magnetic flux through the wire",
      b: "a handmade atom model",
      c: "Age 8, Grade 3 reading",
      d: "the ship floats",
    }),
    [],
  );
  // The rule applies to pack.json, JSON embedded in pages (any valid type
  // attribute spelling) and, in a published-tree scan, to every JSON file.
  const dir = await mkdtemp(join(tmpdir(), "process-guard-"));
  try {
    const leaked = JSON.stringify({ title: "T", authoring: { status: "x" } });
    await writeFile(join(dir, "pack.json"), leaked);
    await assert.rejects(scanPrivacy([dir]), /PROCESS FIELD \.authoring/);
    await rm(join(dir, "pack.json"));
    await writeFile(
      join(dir, "index.html"),
      // Split so this test file's own scan does not read it as embedded JSON.
      `<script id="curiosity-content" type="application/${"json"}">${leaked}</script>`,
    );
    await assert.rejects(scanPrivacy([dir]), /index\.html \(pack JSON\)/);
    for (const type of [
      `type = "application/${"json"}"`,
      `type=application/${"json"}`,
    ]) {
      await writeFile(
        join(dir, "index.html"),
        `<script ${type}>${leaked}</script>`,
      );
      await assert.rejects(
        scanPrivacy([dir]),
        /index\.html \(pack JSON\)/,
        type,
      );
    }
    await writeFile(
      join(dir, "index.html"),
      `<script type="application/${"json"}">${leaked}</script >`,
    );
    await assert.rejects(scanPrivacy([dir]), /index\.html \(pack JSON\)/);
    for (const attrs of [
      `data-label="a > b" type="application/${"json"}"`,
      `type=" application/${"json"} "`,
    ]) {
      await writeFile(
        join(dir, "index.html"),
        `<script ${attrs}>${leaked}</script>`,
      );
      await assert.rejects(
        scanPrivacy([dir]),
        /index\.html \(pack JSON\)/,
        attrs,
      );
    }
    await rm(join(dir, "index.html"));
    await writeFile(join(dir, "renamed.JSON"), leaked);
    await assert.rejects(
      scanPrivacy([dir], { publicOutput: true }),
      /renamed\.JSON \(pack JSON\)/,
    );
    await rm(join(dir, "renamed.JSON"));
    // Image prompts and provenance never ship in a published tree.
    for (const name of ["prompts.json", "provenance.json"]) {
      await writeFile(join(dir, name), '{"tool":"x"}');
      await assert.rejects(
        scanPrivacy([dir], { publicOutput: true }),
        /PROCESS FILE image prompts\/provenance are private/,
        name,
      );
      await rm(join(dir, name));
    }
    await writeFile(join(dir, "source-pack.json"), leaked);
    await scanPrivacy([dir]);
    await assert.rejects(
      scanPrivacy([dir], { publicOutput: true }),
      /source-pack\.json \(pack JSON\): PROCESS FIELD \.authoring/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("previously published pack.json and day pages fail the pack JSON guard", async () => {
  const fixtures = [
    {
      slug: "how-drill-bits-work",
      fragments: {
        RELAY: "handoff",
        DATE: "schedule",
        AGE: "audience",
        FIELD: "authoring",
      },
    },
    {
      slug: "how-code-turns-into-lesson",
      fragments: {
        RELAY: "handoff",
        MODEL: "tooling",
        FIELD: "authoring",
      },
    },
  ];
  const processKinds = (issues) =>
    [
      ...new Set(
        issues.flatMap((issue) => {
          const match = issue.match(/PROCESS (RELAY|MODEL|DATE|AGE|FIELD)\b/);
          return match ? [match[1]] : [];
        }),
      ),
    ].sort();

  for (const { slug, fragments } of fixtures) {
    const expectedKinds = Object.keys(fragments).sort();
    assert.equal(
      new Set(Object.values(fragments)).size,
      expectedKinds.length,
      `${slug} must use one distinct fragment per kind`,
    );
    for (const file of ["pack.json", "index.html"]) {
      const fixture = join(SYNTHETIC_PROCESS_FIXTURES, slug, file);
      const text = await readFile(fixture, "utf8");
      const pack = JSON.parse(
        file === "pack.json"
          ? text
          : text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1),
      );
      const error = await scanPrivacy([fixture]).then(
        () => null,
        (reason) => reason,
      );
      assert.ok(error, `${fixture} must fail`);
      assert.deepEqual(
        processKinds(error.message.split("\n")),
        expectedKinds,
        `${fixture} must reproduce only the expected process leak kinds`,
      );
      for (const [kind, fragment] of Object.entries(fragments)) {
        const withoutFragment = structuredClone(pack);
        delete withoutFragment[fragment];
        assert.deepEqual(
          processKinds(processNoteIssues(withoutFragment)),
          expectedKinds.filter((expected) => expected !== kind),
          `${fixture}: removing ${fragment} must remove only ${kind}`,
        );
      }
      // The committed replacement passes.
      await scanPrivacy([`dist/days/${slug}/${file}`]);
    }
  }
});

test("privacy guard rejects the private upstream repo name in public output", () => {
  const repo = ["super", "dad"].join("-");
  for (const value of [
    `// Light port of kbo4sho/${repo} PR #37.`,
    repo.toUpperCase(),
    repo.replace("-", ""),
    repo.replace("-", "_"),
  ])
    assert.match(privacyIssues(value, "zine.js").join("\n"), /PRIVATE_REPO/);
  assert.equal(privacyIssues("a super dadaist", "zine.js").length, 0);
});

test("WD_PRIVATE_NAMES splits on newlines (LF and CRLF) as well as commas and semicolons", (t) => {
  const previous = process.env.WD_PRIVATE_NAMES;
  t.after(() => {
    if (previous === undefined) delete process.env.WD_PRIVATE_NAMES;
    else process.env.WD_PRIVATE_NAMES = previous;
  });
  const fake = ["Zorbinax", "Quillo Fenwick", "Marbletoe", "Pindrel", "Tavvik"];
  process.env.WD_PRIVATE_NAMES = ` ${fake[0]}\n${fake[1]}\r\n\r\n${fake[2]} , ${fake[3]};${fake[4]}\n`;
  for (const fakeName of fake) {
    const html = `<p>Today ${fakeName} folds a paper boat.</p>`;
    const json = JSON.stringify({ caption: `A boat for ${fakeName}` });
    assert.match(
      privacyIssues(html, "page.html").join("\n"),
      /PRIVATE_NAME/,
      fakeName,
    );
    assert.match(
      privacyIssues(json, "pack.json").join("\n"),
      /PRIVATE_NAME/,
      fakeName,
    );
  }
  assert.doesNotMatch(
    privacyIssues("<p>Today we fold a paper boat.</p>", "page.html").join("\n"),
    /PRIVATE_NAME/,
  );
});

test("privacy and little scanners catch a synthetic denylist name after Unicode folding", (t) => {
  const previous = process.env.WD_PRIVATE_NAMES;
  t.after(() => {
    if (previous === undefined) delete process.env.WD_PRIVATE_NAMES;
    else process.env.WD_PRIVATE_NAMES = previous;
  });
  const synthetic = "Qorvexa";
  process.env.WD_PRIVATE_NAMES = synthetic;
  const variants = {
    plain: synthetic,
    "zero-width": `Qor\u200bvexa`,
    accented: "Qorvéxa",
    fullwidth: "\uFF31orvexa",
  };
  for (const [kind, value] of Object.entries(variants)) {
    assert.match(
      privacyIssues(`Today ${value} folds a paper boat.`, "pack.json").join(
        "\n",
      ),
      /PRIVATE_NAME/,
      kind,
    );
    assert.match(
      littleIssues(
        `Today ${value} folds a paper boat.`,
        "dist/little/today/index.html",
      ).join("\n"),
      /LITTLE_NAME/,
      kind,
    );
  }
  assert.doesNotMatch(
    privacyIssues("Today we fold a paper boat.", "pack.json").join("\n"),
    /PRIVATE_NAME/,
  );
  assert.doesNotMatch(
    littleIssues(
      "Today we fold a paper boat.",
      "dist/little/today/index.html",
    ).join("\n"),
    /LITTLE_NAME/,
  );
});

test("privacy and little scanners keep old word-boundary catches around a synthetic name", (t) => {
  const previous = process.env.WD_PRIVATE_NAMES;
  t.after(() => {
    if (previous === undefined) delete process.env.WD_PRIVATE_NAMES;
    else process.env.WD_PRIVATE_NAMES = previous;
  });
  const synthetic = "Qorvexa";
  process.env.WD_PRIVATE_NAMES = synthetic;
  const cases = {
    "zero-width before name": `Today\u200b${synthetic}`,
    "soft hyphen before name": `Today\u00ad${synthetic}`,
    "zero-width after name": `${synthetic}\u200bfolds`,
    "soft hyphen after name": `${synthetic}\u00adfolds`,
    "non-ASCII letter before name": `é${synthetic}`,
    "non-ASCII letter after name": `${synthetic}日`,
    "non-ASCII digit before name": `٣${synthetic}`,
    "non-ASCII digit after name": `${synthetic}٣`,
  };
  for (const [kind, value] of Object.entries(cases)) {
    assert.match(
      privacyIssues(value, "pack.json").join("\n"),
      /PRIVATE_NAME/,
      kind,
    );
    assert.match(
      littleIssues(value, "dist/little/today/index.html").join("\n"),
      /LITTLE_NAME/,
      kind,
    );
  }
  assert.doesNotMatch(
    privacyIssues("Today we fold a paper boat.", "pack.json").join("\n"),
    /PRIVATE_NAME/,
  );
  assert.doesNotMatch(
    littleIssues(
      "Today we fold a paper boat.",
      "dist/little/today/index.html",
    ).join("\n"),
    /LITTLE_NAME/,
  );
});
