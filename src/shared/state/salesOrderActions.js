import { pathForRecord } from "../../config/routes.js";
import { money, normalize } from "../../services/format.js";
import { currentBusinessDate } from "../lib/appDomain.jsx";
import { getCreditIdForOrder } from "../lib/appHelpers.jsx";

// Linked order/credit navigation, vendor delete prompt and expense commands. The old sales edit/delete commands (and their
// SalesOperationModal) were removed: nothing opened them; sales are edited and reversed from the sale drawer.
export function createSalesOrderActions({ auditCurrentState, auditOperation, creditRecords, navigate, notify, requirePermission, setMobileNav, setModal, setQuery, setState, state }) {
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

  function updateExpense(expenseId, values) {
    if (!requirePermission("finance.manage", "xərc əməliyyatını redaktə etmək")) return;
    const amount = Math.max(0, Number(values.amount || 0));
    if (!values.description || !values.category || amount <= 0) {
      notify("Xərc üçün təsvir, kateqoriya və düzgün məbləğ daxil edin.", "warning");
      return;
    }

    setState((current) =>
      auditCurrentState(
        {
          ...current,
          expenses: current.expenses.map((expense) =>
            expense.id === expenseId
              ? {
                  ...expense,
                  description: values.description,
                  category: values.category,
                  date: values.date || expense.date || currentBusinessDate,
                  amount,
                  status: values.status || expense.status,
                  note: values.note || expense.note || "",
                }
              : expense,
          ),
        },
        {
          module: "Maliyyə",
          action: "Xərc əməliyyatı redaktə edildi",
          detail: `${expenseId} · ${values.description} · ${money(amount)}`,
        },
      ),
    );
    setModal(null);
    notify(`${expenseId} xərc əməliyyatı yeniləndi.`);
  }

  function deleteExpense(expenseId) {
    if (!requirePermission("finance.manage", "xərc əməliyyatını silmək")) return;
    const targetExpense = state.expenses.find((expense) => expense.id === expenseId);
    if (!targetExpense) {
      notify("Xərc əməliyyatı tapılmadı.", "warning");
      return;
    }

    setState((current) =>
      auditCurrentState(
        {
          ...current,
          expenses: current.expenses.filter((expense) => expense.id !== expenseId),
        },
        {
          module: "Maliyyə",
          action: "Xərc əməliyyatı silindi",
          detail: `${expenseId} · ${targetExpense.description} · ${money(targetExpense.amount)}`,
        },
      ),
    );
    setModal(null);
    notify(`${expenseId} xərc əməliyyatı silindi.`);
  }

  return { getSalesOrderLinkedCredit, openLinkedSalesOrder, openLinkedCredit, openVendorDelete, updateExpense, deleteExpense };
}
