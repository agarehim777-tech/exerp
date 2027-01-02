import { createVendorRegistryActions } from "./shared/state/vendorRegistryActions.js";
import { createWarehouseActions } from "./shared/state/warehouseActions.js";
import { createProductCatalogActions } from "./shared/state/productCatalogActions.js";
import { createRecordCreationActions } from "./shared/state/recordCreationActions.js";
import { useEffect, useMemo, useState, useCallback, Suspense } from "react";
import { useModuleNavigation } from "./shared/hooks/useModuleNavigation";
import { useToasts } from "./shared/hooks/useToasts";
import { useAuth } from "./auth/AuthProvider.jsx";
import { supabase } from "./integrations/supabase/client";
import { useCustomers } from "./shared/hooks/useCustomers.js";
import { useProducts } from "./shared/hooks/useProducts.js";
import { useOrders } from "./shared/hooks/useOrders.js";
import { useStock } from "./shared/hooks/useStock.js";
import { readSaleStockShortages } from "./services/inventoryRead.js";
import { useTenantUiPersistence } from "./shared/hooks/useTenantUiPersistence.js";
import { useExpensesSync } from "./shared/hooks/useExpensesSync.js";
import { useKpiLedger } from "./shared/hooks/useFinancialSettlement.js";
import { useSalesBonusLedger } from "./shared/hooks/useSalesBonusLedger.js";
import { useDayChangeReload } from "./shared/hooks/useDayChangeReload.ts";
import { useCollectionSync } from "./shared/hooks/useCollectionSync.js";
import { useDbReadBridge } from "./shared/hooks/useDbReadBridge.js";
import { useKpiViews } from "./shared/selectors/kpiViews.js";
import { useFinanceViews } from "./shared/selectors/financeViews.js";
import { useOperationsViews } from "./shared/selectors/operationsViews.js";
import { useProjectSales } from "./modules/projects/useProjectSales.ts";
import { useProjectCatalog } from "./modules/projects/useProjectCatalog.ts";
import { createProject } from "./modules/projects/projectRepository.ts";
import { expenseStatusToCode } from "./shared/lib/expenseStatus.ts";
import { isProjectRoiCurrency } from "./shared/lib/projectHelpers.ts";
import { useIntegrationViews } from "./shared/selectors/integrationViews.js";
import { useMessagingViews } from "./shared/selectors/messagingViews.js";
import { useMessageDirectory } from "./shared/hooks/useMessageDirectory.ts";
import { useSystemReports } from "./shared/selectors/systemReports.js";
import { useCashAccountCount } from "./shared/hooks/useCashAccountCount.js";
import { useAuditServerSync } from "./shared/hooks/useAuditServerSync.ts";
import { useRemoteApiSession } from "./shared/hooks/useRemoteApiSession.ts";
import { getCreateAudit } from "./shared/lib/createAudit.ts";
import { useFilteredRows } from "./shared/selectors/filteredRows.ts";
import { createAppGuards } from "./shared/state/appGuards.ts";
import { createPageHeaderAction } from "./shared/state/pageHeaderAction.ts";
import { createUserAdminActions } from "./shared/state/userAdminActions.js";
import { createHrActions } from "./shared/state/hrActions.js";
import { createSalesOrderActions } from "./shared/state/salesOrderActions.js";
import { createPurchaseOrderActions } from "./shared/state/purchaseOrderActions.js";
import { createSettingsActions } from "./shared/state/settingsActions.js";
import { createModuleActions } from "./shared/state/moduleActions.js";
import { createCreditActions } from "./shared/state/creditActions.js";
import { createMessagingActions } from "./shared/state/messagingActions.js";
import { appConfirm } from "./shared/ui/dialogService.js";
import { Skeleton } from "./shared/ui/Skeleton.tsx";
const syncedCollections = ["employees", "departments", "leaveRequests", "vacancies", "contracts", "supportTickets", "conversations", "notifications", "notificationSendLog", "productionPlans", "knowledgeBase", "taxCalendar", "currencyRates", "apiWebhookLogs", "reportExports", "receivableClosures"];
import { useGitHubSync } from "./shared/hooks/useGitHubSync.js";
import { dbOrderToLegacy, openingCreditToLegacyOrder } from "./shared/adapters/erpShape.js";
import { usePermissions } from "./shared/hooks/usePermissions.js";
import { useEmployeeDirectory } from "./shared/hooks/useEmployeeDirectory.ts";
import {
  BarChart3,
  Bell,
  Boxes,
  Building2,
  CalendarClock,
  Check,
  ChevronRight,
  ChevronDown,
  CircleAlert,
  CreditCard,
  Database,
  Download,
  Eye,
  FileText,
  Filter,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  SlidersHorizontal,
  TrendingUp,
  Trash2,
  Truck,
  Upload,
  UserCog,
  Users,
  Wallet,
  Warehouse,
  X,
} from "lucide-react";
import {
  initialState,
  navItems,
} from "./data.js";
import { pageMeta } from "./config/page-meta.js";
import { PageHeader, Sidebar, Topbar } from "./components/AppShell.jsx";
import { CompanyModulePicker, LoginScreen, PasswordChangeScreen } from "./components/AuthScreens.jsx";
import { FloatingAssistant } from "./config/lazyPages.js";
import {
  logoutRemote,
  remoteApiEnabled,
  setRemoteToken,
} from "./remote-api.js";
import {
  AvatarLine,
  EmptyState,
  MetricCard,
  Panel,
  PanelHeader,
  ProgressRow,
  SimpleTable as DataTable,
  StatusBadge,
  TextField as Field,
  TwoLine,
} from "./shared/ui/primitives.tsx";
import { normalize } from "./services/format.js";
import { useTenantRequestScope } from './shared/hooks/useTenantRequestScope.js';
import { createIdempotencyKey } from "./services/coreOperations.js";
import {
  formatPaymentDate,
  parsePaymentDate,
  toLocalIsoDate,
} from "./services/date.js";
import {
  defaultRoles,
} from "./services/permissions.js";
import {
  appendAudit,
  localDbBaselineVersion,
  localDbKey,
  localDbSchemaVersion,
} from "./services/persistence.js";

