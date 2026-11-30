import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "parse5";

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
      node !== anchor &&
      attribute(node, "class")
        ?.split(/[\t\n\f\r ]+/)
        .includes("print-menu")
    )
      inPrintMenu = true;
  }
  return inPrintMenu;
}

function verifyTodayHtml(html, slug) {
  const nodes = [...descendants(parse(html))];
  const embedded = nodes.find(
    (node) => attribute(node, "id") === "curiosity-content",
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

  const worksheetLink = nodes.some(
    (node) =>
      node.tagName === "a" &&
      /^(?:\.\/)?pdf\/kid-worksheets\.pdf$/.test(attribute(node, "href")) &&
      isInPrintMenu(node),
  );
  if (!worksheetLink)
    throw new Error(
      "today/index.html must link to pdf/kid-worksheets.pdf in its print menu.",
    );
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

  verifyTodayHtml((await read("today/index.html")).toString(), slug);

  for (const name of ["kid-worksheets.pdf", "parent-answer-key.pdf"]) {
    const optional = name === "parent-answer-key.pdf";
    const permanentPath = `days/${slug}/pdf/${name}`;
    const todayPath = `today/pdf/${name}`;
    const permanent = await read(permanentPath, optional);
    const published = await read(todayPath, optional);
    if (permanent === null && published === null) continue;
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
