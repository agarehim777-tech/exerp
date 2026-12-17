import { useCallback, useEffect, useState } from "react";

// Table density is a per-device preference ("Rahat" / "Sıx"), kept in localStorage and applied as
// data-density on <html>, so one CSS block switches every table, panel and form at once.
export const DENSITY_KEY = "exerp.density";

/** @param {Pick<Storage, "getItem"> | undefined} [storage] */
export function readDensity(storage = globalThis.localStorage) {
  try { return storage?.getItem(DENSITY_KEY) === "compact" ? "compact" : "comfortable"; } catch { return "comfortable"; }
}

/**
 * @param {string} density
 * @param {{ dataset: DOMStringMap } | undefined} [root]
 */
export function applyDensity(density, root = globalThis.document?.documentElement) {
  if (!root) return;
  if (density === "compact") root.dataset.density = "compact";
  else delete root.dataset.density;
}

export function useDensity() {
  const [density, setDensity] = useState(() => readDensity());
  useEffect(() => {
    applyDensity(density);
    try { globalThis.localStorage?.setItem(DENSITY_KEY, density); } catch { /* private mode: keep it for this visit */ }
  }, [density]);
  const toggleDensity = useCallback(() => setDensity((current) => (current === "compact" ? "comfortable" : "compact")), []);
  return { density, toggleDensity };
}
