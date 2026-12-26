// A signed-in user's permissions come from their company role in the database (tenant_members.role +
// role_permissions + the company's enabled modules). This module only names that role for the UI and audit.
export const DB_ROLE_LABELS: Record<string, string> = { owner: "Sahib", admin: "Admin", member: "Üzv", viewer: "Baxış",
  seller: "Satıcı", cashier: "Kassir", storekeeper: "Anbardar", accountant: "Mühasib" };

export function dbRoleInfo(role?: string | null): { name: string; scope: string; permissions: string[] } | null {
  if (!role) return null;
  return { name: DB_ROLE_LABELS[role] || role, scope: "Şirkət rolu", permissions: [] };
}
