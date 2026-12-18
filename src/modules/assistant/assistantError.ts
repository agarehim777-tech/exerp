const messages = new Map([
  ["REPORT_FORBIDDEN", "Bu hesabata baxmaq icazəniz yoxdur."],
  ["TENANT_FORBIDDEN", "Bu şirkətə giriş icazəniz yoxdur."],
  ["TENANT_REQUIRED", "Hesabat üçün əvvəlcə şirkət seçin."],
  ["REPORT_UNAVAILABLE", "Hesabatı yükləmək mümkün olmadı. Bir qədər sonra yenidən cəhd edin."],
  ["AI_PROVIDER_NOT_CONFIGURED", "AI xidməti qurulmayıb. Administratorla əlaqə saxlayın."],
]);

export function assistantErrorMessage(error: unknown): string {
  const source = error && typeof error === "object" ? error as Record<string, unknown> : {};
  const raw = String(source.message ?? source.error ?? error ?? "");
  let body = source;
  // The chat transport puts the response body in Error.message for non-2xx responses.
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") body = parsed;
  } catch { /* Plain network or session error. */ }
  const detail = String(body.error ?? body.message ?? raw);
  const code = String(body.code ?? source.code ?? "");
  const known = messages.get(code) ?? messages.get(detail);
  if (known) return known;
  const status = Number(source.status ?? source.statusCode ?? body.status ?? code);
  if (status === 401 || /\b401\b|sessiya|invalid jwt|unauthorized/i.test(detail))
    return "Sessiyanız bitib. Yenidən daxil olun.";
  if (status === 403 || /\b403\b|forbidden|icazəniz yoxdur/i.test(detail))
    return "Bu sorğunu yerinə yetirmək icazəniz yoxdur.";
  if (status === 429 || /\b429\b|too many requests/i.test(detail))
    return "Sorğu limiti dolub. Bir qədər sonra yenidən cəhd edin.";
  if (/failed to fetch|networkerror|network request failed|load failed|timeout/i.test(detail))
    return "AI xidməti ilə əlaqə qurulmadı. İnternet bağlantınızı yoxlayıb yenidən cəhd edin.";
  if (/AI_PROVIDER_NOT_CONFIGURED|LOVABLE_API_KEY|konfiqurasiya edilməyib/i.test(detail))
    return messages.get("AI_PROVIDER_NOT_CONFIGURED")!;
  return "Sorğunu tamamlamaq mümkün olmadı. Bir qədər sonra yenidən cəhd edin.";
}
