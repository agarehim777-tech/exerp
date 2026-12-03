import { useEffect, useRef } from "react";
import { formatDateInput } from "../../services/date.js";
import { appConfirm } from "../ui/dialogService.js";

type Options = {
  now?: () => Date;
  reload?: () => void;
  ask?: (message: string, options?: object) => Promise<boolean>;
  intervalMs?: number;
};

const systemNow = () => new Date();
const reloadPage = () => window.location.reload();

/**
 * The business date (currentBusinessDate) is read once when the app loads and used in about a hundred places:
 * due today, overdue, default dates of new records. A tab left open past midnight kept yesterday as today.
 * When the calendar day changes (checked every minute and when the tab becomes visible again), the user is
 * asked once to reload, so every screen counts with the new date; nothing reloads without their yes.
 */
export function useDayChangeReload({ now = systemNow, reload = reloadPage, ask = appConfirm, intervalMs = 60_000 }: Options = {}) {
  // The day the page was loaded on, fixed for the life of the page like currentBusinessDate itself.
  const loadedOn = useRef(formatDateInput(now()));
  const asked = useRef(false);
  useEffect(() => {
    const check = async () => {
      if (asked.current || formatDateInput(now()) === loadedOn.current) return;
      asked.current = true;
      if (await ask("Yeni gün başladı. Bu günün ödənişləri, gecikmələr və yeni qeydlərin tarixi yeni günə görə hesablansın deyə səhifə yenilənsin?")) reload();
    };
    const timer = window.setInterval(check, intervalMs);
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [now, reload, ask, intervalMs]);
}
