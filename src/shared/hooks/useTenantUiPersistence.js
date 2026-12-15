import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../integrations/supabase/client';
import { operationalCollections, pickUiPreferences, stripOperationalCollections, withoutOperationalData, writeTenantUiCache } from '../state/tenantPersistence.js';
import { useTenantRequestScope } from './useTenantRequestScope.js';

const keyJson = (value) => JSON.stringify(value ?? null);

/** Top-level keys of `next` whose JSON differs from `saved` (key -> JSON of the last server value). */
export function changedSnapshotKeys(next, saved) {
  const patch = {};
  for (const [key, value] of Object.entries(next || {})) {
    if (saved[key] !== keyJson(value)) patch[key] = value ?? null;
  }
  return patch;
}

export function snapshotKeyJson(snapshot) {
  return Object.fromEntries(Object.entries(snapshot || {}).map(([key, value]) => [key, keyJson(value)]));
}

// The snapshot is one JSON row per tenant. Writes go through save_tenant_state_patch: only the changed
// top-level keys are sent, the server merges them and checks each key against its module's edit
// permission (a member can save support tickets or messages without settings access), so users working
// in different modules no longer overwrite each other.
export function useTenantUiPersistence({ tenantId, userId, state, setState, hydrateState, localKey, schemaVersion, onWarning, onError }) {
  const { scope } = useTenantRequestScope(tenantId);
  const [loadedTenant, setLoadedTenant] = useState(null);
  const ready = Boolean(tenantId && loadedTenant === scope);
  // The tenant's state was reset (no data of the previous tenant left). Collection tables can load from
  // here on, in parallel with the snapshot read, instead of waiting for it.
  const [clearedTenant, setClearedTenant] = useState(null);
  const cleared = Boolean(tenantId && clearedTenant === scope);
  const snapshotUnavailable = useRef(false);
  const saveTimer = useRef(null);
  const writer = useRef(null);
  const savedKeys = useRef(/** @type {Record<string, string>} */ ({}));
  const errorHandler = useRef(onError);
  errorHandler.current = onError;
  const warningHandler = useRef(onWarning);
  warningHandler.current = onWarning;
  const snapshotJson = JSON.stringify(stripOperationalCollections(state));
  const uiJson = JSON.stringify(pickUiPreferences(state));

  useEffect(() => {
    let cancelled = false;
    setLoadedTenant(null);
    setState(hydrateState(withoutOperationalData({})));
    setClearedTenant(scope);
    if (!tenantId) return () => { cancelled = true; };
    supabase.from('tenant_state_snapshots').select('state,schema_version').eq('tenant_id', tenantId).maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        snapshotUnavailable.current = Boolean(error);
        let snapshot = data?.state || {};
        if (error) {
          try { snapshot = pickUiPreferences(JSON.parse(window.localStorage.getItem(`${localKey}.${tenantId}`) || '{}')); } catch { snapshot = {}; }
          onWarning?.(error);
        }
        const hydrated = hydrateState(withoutOperationalData(snapshot));
        // Baseline = what the page starts with, so only later user changes are sent.
        savedKeys.current = snapshotKeyJson(stripOperationalCollections(hydrated));
        // Collections may already be loaded from their own tables (they start after the reset, not after
        // this read): keep them instead of the empty lists the hydrated snapshot carries.
        setState((current) => ({
          ...hydrated,
          ...Object.fromEntries(operationalCollections.filter((key) => Object.hasOwn(current, key)).map((key) => [key, current[key]])),
        }));
        setLoadedTenant(scope);
      }).catch((error) => {
        if (!cancelled) onError?.(error);
      });
    return () => { cancelled = true; };
  }, [tenantId, scope, hydrateState, localKey, onWarning, onError, setState]);

  useEffect(() => {
    if (!ready) return undefined;
    try { writeTenantUiCache(window.localStorage, `${localKey}.${tenantId}`, JSON.parse(uiJson)); }
    catch (error) { onWarning?.(error); }
  }, [tenantId, ready, uiJson, localKey, onWarning]);

  useEffect(() => {
    const session = { alive: true, running: null, pending: null, inFlight: null };
    writer.current = session;
    return () => {
      session.alive = false;
      window.clearTimeout(saveTimer.current);
    };
  }, [scope, userId, ready]);

  const flush = useCallback(async (session) => {
    if (session.running) return session.running;
    session.running = (async () => {
      const deniedKeys = new Set();
      while (session.alive && session.pending) {
        const payload = session.pending;
        session.pending = null;
        session.inFlight = payload;
        try {
          const { data, error } = await supabase.rpc('save_tenant_state_patch', {
            _tenant_id: tenantId, _patch: payload, _schema_version: schemaVersion,
          });
          if (error) throw error;
          if (!session.alive) break;
          const result = /** @type {{ denied?: string[], saved?: string[] } | null} */ (data);
          const denied = Array.isArray(result?.denied) ? result.denied : [];
          Object.entries(payload).forEach(([key, value]) => {
            if (denied.includes(key)) {
              deniedKeys.add(key);
            } else if (key !== 'settings' || result?.saved?.includes(key)) {
              deniedKeys.delete(key);
              savedKeys.current[key] = keyJson(value);
            }
          });
          if (denied.length) warningHandler.current?.(new Error(`tenant_state_denied: ${denied.join(', ')}`));
        } catch (error) {
          session.pending = { ...payload, ...(session.pending || {}) };
          if (session.alive) errorHandler.current?.(error);
          throw error;
        } finally {
          session.inFlight = null;
        }
      }
      return deniedKeys;
    })();
    try { return await session.running; }
    finally { session.running = null; }
  }, [tenantId, schemaVersion]);

  useEffect(() => {
    if (!tenantId || !userId || !ready || snapshotUnavailable.current) return undefined;
    const session = writer.current;
    const patch = changedSnapshotKeys(JSON.parse(snapshotJson), { ...savedKeys.current, ...snapshotKeyJson(session.inFlight) });
    session.pending = Object.keys(patch).length ? patch : null;
    if (!session.pending) return undefined;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => { void flush(session).catch(() => {}); }, 800);
    return () => window.clearTimeout(saveTimer.current);
  }, [tenantId, userId, ready, snapshotJson, flush]);

  async function saveTenantSettings() {
    const session = writer.current;
    if (!ready || !tenantId || !userId || !session?.alive || snapshotUnavailable.current) {
      throw new Error('Tənzimləmələr serverdən hazırda əlçatan deyil.');
    }
    const settings = JSON.parse(snapshotJson).settings;
    window.clearTimeout(saveTimer.current);
    session.pending = { ...(session.pending || {}), settings };
    const denied = await flush(session);
    if (!session.alive || denied.has('settings') || savedKeys.current.settings !== keyJson(settings)) {
      throw new Error('Tənzimləmələrin saxlanması təsdiqlənmədi.');
    }
  }

  return { ready, cleared, snapshotUnavailable, saveTenantSettings };
}

