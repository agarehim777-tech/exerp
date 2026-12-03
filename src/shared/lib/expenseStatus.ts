// One wording for expense statuses. The database stores English codes (shared with the cashbook and the
// accept/cancel RPCs); Kassa showed "Təsdiq edildi / Qəbul edildi / Ləğv edildi" while Hesabatlar showed
// "Təsdiqlənib / Ödənilib / İmtina edilib" for the same expense.
const AZ_TO_CODE: Record<string, string> = {
  "Təsdiq gözləyir": "pending", "Təsdiq edildi": "approved", "Qəbul edildi": "paid",
  "Ləğv edildi": "cancelled", "İmtina edildi": "rejected", "Geri qaytarma gözləyir": "refund_pending",
};

export const EXPENSE_STATUS_LABELS: Record<string, string> = Object.freeze({
  pending: "Təsdiq gözləyir", draft: "Təsdiq gözləyir", approved: "Təsdiq edildi", paid: "Qəbul edildi",
  cancelled: "Ləğv edildi", rejected: "İmtina edildi", refund_pending: "Geri qaytarma gözləyir",
});

export const expenseStatusToCode = (status: string) => AZ_TO_CODE[status] || status || "pending";
export const expenseStatusToLabel = (status: string) => EXPENSE_STATUS_LABELS[status] || status || "Təsdiq gözləyir";
