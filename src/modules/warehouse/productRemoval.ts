// What the user is told after "Sil" on a product (public.remove_product decides on the server).

export function productRemovalMessage(outcome: unknown, name: string): string {
  return outcome === "archived"
    ? `${name} arxivə köçürüldü: satış və anbar tarixçəsi saxlanılır, kataloqda və seçimlərdə artıq görünməyəcək.`
    : `${name} silindi.`;
}

export function productRemovalError(error: unknown, name: string): string {
  const text = String((error as { message?: string })?.message || error || "");
  if (text.includes("product_has_stock")) {
    return `${name} silinmədi: anbarda qalığı, rezervi və ya problemli stoku var. Əvvəl qalığı məxaric edin və ya köçürün.`;
  }
  if (text.includes("permission_denied")) return `${name} silinmədi: anbar redaktə icazəsi tələb olunur.`;
  return `${name} silinmədi: ${text || "naməlum xəta"}`;
}

// A new product cannot reuse the code of an archived one (products_tenant_sku_uniq).
export function productCreateError(error: unknown): string | null {
  const text = String((error as { message?: string })?.message || "");
  return text.includes("products_tenant_sku_uniq")
    ? "Bu məhsul kodu artıq istifadə olunub (arxivdəki məhsul da daxil olmaqla). Başqa kod seçin."
    : null;
}