import { serializeOrderNotes } from "./shared/utils/orderNotes.js";
import { describeStockError, isStockShortageError } from "./shared/lib/stockErrors.js";
import { resolveOrderCustomer } from "./shared/lib/orderCustomer.js";
import { withoutDbBackedData } from "./shared/state/tenantPersistence.js";
import { importWarehouseStockAtomic } from "./services/warehouseImport.js";

import { currentBusinessDate, getEmployeeKey, getKpiPeriodKey } from "./shared/lib/appDomain.jsx";
import { OrderProductLines, baseDeliveryDate, getDeliveryPlan, getDeliveryStockCheck, isDeliveryQueueOrder, summarizeOrderProducts } from "./modules/warehouse/deliveryDomain.jsx";
import { isPurchaseOrderOpen } from "./shared/lib/appDomain.jsx";
import { Toggle, getActiveRole, getAvailableQuantity, getFreeQuantity, getVendorKey, normalizeVendor } from "./shared/lib/appDomain.jsx";

import {
  applyCreditPrincipalPayment,
  buildCreditPlan,
  getCreditDebtFormula,
  getCreditDisplayPlan,
  getCreditInitials,
  getCreditManagementStatus,
  getCreditPaidTotal,
  getCreditPaymentState,
  getCreditRowDate,
  getCreditSourceLabel,
  getReceivableClosureAmount,
  isCreditClosed,
  matchesCreditManagementFilter,
  matchesCreditSearch,
  matchesCreditSourceFilter,
  monthNamesAz,
} from "./shared/lib/credit.js";
export {
  applyCreditPrincipalPayment,
  buildCreditPlan,
  getCreditDebtFormula,
  getCreditDisplayPlan,
  getCreditInitials,
  getCreditManagementStatus,
  getCreditPaidTotal,
  getCreditPaymentState,
  getCreditRowDate,
  getCreditSourceLabel,
  getReceivableClosureAmount,
  isCreditClosed,
  matchesCreditManagementFilter,
  matchesCreditSearch,
  matchesCreditSourceFilter,
  monthNamesAz,
};



import {
  buildAllCreditRecords,
  buildSellerBonusRows,
  buildQuantityMap,
  ensureStockItemSerials,
  updateSerialStatuses,
  adjustStockRows,
  nextContractNumber,
  nextSalesOrderNumber,
  hydrateState,
  getCurrentUser,
  addStockToRows,
  canAccessNavItem,
  getPageActionPermission,
  hasPageAction,
} from "./shared/lib/appHelpers.jsx";
import { dbRoleInfo } from "./shared/lib/dbRole.ts";
import { useAssistantAccess } from "./modules/assistant/useAssistantAccess";

import { SystemPages } from "./pages/groups/SystemPages.jsx";
import { SalesPages } from "./pages/groups/SalesPages.jsx";
import { FinancePages } from "./pages/groups/FinancePages.jsx";

