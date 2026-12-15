import { createPrefixedId } from "../utils/id.js";
import { PAYMENT_METHOD_CODES } from "../lib/orderStatus.ts";
import { supabase } from "../../integrations/supabase/client";

// A sale or contract number someone else took between reading and saving (unique index on order_no/contract_no).
export const isDuplicateNumberError = (error) => error?.code === "23505"
  || /duplicate key|orders_tenant_orderno_uniq|contract_no/i.test(String(error?.message || ""));
// Focused domain commands; dependencies are explicit and supplied by App.
export function createRecordCreationActions({ activeTenantId, adjustStockRows, appConfirm, auditCurrentState, auditOperation, beginTenantRequest, buildCreditPlan, buildQuantityMap, buildSellerBonusRows, createDbCustomer, createDbOrder, createDbProduct, createIdempotencyKey, creditRecords, currentBusinessDate, dbCustomers, dbOrders, dbProducts, describeStockError, getCreateAudit, getEmployeeKey, getFreeQuantity, hasCreatePermission, isStockShortageError, nextContractNumber, nextSalesOrderNumber, normalize, normalizeVendor, notify, readSaleStockShortages, resolveOrderCustomer, serializeOrderNotes, setModal, setSelectedWarehouseId, setState, state, toLocalIsoDate, updateSerialStatuses, uploadDbProductImage }) {
async function createRecord(type, values) {
    if (!hasCreatePermission(type, values)) return false;

    if (type === "sales" || type === "dashboard") {
      const warehouseId = values.warehouseId || state.warehouses[0]?.id;
      const productLines = (Array.isArray(values.products) ? values.products : [])
        .filter((item) => item.product)
        .map((item) => ({ product: item.product, qty: Number(item.qty || 0) }));
      const invalidQtyLine = productLines.some((line) => line.qty <= 0);

      if (
        !values.customer ||
        !warehouseId ||
        productLines.length === 0 ||
        invalidQtyLine ||
        Number(values.orderTotal || 0) <= 0
      ) {
        notify("Sifariş üçün müştəri, anbar və ən azı bir məhsul (say > 0) seçin.", "warning");
        return;
      }

      let shortageLines;
      if (activeTenantId) {
        const isCurrent = beginTenantRequest('sale-stock-preview');
        try {
          const shortages = await readSaleStockShortages(activeTenantId, warehouseId, productLines, dbProducts || [], isCurrent);
          if (!isCurrent() || shortages === null) return false;
          shortageLines = shortages.map(line => `${line.product} (${line.shortage} ədəd)`);
        } catch (error) {
          if (isCurrent()) notify(`Qalıq serverdən yoxlanılmadı: ${error.message}`, 'error');
          return false;
        }
      } else {
        notify('Aktiv şirkət seçilməyib.', 'error');
        return false;
      }

      if (shortageLines.length > 0) {
        // Rezervasiya mümkün deyil — istifadəçidən açıq təsdiq alınmadan sifariş yaradılmır.
        const confirmed = await appConfirm(
          `Qalıq çatışmazlığı: ${shortageLines.join(", ")}.\n\n` +
            "Bu sətirlər rezerv edilə bilməyəcək və sifariş backorder (mənfi mövcud) kimi qeyd olunacaq.\n\n" +
            "Davam edilsin?",
        );
        if (!confirmed) {
          notify(
            `Sifariş bloklandı — rezervasiya üçün qalıq çatışmır: ${shortageLines.join(", ")}.`,
            "warning",
          );
          auditOperation({
            module: "Satış/Anbar",
            action: "Rezervasiya bloklandı",
            detail: `${values.customer || "—"} · ${shortageLines.join(", ")}`,
            status: "Bloklandı",
          });
          return;
        }
        notify(
          `Qalıq çatışmır — sifariş backorder kimi yaradıldı: ${shortageLines.join(", ")}. Təchizatdan gətirilib təhvil verilməlidir.`,
          "warning",
        );
      }

      // Persist to DB (Supabase). Realtime bridge will merge into state.orders.
      if (activeTenantId && createDbOrder) {
        const customerRow = resolveOrderCustomer(
          { customerId: values.customerId, fin: values.fin, name: values.customer },
          dbCustomers || [],
        );
        if (!customerRow) {
          notify("Müştəri dəqiq müəyyən edilmədi (tapılmadı və ya eyni adlı bir neçə müştəri var). Müştərini siyahıdan yenidən seçin.", "warning");
          return false;
        }
        const productsBySku = new Map(
          (dbProducts || []).map((p) => [String(p.sku || "").toLowerCase(), p]),
        );
        const productsByName = new Map(
          (dbProducts || []).map((p) => [String(p.name || "").toLowerCase(), p]),
        );
        const orderProducts = Array.isArray(values.products) ? values.products : [];
        const items = orderProducts
          .filter((it) => it.product)
          .map((it, idx) => {
            const key = String(it.product || "").toLowerCase();
            const prod = productsBySku.get(key) || productsByName.get(key) || null;
            const qty = Number(it.qty || 0);
            const unitPrice = Number(it.price || prod?.price || 0);
            // Rezerv həmişə yaradılır: məhsul DB-də tanınırsa və anbar UUID-dirsə,
            // sətir anbarın təhvil növbəsinə düşür (qalıq çatmasa belə backorder rezervi).
            const isUuidWarehouse = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
              String(warehouseId || ""),
            );
            return {
              line_no: idx + 1,
              product_id: prod?.id || null,
              description: it.product,
              qty,
              unit_price: unitPrice,
              discount_pct: 0,
              vat_rate: Number(it.vatRate ?? 0),
              warehouse_id: prod?.id && isUuidWarehouse ? warehouseId : null,
            };
          });
        // Numbers come from the database (next_sales_numbers): computed from the loaded sales they could repeat one
        // already taken. The loaded sales are only the fallback when that read fails.
        const readNumbers = async () => {
          const { data, error } = await supabase.rpc("next_sales_numbers", { _tenant_id: activeTenantId });
          const numbers = /** @type {{ order_no?: string, contract_no?: string } | null} */ (data);
          if (!error && numbers?.order_no) return numbers;
          return {
            order_no: nextSalesOrderNumber(dbOrders),
            contract_no: nextContractNumber({ contracts: state.contracts, orders: state.orders, credits: creditRecords }),
          };
        };
        const buildOrder = (numbers) => ({
          request_key: createIdempotencyKey("sales-order"),
          order_no: numbers.order_no,
          customer_id: customerRow.id,
          order_date: values.date || toLocalIsoDate(),
          // Satış ayrıca təsdiq mərhələsi gözləmir. Yaradılan kimi anbarın
          // təhvil növbəsinə düşən təsdiqli sifariş kimi saxlanılır.
          status: "confirmed",
          currency: String(values.currency || "AZN").toUpperCase(),
          notes: serializeOrderNotes(values.note, values.internalNotes),
          bonus_allocations: buildSellerBonusRows(values.sellers).map((row) => ({
            seller_name: row.seller,
            rate: Number(row.bonus || 0),
          })),
          items,
          // Card or transfer is remembered on the sale; a credit sale is marked by its credit contract.
          payment_method: values.paymentMethod === "Kredit" ? null : PAYMENT_METHOD_CODES[values.paymentMethod] || "cash",
          credit: values.paymentMethod === "Kredit"
            ? {
                contract_no: numbers.contract_no,
                principal: Number(values.orderTotal || 0),
                initial_payment: Number(values.depositPaid ?? values.initialPayment ?? 0),
                required_initial: Number(values.initialPayment || 0),
                term_months: Number(values.creditMonths || 12),
                start_date: values.date || toLocalIsoDate(),
              }
            : null,
        });
        const saveOrder = async () => {
          try {
            return await createDbOrder(buildOrder(await readNumbers()));
          } catch (err) {
            // Someone saved a sale with the same number in that moment: take the next free one and try once more.
            if (!isDuplicateNumberError(err)) throw err;
            return createDbOrder(buildOrder(await readNumbers()));
          }
        };
        const savedOrder = await saveOrder().catch((err) => {
          console.error("[orders] DB insert failed:", err);
          notify(isDuplicateNumberError(err)
            ? "Satış nömrəsi eyni anda başqa satışa verildi. Bir azdan yenidən cəhd edin."
            : describeStockError(err, "Satış saxlanılmadı"), "warning");
          if (isStockShortageError(err)) {
            auditOperation({
              module: "Satış/Anbar",
              action: "Rezervasiya bloklandı",
              detail: `${values.customer || "—"} · server rezervasiyanı rədd etdi`,
              status: "Bloklandı",
            });
          }
          return null;
        });
        if (!savedOrder) return false;
        setModal(null);
        notify("Yeni qeyd əlavə olundu.");
        auditOperation(getCreateAudit(type, values));
        return true;
      }
    }

    if (type === "warehouse") {
      const id = createPrefixedId("WH");
      const warehouse = {
        id,
        code: values.code || `ANB-${state.warehouses.length + 1}`,
        name: values.name,
        city: values.city,
        address: values.address,
        manager: values.manager,
        type: values.type,
        capacity: Number(values.capacity || 0),
        status: values.status || "Aktiv",
      };
      setState((current) => ({
        ...current,
        warehouses: [warehouse, ...current.warehouses],
        warehouseStock: {
          ...current.warehouseStock,
          [id]: [],
        },
      }));
      setSelectedWarehouseId(id);
      setModal(null);
      notify("Yeni anbar yaradıldı.");
      auditOperation({
        module: "Anbar",
        action: "Anbar yaradıldı",
        detail: `${warehouse.name} (${warehouse.code})`,
      });
      return;
    }

    if (type === "product") {
      const name = String(values.name || "").trim();
      const sku = String(values.sku || "").trim().toUpperCase();
      if (!name || !sku) {
        notify("Məhsul adı və məhsul kodu daxil edin.", "warning");
        return;
      }
      if (state.products.some((product) => normalize(product.sku) === normalize(sku))) {
        notify("Bu məhsul kodu artıq məhsul kataloqunda var.", "warning");
        return;
      }
      let persistedProduct = null;
      if (activeTenantId && createDbProduct) {
        try {
          persistedProduct = await createDbProduct({
            sku,
            name,
            description: values.category || null,
            unit: values.unit || "ədəd",
            price: Math.max(0, Number(values.salePrice || 0)),
            minimum_stock: Math.max(0, Math.round(Number(values.reorderLevel || 0))),
            recommended_order_qty: Math.max(0, Math.round(Number(values.recommendedOrderQty || 0))),
            currency: "AZN",
            vat_rate: 18,
            is_active: true,
          });
          if (values.imageFile && uploadDbProductImage) {
            persistedProduct = await uploadDbProductImage(persistedProduct.id, values.imageFile);
          }
        } catch (err) {
          console.error("[products] DB insert failed:", err);
          notify(`Məhsul DB-yə saxlanılmadı: ${err.message || err}`, "warning");
          return;
        }
      }
      const product = {
        id: persistedProduct?.id || createPrefixedId("PRD"),
        name,
        sku,
        category: values.category || "Digər",
        unit: values.unit || "ədəd",
        salePrice: Math.max(0, Number(values.salePrice || 0)),
        costPrice: Math.max(0, Number(values.costPrice || 0)),
        reorderLevel: Math.max(0, Math.round(Number(values.reorderLevel || 0))),
        recommendedOrderQty: Math.max(0, Math.round(Number(values.recommendedOrderQty || 0))),
        serialTracked: values.serialTracked === "Bəli",
        status: "Aktiv",
        imagePath: persistedProduct?.image_path || "",
        imageUrl: persistedProduct?.image_url || "",
      };
      setState((current) =>
        auditCurrentState(
          { ...current, products: [product, ...(current.products || [])] },
          getCreateAudit("product", product),
        ),
      );
      setModal(null);
      notify(`${product.name} məhsul kataloquna əlavə edildi.`);
      return;
    }

    if (type === "crm" && activeTenantId && createDbCustomer && values.name) {
      createDbCustomer({
        name: String(values.name).trim(),
        phone: values.phone || null,
        tax_id: values.fin || null,
        notes: values.category ? `Kateqoriya: ${values.category}` : null,
        credit_limit: Math.max(0, Number(values.limit) || 0),
      }).catch((err) => {
        console.error("[customers] DB insert failed:", err);
        notify(`Müştəri DB-yə saxlanılmadı: ${err.message || err}`, "warning");
      });
    }

    setState((current) => {
      if (type === "crm") {
        return {
          ...current,
          customers: [
            {
              fin: values.fin || `FIN${current.customers.length + 1}`,
              name: values.name,
              phone: values.phone,
              category: values.category,
              limit: Number(values.limit || 0),
              debt: Number(values.debt || 0),
              delay: 0,
            },
            ...current.customers,
          ],
        };
      }

      if (type === "sales" || type === "dashboard") {
        const nextId = createPrefixedId("SF");
        const orderProducts = Array.isArray(values.products) ? values.products : [];
        const orderSellers = Array.isArray(values.sellers) ? values.sellers : [];
        const amount = Number(values.orderTotal ?? values.amount ?? 0);
        const paymentMethod = values.paymentMethod || "Nağd";
        const isCreditSale = paymentMethod === "Kredit";
        const creditPlan = isCreditSale
          ? buildCreditPlan({
              total: amount,
              initialPayment: values.initialPayment,
              months: values.creditMonths,
            })
          : null;
        const depositPaid = isCreditSale
          ? Math.min(Number(values.depositPaid ?? creditPlan.initialPayment ?? 0), creditPlan.initialPayment)
          : 0;
        const paid = isCreditSale
          ? depositPaid
          : ["Nağd", "Kart", "Köçürmə"].includes(paymentMethod)
            ? amount
            : 0;
        const creditId = isCreditSale ? `KR-${String(nextId).replace(/\D/g, "")}` : null;
        const contractId = isCreditSale ? nextContractNumber(current) : null;
        const warehouseId = values.warehouseId || current.warehouses?.[0]?.id;
        const warehouseName =
          current.warehouses.find((warehouse) => warehouse.id === warehouseId)?.name || "Baş Anbar";
        const productLines = orderProducts
          .filter((item) => item.product)
          .map((item) => ({
            product: item.product,
            qty: Number(item.qty || 0),
            price: Number(item.price || 0),
            serials: Array.isArray(item.serials) ? item.serials.filter(Boolean) : [],
          }));
        const productSummary = orderProducts
          .filter((item) => item.product)
          .map((item) => `${item.product}${Number(item.qty) > 1 ? ` x${Number(item.qty)}` : ""}`)
          .join(", ");
        const sellerSummary = orderSellers
          .filter((item) => item.seller)
          .map((item) => `${item.seller} ${Number(item.bonus || 0)}%`)
          .join(", ");
        const sellerBonuses = orderSellers
          .filter((item) => item.seller)
          .map((item) => ({
            seller: item.seller,
            bonus: Number(item.bonus || 0),
          }));
        const reservedByProduct = buildQuantityMap(productLines);
        const nextWarehouseStock =
          warehouseId && current.warehouseStock?.[warehouseId]
            ? {
                ...current.warehouseStock,
                [warehouseId]: updateSerialStatuses(
                  adjustStockRows(current.warehouseStock[warehouseId], reservedByProduct, {
                    reservedDelta: 1,
                    createMissing: true,
                  }),
                  productLines,
                  "Rezervdə",
                  nextId,
                ),
              }
            : current.warehouseStock;
        return {
          ...current,
          warehouseStock: nextWarehouseStock,
          stock: adjustStockRows(current.stock, reservedByProduct, { reservedDelta: 1, createMissing: true }),
          orders: [
            {
              id: nextId,
              customer: values.customer,
              fin: values.fin || "Yeni FİN",
              products: productSummary || values.products,
              productLines,
              seller: sellerSummary || values.seller || "Təyin edilməyib",
              sellerBonuses,
              amount,
              paid,
              status: values.status || "Anbardadır",
              date: values.date || currentBusinessDate,
              address: values.address || "Qeyd edilməyib",
              driver: "—",
              warehouseId,
              warehouseName,
              paymentMethod,
              paymentStatus: paymentMethod === "Kredit" ? "Kredit satış" : "Ödənilib",
              creditId,
              contractId,
              creditMonths: creditPlan?.months || null,
              initialPayment: creditPlan?.initialPayment || 0,
              requiredInitial: creditPlan?.initialPayment || 0,
              initialPaid: isCreditSale ? depositPaid : 0,
              creditBalance: creditPlan?.balance || 0,
              creditMonthly: creditPlan?.monthly || 0,
              creditLastPayment: creditPlan?.lastPayment || 0,
              deliveryStatus: "Təhvil gözləyir",
              note: serializeOrderNotes(values.note, values.internalNotes) || "",
              bonusTotal: Number(values.bonusTotal || 0),
            },
            ...current.orders,
          ],
          contracts: isCreditSale
            ? [
                {
                  id: contractId,
                  customer: values.customer,
                  fin: values.fin || "Yeni FİN",
                  product: productSummary,
                  amount,
                  status: "Hazırlanır",
                  orderId: nextId,
                },
                ...current.contracts,
              ]
            : current.contracts,
        };
      }

      if (type === "finance") {
        return {
          ...current,
          expenses: [
            {
              id: createPrefixedId("MX"),
              description: values.description,
              category: values.category,
              date: values.date || currentBusinessDate,

              amount: Number(values.amount || 0),
              status: "Təsdiq gözləyir",
            },
            ...current.expenses,
          ],
        };
      }

      if (type === "vendors") {
        const vendor = normalizeVendor(values);
        if (!vendor.name || !vendor.country) return current;
        return {
          ...current,
          vendors: [vendor, ...current.vendors],
        };
      }

      if (type === "hr") {
        const manager = current.employees.find(
          (employee) => getEmployeeKey(employee) === values.managerId || employee.name === values.managerName,
        );
        const documentsComplete = Math.max(0, Math.min(100, Number(values.documentsComplete ?? 100)));
        const documentReviewRequired = documentsComplete < 100;
        return {
          ...current,
          employees: [
            {
              id: createPrefixedId("EMP"),
              initials: values.name
                .split(" ")
                .map((part) => part[0])
                .join("")
                .slice(0, 2)
                .toLocaleUpperCase("az-AZ"),
              name: values.name,
              position: values.position,
              department: values.department,
              departmentParent: values.departmentParent || "",
              managerId: manager ? getEmployeeKey(manager) : "",
              managerName: manager?.name || values.managerName || "",
              level: values.level || "Komanda üzvü",
              salary: Number(values.salary || 0),
              // Empty KPI = does not apply (hasKpi in hrDomain); a new card no longer gets 85 on its own.
              kpi: values.kpi === "" || values.kpi == null ? null : Number(values.kpi),
              hireDate: values.hireDate || currentBusinessDate,
              workMode: values.workMode || "Ofis",
              shift: values.shift || "09:00-18:00",
              employmentType: values.employmentType || "Tam ştat",
              leaveBalance: Math.max(0, Number(values.leaveBalance || 0)),
              usedLeave: 0,
              documentsComplete,
              hrStatus: documentReviewRequired ? "Məlumat gözləyir" : "Stabil",
              documentReviewRequired,
              skills: String(values.skills || "")
                .split(",")
                .map((item) => item.trim())
                .filter(Boolean),
            },
            ...current.employees,
          ],
        };
      }

      if (type === "contracts") {
        return {
          ...current,
          contracts: [
            {
              id: nextContractNumber(current),
              customer: values.customer,
              fin: values.fin || "Yeni FİN",
              product: values.product,
              amount: Number(values.amount || 0),
              status: "Hazırlanır",
            },
            ...current.contracts,
          ],
        };
      }

      return current;
    });
    setModal(null);
    notify("Yeni qeyd əlavə olundu.");
    auditOperation(getCreateAudit(type, values));
    return true;
  }
return { createRecord };
}
