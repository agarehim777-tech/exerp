import React, { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Bot, MessageCircle, X } from "lucide-react";

/** @param {{open?: boolean, onToggle: () => void, preload?: () => void}} props */
export default function AssistantToggle({ open = false, onToggle, preload }) {
  const [toolbar, setToolbar] = useState(/** @type {Element | null} */ (null));
  useLayoutEffect(() => {
    const mobile = window.matchMedia?.("(max-width: 640px)");
    if (!mobile) return;
    const update = () => setToolbar(mobile.matches ? document.querySelector(".topbar .top-actions") : null);
    update();
    mobile.addEventListener("change", update);
    return () => mobile.removeEventListener("change", update);
  }, []);

  const label = open ? "AI köməkçini bağla" : "AI köməkçini aç";
  const Icon = open ? X : toolbar ? Bot : MessageCircle;
  const toggle = (
    <button type="button" className={toolbar ? "icon-btn" : "floating-assistant-toggle"}
      onClick={onToggle} onPointerEnter={preload} onFocus={preload}
      title={label} aria-label={label} aria-expanded={open}>
      <Icon size={toolbar ? 20 : 24} aria-hidden="true" />
    </button>
  );
  // Move only the trigger. Keep the conversation outside the sticky header.
  return toolbar ? createPortal(toggle, toolbar) : toggle;
}
