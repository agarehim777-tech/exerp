import { addMonths, formatDateInput, formatPaymentDate, parsePaymentDate } from "../../services/date.js";
import { normalize } from "../../services/format.js";
import { round2 } from "../utils/invoiceMath.js";
import { foldSearchText } from "./searchText.ts";

export const creditTermOptions = [2, 3, 4, 5, 6, 12, 18, 24, 36, 48];
export const currentBusinessDate = formatDateInput(new Date());
export const baseCreditDate = currentBusinessDate;
export const dayInMs = 24 * 60 * 60 * 1000;

// Today's date at the moment of the call. currentBusinessDate is fixed when the page loads, so a tab left open
// overnight kept counting yesterday as today for due and overdue payments.
export function todayIso() {
  return formatDateInput(new Date());
}

// What is still owed on one instalment: principal plus late penalty (the Borclar page counts both).
export function installmentRemaining(installment) {
  return Math.max(0, Number(installment?.amount || 0)) + Math.max(0, Number(installment?.penalty || 0));
}

/**
 * Every unpaid instalment whose due date has passed, and the instalments due in the current month. One
 * definition for Kreditlər, the dashboard and AI Tövsiyələr: the overdue amount is everything already late
 * (principal + penalty), not only the next instalment.
 */
export function getCreditDueSummary(plan, today = todayIso()) {
  const month = today.slice(0, 7);
  const dueOf = (row) => {
    const date = parsePaymentDate(row.due);
    return date ? formatDateInput(date) : null;
  };
  const open = (plan?.installments || []).filter((row) => installmentRemaining(row) > 0 && dueOf(row));
  const overdue = open.filter((row) => dueOf(row) < today);
  const thisMonth = open.filter((row) => dueOf(row) >= today && dueOf(row).slice(0, 7) === month);
  const sum = (rows) => rows.reduce((total, row) => total + installmentRemaining(row), 0);
  return { overdueCount: overdue.length, overdueAmount: sum(overdue), monthCount: thisMonth.length, monthAmount: sum(thisMonth) };
}

export function isCreditStarted(credit) {
  const status = normalize(credit?.status);
  if (status.includes("başlanmam") || status.includes("baslanmam") || status === "draft") return false;
  return Boolean(credit?.startedAt || credit?.startDate);
}

export function shiftPaymentDate(value, months) {
  const date = parsePaymentDate(value);
  if (!date) return baseCreditDate;
  return formatDateInput(addMonths(date, months));
}

export function getCreditPlanStartDate(credit) {
  const nextDate = parsePaymentDate(credit.next);
  if (!nextDate) return baseCreditDate;
  const nextInstallmentNumber = Math.max(1, Number(credit.paidMonths || 0) + 1);
  return shiftPaymentDate(formatDateInput(nextDate), -nextInstallmentNumber);
}

export function buildCreditPlan({ total, initialPayment = 0, months = 12, startDate = baseCreditDate }) {
  const term = creditTermOptions.includes(Number(months)) ? Number(months) : 12;
  // Same rule as the server's start_credit_contract, which writes the real schedule: the financed
  // amount keeps its cents, monthly installments are whole manats rounded up, and the last
  // installment takes the remainder (rounded down instead if rounding up would leave it at zero).
  // Worked in cents so the float division cannot nudge ceil/floor.
  const totalAmount = Math.max(0, round2(Number(total || 0)));
  const upfront = Math.min(totalAmount, Math.max(0, round2(Number(initialPayment || 0))));
  const balanceCents = Math.max(0, Math.round((totalAmount - upfront) * 100));
  const balance = balanceCents / 100;
  let regularPayment = Math.ceil(balanceCents / (term * 100));

  if (balanceCents - regularPayment * 100 * (term - 1) <= 0) {
    regularPayment = Math.floor(balanceCents / (term * 100));
  }

  const lastPaymentCents = balanceCents - regularPayment * 100 * (term - 1);
  const installments = [];

  for (let month = 1; month <= term; month += 1) {
    const isLast = month === term;
    const amount = isLast ? Math.max(0, lastPaymentCents) / 100 : regularPayment;
    installments.push({
      month,
      amount,
      due: formatPaymentDate(addMonths(startDate, month)),
    });
  }

  return {
    total: totalAmount,
    initialPayment: upfront,
    balance,
    months: term,
    monthly: installments[0]?.amount || 0,
    lastPayment: installments[installments.length - 1]?.amount || 0,
    installments,
  };
}

