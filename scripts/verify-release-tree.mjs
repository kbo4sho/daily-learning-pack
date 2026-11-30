import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { html, parse } from "parse5";

const requiredPdfs = ["kid-worksheets.pdf", "parent-answer-key.pdf"];

function* descendants(node) {
  // Template contents live in a separate document fragment.
  for (const child of node.childNodes ?? []) {
    yield child;
    yield* descendants(child);
  }
}

function attribute(node, name) {
  return node.attrs?.find((attr) => attr.name === name && !attr.namespace)
    ?.value;
}

function isInPrintMenu(anchor) {
  let inPrintMenu = false;
  for (let node = anchor; node; node = node.parentNode) {
    if (
      attribute(node, "hidden") !== undefined ||
      attribute(node, "inert") !== undefined
    )
      return false;
    if (
      node.tagName === "details" &&
      node.namespaceURI === html.NS.HTML &&
      attribute(node, "class")
        ?.split(/[\t\n\f\r ]+/)
        .includes("print-menu")
    )
      inPrintMenu = true;
  }
  return inPrintMenu;
}

function lessonContent(nodes, file, slug) {
  const scripts = nodes.filter(
    (node) => node.tagName === "script" && node.namespaceURI === html.NS.HTML,
  );
  const embedded = nodes.find(
    (node) => attribute(node, "id") === "curiosity-content",
  );
  if (
    !embedded ||
    !scripts.includes(embedded) ||
    attribute(embedded, "type") !== "application/json"
  )
    throw new Error(`${file} must include the #curiosity-content JSON script.`);
  if (
    !scripts.some(
      (node) =>
        attribute(node, "type") === "module" &&
        attribute(node, "src")?.split("?")[0] === "./curiosity.js",
    )
  )
    throw new Error(`${file} must load the ./curiosity.js module.`);

  let content;
  try {
    content = JSON.parse(
      embedded.childNodes.map((node) => node.value).join(""),
    );
  } catch {
    throw new Error(`${file} #curiosity-content must be valid JSON.`);
  }
  if (content?.slug !== slug)
    throw new Error(
      `${file} #curiosity-content slug must agree with archive.latest.`,
    );
  return content;
}

function verifyPrintMenu(nodes, file) {
  if (
    nodes.some(
      (node) =>
        node.tagName === "base" &&
        node.namespaceURI === html.NS.HTML &&
        attribute(node, "href") !== undefined,
    )
  )
    throw new Error(`${file} must not override its document base.`);

  const printLinks = nodes
    .filter(
      (node) =>
        node.tagName === "a" &&
        node.namespaceURI === html.NS.HTML &&
        isInPrintMenu(node),
    )
    .map((node) => attribute(node, "href"));
  for (const name of requiredPdfs) {
    if (!printLinks.includes(`./pdf/${name}`))
      throw new Error(
        `${file} must link to ./pdf/${name} inside details.print-menu.`,
      );
  }
}

export async function verifyReleaseTree(root) {
  const read = (file) => readFile(join(root, file));
  const readHtml = async (file) => [
    ...descendants(parse((await read(file)).toString())),
  ];
  const archive = JSON.parse(await read("archive.json"));
  const today = JSON.parse(await read("today/pack.json"));
  const slug = archive.latest;
  if (
    typeof slug !== "string" ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ||
    !Array.isArray(archive.days) ||
    archive.days[0]?.slug !== slug ||
    today.slug !== slug
  )
    throw new Error(
      "archive.latest, the latest approved row and today/pack.json.slug must agree.",
    );
  if (
    archive.days.some(
      (day, index) =>
        index > 0 && !(archive.days[index - 1]?.date >= day?.date),
    )
  )
    throw new Error("archive.json days must be sorted newest-first by date.");

  const permanent = `days/${slug}`;
  const permanentPack = JSON.parse(await read(`${permanent}/pack.json`));
  if (permanentPack.slug !== slug)
    throw new Error(
      `${permanent}/pack.json.slug must agree with archive.latest.`,
    );
  if (!isDeepStrictEqual(today, permanentPack))
    throw new Error(`today/pack.json does not match ${permanent}/pack.json.`);

  const todayHtml = await readHtml("today/index.html");
  verifyPrintMenu(todayHtml, "today/index.html");
  const todayLesson = lessonContent(todayHtml, "today/index.html", slug);
  const permanentHtml = `${permanent}/index.html`;
  const permanentNodes = await readHtml(permanentHtml);
  verifyPrintMenu(permanentNodes, permanentHtml);
  const permanentLesson = lessonContent(permanentNodes, permanentHtml, slug);
  if (!isDeepStrictEqual(todayLesson, permanentLesson))
    throw new Error(
      `today/index.html #curiosity-content does not match ${permanentHtml}.`,
    );

  const { why: _why, ...canonicalLesson } = permanentPack;
  if (!isDeepStrictEqual(todayLesson, canonicalLesson))
    throw new Error(
      `#curiosity-content in today/index.html and ${permanentHtml} does not match the lesson in ${permanent}/pack.json.`,
    );

  for (const dir of ["today", permanent]) {
    const file = `${dir}/curiosity.js`;
    const runtime = await read(file).catch(() => null);
    if (!runtime?.length)
      throw new Error(`${file} must be readable and nonempty.`);
  }

  const pdfNames = async (dir) =>
    (await readdir(join(root, dir)))
      .filter((name) => /\.pdf$/i.test(name))
      .sort();
  const todayNames = await pdfNames("today/pdf");
  const permanentNames = await pdfNames(`${permanent}/pdf`);
  for (const [dir, names] of [
    ["today/pdf", todayNames],
    [`${permanent}/pdf`, permanentNames],
  ]) {
    for (const name of requiredPdfs) {
      if (!names.includes(name)) throw new Error(`${dir}/${name} is required.`);
    }
  }
  if (!isDeepStrictEqual(todayNames, permanentNames)) {
    const extra = todayNames.filter((name) => !permanentNames.includes(name));
    const missing = permanentNames.filter((name) => !todayNames.includes(name));
    throw new Error(
      `today/pdf filenames do not match ${permanent}/pdf (extra: ${extra.join(", ") || "none"}; missing: ${missing.join(", ") || "none"}).`,
    );
  }
  for (const name of todayNames) {
    const todayPdf = `today/pdf/${name}`;
    const permanentPdf = `${permanent}/pdf/${name}`;
    if (!(await read(todayPdf)).equals(await read(permanentPdf)))
      throw new Error(`${todayPdf} does not match ${permanentPdf}.`);
  }
}
