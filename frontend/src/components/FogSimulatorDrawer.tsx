"use client";

import {
  CloudFog,
  WifiOff,
  GitFork,
  RotateCcw,
  RadioTower,
  BellRing,
  ShieldCheck,
  ChevronRight,
  SlidersHorizontal,
  Loader2,
} from "lucide-react";
import { AlertLogEntry, TripData } from "@/types/trip";
import { formatTimeShort } from "@/lib/riskEngine";

interface FogSimulatorDrawerProps {
  trip: TripData;
  logs: AlertLogEntry[];
  isOpen: boolean;
  busyAction: string | null;
  onToggleOpen: () => void;
  onAddFogDelay: () => void;
  onDropGpsSignal: () => void;
  onPlatformChange: () => void;
  onEvaluateTick: () => void;
  onReset: () => void;
}

export function FogSimulatorDrawer({
  trip,
  logs,
  isOpen,
  busyAction,
  onToggleOpen,
  onAddFogDelay,
  onDropGpsSignal,
  onPlatformChange,
  onEvaluateTick,
  onReset,
}: FogSimulatorDrawerProps) {
  if (!isOpen) {
    return (
      <div className="lg:sticky lg:top-20">
        <button
          type="button"
          onClick={onToggleOpen}
          className="frost-card flex w-full items-center justify-between gap-2 rounded-2xl border border-sky-400/35 px-4 py-3 text-sm font-bold text-sky-200 hover:border-sky-300/70 lg:w-auto"
        >
          <span className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-sky-300" />
            Open Judge&apos;s Fog Simulator
          </span>
          <ChevronRight className="h-4 w-4 rotate-180" />
        </button>
      </div>
    );
  }

  return (
    <aside
      data-testid="fog-simulator-drawer"
      className="frost-card flex flex-col rounded-2xl border border-sky-400/30 p-5 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6.5rem)]"
    >
      {/* Drawer Header */}
      <div className="mb-4 flex items-start justify-between gap-2 border-b border-slate-800 pb-3.5">
        <div>
          <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-sky-300">
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Judge&apos;s Fog Simulator
          </div>
          <h2 className="mt-0.5 text-base font-bold text-white">
            Live Telemetry Injector
          </h2>
          <p className="text-[11px] text-slate-400">
            Calls <code className="font-mono text-sky-300">POST /trips/{trip.tripId}/simulate</code>
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleOpen}
          aria-label="Collapse Fog Simulator Drawer"
          className="rounded-lg border border-slate-700/80 bg-slate-900/90 p-1.5 text-slate-300 hover:border-sky-400/50 hover:text-white"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {/* Current Live Parameters Strip */}
      <div className="mb-4 grid grid-cols-3 gap-2 rounded-xl border border-slate-800 bg-[#060B15] p-2.5 text-center font-mono text-[11px]">
        <div>
          <div className="text-slate-400">Delay</div>
          <div className="font-bold text-white">+{trip.leg1.delayMins}m</div>
        </div>
        <div>
          <div className="text-slate-400">GPS Age</div>
          <div
            className={`font-bold ${
              trip.dataFreshness === "STALE"
                ? "text-amber-300"
                : "text-cyan-300"
            }`}
          >
            {trip.lastUpdateAgeMins}m
          </div>
        </div>
        <div>
          <div className="text-slate-400">Leg 1 PF</div>
          <div className="font-bold text-white">PF {trip.leg1.platform}</div>
        </div>
      </div>

      {/* 3 Required 1-Click Scenario Buttons */}
      <div className="space-y-2.5">
        <button
          type="button"
          disabled={Boolean(busyAction)}
          onClick={onAddFogDelay}
          className="group flex w-full items-center justify-between gap-3 rounded-xl border border-sky-400/35 bg-sky-950/50 px-3.5 py-3 text-left transition-all hover:border-sky-300 hover:bg-sky-900/50 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-400/15 text-sky-300">
              {busyAction === "delay" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CloudFog className="h-4 w-4" />
              )}
            </div>
            <div>
              <div className="text-sm font-bold text-white">
                Add 20m Fog Delay
              </div>
              <div className="font-mono text-[11px] text-sky-300">
                delayMins: {trip.leg1.delayMins + 20}
              </div>
            </div>
          </div>
        </button>

        <button
          type="button"
          disabled={Boolean(busyAction)}
          onClick={onDropGpsSignal}
          className="group flex w-full items-center justify-between gap-3 rounded-xl border border-amber-400/35 bg-amber-950/40 px-3.5 py-3 text-left transition-all hover:border-amber-300 hover:bg-amber-900/40 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-400/15 text-amber-300">
              {busyAction === "stale" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <WifiOff className="h-4 w-4" />
              )}
            </div>
            <div>
              <div className="text-sm font-bold text-white">
                Drop GPS Signal (Patchy Data - 30m Stale)
              </div>
              <div className="font-mono text-[11px] text-amber-300">
                forceStaleMinutes: 30 (+7.5m buffer)
              </div>
            </div>
          </div>
        </button>

        <button
          type="button"
          disabled={Boolean(busyAction)}
          onClick={onPlatformChange}
          className="group flex w-full items-center justify-between gap-3 rounded-xl border border-orange-400/35 bg-orange-950/40 px-3.5 py-3 text-left transition-all hover:border-orange-300 hover:bg-orange-900/40 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-orange-400/15 text-orange-300">
              {busyAction === "platform" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <GitFork className="h-4 w-4" />
              )}
            </div>
            <div>
              <div className="text-sm font-bold text-white">
                Last-Minute Platform Change (PF 2 -&gt; PF 11)
              </div>
              <div className="font-mono text-[11px] text-orange-300">
                platformChange: &quot;11&quot; (+6m penalty)
              </div>
            </div>
          </div>
        </button>
      </div>

      {/* Deduplication Test & Reset */}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={Boolean(busyAction)}
          onClick={onEvaluateTick}
          title="Re-runs risk evaluation without worsening inputs to demonstrate AWS SNS deduplication"
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/90 px-2.5 py-2 text-xs font-semibold text-slate-200 hover:border-cyan-400/50 hover:text-white disabled:opacity-60"
        >
          <RadioTower className="h-3.5 w-3.5 text-cyan-300" />
          EventBridge Poll
        </button>
        <button
          type="button"
          disabled={Boolean(busyAction)}
          onClick={onReset}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/90 px-2.5 py-2 text-xs font-semibold text-slate-300 hover:border-slate-500 hover:text-white disabled:opacity-60"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset Baseline
        </button>
      </div>

      {/* Live AWS SNS Activity Log */}
      <div className="mt-5 flex min-h-0 flex-1 flex-col border-t border-slate-800 pt-4">
        <div className="mb-2.5 flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Live AWS SNS Activity Log
          </h3>
          <span className="font-mono text-[10px] text-slate-400">
            {logs.length} events
          </span>
        </div>

        <div
          data-testid="sns-activity-log"
          className="space-y-2.5 overflow-y-auto pr-1 lg:max-h-[340px]"
        >
          {logs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 p-3 text-xs text-slate-400">
              Trigger a scenario above to watch Risk Engine transitions and SNS
              deduplication in real time.
            </div>
          ) : (
            logs.map((entry) => {
              const isTriggered = entry.snsStatus === "TRIGGERED";
              const isSuppressed = entry.snsStatus === "SUPPRESSED";
              return (
                <div
                  key={entry.id}
                  className={`rounded-xl border p-3 text-xs ${
                    isTriggered
                      ? "border-orange-400/45 bg-orange-950/30"
                      : isSuppressed
                      ? "border-slate-700/90 bg-slate-900/70"
                      : "border-sky-400/25 bg-sky-950/25"
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    {isTriggered ? (
                      <span className="inline-flex items-center gap-1 rounded bg-orange-500/20 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-orange-200">
                        <BellRing className="h-3 w-3" />
                        SNS ALERT TRIGGERED
                      </span>
                    ) : isSuppressed ? (
                      <span className="inline-flex items-center gap-1 rounded bg-slate-700/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-cyan-200">
                        <ShieldCheck className="h-3 w-3" />
                        SNS SUPPRESSED (DEDUPED)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-200">
                        EVENT
                      </span>
                    )}

                    <span className="font-mono text-[10px] text-slate-400">
                      {formatTimeShort(entry.timestamp)}
                    </span>
                  </div>

                  <div className="font-semibold text-slate-100">
                    {entry.actionLabel}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                    {entry.prevRiskState} ({entry.prevRiskScore}) →{" "}
                    <strong className="text-slate-200">
                      {entry.nextRiskState} ({entry.nextRiskScore})
                    </strong>
                  </div>
                  <p className="mt-1.5 leading-relaxed text-slate-300">
                    {entry.snsReason}
                  </p>
                </div>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
}
