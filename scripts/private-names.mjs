export function splitPrivateNames(value) {
  return value.split(/[,;\r\n]+/);
}

// Fold a denylist name or scanned text so format characters, compatibility
// letters and combining marks cannot hide a private name.
export function normalizePrivateName(value) {
  return String(value)
    .replace(/\p{Cf}/gu, "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Match a normalized denylist entry as whole, consecutive tokens. */
export function hasPrivateName(value, names) {
  const haystack = normalizePrivateName(value);
  if (!haystack) return false;
  const boundedHaystack = ` ${haystack} `;
  return names.some((name) => {
    const normalized = normalizePrivateName(name);
    return Boolean(normalized) && boundedHaystack.includes(` ${normalized} `);
  });
}
