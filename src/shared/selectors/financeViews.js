import { useMemo } from "react";
import { buildHrEmployeeRecords } from "../lib/appDomain.jsx";
import { isCancelledOrder } from "../lib/salesDomain.ts";
import { buildAccountingData, buildCurrencyExposureRows, buildInvoiceRows, buildPayrollTaxCalculatorRows, buildReceivableRows, buildTaxCalendarRows, buildTodayActionRows } from "../lib/appHelpers.jsx";

// Receivables, invoices, accounting, tax and currency views derived from the tenant snapshot.
export function useFinanceViews({ state, creditRecords }) {
  // A cancelled sale is no receivable, invoice, sale or currency exposure; it only stays in the sales list.
  const activeOrders = useMemo(() => (state.orders || []).filter((order) => !isCancelledOrder(order)), [state.orders]);
  const receivableRows = useMemo(
    () =>
      buildReceivableRows({
        customers: state.customers,
        orders: activeOrders,
        credits: creditRecords,
        vendors: state.vendors,
        purchaseOrders: state.purchaseOrders || [],
      }),
    [state.customers, activeOrders, creditRecords, state.vendors, state.purchaseOrders],
  );
  const invoiceRows = useMemo(
    () =>
      buildInvoiceRows({
        orders: activeOrders,
        settings: state.settings,
        invoiceSettings: state.invoiceSettings,
      }),
    [activeOrders, state.settings, state.invoiceSettings],
  );
  const payrollTaxRows = useMemo(
    () => buildPayrollTaxCalculatorRows(buildHrEmployeeRecords(state.employees)),
    [state.employees],
  );
  const accountingData = useMemo(
    () =>
      buildAccountingData({
        orders: activeOrders,
        expenses: state.expenses,
        credits: creditRecords,
        stock: state.stock,
        invoices: invoiceRows,
      }),
    [activeOrders, state.expenses, creditRecords, state.stock, invoiceRows],
  );
  const taxCalendarRows = useMemo(
    () =>
      buildTaxCalendarRows({
        taxCalendar: state.taxCalendar || [],
        invoices: invoiceRows,
        payrollTaxRows,
        accounting: accountingData,
      }),
    [state.taxCalendar, invoiceRows, payrollTaxRows, accountingData],
  );
  const currencyExposureRows = useMemo(
    () =>
      buildCurrencyExposureRows({
        currencyRates: state.currencyRates || [],
        orders: activeOrders,
        credits: creditRecords,
      }),
    [state.currencyRates, activeOrders, creditRecords],
  );
  const todayActionRows = useMemo(
    () =>
      buildTodayActionRows({
        credits: creditRecords,
        orders: activeOrders,
        expenses: state.expenses,
        stock: state.stock,
        products: state.products || [],
        invoices: invoiceRows,
        taxRows: taxCalendarRows,
      }),
    [creditRecords, activeOrders, state.expenses, state.stock, state.products, invoiceRows, taxCalendarRows],
  );
  return { receivableRows, invoiceRows, payrollTaxRows, accountingData, taxCalendarRows, currencyExposureRows, todayActionRows };
}
