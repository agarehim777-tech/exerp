// Questions offered as buttons. Each one must map to a report in supabase/functions/erp-chat/report.mjs
// (src/test/assistant-suggestions.test.js checks this), so a button never gets the "not understood" reply.
export const ASSISTANT_SUGGESTIONS = [
  "Bu ay dövriyyə nə qədərdir?",
  "Bu gün nə qədər satış olub?",
  "Ən çox satılan məhsullar",
  "Top 5 müştəri",
  "Kim bizə borcludur?",
  "Təchizatçılara nə qədər borcumuz var?",
  "Açıq sifarişlər",
  "Son sifarişlər",
  "Az qalan məhsullar",
  "Neçə müştərimiz var?",
];

export const FLOATING_SUGGESTIONS = [
  "Bu gün nə qədər satış olub?",
  "Ən çox satılan məhsullar",
  "Kim bizə borcludur?",
  "Az qalan məhsullar",
];
