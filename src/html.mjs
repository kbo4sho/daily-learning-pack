export const esc = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

export function* liveElements(node) {
  if (node.attrs) yield node;
  // Template contents are stored in a separate document fragment.
  for (const child of node.childNodes ?? []) yield* liveElements(child);
}
