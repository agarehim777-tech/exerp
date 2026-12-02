import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

export const PAGE_HEADER_ACTIONS_ID = "page-header-actions";

/**
 * Puts a page's main button in the page header, top right, where every page keeps its primary action.
 * Pages whose action belongs to the page itself (a tab's "+ Yeni kassa", an inline form) render it through
 * this instead of inside their own cards. Without a page header (a page rendered on its own, in tests) the
 * button stays where it is written.
 * @param {{ children: import("react").ReactNode }} props
 */
export function PageAction({ children }) {
  const [target, setTarget] = useState(/** @type {HTMLElement | null | undefined} */ (undefined));
  useLayoutEffect(() => { setTarget(document.getElementById(PAGE_HEADER_ACTIONS_ID)); }, []);
  if (target === undefined) return null;
  return target ? createPortal(children, target) : children;
}
