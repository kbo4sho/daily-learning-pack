import { readFile, stat } from "node:fs/promises";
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
  if (!(await stat(join(root, "today/index.html"))).isFile())
    throw new Error("today/index.html must be a file.");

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
  await verifyReleaseTree(resolve(process.argv[2] || "dist"));
}
