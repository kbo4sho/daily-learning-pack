import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { html, parse } from "parse5";

const todayUrl = new URL(
  "https://kbo4sho.github.io/daily-learning-pack/today/index.html",
);
const worksheets = "kid-worksheets.pdf";
const answerKey = "parent-answer-key.pdf";

function* descendants(node) {
  // Template contents live in a separate document fragment.
  for (const child of node.childNodes ?? []) {
    yield child;
    yield* descendants(child);
  }
}

function attribute(node, name) {
  return node?.attrs?.find((attr) => attr.name === name && !attr.namespace)
    ?.value;
}

function resolveUrl(href, base) {
  if (href === undefined) return null;
  try {
    return new URL(href, base);
  } catch {
    return null;
  }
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
      node !== anchor &&
      attribute(node, "class")
        ?.split(/[\t\n\f\r ]+/)
        .includes("print-menu")
    )
      inPrintMenu = true;
  }
  return inPrintMenu;
}

function verifyTodayHtml(source, slug) {
  const nodes = [...descendants(parse(source))];
  const base = nodes.find(
    (node) =>
      node.tagName === "base" &&
      node.namespaceURI === html.NS.HTML &&
      attribute(node, "href") !== undefined,
  );
  const baseUrl = resolveUrl(attribute(base, "href"), todayUrl);
  const effectiveBase =
    baseUrl && !["data:", "javascript:"].includes(baseUrl.protocol)
      ? baseUrl
      : todayUrl;
  const loadsCuriosity = nodes.some(
    (node) =>
      node.tagName === "script" &&
      resolveUrl(attribute(node, "src"), effectiveBase)?.pathname.endsWith(
        "/curiosity.js",
      ),
  );
  const embedded = nodes.find(
    (node) => attribute(node, "id") === "curiosity-content",
  );
  if (loadsCuriosity && !embedded)
    throw new Error(
      "today/index.html must include #curiosity-content when loading curiosity.js.",
    );
  if (embedded) {
    const json = [...descendants(embedded)]
      .filter((node) => node.nodeName === "#text")
      .map((node) => node.value)
      .join("");
    let content;
    try {
      content = JSON.parse(json);
    } catch {
      throw new Error(
        "today/index.html #curiosity-content must be valid JSON.",
      );
    }
    if (content?.slug !== slug)
      throw new Error(
        "today/index.html #curiosity-content slug must agree with archive.latest.",
      );
  }

  const printLinks = nodes
    .filter((node) => node.tagName === "a" && isInPrintMenu(node))
    .map((node) => resolveUrl(attribute(node, "href"), effectiveBase));
  const worksheetUrl = new URL(`pdf/${worksheets}`, todayUrl);
  const worksheetLink = printLinks.some(
    (url) =>
      url?.origin === worksheetUrl.origin &&
      url.pathname === worksheetUrl.pathname,
  );
  if (!worksheetLink)
    throw new Error(
      "today/index.html must link to pdf/kid-worksheets.pdf in its print menu.",
    );
  return printLinks.some((url) => url?.pathname.endsWith(`/${answerKey}`));
}

export async function verifyReleaseTree(root) {
  const read = async (file, optional = false) => {
    try {
      return await readFile(join(root, file));
    } catch (error) {
      if (optional && error.code === "ENOENT") return null;
      throw error;
    }
  };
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

  const permanentPack = JSON.parse(await read(`days/${slug}/pack.json`));
  if (permanentPack.slug !== slug)
    throw new Error(
      `days/${slug}/pack.json.slug must agree with archive.latest.`,
    );

  const hasAnswerKeyLink = verifyTodayHtml(
    (await read("today/index.html")).toString(),
    slug,
  );

  for (const name of [worksheets, answerKey]) {
    const optional = name === answerKey;
    const permanentPath = `days/${slug}/pdf/${name}`;
    const todayPath = `today/pdf/${name}`;
    const permanent = await read(permanentPath, optional);
    const published = await read(todayPath, optional);
    if (permanent === null && published === null) {
      if (hasAnswerKeyLink)
        throw new Error(
          `today/index.html print menu links to ${answerKey}, which is missing from both ${todayPath} and ${permanentPath}.`,
        );
      continue;
    }
    if (permanent === null || published === null)
      throw new Error(
        `${todayPath} and ${permanentPath} must both be present or both be absent.`,
      );
    if (!permanent.equals(published))
      throw new Error(`${todayPath} does not match ${permanentPath}.`);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const root = process.argv[2];
  if (!root)
    throw new Error(
      "Usage: node scripts/verify-release-tree.mjs <release-path>",
    );
  await verifyReleaseTree(resolve(root));
}
