"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@clerk/nextjs";
import { ShieldAlert, Lock, Database, Activity, ArrowLeft } from "lucide-react";
import { TopNav } from "@/components/TopNav";
import { getConfiguredApiUrl } from "@/lib/api";

interface AdminTripSummary {
  tripId: string;
  transferStation: string;
  riskState: string;
  riskScore: number;
  dataFreshness: string;
  lastUpdatedAt: string;
  recipient: string;
}

interface AdminOverview {
  storage: string;
  activeTripCount: number;
  trips: AdminTripSummary[];
}

export default function AdminPage() {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;

    let cancelled = false;
    async function load() {
      try {
        const token = await getToken();
        const base = getConfiguredApiUrl() || "/api";
        const res = await fetch(`${base}/admin/overview`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!res.ok) {
          const text = await res.text().catch(() => res.statusText);
          throw new Error(`HTTP ${res.status}: ${text}`);
        }
        const json = (await res.json()) as AdminOverview;
        if (!cancelled) {
          setData(json);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Admin role required to access operational overview."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [isLoaded, isSignedIn, getToken]);

  const effectiveLoading = !isLoaded || (Boolean(isSignedIn) && loading);
  const effectiveError =
    isLoaded && !isSignedIn ? "Authentication required." : error;

  return (
    <div className="frost-grid flex min-h-screen flex-col">
      <TopNav />
      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-8 sm:px-6">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-500/10 px-3 py-1 font-mono text-xs font-semibold text-amber-300">
              <Lock className="h-3.5 w-3.5" />
              Admin Operations Console
            </div>
            <h1 className="mt-2 text-2xl font-bold text-white">
              Active Trips &amp; Risk Engine Overview
            </h1>
          </div>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-sky-400/50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to App
          </Link>
        </div>

        {effectiveLoading ? (
          <div className="frost-card rounded-2xl p-6 text-sm text-slate-300">
            Verifying administrator permissions...
          </div>
        ) : effectiveError ? (
          <div
            role="alert"
            className="frost-card flex items-start gap-3 rounded-2xl border border-rose-400/40 bg-rose-950/40 p-6 text-sm text-rose-100"
          >
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
            <div>
              <h2 className="font-bold text-white">Access Restricted</h2>
              <p className="mt-1 text-rose-200">{effectiveError}</p>
              <p className="mt-2 text-xs text-slate-300">
                Assign <code className="font-mono">role: &quot;admin&quot;</code> in Clerk user metadata or configure{" "}
                <code className="font-mono">ADMIN_USER_IDS</code> in Vercel to grant access.
              </p>
            </div>
          </div>
        ) : data ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="frost-card rounded-2xl p-5">
                <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
                  <Database className="h-4 w-4 text-sky-400" />
                  Persistence Backend
                </div>
                <div className="mt-2 font-mono text-2xl font-bold text-white">
                  {data.storage}
                </div>
              </div>
              <div className="frost-card rounded-2xl p-5">
                <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
                  <Activity className="h-4 w-4 text-emerald-400" />
                  Active Monitored Trips
                </div>
                <div className="mt-2 font-mono text-2xl font-bold text-white">
                  {data.activeTripCount}
                </div>
              </div>
            </div>

            <div className="frost-card overflow-x-auto rounded-2xl p-5">
              <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-300">
                Monitored Trips (Masked PII)
              </h2>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-2 pr-4">Trip ID</th>
                    <th className="py-2 pr-4">Transfer Hub</th>
                    <th className="py-2 pr-4">Risk</th>
                    <th className="py-2 pr-4">Freshness</th>
                    <th className="py-2 pr-4">Masked Contact</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-slate-200">
                  {data.trips.map((t) => (
                    <tr key={t.tripId}>
                      <td className="py-2.5 pr-4 font-mono text-sky-300">
                        <Link href={`/trip/${encodeURIComponent(t.tripId)}`} className="hover:underline">
                          {t.tripId}
                        </Link>
                      </td>
                      <td className="py-2.5 pr-4">{t.transferStation}</td>
                      <td className="py-2.5 pr-4 font-mono">
                        {t.riskState} ({t.riskScore})
                      </td>
                      <td className="py-2.5 pr-4 font-mono">{t.dataFreshness}</td>
                      <td className="py-2.5 pr-4 font-mono text-slate-400">
                        {t.recipient || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}
