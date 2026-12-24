import { esc } from "./html.mjs";

/** Illustrated scenes shipped with the page (src/welcome-assets/img). */
export const WELCOME_ART = {
  hero: ["hero-800.webp 800w, hero-1600.webp 1600w", "hero-1600.webp"],
  doorBig: [
    "door-big-480.webp 480w, door-big-960.webp 960w",
    "door-big-960.webp",
  ],
  doorLittle: [
    "door-little-480.webp 480w, door-little-960.webp 960w",
    "door-little-960.webp",
  ],
  stepPick: [
    "step-pick-480.webp 480w, step-pick-960.webp 960w",
    "step-pick-960.webp",
  ],
  stepRead: [
    "step-read-480.webp 480w, step-read-960.webp 960w",
    "step-read-960.webp",
  ],
  stepNote: [
    "step-note-480.webp 480w, step-note-960.webp 960w",
    "step-note-960.webp",
  ],
};

const pic = ([srcset, src], { alt = "", sizes, w, h, cls = "", lazy = true }) =>
  `<img${cls ? ` class="${cls}"` : ""} src="./img/${src}" srcset="${srcset
    .split(", ")
    .map((s) => `./img/${s}`)
    .join(
      ", ",
    )}" sizes="${sizes}" alt="${esc(alt)}" width="${w}" height="${h}"${
    lazy ? ' loading="lazy" decoding="async"' : ' fetchpriority="high"'
  }>`;

/**
 * Where this page lives. Share tags need absolute URLs, so the address is
 * written once here and the tests allow exactly this prefix and no other
 * outside address.
 */
export const WELCOME_URL =
  "https://kbo4sho.github.io/daily-learning-pack/welcome/";
/** Latest pack on this site. Relative so local preview and Pages both work. */
export const PACK_HREF = "../today/";
/**
 * Grown-up membership page. The only outside link this welcome page may carry.
 * Email registration on this page stays switched off.
 */
export const MEMBERSHIP_URL = "https://wonder-together.app/";
const SHARE_TITLE = "Wonder Daily · A printable learning pack";
const SHARE_DESCRIPTION =
  "Wonder Daily is a printable learning pack made for one day: a story to read, a few problems, and something to do or make.";
const SHARE_ALT =
  "Two cartoon bears, one big and one small, curled up in a bed reading a picture book by lamplight, with a crescent moon in the window.";

/** Hand-drawn wobble rule, reused under headings and between steps. */
const squiggle = `<svg class="w-squiggle" viewBox="0 0 160 12" aria-hidden="true" focusable="false"><path d="M2 7c14-6 24 4 38 0s24-6 38-1 24 5 38 0 24-5 40 1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;

/**
 * Hidden parent welcome page (dist/welcome/). Not linked from any nav,
 * noindex. Name-free: copy speaks of "your child" and the Big/Little
 * Wonderer characters only. `tonight` is the latest archive day with its
 * resolved story plate (face may be null; the card falls back to type).
 * The featured pack opens today's learning experience. Grown-ups have a
 * separate membership route. The email form stays a disabled stub.
 */
export function welcomePage({ tonight }) {
  if (!tonight?.title) throw new Error("welcomePage requires tonight's day.");
  const face = tonight.face?.src
    ? `<img class="w-pack-art" src="${esc(tonight.face.src)}"${
        tonight.face.srcset
          ? ` srcset="${esc(tonight.face.srcset)}" sizes="(min-width: 900px) 420px, (min-width: 700px) 38vw, calc(100vw - 72px)"`
          : ""
      } alt="${esc(tonight.face.alt)}" width="${tonight.face.width || 1536}" height="${tonight.face.height || 1024}" loading="lazy" decoding="async">`
    : "";
  const door = (art, name, line, cls) => `
        <figure class="w-door ${cls}">
          <div class="w-door-frame">${pic(art, { sizes: "(min-width: 900px) 300px, 44vw", w: 960, h: 1200 })}</div>
          <figcaption><span class="w-door-name">${esc(name)}</span><span class="w-door-line">${esc(line)}</span></figcaption>
        </figure>`;
  const step = (n, art, title, body, alt) => `
      <li class="w-step">
        <div class="w-step-art">${pic(art, { alt, sizes: "(min-width: 900px) 320px, (min-width: 700px) 27vw, 86vw", w: 960, h: 960 })}</div>
        <p class="w-step-num" aria-hidden="true">${n}</p>
        <h3>${title}</h3>
        <p>${body}</p>
      </li>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#F7F3EB">
<title>${esc(SHARE_TITLE)}</title>
<meta name="description" content="${esc(SHARE_DESCRIPTION)}">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Wonder Together">
<meta property="og:title" content="${esc(SHARE_TITLE)}">
<meta property="og:description" content="${esc(SHARE_DESCRIPTION)}">
<meta property="og:url" content="${WELCOME_URL}">
<meta property="og:image" content="${WELCOME_URL}share-1200x630.jpg">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(SHARE_ALT)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(SHARE_TITLE)}">
<meta name="twitter:description" content="${esc(SHARE_DESCRIPTION)}">
<meta name="twitter:image" content="${WELCOME_URL}share-1200x630.jpg">
<meta name="twitter:image:alt" content="${esc(SHARE_ALT)}">
<link rel="icon" href="./favicon-32.png" type="image/png" sizes="32x32">
<link rel="apple-touch-icon" sizes="180x180" href="./apple-touch-icon.png">
<link rel="manifest" href="../manifest.webmanifest">
<meta name="apple-mobile-web-app-title" content="Wonder Daily">
<link rel="preload" href="./fonts/newsreader-latin-variable.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="./fonts/newsreader-latin-italic-variable.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="./fonts/inter-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="./welcome.css">
</head>
<body>
<header class="w-top">
  <p class="w-brand">Wonder Together<span>Wonder Daily</span></p>
  <p class="w-top-note">Printable packs</p>
