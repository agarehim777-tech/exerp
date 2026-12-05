// Bonus ledger statuses are stored as codes; screens show them in Azerbaijani ("accrued" showed raw on Bonuslar).
export const BONUS_STATUS_LABELS: Record<string, string> = Object.freeze({
  accrued: "Hesablanıb", approved: "Təsdiqlənib", paid: "Ödənilib", reversed: "Ləğv edilib",
});

export const bonusStatusLabel = (status: string | null | undefined) => BONUS_STATUS_LABELS[String(status || "")] || status || "—";
