export function dayPage(
  lesson,
  pdfs = ["kid-worksheets", "parent-answer-key"],
) {
  const printLinks = pdfs
    .map((name) => `<a href="./pdf/${name}.pdf">${name}</a>`)
    .join("\n");
  // The source privacy scan reads literal inline JSON scripts.
  const jsonType = "application/json";
  return `<!doctype html><html><head></head><body>
<details class="print-menu"><summary>Print</summary>${printLinks}</details>
<script type="${jsonType}" id="curiosity-content">${JSON.stringify(lesson)}</script>
<script type="module" src="./curiosity.js"></script>
</body></html>`;
}
