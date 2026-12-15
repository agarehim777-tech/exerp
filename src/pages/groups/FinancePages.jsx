// Cashbook, invoicing, accounting, credit, receivable, vendor, procurement, HR, KPI, bonus, production,
// contract, project and report pages, moved from App.jsx.
// App.jsx renders this with the values the pages need; add or change these pages' props here.
import { AccountingPageV2, BonusesPage, CashbookPage, ContractsPage, CreditsPage, HrPage, KpiPage, ProcurementPage, ProductionLedgerPage, ProjectsPage, ReceivablesPage, ReportsPage, SalesInvoicesPage } from "../../config/lazyPages.js";
import { kpiPeriodView } from "../../services/financialSettlement.js";
import { currentBusinessDate } from "../../shared/lib/appDomain.jsx";
import { buildExecutiveInsights, buildReportPackage } from "../../shared/lib/appHelpers.jsx";

export function FinancePages({ active, runAccountingAction, activeKpiPeriod, approvePurchaseOrder, can, createPurchaseOrder, creditRecords, dbOrdersError, dbOrdersLoading, exportReport, filtered, invoiceRows, kpiAccountId, kpiEmployeeRows, kpiLedger, kpiTargetRows, openDepartmentCreator, openEmployeeDelete, openEmployeeEditor, openLinkedSalesOrder, openVacancyCreator, openVendorDelete, payCreditInitial, productionRows, projectReport = undefined, receiveCreditPayment, refreshDbOrders, runKpiPeriodAction, salesBonusRows, periodBonusRows = salesBonusRows, selectedKpiPeriod, sendCreditSms, setKpiAccountId, setModal, setSelectedKpiPeriod, startCredit, state, updateCreditPaymentDate, updateEmployeeDocuments, updateEmployeeStructure, updateLeaveRequestStatus }) {
  return (
    <>
          {active === "cashbook" && <CashbookPage />}
          {active === "ar-invoices" && <SalesInvoicesPage onOpenSalesOrder={openLinkedSalesOrder} />}
          {active === "accounting" && <AccountingPageV2 onExportJournal={can("accounting.manage") ? runAccountingAction : undefined} />}
          {active === "fixed-assets" && <AccountingPageV2 initialTab="fixed-assets" onExportJournal={can("accounting.manage") ? runAccountingAction : undefined} />}
          {active === "credits" && (
            <CreditsPage
              credits={filtered.credits}
              loading={dbOrdersLoading}
              error={dbOrdersError}
              onRefresh={refreshDbOrders}
              sendCreditSms={sendCreditSms}
              onUpdatePaymentDate={can("credits.manage") ? updateCreditPaymentDate : undefined}
              onReceivePayment={receiveCreditPayment}
              onStartCredit={startCredit}
              onPayCreditInitial={payCreditInitial}
              onCreateCredit={() => setModal({ type: "sales", presetPaymentMethod: "Kredit" })}
              onOpenSalesOrder={openLinkedSalesOrder}
            />
          )}
          {active === "receivables" && (
            <ReceivablesPage
              onOpenSalesOrder={openLinkedSalesOrder}
            />
          )}
          {active === "procurement" && <ProcurementPage />}
          {active === "hr" && (
            <HrPage
              employees={filtered.employees}
              allEmployees={state.employees}
              departments={state.departments || []}
              leaveRequests={state.leaveRequests || []}
              vacancies={state.vacancies || []}
              onUpdateEmployeeStructure={updateEmployeeStructure}
              onEditEmployee={openEmployeeEditor}
              onDeleteEmployee={openEmployeeDelete}
              onCreateDepartment={openDepartmentCreator}
              onCreateVacancy={openVacancyCreator}
              onUpdateLeaveStatus={updateLeaveRequestStatus}
              onUpdateEmployeeDocuments={updateEmployeeDocuments}
            />
          )}
          {active === "kpi" && (
            <KpiPage
              employees={state.employees}
              salesBonuses={periodBonusRows}
              targetRows={kpiTargetRows}
              employeeRows={kpiEmployeeRows}
              activePeriod={activeKpiPeriod}
              periods={(kpiLedger.data?.periods || []).map(kpiPeriodView)}
              payouts={(kpiLedger.data?.periods || []).filter(row => row.status === 'paid').map(row => ({ id: row.id, period: row.period.slice(0, 7), amount: Number(row.payout_amount), at: row.paid_at, expenseId: row.expense_id }))}
              period={selectedKpiPeriod}
              onSelectPeriod={setSelectedKpiPeriod}
              accounts={kpiLedger.data?.accounts || []}
              accountId={kpiAccountId}
              onSelectAccount={setKpiAccountId}
              busy={kpiLedger.busy || !kpiLedger.ready}
              error={kpiLedger.error}
              onRetry={() => kpiLedger.refresh().catch(() => {})}
              onRunPeriodAction={runKpiPeriodAction}
            />
          )}
          {active === "bonuses" && <BonusesPage salesBonuses={salesBonusRows} />}
          {active === "production" && <ProductionLedgerPage />}
          {active === "contracts" && (
            <ContractsPage
              contracts={filtered.contracts}
              orders={state.orders || []}
              customers={state.customers || []}
              onExport={(contract) => setModal({ type: "contractPrint", contract })}
            />
          )}
          {active === "projects" && <ProjectsPage projects={filtered.projects} snapshot={state.projectRoiSnapshot} report={projectReport} />}
          {active === "reports" && (
            <ReportsPage
              orders={state.orders}
              credits={creditRecords}
              vendors={state.vendors}
              employees={state.employees}
              expenses={state.expenses}
              warehouseStock={state.warehouseStock}
              warehouses={state.warehouses}
              products={state.products || []}
              purchaseOrders={state.purchaseOrders || []}
              productionPlans={productionRows}
              invoices={invoiceRows}
              exports={state.reportExports || []}
              onExport={exportReport}
              canExport={can("reports.export")}
              snapshotDate={currentBusinessDate}
              buildExecutiveInsights={buildExecutiveInsights}
              buildReportPackage={buildReportPackage}
            />
          )}
    </>
  );
}
