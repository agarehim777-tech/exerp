// Credit server commands (post_credit_payment, start_credit_contract, reschedule_credit_installment,
// post_credit_initial_payment) answer with codes; the page showed them raw ("credit_payment_exceeds_balance").
const CREDIT_ERROR_MESSAGES = {
  permission_denied: "Kredit əməliyyatı üçün icazəniz yoxdur.",
  credit_not_found: "Kredit tapılmadı.",
  credit_not_active: "Kredit aktiv deyil (bağlanıb və ya ləğv edilib).",
  credit_not_started: "Ödəniş qəbul etmək üçün əvvəlcə krediti başladın.",
  credit_already_started: "Bu kredit artıq başladılıb.",
  credit_payment_exceeds_balance: "Ödəniş kreditin qalıq borcundan çoxdur.",
  invalid_credit_payment_amount: "Ödəniş məbləği düzgün deyil.",
  invalid_credit_penalty_amount: "Gecikmə faizi məbləği düzgün deyil.",
  credit_payment_amount_required: "Ödəniş məbləği daxil edin.",
  credit_schedule_missing: "Kreditin ödəniş cədvəli tapılmadı.",
  credit_order_changed: "Kreditə bağlı satış dəyişib. Səhifəni yeniləyib yenidən cəhd edin.",
  order_not_active: "Kreditə bağlı satış aktiv deyil.",
  credit_order_cancelled: "Kreditə bağlı satış ləğv edilib.",
  credit_order_not_found: "Kreditə bağlı satış tapılmadı.",
  cash_account_not_found: "Kassa hesabı tapılmadı.",
  credit_initial_payment_incomplete: "İlkin ödəniş tamamlanmayıb. Kredit başladıla bilməz.",
  credit_initial_payment_overpaid: "İlkin ödəniş tələb olunandan çox qəbul edilib. Əvvəlcə artığı düzəldin.",
  credit_start_date_required: "Başlama tarixini seçin.",
  credit_due_date_required: "Yeni ödəniş tarixini seçin.",
  credit_due_date_out_of_order: "Yeni tarix əvvəlki və növbəti ödənişlərin tarixləri arasında olmalıdır.",
  credit_installment_closed: "Bu ay artıq ödənilib, tarixini dəyişmək olmaz.",
  credit_installment_not_found: "Bu ay üzrə ödəniş tapılmadı.",
  idempotency_key_payload_mismatch: "Bu ödəniş artıq başqa məbləğlə göndərilib. Pəncərəni bağlayıb yenidən açın.",
  accounting_period_locked: "Bu tarix üçün mühasibat dövrü bağlıdır.",
};

function errorText(error) {
  if (!error) return "";
  if (typeof error === "string") return error;
  return [error.message, error.details, error.hint, error.code].filter(Boolean).join(" ");
}

export function describeCreditError(error, fallback = "Əməliyyat tamamlanmadı.") {
  const raw = errorText(error);
  const code = Object.keys(CREDIT_ERROR_MESSAGES).find((key) => raw.includes(key));
  if (code) return CREDIT_ERROR_MESSAGES[code];
  return (typeof error === "string" ? error : error?.message) || fallback;
}
