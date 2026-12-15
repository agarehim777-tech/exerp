// Cash categories are stored as codes; screens show them in Azerbaijani (manual lines keep their own text).
// One map so Kassa and the credit card name the same payment the same way.
export const CASH_CATEGORY_LABELS: Record<string, string> = {
  sales_payment: "Satış ödənişi",
  credit_payment: "Kredit ödənişi",
  credit_initial: "Kreditin ilkin ödənişi",
  receivable_payment: "Borc ödənişi",
  invoice_payment: "Faktura ödənişi",
  vendor_invoice_payment: "Təchizatçı ödənişi",
  expense: "Xərc",
  expense_reversal: "Xərcin ləğvi",
  transaction_reversal: "Ləğv",
  internal_transfer: "Kassalar arası köçürmə",
  payroll_tax: "Əmək haqqı vergisi ödənişi",
  vat_payment: "ƏDV ödənişi",
  shipment_cost_payment: "Yükləmə xərcinin ödənişi",
  sales_refund: "Satış qaytarılması",
  other_income: "Digər mədaxil",
  other_expense: "Digər məxaric",
};

export const CREDIT_INITIAL_PAYMENT_LABEL = CASH_CATEGORY_LABELS.credit_initial;
