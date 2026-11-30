import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export async function verifyReleaseTree(root) {
  const read = (file) => readFile(join(root, file));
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
  const permanentPack = JSON.parse(await read(`days/${slug}/pack.json`));
  if (permanentPack.slug !== slug)
    throw new Error(
      `days/${slug}/pack.json.slug must agree with archive.latest.`,
    );

  const html = (await read("today/index.html")).toString();
  const worksheetLink =
    /<a(?=\s)(?:[^>"']|"[^"]*"|'[^']*')*?\shref\s*=\s*(["']?)(?:\.\/)?pdf\/kid-worksheets\.pdf\1(?=[\s>])/;
  if (!worksheetLink.test(html.replace(/<!--[\s\S]*?-->/g, "")))
    throw new Error("today/index.html must link to pdf/kid-worksheets.pdf.");

  for (const name of ["kid-worksheets.pdf", "parent-answer-key.pdf"]) {
    let permanent;
    try {
      permanent = await read(`days/${slug}/pdf/${name}`);
    } catch (error) {
      if (name === "parent-answer-key.pdf" && error.code === "ENOENT") continue;
      throw error;
    }
    if (!permanent.equals(await read(`today/pdf/${name}`)))
      throw new Error(
        `today/pdf/${name} does not match days/${slug}/pdf/${name}.`,
      );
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
