// Müqavilələr is built from the real sales: every sale is a sales contract, a credit sale a credit sales contract
// numbered by its credit contract (e.g. IN-1007). The page used to list only rows of the old business_contracts
// collection, which the current sales flow never writes, so new sales and credits did not appear and a cancelled
// sale's contract stayed active. Manual contracts from that collection that belong to no sale are kept.
import { isCancelledOrder } from "../../shared/lib/salesDomain.ts";

type Row = Record<string, any>;

export interface ContractRow {
  id: string;
  number: string;
  kind: string;
  customer: string;
  fin: string;
  product: string;
  amount: number;
  date: string;
  status: string;
  orderId: string | null;
  source: "sale" | "manual";
}

export const CONTRACT_ACTIVE = "Qüvvədədir";
export const CONTRACT_DONE = "İcra olunub";
export const CONTRACT_CANCELLED = "Ləğv edilib";

const isDelivered = (order: Row) => /təhvil verilib|delivered/i.test(String(order.status || ""));

function productSummary(lines: Row[] = []): string {
  const named = lines.filter((line) => line?.product);
  if (!named.length) return "—";
  const first = `${named[0].product}${Number(named[0].qty) > 1 ? ` × ${Number(named[0].qty)}` : ""}`;
  return named.length > 1 ? `${first} +${named.length - 1}` : first;
}

export function buildContractRows({ orders = [], customers = [], contracts = [] }: { orders?: Row[]; customers?: Row[]; contracts?: Row[] }): ContractRow[] {
  const customerById = new Map(customers.map((customer) => [String(customer.id), customer]));
  const saleRows: ContractRow[] = orders.map((order) => {
    const credit = order.paymentMethod === "Kredit" || Boolean(order.contractId);
    const customer = customerById.get(String(order.customerId || ""));
    return {
      id: String(order.contractId || order.orderNo || order.id),
      number: String(order.contractId || order.orderNo || order.id),
      kind: credit ? "Kredit satış müqaviləsi" : "Satış müqaviləsi",
      customer: order.customer || customer?.name || "—",
      fin: order.fin || customer?.fin || "",
      product: productSummary(order.productLines),
      amount: Number(order.amount || 0),
      date: String(order.date || "").slice(0, 10),
      status: isCancelledOrder(order) ? CONTRACT_CANCELLED : isDelivered(order) ? CONTRACT_DONE : CONTRACT_ACTIVE,
      orderId: order.id ? String(order.id) : null,
      source: "sale",
    };
  });
  const saleKeys = new Set(saleRows.flatMap((row) => [row.id, row.orderId].filter(Boolean)));
  orders.forEach((order) => { if (order.orderNo) saleKeys.add(String(order.orderNo)); });
  const manualRows: ContractRow[] = contracts
    .filter((contract) => !saleKeys.has(String(contract.id)) && !(contract.orderId && saleKeys.has(String(contract.orderId))))
    .map((contract) => ({
      id: String(contract.id),
      number: String(contract.id),
      kind: "Əl ilə yaradılmış",
      customer: contract.customer || "—",
      fin: contract.fin || "",
      product: contract.product || "—",
      amount: Number(contract.amount || 0),
      date: String(contract.date || contract.createdAt || "").slice(0, 10),
      status: contract.status || CONTRACT_ACTIVE,
      orderId: contract.orderId || null,
      source: "manual",
    }));
  return [...saleRows, ...manualRows].sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
}