</header>
<main>
  <section class="w-hero" aria-labelledby="w-hero-title">
    <div class="w-hero-scene">
      ${pic(WELCOME_ART.hero, { alt: "Two round, cream-colored cartoon characters, one big and one small, sit side by side on a patchwork quilt in the early evening, looking at an open picture book. A small lamp glows on the sill of a window with a crescent moon.", sizes: "(min-width: 900px) 56vw, 100vw", w: 1600, h: 1067, cls: "w-hero-img", lazy: false })}
    </div>
    <div class="w-hero-copy">
      <p class="w-kicker">For parents</p>
      <h1 id="w-hero-title">One learning pack.<br><em>Built around one question.</em></h1>
      <p class="w-lede">Wonder Daily packs are made for one day each. A pack has a story to read, a few problems, and something to do or make. Print the pages, or open the pack on a tablet. You sit with your child while they work.</p>
      <a class="w-start" href="${PACK_HREF}">Open today's pack <span aria-hidden="true">→</span></a>
      <p class="w-grown"><a class="w-member" href="${MEMBERSHIP_URL}">Membership for grown-ups</a></p>
    </div>
    <article class="w-pack" aria-label="Latest pack">
      <a class="w-pack-link" href="${PACK_HREF}">
      <p class="w-pack-label">Latest pack <span>an example of one day</span></p>
      <div class="w-pack-window">${face}</div>
      <h2>${esc(tonight.title)}</h2>
      <p class="w-pack-teaser">${esc(tonight.teaser || "")}</p>
      <ul class="w-pack-parts"><li>Story</li><li>Why</li><li>Activities</li><li>PDFs</li></ul>
      <p class="w-pack-open">Open this pack <span aria-hidden="true">→</span></p>
      </a>
    </article>
  </section>

  <section class="w-doors" aria-labelledby="w-doors-title">
    <p class="w-kicker">More than one child</p>
    <h2 id="w-doors-title">One family page.<br><em>Two doors.</em></h2>
    ${squiggle}
    <p class="w-lede">Bookmark one family page. It has two doors, one for Big Wonderer and one for Little Wonderer.</p>
    <div class="w-family">
      <p class="w-family-label">Family page <span>bookmark it once</span></p>
      <div class="w-door-row">${door(WELCOME_ART.doorBig, "Big Wonderer’s door", "Reading, math, and writing.", "is-big")}${door(WELCOME_ART.doorLittle, "Little Wonderer’s door", "Picture stories, counting, and tracing.", "is-little")}
      </div>
      <p class="w-family-foot">Each door opens the latest pack, past packs, and PDFs to print.</p>
    </div>
  </section>

  <section class="w-how" aria-labelledby="w-how-title">
    <p class="w-kicker">How it works</p>
    <h2 id="w-how-title">Three steps.<br><em>One pack at a time.</em></h2>
    ${squiggle}
    <ol class="w-steps">${step("i.", WELCOME_ART.stepPick, "Start with one question.", "Each pack is built around one everyday question. The story, math, and activities all come back to it.", "A big bear and a small bear look at a moon pebble, a snail shell and a tiny raincloud in a jar on a low table.")}${step("ii.", WELCOME_ART.stepRead, "Work through it together.", "Read the story aloud, then work through the problems and the activity. Print the pages, or open the pack on a tablet.", "A big bear and a small bear reading a printed booklet together on a bed under lamplight.")}${step("iii.", WELCOME_ART.stepNote, "Check the answers.", "Big Wonderer’s pack comes with a separate answer key for grown-ups. Print it apart from your child’s pages.", "A big bear alone at a kitchen table with a cup of tea, reading a small folded note.")}
    </ol>
  </section>

  <section class="w-cta" id="start" aria-labelledby="w-cta-title">
    <div>
      <p class="w-kicker">For grown-ups</p>
      <h2 id="w-cta-title">Membership is a separate step.<br><em>This email form stays off.</em></h2>
      <p class="w-cta-lede">Grown-ups who want membership can open the membership page. Email registration is not available here. Nothing typed in the form is sent.</p>
      <a class="w-member w-member-cta" href="${MEMBERSHIP_URL}">Membership for grown-ups <span aria-hidden="true">→</span></a>
    </div>
    <form class="w-form" data-stub="email-capture" action="#start" onsubmit="return false" novalidate>
      <p id="w-form-note" class="w-form-note">This form is switched off. Nothing you type here is sent. It is not a membership form. The packs themselves need no account.</p>
      <fieldset disabled aria-describedby="w-form-note">
        <legend class="w-sr">Email sign-up, not open</legend>
        <label for="w-email">Email address</label>
        <div class="w-form-row">
          <input id="w-email" name="email" type="email" autocomplete="email" placeholder="you@example.com" aria-describedby="w-form-note">
          <button type="submit" disabled aria-describedby="w-form-note">Sign up</button>
        </div>
      </fieldset>
    </form>
  </section>
</main>
<footer class="w-foot"><p><em>Past packs stay on the shelf. Open any one when you like.</em></p><p>Wonder Daily · from Wonder Together</p></footer>
<script>
/* Print every picture: lazy ones below the fold are loaded before the sheet is made. */
addEventListener("beforeprint", () => {
  for (const img of document.querySelectorAll('img[loading="lazy"]')) img.loading = "eager";
});
</script>
</body>
</html>
`;
}
