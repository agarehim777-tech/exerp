// Cash and sales-invoice server commands (transfer_cash_atomic, create_cash_expense_atomic, accept_expense,
// record_invoice_payment_atomic, post_invoice_to_gl, ...) answer with codes; the pages showed them raw
// ("Xəta: insufficient_funds"). Longer codes come first so "cash_account_not_found" wins over "account_not_found".
const FINANCE_ERROR_MESSAGES = [
  ["permission_denied", "Bu maliyyə əməliyyatı üçün icazəniz yoxdur."],
  ["accounting_period_locked", "Bu tarix üçün mühasibat dövrü bağlıdır."],
  ["idempotency_key_payload_mismatch", "Bu əməliyyat artıq başqa məlumatla göndərilib. Formu bağlayıb yenidən doldurun."],
  ["invalid_request_key", "Sorğu açarı düzgün deyil. Səhifəni yeniləyib yenidən cəhd edin."],
  ["cash_account_not_found", "Kassa hesabı tapılmadı və ya aktiv deyil."],
  ["account_not_found", "Kassa hesabı tapılmadı və ya aktiv deyil."],
  ["invalid_accounts", "Transfer üçün iki fərqli hesab seçin."],
  ["foreign_currency_credit_not_supported", "Kredit yalnız AZN-də verilir: xarici valyutalı satışı kreditə satmaq olmaz."],
  ["foreign_currency_not_supported", "Bu valyutada aktiv kassa yoxdur. Əvvəlcə həmin valyutada kassa yaradın."],
  ["exchange_rate_missing", "Bu valyutanın məzənnəsi yoxdur. Valyutalar səhifəsində məzənnəni daxil edin."],
  ["order_currency_locked", "Ödənişi və ya təhvili olan satışın valyutasını dəyişmək olmaz."],
  ["cash_account_currency_locked", "Əməliyyatı olan kassanın valyutasını dəyişmək olmaz."],
  ["currency_mismatch", "Hesabların (və ya hesabla sənədin) valyutası eyni deyil."],
  ["insufficient_funds", "Seçilən hesabda kifayət qədər vəsait yoxdur."],
  ["invalid_amount", "Məbləğ sıfırdan böyük olmalıdır."],
  ["expense_changed_refresh_required", "Xərc başqa istifadəçi tərəfindən dəyişdirilib. Səhifəni yeniləyib yenidən cəhd edin."],
  ["expense_not_editable", "Bu xərc artıq emal edilib, redaktə edilə bilməz."],
  ["expense_not_acceptable", "Bu xərc qəbul edilə bilməz (artıq qəbul və ya ləğv edilib)."],
  ["expense_not_found", "Xərc tapılmadı."],
  ["invalid_expense_status", "Xərcin statusu bu əməliyyata uyğun deyil. Səhifəni yeniləyin."],
  ["refund_not_pending", "Bu xərc üçün kassaya qaytarma gözlənilmir."],
  ["expense_posting_already_reversed", "Bu xərcin kassa yazılışı artıq ləğv edilib."],
  ["expense_duplicate_postings_require_reconciliation", "Bu xərc üçün təkrarlanan kassa yazılışı var. Mühasiblə uzlaşdırın."],
  ["expense_posting_requires_reconciliation", "Xərcin kassa yazılışı uyğun gəlmir. Mühasiblə uzlaşdırın."],
  ["expense_posting_mismatch", "Xərcin kassa yazılışı uyğun gəlmir. Mühasiblə uzlaşdırın."],
  ["paid_expense_missing_posting", "Ödənilmiş xərcin kassa yazılışı tapılmadı. Mühasiblə uzlaşdırın."],
  ["cancelled_invoice_is_terminal", "Faktura ləğv edilib, onunla əməliyyat aparmaq olmaz."],
  ["cancelled_order_is_terminal", "Satış ləğv edilib, ona faktura kəsmək olmaz."],
  ["cancel_linked_order_first", "Bu faktura satışa bağlıdır. Əvvəlcə satışı ləğv edin."],
  ["invoice_payment_requires_reconciliation", "Fakturaya ödəniş yazılıb. Ləğvdən əvvəl ödənişi uzlaşdırın."],
  ["invoice_payment_use_sales_lifecycle", "Bu faktura satışa bağlıdır. Ödənişi satış səhifəsindən qəbul edin."],
  ["invoice_posting_required", "Ödənişdən əvvəl fakturanı jurnala yazın."],
  ["invoice_order_delivery_required", "Fakturanı jurnala yazmaq üçün satış əvvəlcə təhvil verilməlidir."],
  ["invoice_order_totals_mismatch", "Faktura məbləği satışın məbləği ilə üst-üstə düşmür."],
  ["invoice_order_mismatch", "Faktura seçilən satışa uyğun deyil."],
  ["invoice_journal_requires_reconciliation", "Fakturanın jurnal yazılışı uyğun gəlmir. Mühasiblə uzlaşdırın."],
  ["invoice_lines_require_reconciliation", "Faktura sətirləri uyğun gəlmir. Mühasiblə uzlaşdırın."],
  ["invoice_currency_not_supported", "Bu valyutada faktura dəstəklənmir."],
  ["invoice_not_found", "Faktura tapılmadı."],
  ["order_already_invoiced", "Bu satışa artıq faktura kəsilib."],
  ["order_not_found", "Satış tapılmadı."],
  ["customer_not_found", "Müştəri tapılmadı."],
  ["product_not_found", "Məhsul tapılmadı."],
  ["chart_of_accounts_incomplete", "Hesablar planı tam deyil. Mühasibat bölməsində hesabları tamamlayın."],
  ["invalid_invoice_precision", "Məbləğ və ya say çox onluq rəqəmlə yazılıb."],
  ["invalid_invoice_total", "Faktura məbləği düzgün deyil."],
  ["invalid_invoice_amount", "Faktura məbləği düzgün deyil."],
  ["invalid_invoice_lines", "Fakturada ən azı bir düzgün sətir olmalıdır."],
  ["invalid_invoice_line", "Faktura sətirlərindən biri düzgün deyil (say, qiymət, endirim və ya ƏDV)."],
  ["invalid_due_date", "Ödəmə tarixi faktura tarixindən əvvəl ola bilməz."],
  ["invalid_payment_date", "Ödəniş tarixi düzgün deyil."],
  ["invalid_payload", "Göndərilən məlumat natamamdır."],
];

function errorText(error) {
  if (!error) return "";
  if (typeof error === "string") return error;
  return [error.message, error.details, error.hint, error.code].filter(Boolean).join(" ");
}

export function describeFinanceError(error, fallback = "Əməliyyat tamamlanmadı.") {
  const raw = errorText(error);
  const match = FINANCE_ERROR_MESSAGES.find(([code]) => raw.includes(code));
  if (match) return match[1];
  if (typeof error === "object" && error?.code === "23505") return "Bu adla qeyd artıq var.";
  return (typeof error === "string" ? error : error?.message) || fallback;
}
