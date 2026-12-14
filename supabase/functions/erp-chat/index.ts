import { createUIMessageStream, createUIMessageStreamResponse } from "npm:ai";
import { createClient } from "npm:@supabase/supabase-js@2";
import { isTenantId } from "./tenant-data.js";
import { runReport } from "./report.mjs";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const auth = req.headers.get("Authorization") || "";
    const token = /^Bearer\s+(\S+)$/i.exec(auth)?.[1];
    if (!token) return json({ error: "Sessiya bitib. Yenidən daxil olun." }, 401);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!,
      {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      },
    );
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) return json({ error: "Sessiya bitib. Yenidən daxil olun." }, 401);

    const body = await req.json().catch(() => null);
    if (!isTenantId(body?.tenantId)) return json({ error: "Aktiv şirkət seçilməyib.", code: "TENANT_REQUIRED" }, 400);

    const result = await runReport(supabase, body.tenantId, data.user.id, body.messages);
    if (result.status !== 200) return json({ error: result.text, code: result.code }, result.status);
    const stream = createUIMessageStream({
      execute({ writer }) {
        const id = crypto.randomUUID();
        writer.write({ type: "start", messageId: id });
        writer.write({ type: "text-start", id });
        writer.write({ type: "text-delta", id, delta: result.text });
        writer.write({ type: "text-end", id });
        writer.write({ type: "finish", finishReason: "stop" });
      },
    });
    return createUIMessageStreamResponse({ stream, headers: corsHeaders });
  } catch (error) {
    console.error("erp-chat report error", error);
    return json({ error: "Hesabatı yükləmək mümkün olmadı.", code: "REPORT_UNAVAILABLE" }, 500);
  }
});

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