export function getCreditDisplayPlan(credit) {
  const paidMonths = Number(credit.paidMonths || 0);
  const plan =
    Array.isArray(credit.installments) && credit.installments.length > 0
      ? {
          total: Number(credit.total || 0),
          initialPayment: Number(credit.initialPayment || 0),
          balance: Number(credit.balance ?? Math.max(0, credit.total - Number(credit.initialPayment || 0))),
          months: Number(credit.months || credit.installments.length),
          monthly: Number(credit.monthly ?? credit.installments[0]?.amount ?? 0),
          lastPayment: Number(
            credit.lastPayment ?? credit.installments[credit.installments.length - 1]?.amount ?? credit.monthly ?? 0,
          ),
          installments: credit.installments,
        }
      : (() => {
          const generatedPlan = buildCreditPlan({
          total: credit.total,
          initialPayment: credit.initialPayment || 0,
          months: credit.months,
          startDate: getCreditPlanStartDate(credit),
          });
          const installments = generatedPlan.installments.map((installment, index) =>
            index < paidMonths ? { ...installment, amount: 0 } : installment,
          );
          const paidPrincipal = generatedPlan.installments
            .slice(0, paidMonths)
            .reduce((sum, installment) => sum + Number(installment.amount || 0), 0);

          return {
            ...generatedPlan,
            balance:
              credit.balance === undefined
                ? Math.max(0, generatedPlan.balance - paidPrincipal)
                : Number(credit.balance || 0),
            installments,
          };
        })();

  return plan;
}

export function daysBetween(from, to) {
  // Həm Date obyektini, həm də "YYYY-MM-DD"/"dd.MM.yyyy" mətnini qəbul edir.
  const startRaw = from instanceof Date ? from : parsePaymentDate(from);
  const endRaw = to instanceof Date ? to : parsePaymentDate(to);
  if (!startRaw || !endRaw || Number.isNaN(startRaw.getTime()) || Number.isNaN(endRaw.getTime())) return 0;
  const start = new Date(startRaw.getFullYear(), startRaw.getMonth(), startRaw.getDate());
  const end = new Date(endRaw.getFullYear(), endRaw.getMonth(), endRaw.getDate());
  return Math.round((end.getTime() - start.getTime()) / dayInMs);
}

export function addDays(dateValue, days) {
  const parsed = parsePaymentDate(dateValue);
  const date = parsed ? new Date(parsed.getTime()) : new Date(`${dateValue}T00:00:00`);
  if (Number.isNaN(date.getTime())) return parsePaymentDate(currentBusinessDate) || new Date();
  date.setDate(date.getDate() + Number(days || 0));
  return date;
}

export function roundMoney(value) {
  return Math.round(Number(value || 0));
}

export function isCreditClosed(credit, plan = getCreditDisplayPlan(credit)) {
  const status = normalize(credit?.status);
  const balance = Number(plan?.balance ?? credit?.balance ?? 0);
  const months = Number(plan?.months || credit?.months || 0);
  const paidMonths = Number(credit?.paidMonths || 0);

  return (
    status.includes("tamam") ||
    status.includes("bağlan") ||
    status.includes("baglan") ||
    status.includes("closed") ||
    balance <= 0 ||
    (months > 0 && paidMonths >= months)
  );
}

