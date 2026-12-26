import { supabase } from "../../integrations/supabase/client";
import { ensureMainCashAccount } from "../../services/cashAccounts.js";
import { postCreditPayment, rescheduleCreditInstallment, startCreditContract } from "../../services/coreOperations.js";
import { money } from "../../services/format.js";
import { applyCreditPrincipalPayment, isCreditStarted } from "../lib/credit.js";
import { round2 } from "../utils/invoiceMath.js";
import { describeCreditError } from "../lib/creditErrors.js";

// Credit commands (payment schedule dates, payments, initial payments, activation, SMS).
// All of them go through the server commands
// (rescheduleCreditInstallment, postCreditPayment, startCreditContract); there is no browser credits list.
export function createCreditActions({ activeTenantId, auditOperation, can = /** @type {(permission: string) => boolean} */ (() => false), creditRecords, notify, refreshDbOrders, requirePermission }) {
  // The command is already saved when this runs. A failed reload used to land in the command's catch and say
  // "qeydə alınmadı", so the cashier took the same payment again under a new receipt key.
  async function refreshAfterSave() {
    try {
      await refreshDbOrders();
      return true;
    } catch {
      notify("Əməliyyat saxlanıldı, amma kredit siyahısı yenilənmədi. Səhifəni yeniləyin.", "warning");
      return false;
    }
  }

  function sendCreditSms() {
    if (!requirePermission("credits.manage", "kredit SMS göndərmək")) return;
    notify("SMS xidməti qoşulmayıb. Göndəriş icra olunmadı.", "warning");
  }

  async function updateCreditPaymentDate(creditId, month, due) {
    if (!requirePermission("credits.manage", "kredit ödəniş tarixini dəyişmək")) return false;
    const targetCredit = creditRecords.find((credit) => credit.id === creditId);
    if (!targetCredit) {
      notify("Kredit tapılmadı.", "warning");
      return false;
    }
    if (!isCreditStarted(targetCredit)) {
      notify("Ödəniş tarixləri kredit başladıldıqdan sonra dəyişdirilə bilər.", "warning");
      return false;
    }
    try {
      if (!activeTenantId) throw new Error("Şirkət seçilməyib.");
      await rescheduleCreditInstallment({ tenantId: activeTenantId, creditId, installmentNo: Number(month), dueDate: due });
    } catch (error) {
      notify(`Ödəniş tarixi dəyişdirilmədi: ${describeCreditError(error)}`, "error");
      return false;
    }
    await refreshAfterSave();
    notify("Ödəniş tarixi yeniləndi.");
    auditOperation({
      module: "Kredit",
      action: "Ödəniş tarixi redaktə edildi",
      detail: `${creditId} · ${month}. ay · ${due}`,
    });
    return true;
  }

  async function receiveCreditPayment(creditId, values) {
    if (!requirePermission("credits.manage", "kredit ödənişi qəbul etmək")) return false;

    const principalAmount = Math.max(0, round2(Number(values.principalAmount || 0)));
    const penaltyAmount = Math.max(0, round2(Number(values.penaltyAmount || 0)));
    const targetCredit = creditRecords.find((credit) => credit.id === creditId);

    if (principalAmount <= 0 && penaltyAmount <= 0) {
      notify("Ödəniş məbləği daxil edin.", "warning");
      return false;
    }

    if (!targetCredit) {
      notify("Kredit tapılmadı.", "warning");
      return false;
    }

    if (!isCreditStarted(targetCredit)) {
      notify("Ödəniş qəbul etmək üçün əvvəlcə krediti başladın.", "warning");
      return false;
    }
    if (!activeTenantId || !targetCredit.id || !values.receiptNo) {
      notify("Server bağlantısı və qəbz açarı olmadan ödəniş qəbul edilmir.", "error");
      return false;
    }

    const paymentResult = applyCreditPrincipalPayment(targetCredit, principalAmount);
    const cashAmount = paymentResult.appliedPrincipal + penaltyAmount;
    try {
      if (activeTenantId && targetCredit.id) {
        const cashAccount = await ensureMainCashAccount(activeTenantId);

        await postCreditPayment({
          tenantId: activeTenantId,
          creditId: targetCredit.id,
          receiptNo: values.receiptNo,
          amount: cashAmount,
          penaltyAmount,
          cashAccountId: cashAccount.id,
          paymentMethod: "cash",
          note: values.note || null,
        });
      }
    } catch (error) {
      notify(`Kredit ödənişi qeydə alınmadı: ${describeCreditError(error)}`, "error");
      return false;
    }
    await refreshAfterSave();

    notify(`${targetCredit.contractId || targetCredit.id}: ${money(cashAmount)} kassaya daxil oldu.`);
    return true;
  }

  async function payCreditInitial(creditId, amount, requestKey) {
    if (!can("sales.create") && !requirePermission("credits.manage", "ilkin ödəniş qəbul etmək")) return false;
    const targetCredit = creditRecords.find((credit) => credit.id === creditId);
    if (!targetCredit) {
      notify("Kredit tapılmadı.", "warning");
      return false;
    }
    const payment = round2(Number(amount || 0));
    if (!requestKey || !Number.isFinite(payment) || payment <= 0) {
      notify("Qəbul ediləcək məbləğ düzgün deyil.", "warning");
      return false;
    }

    try {
      if (!activeTenantId || !targetCredit.salesSource || !targetCredit.id) throw new Error("Kreditin server bağlantısı tapılmadı.");
      if (activeTenantId && targetCredit.salesSource && targetCredit.id) {
        const cashAccount = await ensureMainCashAccount(activeTenantId);
        const { error: rpcError } = await supabase.rpc("post_credit_initial_payment", {
          _tenant_id: activeTenantId,
          _credit_id: targetCredit.id,
          _amount: payment,
          _request_key: requestKey,
          _cash_account_id: cashAccount.id,
          _note: "İlkin ödəniş (beh) qəbulu",
        });
        if (rpcError) throw rpcError;
      }
    } catch (error) {
      notify(`İlkin ödəniş qeydə alınmadı: ${describeCreditError(error)}`, "error");
      return false;
    }
    await refreshAfterSave();

    notify(`${money(payment)} ilkin ödəniş kassaya qəbul edildi.`);
    return true;
  }


  async function startCredit(creditId, startDate) {
    if (!can("sales.create") && !requirePermission("credits.manage", "krediti başlatmaq")) return false;
    const targetCredit = creditRecords.find((credit) => credit.id === creditId);
    if (!targetCredit) {
      notify("Kredit tapılmadı.", "warning");
      return false;
    }
    if (isCreditStarted(targetCredit)) {
      notify("Bu kredit artıq başladılıb.", "warning");
      return false;
    }
    const requiredInitial = Number(targetCredit.requiredInitial ?? targetCredit.initialPayment ?? 0);
    const initialPaid = Number(targetCredit.initialPaid ?? 0);
    if (round2(requiredInitial - initialPaid) > 0) {
      notify(
        `İlkin ödəniş tamamlanmayıb: ${money(initialPaid)} / ${money(requiredInitial)}. Kredit başladıla bilməz.`,
        "warning",
      );
      return false;
    }

    try {
      if (!activeTenantId || !targetCredit.id) throw new Error("Kreditin database bağlantısı tapılmadı.");
      await startCreditContract({ tenantId: activeTenantId, creditId: targetCredit.id, startDate });
    } catch (error) {
      notify(`Kredit başladılmadı: ${describeCreditError(error)}`, "error");
      return false;
    }
    await refreshAfterSave();

    notify("Kredit başladıldı və ödəniş cədvəli aktiv edildi.");
    return true;
  }

  return { sendCreditSms, updateCreditPaymentDate, receiveCreditPayment, payCreditInitial, startCredit };
}
