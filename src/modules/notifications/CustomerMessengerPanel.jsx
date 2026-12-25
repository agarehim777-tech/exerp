import React, { useEffect, useMemo, useState } from "react";
import { ExternalLink, MessageCircle, Send } from "lucide-react";
import { supabase } from "../../integrations/supabase/client";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { readAllRows } from "../../services/readAllRows.js";
import { NOTIFICATION_TEMPLATES, sendNotification, waMeLink } from "../../lib/notify.js";
import { formatDateTime } from "../../services/date.js";

export default function CustomerMessengerPanel({ companyName = "ExERP" }) {
  const { activeTenantId } = useAuth();
  const [customers, setCustomers] = useState([]);
  const [orders, setOrders] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [channel, setChannel] = useState("whatsapp");
  const [customerId, setCustomerId] = useState("");
  const [orderId, setOrderId] = useState("");
  const [templateCode, setTemplateCode] = useState("order_status");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    if (!activeTenantId) return;
    let current = true;
    (async () => {
      // Every customer (paged past PostgREST's 1000-row cap), so none is missing from the picker.
      const [customerRes, deliveryRes] = await Promise.all([
        readAllRows(() => supabase.from("customers").select("id,name,phone,telegram_chat_id").eq("tenant_id", activeTenantId).is("archived_at", null).order("name").order("id")),
        supabase.from("notification_deliveries").select("id,channel,recipient,status,body,created_at").eq("tenant_id", activeTenantId).order("created_at", { ascending: false }).limit(20),
      ]);
      if (!current) return;
      setCustomers(customerRes.data || []);
      setDeliveries(deliveryRes.data || []);
      const readError = customerRes.error || deliveryRes.error;
      if (readError) setMessage({ tone: "err", text: `Məlumat yüklənmədi: ${readError.message}` });
    })();
    return () => { current = false; };
  }, [activeTenantId]);

  // The 200 newest orders overall, or the 200 newest of the chosen customer, so a customer's orders are
  // never cut off by other customers' newer orders.
  useEffect(() => {
    if (!activeTenantId) return;
    let current = true;
    (async () => {
      let query = supabase.from("orders").select("id,order_no,status,total,customer_id").eq("tenant_id", activeTenantId);
      if (customerId) query = query.eq("customer_id", customerId);
      const { data, error } = await query.order("order_date", { ascending: false }).limit(200);
      if (!current) return;
      setOrders(data || []);
      if (error) setMessage({ tone: "err", text: `Sifarişlər yüklənmədi: ${error.message}` });
    })();
    return () => { current = false; };
  }, [activeTenantId, customerId]);

  const customer = customers.find((row) => row.id === customerId) || null;
  const customerOrders = useMemo(
    () => orders.filter((order) => !customerId || order.customer_id === customerId),
    [orders, customerId],
  );
  const order = customerOrders.find((row) => row.id === orderId) || null;

  useEffect(() => {
    const template = NOTIFICATION_TEMPLATES.find((row) => row.code === templateCode);
    if (!template || template.code === "custom") return;
    setText(template.build({ company: companyName, customer: customer?.name, order }));
  }, [templateCode, customer, order, companyName]);

  const recipient = channel === "telegram" ? customer?.telegram_chat_id : customer?.phone;
  const whatsappLink = channel === "whatsapp" ? waMeLink(customer?.phone, text) : null;

  const refreshLog = async () => {
    const { data, error } = await supabase.from("notification_deliveries")
      .select("id,channel,recipient,status,body,created_at")
      .eq("tenant_id", activeTenantId).order("created_at", { ascending: false }).limit(20);
    if (error) { setMessage({ tone: "err", text: `Göndəriş jurnalı yenilənmədi: ${error.message}` }); return; }
    setDeliveries(data || []);
  };

  const send = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await sendNotification({
        tenantId: activeTenantId,
        channel,
        recipient,
        body: text,
        templateCode,
        entityType: order ? "orders" : undefined,
        entityId: order?.id,
      });
      if (result?.link) window.open(result.link, "_blank", "noopener");
      setMessage({ tone: "ok", text: channel === "whatsapp" ? "WhatsApp söhbəti açıldı və jurnala yazıldı." : "Telegram mesajı göndərildi." });
      refreshLog();
    } catch (error) {
      setMessage({ tone: "err", text: error.message || String(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="customer-messenger-panel--s-wrap">
      <div className="customer-messenger-panel--s-head">
        <MessageCircle size={18} color="var(--action)" />
        <div>
          <div className="customer-messenger-panel--s-title">Müştəri bildirişləri — WhatsApp / Telegram</div>
          <div className="customer-messenger-panel--s-sub">Sifariş statusu və ödəniş xatırlatmalarını müştəriyə birbaşa göndərin.</div>
        </div>
      </div>

      <div className="customer-messenger-panel--s-row">
        <div className="customer-messenger-panel--s-tabs">
          <button onClick={() => setChannel("whatsapp")} className={`customer-messenger-panel--s-tab ${channel === "whatsapp" ? "customer-messenger-panel--s-tab-on" : ""}`}>WhatsApp</button>
          <button onClick={() => setChannel("telegram")} className={`customer-messenger-panel--s-tab ${channel === "telegram" ? "customer-messenger-panel--s-tab-on" : ""}`}>Telegram</button>
        </div>
        <select value={customerId} onChange={(event) => { setCustomerId(event.target.value); setOrderId(""); }} className="customer-messenger-panel--s-input">
          <option value="">Müştəri seçin</option>
          {customers.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
        <select value={orderId} onChange={(event) => setOrderId(event.target.value)} className="customer-messenger-panel--s-input">
          <option value="">Sifariş (istəyə bağlı)</option>
          {customerOrders.map((row) => <option key={row.id} value={row.id}>№{row.order_no}</option>)}
        </select>
        <select value={templateCode} onChange={(event) => setTemplateCode(event.target.value)} className="customer-messenger-panel--s-input">
          {NOTIFICATION_TEMPLATES.map((row) => <option key={row.code} value={row.code}>{row.label}</option>)}
        </select>
      </div>

      <textarea value={text} onChange={(event) => setText(event.target.value)} rows={5} className="customer-messenger-panel--s-textarea" placeholder="Mesaj mətni" />

      <div className="customer-messenger-panel--s-actions">
        <span className={`sx-6b9c179 ${recipient ? "sx-53deb6e" : "sx-53875d1"}`}>
          {recipient
            ? `Alıcı: ${recipient}`
            : channel === "telegram"
              ? "Müştərinin Telegram chat ID-si qeyd olunmayıb."
              : "Müştərinin telefon nömrəsi qeyd olunmayıb."}
        </span>
        {whatsappLink && (
          <a href={whatsappLink} target="_blank" rel="noreferrer" className="customer-messenger-panel--s-link"><ExternalLink size={14} /> Linki aç</a>
        )}
        <button onClick={send} disabled={busy || !recipient || !text.trim() || !activeTenantId} className="customer-messenger-panel--s-primary">
          <Send size={16} /> {channel === "whatsapp" ? "WhatsApp-da aç və qeyd et" : "Telegram-a göndər"}
        </button>
      </div>

      {message && <div className={`${message.tone === "ok" ? "customer-messenger-panel--s-ok" : "customer-messenger-panel--s-err"}`}>{message.text}</div>}

      {deliveries.length > 0 && (
        <div>
          <div className="u-font-size-13px u-font-weight-600 u-margin-bottom-6px">Son göndərişlər</div>
          <div className="u-display-grid u-gap-4px">
            {deliveries.map((row) => (
              <div key={row.id} className="customer-messenger-panel--s-log-row">
                <span className="u-font-weight-600 u-text-transform-capitalize">{row.channel}</span>
                <span className="u-color-text_secondary">{row.recipient}</span>
                <span className={`messenger-status messenger-status-${row.status === "sent" ? "sent" : row.status === "failed" ? "failed" : "pending"}`}>{row.status}</span>
                <span className="u-color-text_secondary u-font-size-12px">{formatDateTime(row.created_at)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const S = {
  wrap: { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: 16, display: "grid", gap: 12 },
  head: { display: "flex", gap: 10, alignItems: "center" },
  title: { fontSize: 16, fontWeight: 600, color: "var(--text-primary)" },
  sub: { fontSize: 12, color: "var(--text-muted)" },
  row: { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" },
  tabs: { display: "flex", gap: 6 },
  tab: { padding: "8px 14px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--surface)", cursor: "pointer", fontSize: 13, fontWeight: 600 },
  tabOn: { background: "var(--action)", color: "#fff", borderColor: "var(--action)" },
  input: { padding: "8px 10px", borderRadius: 8, border: "1px solid var(--line-strong)", fontSize: 13, background: "var(--surface)", minWidth: 170 },
  textarea: { width: "100%", padding: 12, borderRadius: 10, border: "1px solid var(--line-strong)", fontSize: 13, fontFamily: "inherit", resize: "vertical" },
  actions: { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" },
  link: { display: "inline-flex", gap: 5, alignItems: "center", fontSize: 13, color: "var(--action)", fontWeight: 600 },
  primary: { marginLeft: "auto", display: "inline-flex", gap: 6, alignItems: "center", padding: "9px 16px", borderRadius: 9, border: "none", background: "var(--action)", color: "#fff", fontWeight: 600, cursor: "pointer", fontSize: 13 },
  ok: { background: "var(--success-surface)", border: "1px solid var(--success-border)", color: "var(--action)", padding: 10, borderRadius: 8, fontSize: 13 },
  err: { background: "var(--danger-surface)", border: "1px solid var(--danger-border)", color: "var(--danger)", padding: 10, borderRadius: 8, fontSize: 13 },
  logRow: { display: "grid", gridTemplateColumns: "90px 1fr 80px auto", gap: 8, alignItems: "center", fontSize: 13, padding: "5px 0", borderBottom: "1px solid var(--border)" },
};
