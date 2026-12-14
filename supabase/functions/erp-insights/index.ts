import { createClient } from "npm:@supabase/supabase-js@2.110.7";
import { buildInsights, buildSignals, LIVE_CREDIT_STATUSES } from "./signals.ts";
import { readSignalRows } from "./readSignalRows.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Not authenticated" }, 401);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!,
      {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      },
    );

    const { data: userRes } = await supabase.auth.getUser(token);
    if (!userRes?.user) return json({ error: "Invalid session" }, 401);

    const body = await req.json().catch(() => ({}));
    const tenantId: string | undefined = body?.tenantId;
    if (typeof tenantId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId)) {
      return json({ error: "Aktiv şirkət seçilməyib" }, 400);
    }
    const { data: membership, error: membershipError } = await supabase.from("tenant_members")
      .select("tenant_id").eq("tenant_id", tenantId).eq("user_id", userRes.user.id).maybeSingle();
    if (membershipError) return json({ error: "Tenant access check failed" }, 500);
    if (!membership) return json({ error: "Tenant access denied" }, 403);

    // Baku calendar date (UTC+4, no daylight saving): toISOString() below would otherwise give the UTC date,
    // a day behind the app between 00:00 and 04:00.
    const today = new Date(Date.now() + 4 * 60 * 60 * 1000);
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const from = new Date(today);
    from.setDate(from.getDate() - 30);

    // ---- Deterministik siqnallar (RLS ilə cari şirkətə məhdudlaşır) ----
    const [balances, overdueInstallments, openOrders, openPos, invoices, dashboard] = await Promise.all([
      readSignalRows((start, end) => supabase.from("stock_balances")
        .select("product_id,on_hand,reserved,problem_qty,minimum_level,product:products!inner(name,sku,price,minimum_stock,is_active)", { count: "exact" })
        .eq("tenant_id", tenantId).eq("product.is_active", true)
        .order("warehouse_id").order("product_id").range(start, end)),
      // Only live credits: installments of cancelled or closed credits are history, not debt.
      readSignalRows((start, end) => supabase.from("credit_installments")
        .select("due_date,principal_due,principal_paid,penalty_due,penalty_paid,status,credit:credit_contracts!inner(contract_no,status,customer:customers(name))", { count: "exact" })
        .eq("tenant_id", tenantId).in("credit.status", LIVE_CREDIT_STATUSES)
        .lt("due_date", iso(today)).not("status", "in", "(paid,waived,cancelled)").order("due_date").order("id").range(start, end)),
      supabase.from("orders").select("order_no,order_date,status,total,payment_status,customer:customers(name)", { count: "exact" })
        .eq("tenant_id", tenantId)
        // Open = not delivered and not cancelled, as on the dashboard and Satış paneli.
        .not("status", "in", "(delivered,cancelled)").order("order_date", { ascending: false }).limit(60),
      supabase.from("purchase_orders").select("po_number,order_date,status,vendor:vendors(name)", { count: "exact" })
        .eq("tenant_id", tenantId)
        .in("status", ["draft", "approved", "partial"]).order("order_date", { ascending: false }).limit(60),
      readSignalRows((start, end) => supabase.from("sales_invoices").select("invoice_no,due_date,total,paid_amount,currency,status,customer:customers(name)", { count: "exact" })
        .eq("tenant_id", tenantId)
        .in("status", ["issued", "partial", "overdue"]).lt("due_date", iso(today)).order("due_date").order("id").range(start, end)),
      supabase.rpc("sales_dashboard", { _tenant: tenantId, _from: iso(from), _to: iso(today) }),
    ]);
    if ([balances, overdueInstallments, openOrders, openPos, invoices, dashboard].some((result) => result.error)) {
      return json({ error: "ERP insight data could not be loaded", code: "INSIGHT_DATA_UNAVAILABLE" }, 500);
    }

    const signals = buildSignals({
      balances, installments: overdueInstallments, openOrders, openPos, invoices, dashboard,
      today: iso(today), from: iso(from),
    });

    // ---- Özünüöyrənmə: keçmiş rəy (qəbul/rədd) modelə ötürülür ----
    const { data: feedback, error: feedbackError } = await supabase
      .from("ai_insight_feedback")
      .select("insight_key,category,title,action,note,created_at")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(40);
    if (feedbackError) return json({ error: "Insight feedback could not be loaded", code: "INSIGHT_DATA_UNAVAILABLE" }, 500);

    const dismissed = (feedback ?? []).filter((f) => f.action === "dismissed");
    const dismissedKeys = new Set(dismissed.map((row) => String(row.insight_key || "")));
    const insights = buildInsights(signals, dismissedKeys);

    return json({
      generatedAt: new Date().toISOString(),
      signals: {
        lowStockCount: signals.lowStockCount,
        overdueCreditTotal: signals.overdueCreditTotal,
        overdueInvoiceTotal: signals.overdueInvoiceTotal,
        overdueInvoiceTotals: signals.overdueInvoiceTotals,
        openOrderCount: signals.openOrderCount,
        openPurchaseOrderCount: signals.openPurchaseOrderCount,
      },
      insights,
    });
  } catch (error) {
    console.error("erp-insights error", error);
    return json({ error: String((error as Error)?.message || error) }, 500);
  }
});