function App() {

  const [state, setState] = useState(() => hydrateState(withoutDbBackedData(initialState)));
  const [authError, setAuthError] = useState("");
  const { activeTenantId, isPlatformAdmin, user: authUser, signOut, accessRevision } = useAuth();
  const { begin: beginTenantRequest } = useTenantRequestScope(activeTenantId);
  const { customers: dbCustomers, loaded: dbCustomersLoaded, refresh: refreshDbCustomers, create: createDbCustomer } = useCustomers(activeTenantId);
  const { products: dbProducts, loaded: dbProductsLoaded, refresh: refreshDbProducts, create: createDbProduct, update: updateDbProduct, remove: deleteDbProduct, uploadImage: uploadDbProductImage, removeImage: removeDbProductImage } = useProducts(activeTenantId);
  const dbSales = useOrders(activeTenantId);
  const { orders: dbOrders, openingCredits: dbOpeningCredits, loaded: dbOrdersLoaded, loading: dbOrdersLoading, error: dbOrdersError, refresh: refreshDbOrders, create: createDbOrder } = dbSales;
  const dbInventory = useStock(activeTenantId);
  const refreshDbInventory = dbInventory.refresh;
  const { ready: tenantStateReady, cleared: tenantStateCleared, saveTenantSettings } = useTenantUiPersistence({
    tenantId: activeTenantId, userId: authUser?.id, state, setState, hydrateState,
    localKey: localDbKey, schemaVersion: localDbSchemaVersion,
    onWarning: useCallback((error) => console.warn('[tenant-ui-state]', error), []),
    onError: useCallback(() => setAuthError('UI sazlamaları serverdə saxlanmadı.'), []),
  });

  const expenseSync = useExpensesSync({
    tenantId: activeTenantId,
    ready: tenantStateReady,
    expenses: state.expenses,
    setState,
    onError: useCallback((error) => console.error('[expenses-sync]', error), []),
  });

  const collectionSync = useCollectionSync({
    tenantId: activeTenantId,
    ready: tenantStateCleared,
    collections: syncedCollections,
    state,
    setState,
    onError: useCallback((error) => console.error('[collection-sync]', error), []),
  });


  useDbReadBridge({
    tenantId: activeTenantId, ready: tenantStateReady,
    customers: dbCustomers, products: dbProducts, orders: dbOrders,
    customersLoaded: dbCustomersLoaded, productsLoaded: dbProductsLoaded,
    ordersLoaded: dbOrdersLoaded, inventory: dbInventory, setState,
  });

  const { active, setActive, navigate } = useModuleNavigation();


  const [query, setQuery] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const [modal, setModal] = useState(null);
  useEffect(() => {
    if (['sales', 'warehouseImport'].includes(modal?.type) && activeTenantId) {
      refreshDbCustomers();
      refreshDbProducts();
      refreshDbInventory();
    }
  }, [modal?.type, activeTenantId, refreshDbCustomers, refreshDbProducts, refreshDbInventory]);
  const { toasts, notify } = useToasts();
  useDayChangeReload();
  const [selectedKpiPeriod, setSelectedKpiPeriod] = useState(getKpiPeriodKey);
  const [kpiAccountId, setKpiAccountId] = useState("");
  const kpiLedger = useKpiLedger(active === "kpi" ? activeTenantId : null);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState("all");
  const [notificationFilter, setNotificationFilter] = useState("Cəmi");
  const [conversationId, setConversationId] = useState("c1");
  const [draftMessage, setDraftMessage] = useState("");
  const [selectedSupportTicketId, setSelectedSupportTicketId] = useState("");

  const creditSourceOrders = useMemo(
    // Opening-balance credits (no sale order) are read next to the orders and mapped the same way.
    () => [...dbOrders.map(dbOrderToLegacy), ...dbOpeningCredits.map(openingCreditToLegacyOrder)],
    [dbOrders, dbOpeningCredits],
  );
  // After an opening-balance import the customer list and the credit portfolio are read again.
  const onOpeningImported = useCallback(() => { refreshDbCustomers(); refreshDbOrders(); }, [refreshDbCustomers, refreshDbOrders]);
  const creditRecords = useMemo(
    // Credits come only from credit_contracts (via the orders read); the browser credits list was retired.
    () => buildAllCreditRecords(creditSourceOrders, []),
    [creditSourceOrders],
  );
  const bonusLedger = useSalesBonusLedger(activeTenantId);
  const { salesBonusRows, periodBonusRows, kpiEmployeeRows, kpiTargetRows, activeKpiPeriod } = useKpiViews({ state, selectedKpiPeriod, kpiLedger, bonusLedger });
  const legacyCurrentUser = useMemo(() => getCurrentUser(state.settings), [state.settings]);
  const { matrix: dbMatrix, can: dbCan, role: dbRole, loading: dbPermissionsLoading } = usePermissions();
  const directory = useEmployeeDirectory(activeTenantId, !dbPermissionsLoading && Boolean(dbRole) && !dbCan("hr", "view"));
  const salesUsers = useMemo(() => {
    const byName = new Map();
    [...(state.employees || []), ...directory]
      .filter((employee) => normalize(employee.department) === normalize("Satış"))
      .forEach((employee) => byName.set(normalize(employee.name), employee));
    (state.settings?.users || [])
      .filter((user) => {
        const role = normalize(user.role);
        return user.status !== "Bloklanıb" && (role.includes("satış") || role.includes("satıcı") || role.includes("sales"));
      })
      .forEach((user) => {
        const key = normalize(user.name);
        if (!key || byName.has(key)) return;
        byName.set(key, {
          id: user.id,
          name: user.name,
          email: user.email,
          department: "Satış",
          position: user.role,
          source: "Sistem istifadəçisi",
        });
      });
    return [...byName.values()];
  }, [state.employees, directory, state.settings?.users]);
  const assistant = useAssistantAccess(activeTenantId, authUser?.id, dbRole, !dbPermissionsLoading && !!dbMatrix?.assistant?.view, accessRevision);
  // The signed-in user and their database role are the identity; the legacy snapshot user/role is only used
  // in the demo/self-hosted mode without Supabase auth.
  const activeRoleInfo = useMemo(() => (dbRole ? dbRoleInfo(dbRole) : getActiveRole(state.settings)), [dbRole, state.settings]);
  const currentUser = useMemo(() => {
    if (!authUser) return legacyCurrentUser;
    const email = authUser.email || "";
    return {
      id: authUser.id,
      name: authUser.user_metadata?.full_name || email.split("@")[0] || "İstifadəçi",
      email,
      role: dbRole || "authenticated",
      status: "Aktiv",
    };
  }, [legacyCurrentUser, authUser, dbRole]);
  const visibleNavItems = useMemo(
    () => navItems.filter((item) => {
      // "Şirkətlər" (platform) is only for super-admins
      if (item.id === "platform") return isPlatformAdmin;
      if (item.id === "roles") return dbRole === "owner" || dbRole === "admin";
      // A menu shortcut opens a tab of another screen, so it follows that screen's access.
      const screen = item.shortcutOf || item.id;
      if (screen === "assistant") return assistant.allowed;
      // The database role decides what a signed-in member sees; legacy settings only without one.
      if (dbRole) return dbCan(screen, "view");
      if (isPlatformAdmin) return true;
      return canAccessNavItem(state.settings, screen);
    }),
    [assistant.allowed, state.settings, dbRole, dbCan, isPlatformAdmin],
  );

  const { receivableRows, invoiceRows, accountingData, taxCalendarRows, currencyExposureRows, todayActionRows } = useFinanceViews({ state, creditRecords });
  const projectSales = useProjectSales(active === "projects" ? activeTenantId : null);
  const projectCatalog = useProjectCatalog(active === "projects" ? activeTenantId : null);
  const { projectRoiRows, productionRows } = useOperationsViews({ state, projects: projectCatalog.projects, projectOrders: projectSales.orders });
  const projectReportError = projectCatalog.error || projectSales.error || expenseSync.phase === "error";
  const projectReportLoading = projectCatalog.loading || projectSales.loading || expenseSync.phase === "idle" || expenseSync.phase === "loading";
  const excludedProjectCurrencies = projectSales.orders.some(order => !isProjectRoiCurrency(order)) ||
    state.expenses.some(expense => !isProjectRoiCurrency(expense));
  const unlinkedProjectOrders = projectSales.orders.filter(order => isProjectRoiCurrency(order) && !order.projectId).length;
  const unlinkedProjectExpenses = state.expenses.filter(expense => isProjectRoiCurrency(expense) && !expense.projectId &&
    !["cancelled", "rejected"].includes(expenseStatusToCode(expense.status))).length;
  const { notificationProviderRows, notificationAutomationRows, apiWebhookRows, apiSecretRows } = useIntegrationViews({ state, creditRecords, invoiceRows });
  const { messageConversations, messageContextOptions } = useMessagingViews({ state, creditRecords });
  const messageDirectory = useMessageDirectory(activeTenantId, authUser?.id, active === "messages" && dbCan("messages", "edit"));
  const auditServerSyncedAt = useAuditServerSync({ activeRoleInfo, activeTenantId, authUser, state });
  const cashAccountCount = useCashAccountCount(activeTenantId);
  const { onboardingRows, integrityReport, goLiveReport, productionHardeningReport, helpModuleGuides, helpArticles } = useSystemReports({ state, creditRecords, cashAccountCount, apiWebhookRows, apiSecretRows, notificationProviderRows, auditServerSynced: Boolean(auditServerSyncedAt) });

  useEffect(() => {
    if (Number(state.dbMeta?.baselineVersion || 0) >= localDbBaselineVersion) return;
    setState(hydrateState(initialState));
  }, [state.dbMeta?.baselineVersion]);

  const { remoteAuthStatus, setRemoteAuthStatus, remoteUser, setRemoteUser, loginWithPassword } = useRemoteApiSession({
    activeTenantId, authUser, notify, setAuthError, setState, state, tenantStateReady,
  });


  useEffect(() => {
    window.scrollTo({ top: 0, left: 0 });
  }, [active]);

  useEffect(() => {
    if (!currentUser) return;
    if (dbPermissionsLoading || !tenantStateReady || (active === "assistant" && assistant.pending)) return;
    if (visibleNavItems.some((item) => item.id === active)) return;
    setActive(visibleNavItems[0]?.id || "dashboard");
  }, [active, assistant.pending, currentUser, dbPermissionsLoading, tenantStateReady, visibleNavItems, setActive]);

  const filtered = useFilteredRows({
    accountingData, apiWebhookRows, creditRecords, currencyExposureRows, invoiceRows, messageConversations, productionRows, projectRoiRows, query, receivableRows, state, taxCalendarRows,
  });

  const handleGitHubPush = useCallback(
    (commit) => {
      notify(`GitHub-a son push uğurlu: ${commit.sha}`, "success");
    },
    [notify]
  );

  useGitHubSync({ enabled: true, onPush: handleGitHubPush });

  const { can, requirePermission, requireSystemBackup, auditCurrentState, auditOperation, hasCreatePermission, choosePage } = createAppGuards({
    activeRoleInfo, collectionSync, dbCan, dbRole, isPlatformAdmin, notify, setActive, setMobileNav, setState, state, visibleNavItems,
  });

  function loginUser(userId) {
    const user = state.settings.users.find((item) => item.id === userId && item.status === "Aktiv");
    if (!user) {
      notify("Aktiv istifadəçi seçin.", "warning");
      return;
    }

    setState((current) =>
      appendAudit(
        {
          ...current,
          settings: {
            ...current.settings,
            sessionUserId: user.id,
            currentRole: user.role,
          },
        },
        {
          module: "Auth",
          action: "Giriş edildi",
          detail: `${user.name} · ${user.role}`,
          role: user.role,
        },
      ),
    );
    notify(`${user.name} kimi giriş edildi.`);
  }

  async function logoutUser() {
    const userName = currentUser?.name || "İstifadəçi";
    try {
      if (remoteApiEnabled) {
        await logoutRemote().catch(() => undefined);
        setRemoteToken("");
        setRemoteUser(null);
        setRemoteAuthStatus("signedOut");
      }
      await signOut();
      setState((current) =>
        appendAudit(
          {
            ...current,
            settings: {
              ...current.settings,
              sessionUserId: null,
            },
          },
          {
            module: "Auth",
            action: "Çıxış edildi",
            detail: userName,
            role: activeRoleInfo?.name || "System",
          },
        ),
      );
      navigate("/login", { replace: true });
    } catch (error) {
      notify(error instanceof Error ? `Çıxış alınmadı: ${error.message}` : "Çıxış alınmadı. Yenidən cəhd edin.");
    }
  }

  const { createUser, updateUserStatus, updateUserProfile, applyDefaultUserPermissions, toggleUserModuleAccess, updateUserRole } = createUserAdminActions({
    state, setState, notify, requirePermission, auditCurrentState, activeRoleInfo, currentUser,
  });

  const { getActionStamp, runInvoiceAction, runAccountingAction, runReceivableSyncAction, exportReport, runProjectsExportAction, runProductionAction, syncHrWorkflow, runSupportAction, runHelpAction, runOnboardingAction, rotateApiSecret, runApiAction, runNotificationDispatchAction, runKpiPeriodAction } = createModuleActions({
    accountingData, activeKpiPeriod, activeRoleInfo, activeTenantId, apiWebhookRows, auditCurrentState, auditOperation, beginTenantRequest, choosePage, creditRecords, currentUser, helpModuleGuides, invoiceRows, kpiAccountId, kpiLedger, notify, onboardingRows, projectRoiRows, receivableRows, requirePermission,
    // selectMessageThread comes from createMessagingActions further down, which itself needs
    // getActionStamp from here. It is only called from a click
    // handler, so a wrapper that looks it up at call time breaks the cycle.
    selectMessageThread: (...args) => selectMessageThread(...args),
    selectedKpiPeriod, setSelectedSupportTicketId, setState, state, todayActionRows,
  });

  const { createRecord } = createRecordCreationActions({ activeTenantId, adjustStockRows, appConfirm, auditCurrentState, auditOperation, beginTenantRequest, buildCreditPlan, buildQuantityMap, buildSellerBonusRows, createDbCustomer, createDbOrder, createDbProduct, createIdempotencyKey, creditRecords, currentBusinessDate, dbCustomers, dbOrders, dbProducts, describeStockError, getCreateAudit, getEmployeeKey, getFreeQuantity, hasCreatePermission, isStockShortageError, nextContractNumber, nextSalesOrderNumber, normalize, normalizeVendor, notify, readSaleStockShortages, resolveOrderCustomer, serializeOrderNotes, setModal, setSelectedWarehouseId, setState, state, toLocalIsoDate, updateSerialStatuses, uploadDbProductImage });


  const { updateVendor, deleteVendor } = createVendorRegistryActions({ auditCurrentState, getVendorKey, isPurchaseOrderOpen, normalize, normalizeVendor, notify, requirePermission, setModal, setState, state });


  

  const { updateWarehouse, recordStockIntake, importWarehouseStock, deleteWarehouse, completeWarehouseDelivery, transferWarehouseStock } = createWarehouseActions({ activeRoleInfo, activeTenantId, addStockToRows, adjustStockRows, appendAudit, auditCurrentState, auditOperation, baseDeliveryDate, beginTenantRequest, buildQuantityMap, currentUser, dbInventory, dbOrders, describeStockError, formatPaymentDate, getActiveRole, getAvailableQuantity, getDeliveryPlan, getDeliveryStockCheck, importWarehouseStockAtomic, isDeliveryQueueOrder, normalize, notify, parsePaymentDate, refreshDbOrders, refreshDbProducts, requirePermission, selectedWarehouseId, setModal, setSelectedWarehouseId, setState, state, summarizeOrderProducts, supabase, updateSerialStatuses });


  

  

  const { updateProduct, deleteProduct } = createProductCatalogActions({ activeTenantId, appConfirm, auditCurrentState, dbProducts, deleteDbProduct, ensureStockItemSerials, normalize, notify, removeDbProductImage, requirePermission, setModal, setState, state, updateDbProduct, uploadDbProductImage });


  






  


  


  


  const { openLinkedSalesOrder, openLinkedCredit, openVendorDelete } = createSalesOrderActions({
    auditOperation, creditRecords, navigate, notify, requirePermission, setMobileNav, setModal, setQuery, state,
  });

  const { updateEmployeeStructure, openEmployeeEditor, updateEmployee, openDepartmentCreator, createDepartment, updateLeaveRequestStatus, updateEmployeeDocuments, openVacancyCreator, createVacancy, openEmployeeDelete, deleteEmployee } = createHrActions({
    state, setState, setModal, notify, requirePermission, auditCurrentState, auditOperation, getActionStamp, syncHrWorkflow,
  });

  const { sendCreditSms, updateCreditPaymentDate, receiveCreditPayment, payCreditInitial, startCredit } = createCreditActions({
    activeTenantId, auditOperation, can, creditRecords, notify, refreshDbOrders, requirePermission,
  });

  const { createPurchaseOrder, approvePurchaseOrder } = createPurchaseOrderActions({
    auditCurrentState, notify, requirePermission, setState, state,
  });

  const { markAllNotificationsRead, toggleSetting, updateCompany, saveSettings, runIntegrityCheck, runGoLiveCheck, runProductionHardeningCheck, exportBackup, importBackup, changeCurrentRole } = createSettingsActions({
    activeRoleInfo, apiSecretRows, apiWebhookRows, auditCurrentState, auditOperation, auditServerSyncedAt, creditRecords, currentUser, getActionStamp, goLiveReport, integrityReport, notificationProviderRows, notify, requirePermission, requireSystemBackup, saveTenantSettings, setState, state,
  });

  const { addSupportTicketComment, updateSupportTicketStatus, openSupportConversation, openSupportTicket, openLinkedCustomer, selectMessageThread, createMessageConversation, archiveMessageConversation, deleteMessageConversation, sendMessage } = createMessagingActions({
    activeRoleInfo, auditCurrentState, auditOperation, conversationId, creditRecords, currentUser, draftMessage, getActionStamp, messageContextOptions, messageParticipantOptions: messageDirectory.options, messageAuthorId: authUser?.id, notify, requirePermission, setActive, setConversationId, setDraftMessage, setMobileNav, setQuery, setSelectedSupportTicketId, setState, state,
  });

  const { openAction } = createPageHeaderAction({
    active, exportReport, requirePermission, runAccountingAction, runApiAction, runHelpAction, runInvoiceAction, runKpiPeriodAction, runNotificationDispatchAction, runOnboardingAction, runProductionAction,
    runProjectsExportAction: () => {
      if (projectReportError || projectReportLoading || !activeTenantId) {
        notify("Layihə məlumatları tam yüklənməyib.", "warning");
        return;
      }
      if (!projectRoiRows.length) {
        notify("İxrac üçün layihə məlumatı yoxdur.", "warning");
        return;
      }
      void runProjectsExportAction();
    },
    runReceivableSyncAction, runSupportAction, saveSettings, setModal,
  });

  if (remoteUser?.mustChangePassword && remoteAuthStatus === "signedIn") {
    return <PasswordChangeScreen user={remoteUser} onLogout={logoutUser} />;
  }

  if (!currentUser || (remoteApiEnabled && remoteAuthStatus === "checking")) {
    return (
      <>
        <LoginScreen
          users={state.settings.users || []}
          roles={state.settings.roles || defaultRoles}
          onLogin={loginUser}
          authMode={remoteApiEnabled ? "password" : "local"}
          onPasswordLogin={loginWithPassword}
          isLoading={remoteAuthStatus === "checking"}
          authError={authError}
        />
        <ToastStack toasts={toasts} />
      </>
    );
  }

  const meta = pageMeta[active];
  const pageHasHeaderAction = hasPageAction(active);
  const actionPermission = getPageActionPermission(active);
  const canPerformPageAction = pageHasHeaderAction && (active !== "hr" || collectionSync.ready) && (!actionPermission || can(actionPermission));
  const actionDeniedReason =
    active === "hr" && !collectionSync.ready ? "HR məlumatları serverdən yüklənir."
    : pageHasHeaderAction && actionPermission && !can(actionPermission)
      ? `${activeRoleInfo?.name || "Rol"}: ${meta.action} üçün icazə yoxdur.`
      : "";

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Əsas məzmuna keç</a>
      <Sidebar
        active={active}
        items={visibleNavItems}
        currentUser={currentUser}
        activeRole={activeRoleInfo}
        mobileNav={mobileNav}
        onClose={() => setMobileNav(false)}
        onSelect={choosePage}
        onLogout={logoutUser}
      />

      <div className="workspace">
        <Topbar
          query={query}
          setQuery={setQuery}
          unread={state.notifications.filter((item) => item.unread).length}
          messages={state.conversations.reduce((sum, item) => sum + item.unread, 0)}
          onMenu={() => setMobileNav(true)}
          onMessages={() => choosePage("messages")}
          onNotifications={() => choosePage("notifications")}
          currentUser={currentUser}
          activeRole={activeRoleInfo}
          users={state.settings.users || []}
          onLogin={loginUser}
          onLogout={logoutUser}
          canSwitchUser={!remoteApiEnabled && !authUser}
        >
          {assistant.allowed && active !== "assistant" && (
            <Suspense fallback={null}>
              <FloatingAssistant key={assistant.scope} />
            </Suspense>
          )}
        </Topbar>

        <main className="main" id="main-content" tabIndex={-1}>
          {expenseSync.phase === "error" && (
            <div role="alert" className="error-banner">
              <span>Xərc məlumatları saxlanmadı: {expenseSync.error?.message || "Bağlantını yoxlayın."}</span>
              <button type="button" className="secondary-btn" onClick={expenseSync.retry}>Yenidən cəhd et</button>
            </div>
          )}
          {collectionSync.phase === "error" && (
            <div role="alert" className="error-banner">
              <span>Məlumat serverdə saxlanmadı: {collectionSync.error?.message || "Bağlantını yoxlayın."}</span>
              <button type="button" className="secondary-btn" onClick={collectionSync.retry}>Yenidən cəhd et</button>
            </div>
          )}
          {(active !== "assistant" || assistant.allowed) && <>
          <PageHeader
            meta={meta}
            module={navItems.find((item) => item.id === active)?.group}
            onAction={openAction}
            showAction={pageHasHeaderAction && (active !== "projects" || Boolean(projectRoiRows.length))}
            canAct={canPerformPageAction}
            disabledReason={actionDeniedReason}
          />

          <Suspense fallback={<Skeleton page className="page-suspense-loader" />}>
          <SystemPages key={active === "assistant" ? assistant.scope : "system"} {...{
            collectionsLoading: !collectionSync.ready,
            activeTenantId, onOpeningImported,
            active, activeRoleInfo, addSupportTicketComment, apiSecretRows, applyDefaultUserPermissions, archiveMessageConversation, can, changeCurrentRole,
            choosePage, conversationId, createMessageConversation, createUser, creditRecords, currentUser, deleteMessageConversation, draftMessage,
            exportBackup, filtered, goLiveReport, helpArticles, helpModuleGuides, importBackup, integrityReport, markAllNotificationsRead,
            messageContextOptions, messageDirectory, notificationAutomationRows, notificationFilter, notificationProviderRows, notify, onboardingRows, openLinkedCredit,
            openLinkedCustomer, openLinkedSalesOrder, openSupportConversation, openSupportTicket, productionHardeningReport, query, rotateApiSecret, runApiAction,
            runGoLiveCheck, runIntegrityCheck, runNotificationDispatchAction, runProductionHardeningCheck, saveSettings, selectMessageThread, selectedSupportTicketId, sendMessage,
            setDraftMessage, setNotificationFilter, setSelectedSupportTicketId, state, toggleSetting, toggleUserModuleAccess, updateCompany, updateSupportTicketStatus,
            updateUserProfile, updateUserRole, updateUserStatus,
          }} />

          
          



          <SalesPages {...{
            active, auditOperation, choosePage, completeWarehouseDelivery, creditRecords, dbCustomers, dbInventory, dbOrders, dbProducts,
            dbSales, deleteWarehouse, filtered, navigate, openLinkedCredit, openLinkedSalesOrder, query, selectedWarehouseId,
            setModal, setQuery, setSelectedWarehouseId, state, transferWarehouseStock,
          }} />


          <FinancePages {...{
            active, activeKpiPeriod, approvePurchaseOrder, can, createPurchaseOrder, creditRecords, dbOrdersError, dbOrdersLoading,
            exportReport, filtered, invoiceRows, kpiAccountId, kpiEmployeeRows, kpiLedger, kpiTargetRows,
            openDepartmentCreator, openEmployeeDelete, openEmployeeEditor, openLinkedSalesOrder, openVacancyCreator, openVendorDelete, payCreditInitial,
            productionRows, projectReport: {
              error: projectReportError || !activeTenantId, loading: projectReportLoading, excludedCurrencies: excludedProjectCurrencies,
              unlinkedOrders: unlinkedProjectOrders, unlinkedExpenses: unlinkedProjectExpenses,
              refresh: () => { void projectCatalog.refresh(); void projectSales.refresh(); void expenseSync.retry(); },
              onCreate: activeTenantId && authUser?.id && dbCan("projects", "edit") ? async (values) => {
                await createProject(activeTenantId, authUser.id, values);
                await projectCatalog.refresh();
              } : undefined,
            },
            receiveCreditPayment, refreshDbOrders, runAccountingAction, runKpiPeriodAction, salesBonusRows, periodBonusRows, selectedKpiPeriod, sendCreditSms, setKpiAccountId,
            setModal, setSelectedKpiPeriod, startCredit, state, updateCreditPaymentDate, updateEmployeeDocuments, updateEmployeeStructure, updateLeaveRequestStatus,
          }} />
          </Suspense>
          </>}
        </main>
      </div>

      {modal && (
        <Suspense fallback={<div className="modal-shell" role="status"><div className="modal-card">Forma yüklənir…</div></div>}>
        <CreateModal
          type={modal.type}
          mode={modal.mode}
          config={createConfig[modal.type]}
          warehouse={
            modal.warehouseId
              ? state.warehouses.find((warehouse) => warehouse.id === modal.warehouseId)
              : null
          }
          product={
            modal.productId
              ? state.products.find((product) => product.id === modal.productId)
              : null
          }
          contract={
            // Rows built from the sales are passed whole; the id lookup stays for older callers.
            modal.contract
              || (modal.contractId ? state.contracts.find((contract) => contract.id === modal.contractId) : null)
          }
          employee={
            modal.employeeId
              ? state.employees.find((employee) => getEmployeeKey(employee) === modal.employeeId)
              : null
          }
          vendor={
            modal.vendorKey
              ? state.vendors.find((vendor) => getVendorKey(vendor) === modal.vendorKey)
              : null
          }
          companySettings={state.settings}
          orderOptions={{
            customers: state.customers,
            products: state.products || [],
            vendors: state.vendors || [],
            employees: state.employees || [],
            departments: state.departments || [],
            stock: state.stock,
            warehouses: dbInventory.warehouses,
            warehouseStock: state.warehouseStock,
            purchaseOrders: state.purchaseOrders || [],
            sellers: salesUsers,
          }}
          salesDefaults={{
            paymentMethod: modal.presetPaymentMethod,
            customerId: modal.presetCustomerId,
          }}
          onClose={() => setModal(null)}
          onCreate={createRecord}
          onUpdateWarehouse={updateWarehouse}
          onReceiveStock={recordStockIntake}
          onCreatePurchaseOrder={createPurchaseOrder}
          onImportWarehouseStock={importWarehouseStock}
          onUpdateProduct={updateProduct}
          onDeleteProduct={deleteProduct}
          onSaveVendor={updateVendor}
          onRequestVendorDelete={openVendorDelete}
          onDeleteVendor={deleteVendor}
          onSaveEmployee={updateEmployee}
          onCreateDepartment={createDepartment}
          onDeleteEmployee={deleteEmployee}
          onCreateVacancy={createVacancy}
        />
        </Suspense>
      )}
      <ToastStack toasts={toasts} />
    </div>
  );
}


import {
  WarehouseImportModal,
  CreateModal,
  ToastStack,
  createConfig,
} from "./components/AppWidgets.jsx";


export default App;


