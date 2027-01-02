import React, { Suspense, lazy, useState } from "react";
import AssistantToggle from "./AssistantToggle.jsx";

// The chat panel pulls in the AI SDK (ai, @ai-sdk/react, zod). Every page mounts the assistant, so loading the
// panel up front put that chunk on every session even though most sessions never open it. This launcher shows
// the same button and only imports the panel on first open (warming it on hover/focus so the click feels instant).
const loadPanel = () => import("./FloatingAssistant.jsx");
const FloatingAssistant = lazy(loadPanel);

export default function AssistantLauncher() {
  const [started, setStarted] = useState(false);
  const toggle = <AssistantToggle onToggle={() => setStarted(true)} preload={loadPanel} />;
  if (!started) return toggle;
  return (
    <Suspense fallback={toggle}>
      <FloatingAssistant defaultOpen />
    </Suspense>
  );
}
