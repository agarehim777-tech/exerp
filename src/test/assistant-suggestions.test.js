import { describe, expect, it } from "vitest";
import { reportIntent, REPORT_EXAMPLES } from "../../supabase/functions/erp-chat/report.mjs";
import { ASSISTANT_SUGGESTIONS, FLOATING_SUGGESTIONS } from "../modules/assistant/suggestions.js";

const ask = (text) => reportIntent([{ role: "user", parts: [{ type: "text", text }] }]);

describe("assistant suggestion buttons", () => {
  it("only offer questions the report mode answers", () => {
    for (const text of [...ASSISTANT_SUGGESTIONS, ...FLOATING_SUGGESTIONS]) expect(ask(text), text).not.toBeNull();
  });
  it("match the examples the help reply lists", () => {
    expect(ASSISTANT_SUGGESTIONS).toEqual(REPORT_EXAMPLES);
  });
});
