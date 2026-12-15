import { pathForRecord } from "../../config/routes.js";
import { normalize } from "../../services/format.js";
import { getCreditIdForOrder } from "../lib/appHelpers.jsx";

// Linked order/credit navigation and the vendor delete prompt. The old sales and expense edit/delete commands (and their
// modals) were removed: nothing opened them; sales are edited in the sale drawer and expenses in Kassa.
export function createSalesOrderActions({ auditOperation, creditRecords, navigate, notify, requirePermission, setMobileNav, setModal, setQuery, state }) {
  function getSalesOrderLinkedCredit(snapshot, order) {
    if (!order) return null;
    return (creditRecords || []).find(
      (credit) => credit.orderId === order.id || credit.id === order.creditId || credit.id === getCreditIdForOrder(order),
    );
  }



  function openLinkedSalesOrder(orderId) {
    const normalizedOrderId = normalize(orderId);
    const targetOrder = state.orders.find((order) =>
      normalize(order.id) === normalizedOrderId ||
      normalize(order.orderNo || order.order_no) === normalizedOrderId
    );
    if (!orderId) return;
    setQuery("");
    navigate(pathForRecord('sales', targetOrder?.id || orderId));
    setMobileNav(false);
    auditOperation({
      module: "Kredit/Satış",
      action: "Bağlı sifarişə keçid edildi",
      detail: targetOrder ? `${targetOrder.orderNo || targetOrder.id} · ${targetOrder.customer}` : String(orderId),
    });
  }

  function openLinkedCredit(creditId) {
    const targetCredit = creditRecords.find((credit) => credit.id === creditId);

    if (!targetCredit) {
      notify("Bağlı kredit tapılmadı.", "warning");
      return;
    }

    setQuery("");
    navigate(pathForRecord('credits', creditId));
    setMobileNav(false);
    auditOperation({
      module: "CRM/Kredit",
      action: "Bağlı kreditə keçid edildi",
      detail: `${creditId} · ${targetCredit.customer}`,
    });
  }


  function openVendorDelete(vendorKey) {
    if (!requirePermission("vendors.manage", "təchizatçını silmək")) return;
    setModal({ type: "vendorDelete", vendorKey });
  }

  return { getSalesOrderLinkedCredit, openLinkedSalesOrder, openLinkedCredit, openVendorDelete };
}
