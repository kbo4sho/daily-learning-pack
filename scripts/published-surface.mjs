import { access, readFile, stat } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { parse } from "parse5";
import { liveElements } from "../src/html.mjs";

const SITE = new URL("https://example.test/daily-learning-pack/");
const ROOT_POEM = "poem/index.html";
const SITE_ROOT_POEM_LINKS = new Set([
  "../archive/",
  "../icons/favicon-32.png",
  "../icons/apple-touch-icon.png",
  "../manifest.webmanifest",
]);

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function readJson(root, path) {
  return JSON.parse(await readFile(join(root, path), "utf8"));
}

function attr(node, name) {
  return node.attrs?.find((item) => item.name === name)?.value;
}

function littleDoor(manifest) {
  return manifest?.doors?.find((door) => door.id === "little") ?? null;
}

function littlePrintHrefs(html) {
  const section = html.match(
    /<section class="print-door" id="little">[\s\S]*?<\/section>/,
  )?.[0];
  if (!section) return [];
  return [...section.matchAll(/href="([^"]+\.pdf)"/g)].map((match) => match[1]);
}

export async function assertLittleFamilySurface(root) {
  const littleToday = join(root, "little/today/index.html");
  if (!(await exists(littleToday))) return;

  const manifest = await readJson(root, "family/family.json");
  const little = littleDoor(manifest);
  if (!little?.today)
    throw new Error(
      "Published Little Wonderer door is missing from family/family.json.",
    );

  const home = await readFile(join(root, "family/index.html"), "utf8");
  if (!home.includes('href="./little/"'))
    throw new Error(
      "Published Little Wonderer door is missing from family/index.html.",
    );

  const print = await readFile(join(root, "family/print/index.html"), "utf8");
  const shelf = littlePrintHrefs(print);
  if (!shelf.length)
    throw new Error(
      "Published Little Wonderer print-shelf entry is missing from family/print/index.html.",
    );
  if (!(little.today.pdfs ?? []).length)
    throw new Error(
      "Published Little Wonderer print-shelf entry is missing from family/family.json.",
    );
}

export function assertRetainedLittleSurface(current, previous) {
  const previousLittle = littleDoor(previous.manifest);
  const currentLittle = littleDoor(current.manifest);
  if (previousLittle?.today && !currentLittle?.today)
    throw new Error(
      "Previously published Little Wonderer door disappeared from family/family.json.",
    );
  if (
    previous.home.includes('href="./little/"') &&
    !current.home.includes('href="./little/"')
  )
    throw new Error(
      "Previously published Little Wonderer door disappeared from family/index.html.",
    );
  if (
    littlePrintHrefs(previous.print).length &&
    !littlePrintHrefs(current.print).length
  )
    throw new Error(
      "Previously published Little Wonderer print-shelf entry disappeared.",
    );
  if (
    (previousLittle?.today?.pdfs ?? []).length &&
    !(currentLittle?.today?.pdfs ?? []).length
  )
    throw new Error(
      "Previously published Little Wonderer print-shelf entry disappeared from family/family.json.",
    );
}

async function resolveReleaseLink(root, href, from) {
  const target = new URL(href, new URL(from, SITE));
  if (target.origin !== SITE.origin)
    throw new Error(`Root poem link leaves the published site: ${href}`);
  if (!target.pathname.startsWith(SITE.pathname))
    throw new Error(`Root poem link leaves the published site: ${href}`);
  let file = resolve(
    root,
    decodeURIComponent(target.pathname.slice(SITE.pathname.length)),
  );
  if (!(file === resolve(root) || file.startsWith(resolve(root) + sep)))
    throw new Error(`Root poem link leaves the published tree: ${href}`);
  if ((await stat(file)).isDirectory()) file = join(file, "index.html");
  if (!(await stat(file)).isFile())
    throw new Error(`Root poem link does not resolve: ${href}`);
  return target;
}

export async function assertRootPoemLinks(root) {
  const pack = await readJson(root, "today/pack.json");
  const todayPoem = join(root, "today/poem/index.html");
  const rootPoem = join(root, ROOT_POEM);
  if (!pack.poem && !(await exists(todayPoem)) && !(await exists(rootPoem)))
    return;
  if (!(await exists(rootPoem)))
    throw new Error("Root /poem/ page is missing.");

  const html = await readFile(rootPoem, "utf8");
  const todayRoot = resolve(root, "today") + sep;
  for (const node of liveElements(parse(html))) {
    for (const name of ["href", "src"]) {
      const href = attr(node, name);
      if (!href || href.startsWith("data:") || href.startsWith("#")) continue;
      if (href === "./" || href.startsWith("./")) continue;
      if (SITE_ROOT_POEM_LINKS.has(href)) {
        await resolveReleaseLink(root, href, ROOT_POEM);
        continue;
      }
      if (!href.startsWith("../today/") && href !== "../today/")
        throw new Error(
          `Root /poem/ link does not resolve under ../today/: ${href}`,
        );
      const target = await resolveReleaseLink(root, href, ROOT_POEM);
      const resolved = resolve(
        root,
        decodeURIComponent(target.pathname.slice(SITE.pathname.length)),
      );
      if (
        !(resolved === resolve(root, "today") || resolved.startsWith(todayRoot))
      )
        throw new Error(
          `Root /poem/ link does not resolve under ../today/: ${href}`,
        );
    }
  }
}

export async function assertPublishedSurface(root) {
  await assertLittleFamilySurface(root);
  await assertRootPoemLinks(root);
}

export async function readFamilySurface(root) {
  return {
    manifest: await readJson(root, "family/family.json"),
    home: await readFile(join(root, "family/index.html"), "utf8"),
    print: await readFile(join(root, "family/print/index.html"), "utf8"),
  };
}
