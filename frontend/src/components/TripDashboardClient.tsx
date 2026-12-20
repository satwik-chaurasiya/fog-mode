"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@clerk/nextjs";
import {
  ArrowLeft,
  Mail,
  Phone,
  RefreshCw,
  AlertTriangle,
  SlidersHorizontal,
  Briefcase,
  Building2,
} from "lucide-react";
import { AlertLogEntry, TripData } from "@/types/trip";
import {
  fetchTrip,
  getTripLogs,
  setDataSourcePreference,
  simulateTripEvent,
} from "@/lib/api";
import { TopNav } from "@/components/TopNav";
import { RiskGaugeCard } from "@/components/RiskGaugeCard";
import { TransferTimeline } from "@/components/TransferTimeline";
import { BackupTrainsCard } from "@/components/BackupTrainsCard";
import { FogSimulatorDrawer } from "@/components/FogSimulatorDrawer";

export function TripDashboardClient() {
  const params = useParams<{ id: string }>();
  const { isLoaded, getToken } = useAuth();
  const tripId = decodeURIComponent(params?.id ?? "demo-winter-trip");

  const [trip, setTrip] = useState<TripData | null>(null);
  const [logs, setLogs] = useState<AlertLogEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [refreshTick, setRefreshTick] = useState<number>(0);

  const triggerReload = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!isLoaded) return;
    let cancelled = false;

    async function syncTrip() {
      try {
        const token = await getToken();
        const data = await fetchTrip(tripId, token);
        if (cancelled) return;
        setTrip(data);
        setLogs(getTripLogs(tripId));
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load trip telemetry from backend."
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void syncTrip();
    return () => {
      cancelled = true;
    };
  }, [tripId, refreshTick, isLoaded, getToken]);

  const runSimulation = async (
    actionKey: string,
    payload: Parameters<typeof simulateTripEvent>[1],
    label: string
  ) => {
    if (!trip) return;
    setBusyAction(actionKey);
    setError(null);
    try {
      const token = await getToken();
      const result = await simulateTripEvent(tripId, payload, label, trip, token);
      setTrip(result.trip);
      setLogs(getTripLogs(tripId));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Simulation request failed. Check API URL or switch to Mock Fallback."
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleSwitchToMock = () => {
    setDataSourcePreference("mock");
    setLoading(true);
    triggerReload();
  };

  return (
    <div className="frost-grid flex min-h-screen flex-col">
      <TopNav
        activeTripId={tripId}
        onSourceModeChange={() => {
          setLoading(true);
          triggerReload();
        }}
        rightSlot={
          <button
            type="button"
            onClick={() => setDrawerOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/35 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:border-sky-300/60"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {drawerOpen ? "Hide Simulator" : "Fog Simulator"}
          </button>
        }
      />

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6">
        {error && (
          <div
            role="alert"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-400/40 bg-rose-950/50 p-4 text-sm text-rose-100"
          >
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-5 w-5 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={handleSwitchToMock}
              className="rounded-lg bg-sky-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-300"
            >
              Switch to Local Mock Fallback
            </button>
          </div>
        )}

        {loading && !trip ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-5 lg:col-span-8">
              <div className="frost-card h-64 animate-pulse rounded-2xl p-6" />
              <div className="frost-card h-64 animate-pulse rounded-2xl p-6" />
            </div>
            <div className="frost-card h-96 animate-pulse rounded-2xl p-6 lg:col-span-4" />
          </div>
        ) : trip ? (
          <>
            {/* Trip Overview Ribbon */}
            <div className="mb-5 flex flex-col justify-between gap-4 rounded-2xl border border-slate-800/90 bg-[#0A1324]/90 px-5 py-4 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md border border-sky-400/30 bg-sky-500/15 px-2 py-0.5 font-mono text-xs font-bold text-sky-300">
                    {trip.tripId}
                  </span>
                  <span className="text-xs font-medium text-slate-400">
                    {trip.sourceMode === "MOCK"
                      ? "Local Risk Engine Simulation"
                      : "Vercel FastAPI + Upstash Redis"}
                  </span>
                </div>
                <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                  {trip.routeMeta.originStation} →{" "}
                  <span className="text-sky-300">
                    {trip.routeMeta.transferStation}
                  </span>{" "}
                  → {trip.routeMeta.destinationStation}
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#060B15] px-2.5 py-1.5">
                  <Building2 className="h-3.5 w-3.5 text-sky-400" />
                  <span className="capitalize">{trip.stationSize}</span> Hub
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#060B15] px-2.5 py-1.5">
                  <Briefcase className="h-3.5 w-3.5 text-cyan-400" />
                  <span className="capitalize">{trip.luggageLevel}</span>
                </span>
                {trip.userEmail && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#060B15] px-2.5 py-1.5">
                    <Mail className="h-3.5 w-3.5 text-amber-400" />
                    {trip.userEmail}
                  </span>
                )}
                {trip.userPhone && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#060B15] px-2.5 py-1.5 font-mono">
                    <Phone className="h-3.5 w-3.5 text-emerald-400" />
                    {trip.userPhone}
                  </span>
                )}
                <button
                  type="button"
                  onClick={triggerReload}
                  aria-label="Refresh trip telemetry"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-medium text-slate-200 hover:border-sky-400/50 hover:text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Sync
                </button>
              </div>
            </div>

            {/* Main Dashboard + Collapsible Fog Simulator */}
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
              <div
                className={`space-y-6 ${
                  drawerOpen ? "lg:col-span-8" : "lg:col-span-11"
                }`}
              >
                <RiskGaugeCard
                  riskScore={trip.riskScore}
                  riskState={trip.riskState}
                  dataFreshness={trip.dataFreshness}
                  lastUpdateAgeMins={trip.lastUpdateAgeMins}
                  stalenessPenaltyMins={trip.breakdown.stalenessPenaltyMins}
                  availableBufferMins={trip.availableBufferMins}
                  requiredTransferMins={trip.requiredTransferMins}
                  leg2TrainNo={trip.leg2.trainNo}
                />

                <TransferTimeline trip={trip} />

                <BackupTrainsCard
                  riskState={trip.riskState}
                  recommendedNextTrains={trip.recommendedNextTrains}
                  transferStation={trip.routeMeta.transferStation}
                  destinationStation={trip.routeMeta.destinationStation}
                />

                <div className="flex items-center justify-between pt-1 text-xs text-slate-400">
                  <Link
                    href="/"
                    className="inline-flex items-center gap-1.5 text-sky-300 hover:text-sky-200"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Configure another 2-leg corridor
                  </Link>
                  <span className="font-mono">
                    Last evaluated:{" "}
                    {new Date(trip.lastUpdatedAt).toLocaleTimeString()}
                  </span>
                </div>
              </div>

              <div
                className={drawerOpen ? "lg:col-span-4" : "lg:col-span-1"}
              >
                <FogSimulatorDrawer
                  trip={trip}
                  logs={logs}
                  isOpen={drawerOpen}
                  busyAction={busyAction}
                  onToggleOpen={() => setDrawerOpen((prev) => !prev)}
                  onAddFogDelay={() =>
                    void runSimulation(
                      "delay",
                      { delayMins: trip.leg1.delayMins + 20 },
                      "Added +20m Winter Fog Delay"
                    )
                  }
                  onDropGpsSignal={() =>
                    void runSimulation(
                      "stale",
                      { forceStaleMinutes: 30 },
                      "Dropped GPS Signal (30m Stale)"
                    )
                  }
                  onPlatformChange={() =>
                    void runSimulation(
                      "platform",
                      { platformChange: "11" },
                      "Last-Minute Platform Shift (PF 2 → PF 11)"
                    )
                  }
                  onEvaluateTick={() =>
                    void runSimulation(
                      "poll",
                      {},
                      "Scheduled Risk Poll Check"
                    )
                  }
                  onReset={() =>
                    void runSimulation(
                      "reset",
                      { reset: true },
                      "Reset Simulation to Baseline"
                    )
                  }
                />
              </div>
            </div>
          </>
        ) : null}
      </main>
    </div>
  );
}
