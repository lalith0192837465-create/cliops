"use client";
import { useEffect, useState } from "react";
type Alert = { id: number; severity: "critical" | "warning" | "info"; message: string; investigation: string | null; period: string | null; created_at: string };
type Group = { clientId: string; clientName: string; alerts: Alert[] };
export default function AlertsPage() {
  const [groups, setGroups] = useState<Group[]>([]), [error, setError] = useState(""), [busy, setBusy] = useState<number | null>(null);
  async function load() {
    const agencyId = localStorage.getItem("agencyId") || new URLSearchParams(location.search).get("agencyId");
    if (!agencyId) { setError("Set agencyId in local storage or the page query string."); return; }
    const r = await fetch(`/api/alerts?agencyId=${encodeURIComponent(agencyId)}`);
    if (!r.ok) throw new Error("Could not load alerts");
    setGroups(await r.json());
  }
  useEffect(() => { load().catch(e => setError(e.message)); }, []);
  async function acknowledge(id: number) {
    const agencyId = localStorage.getItem("agencyId") || new URLSearchParams(location.search).get("agencyId");
    if (!agencyId) return;
    setBusy(id); setError("");
    try { const r = await fetch(`/api/alerts/${id}/ack?agencyId=${encodeURIComponent(agencyId)}`, { method: "POST" }); if (!r.ok) throw new Error("Could not acknowledge alert"); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Request failed"); }
    finally { setBusy(null); }
  }
  return <main style={{ maxWidth: 1000, margin: "auto", padding: 24, fontFamily: "system-ui" }}><h1>Open alerts</h1>{error && <p role="alert">{error}</p>}{groups.length === 0 && !error && <p>No open alerts.</p>}{groups.map(group => <section key={group.clientId} style={{ margin: "24px 0" }}><h2>{group.clientName}</h2>{(["critical", "warning", "info"] as const).map(severity => { const alerts = group.alerts.filter(a => a.severity === severity); return alerts.length ? <div key={severity}><h3>{severity[0].toUpperCase() + severity.slice(1)}</h3>{alerts.map(alert => <article key={alert.id} style={{ padding: 16, margin: "10px 0", borderLeft: `4px solid ${severity === "critical" ? "#b42318" : severity === "warning" ? "#b54708" : "#667085"}`, background: "#f8fafc" }}><strong>{alert.message}</strong>{alert.investigation && <p>{alert.investigation}</p>}<small>{alert.period ?? ""} · {new Date(alert.created_at).toLocaleDateString()}</small><div><button disabled={busy === alert.id} onClick={() => acknowledge(alert.id)}>{busy === alert.id ? "Saving…" : "Acknowledge"}</button></div></article>)}</div> : null; })}</section>)}</main>;
}
