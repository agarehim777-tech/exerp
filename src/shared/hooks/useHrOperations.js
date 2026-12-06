import { useCallback, useEffect, useMemo, useState } from "react";
import { readAllRows } from "../../services/readAllRows.js";
import { useTenantRequestScope } from "./useTenantRequestScope";
import { supabase } from "../../integrations/supabase/client";

export function useHrOperations(tenantId) {
  const { scope, begin } = useTenantRequestScope(tenantId);
  const [employees, setEmployees] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const refresh = useCallback(async () => {
    if (!tenantId) return;
    const isCurrent = begin("hr-read");
    setLoading(true);
    try {
      const [employeeRes, eventRes] = await Promise.all([
        readAllRows(() => supabase.from("employees")
          .select("id,record_key,full_name,position,department,email,phone,salary,status")
          .eq("tenant_id", tenantId)
          .order("full_name")
          .order('id')),
        readAllRows(() => supabase.from("employee_events")
          .select("id,employee_id,event_type,status,start_date,end_date,amount,payload,created_at")
          .eq("tenant_id", tenantId)
          .order("start_date", { ascending: false, nullsFirst: false })
          .order('id')),
      ]);
      if (employeeRes.error) throw employeeRes.error;
      if (eventRes.error) throw eventRes.error;

      if (!isCurrent()) return;
      setEmployees(employeeRes.data || []);
      setEvents(eventRes.data || []);
      setError(null);
    } catch (nextError) {
      if (isCurrent()) setError(nextError);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [begin, tenantId]);

  useEffect(() => { setEmployees([]); setEvents([]); setError(null); refresh(); }, [scope, refresh]);

  const createEvent = useCallback(async (event) => {
    if (!tenantId) throw new Error("Aktiv şirkət yoxdur");
    const { error: insertError } = await supabase.from("employee_events").insert({
      tenant_id: tenantId,
      employee_id: event.employeeId,
      event_type: event.eventType,
      status: event.status || "draft",
      start_date: event.startDate || null,
      end_date: event.endDate || null,
      amount: Number(event.amount || 0),
      payload: event.payload || {},
    });
    if (insertError) throw insertError;
    await refresh();
  }, [tenantId, refresh]);

  const updateEventStatus = useCallback(async (eventId, status) => {
    const { error: updateError } = await supabase.from("employee_events")
      .update({ status, approved_at: status === "approved" ? new Date().toISOString() : null })
      .eq("id", eventId).eq("tenant_id", tenantId);
    if (updateError) throw updateError;
    await refresh();
  }, [refresh, tenantId]);

  const byType = useMemo(() => ({
    attendance: events.filter((row) => row.event_type === "attendance"),
    leave: events.filter((row) => row.event_type === "leave"),
    payroll: events.filter((row) => row.event_type === "payroll"),
    performance: events.filter((row) => row.event_type === "performance"),
    document: events.filter((row) => row.event_type === "document"),
  }), [events]);

  const employeeMap = useMemo(
    () => Object.fromEntries(employees.map((employee) => [employee.id, employee])),
    [employees],
  );

  return { employees, employeeMap, events, byType, loading, error, refresh, createEvent, updateEventStatus };
}