export function getCreditPaymentState(credit, plan = getCreditDisplayPlan(credit)) {
  const idle = { nextInstallment: null, dueDate: null, daysOverdue: 0, isDueToday: false, isOverdue: false,
    overdueAmount: 0, overdueCount: 0, monthAmount: 0, monthCount: 0 };
  if (!isCreditStarted(credit) || isCreditClosed(credit, plan)) return idle;

  const nextIndex = Math.min(Number(credit.paidMonths || 0), Math.max(0, plan.installments.length - 1));
  const scheduled = plan.installments[nextIndex] || plan.installments[0] || null;
  const due = credit.next && credit.next !== "—" ? credit.next : scheduled?.due;
  const nextInstallment = scheduled ? { ...scheduled, due } : null;
  const dueDate = parsePaymentDate(due);
  const todayValue = todayIso();
  const today = parsePaymentDate(todayValue);
  const dayDelta = dueDate && today ? daysBetween(dueDate, today) : 0;
  const statusOverdue = normalize(credit.status).includes("gecik");
  const summary = getCreditDueSummary(plan, todayValue);

  return {
    nextInstallment,
    dueDate,
    daysOverdue: Math.max(0, dayDelta),
    isDueToday: Boolean(dueDate && today && dayDelta === 0),
    isOverdue: Boolean((dueDate && today && dayDelta > 0) || statusOverdue || summary.overdueCount > 0),
    ...summary,
  };
}

export function getCreditSourceLabel(credit) {
  if (credit.openingBalance) return "Başlanğıc qalıq";
  return credit.salesSource || credit.orderId ? "Satışdan gələn" : "Manual kredit";
}

export function getCreditPaidTotal(plan) {
  return Math.max(0, Number(plan.total || 0) - Number(plan.balance || 0));
}

export function getCreditRemainingMonths(plan) {
  return (plan.installments || []).filter((installment) => Number(installment.amount || 0) > 0).length;
}

export function getCreditDebtFormula(item) {
  if (!isCreditStarted(item.credit)) {
    const requiredInitial = Math.max(
      0,
      Number(item.credit.requiredInitial ?? item.credit.initialPayment ?? 0),
    );
    const initialPaid = Math.max(0, Number(item.credit.initialPaid ?? 0));
    return {
      total: Number(item.plan.total || 0),
      paid: initialPaid,
      balance: Math.max(0, Number(item.plan.total || 0) - initialPaid),
      remainingMonths: Number(item.plan.months || 0),
      nextAmount: 0,
      phase: "initial",
      requiredInitial,
      initialPaid,
      remainingInitial: Math.max(0, requiredInitial - initialPaid),
    };
  }

  const paidTotal = getCreditPaidTotal(item.plan);
  return {
    total: Number(item.plan.total || 0),
    paid: paidTotal,
    balance: Number(item.plan.balance || 0),
    remainingMonths: getCreditRemainingMonths(item.plan),
    nextAmount: Number(item.paymentState.nextInstallment?.amount || 0),
    phase: "installment",
  };
}

export function getCreditRiskLabel(item) {
  if (!isCreditStarted(item.credit)) return "Başlanma gözləyir";
  if (item.paymentState.isOverdue) return `${item.paymentState.daysOverdue} gün gecikib`;
  if (item.paymentState.isDueToday) return "Bu gün yığım";
  if (isCreditClosed(item.credit, item.plan)) return "Tamamlanıb";
  return "Aktiv izləmə";
}

export function matchesCreditDashboardFilter(item, filter) {
  if (filter === "Bu günə olan ödənişlər") return item.paymentState.isDueToday;
  if (filter === "Gecikən ödənişlər") return item.paymentState.isOverdue;
  if (filter === "Aktiv") return normalize(item.credit.status).includes("aktiv") && !isCreditClosed(item.credit, item.plan);
  if (filter === "Tamamlanan") return isCreditClosed(item.credit, item.plan);
  if (filter === "Satışdan gələn") return getCreditSourceLabel(item.credit) === "Satışdan gələn";
  if (filter === "Yüksək qalıq") return Number(item.plan.balance || 0) >= 3000;
  return true;
}

export function matchesCreditSourceFilter(item, sourceFilter) {
  return sourceFilter === "Bütün mənbələr" || getCreditSourceLabel(item.credit) === sourceFilter;
}

export const monthNamesAz = [
  "Yanvar",
  "Fevral",
  "Mart",
  "Aprel",
  "May",
  "İyun",
  "İyul",
  "Avqust",
  "Sentyabr",
  "Oktyabr",
  "Noyabr",
  "Dekabr",
];

