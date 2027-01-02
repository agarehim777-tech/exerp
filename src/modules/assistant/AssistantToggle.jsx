import React from "react";
import { Bot, X } from "lucide-react";

/** @param {{open?: boolean, onToggle: () => void, preload?: () => void}} props */
export default function AssistantToggle({ open = false, onToggle, preload }) {
  const label = open ? "AI köməkçini bağla" : "AI köməkçini aç";
  const Icon = open ? X : Bot;
  return (
    <button type="button" className="icon-btn"
      onClick={onToggle} onPointerEnter={preload} onFocus={preload}
      title={label} aria-label={label} aria-expanded={open}>
      <Icon size={20} aria-hidden="true" />
    </button>
  );
}