export function getCreditRowDate(item) {
  return parsePaymentDate(item.paymentState.nextInstallment?.due || item.credit.next || item.credit.date);
}

export function matchesCreditManagementFilter(item, filter) {
  if (filter === "Başlanmamış") return !isCreditStarted(item.credit) && !isCreditClosed(item.credit, item.plan);
  if (filter === "Aktiv") return isCreditStarted(item.credit) && !isCreditClosed(item.credit, item.plan);
  if (filter === "Gözləyən") {
    return (
      !item.paymentState.isOverdue &&
      !item.paymentState.isDueToday &&
      !isCreditClosed(item.credit, item.plan)
    );
  }
  if (filter === "Gecikmiş") return item.paymentState.isOverdue;
  if (filter === "Bağlanmış") return isCreditClosed(item.credit, item.plan);
  if (filter === "Bugünkü") return item.paymentState.isDueToday;
  if (filter === "Cari ay") {
    const date = getCreditRowDate(item);
    const today = parsePaymentDate(todayIso());
    return Boolean(date && today && date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth());
  }
  return true;
}

export function matchesCreditSearch(item, query) {
  if (!query.trim()) return true;
  const q = foldSearchText(query);
  const credit = item.credit;
  return foldSearchText([
    credit.id,
    credit.customer,
    credit.fin,
    credit.contractId,
    credit.product,
    credit.device,
    credit.orderId,
    credit.warehouseName,
  ].join(" ")).includes(q);
}

export function getCreditInitials(name = "") {
  return String(name || "?")
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toLocaleUpperCase("az-AZ");
}

export function getCreditManagementStatus(item) {
  if (isCreditClosed(item.credit, item.plan)) return "Bağlanmış";
  if (!isCreditStarted(item.credit)) return "Başlanmamış";
  if (item.paymentState.isOverdue) return `${item.paymentState.daysOverdue} gün gecikib`;
  if (item.paymentState.isDueToday) return "Bugünkü ödəniş";
  return item.credit.status || "Aktiv";
}

export function applyCreditPrincipalPayment(credit, principalAmount) {
  const plan = getCreditDisplayPlan(credit);
  const requestedPrincipal = Math.max(0, round2(Number(principalAmount || 0)));
  const appliedPrincipal = Math.min(requestedPrincipal, plan.balance);
  let remainingPrincipal = appliedPrincipal;
  const startIndex = Math.min(Number(credit.paidMonths || 0), Math.max(0, plan.installments.length - 1));
  const currentDueBefore = Number(plan.installments[startIndex]?.amount || 0);
  const installments = plan.installments.map((installment, index) => ({
    ...installment,
    amount: index < startIndex ? 0 : Number(installment.amount || 0),
  }));

  for (let index = startIndex; index < installments.length && remainingPrincipal > 0; index += 1) {
    const dueAmount = Number(installments[index].amount || 0);
    const appliedToMonth = Math.min(dueAmount, remainingPrincipal);
    installments[index] = {
      ...installments[index],
      amount: Math.max(0, round2(dueAmount - appliedToMonth)),
    };
    remainingPrincipal = round2(remainingPrincipal - appliedToMonth);
  }

  const nextIndex = installments.findIndex((installment) => Number(installment.amount || 0) > 0);
  const nextInstallment = nextIndex >= 0 ? installments[nextIndex] : null;
  const nextBalance = Math.max(0, round2(plan.balance - appliedPrincipal));
  const extraPrincipal = Math.max(0, round2(appliedPrincipal - currentDueBefore));

  return {
    appliedPrincipal,
    currentDueBefore,
    extraPrincipal,
    installments,
    nextBalance,
    nextPaidMonths: nextIndex >= 0 ? nextIndex : plan.months,
    nextDue: nextInstallment?.due || "—",
    nextMonthly: nextInstallment?.amount || 0,
    status: nextBalance <= 0 ? "Tamamlandı" : "Aktiv",
  };
}

export function getReceivableClosureAmount(row) {
  return Math.max(0, Number(row?.amount || 0));
}


