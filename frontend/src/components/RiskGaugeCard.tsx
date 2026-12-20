"use client";

import {
  ShieldCheck,
  Eye,
  AlertTriangle,
  XOctagon,
  Radio,
  WifiOff,
  Clock,
} from "lucide-react";
import { DataFreshness, RiskState } from "@/types/trip";

interface RiskGaugeCardProps {
  riskScore: number;
  riskState: RiskState;
  dataFreshness: DataFreshness;
  lastUpdateAgeMins: number;
  stalenessPenaltyMins: number;
  availableBufferMins: number;
  requiredTransferMins: number;
  leg2TrainNo: string;
}

const RISK_THEME: Record<
  RiskState,
  {
    label: string;
    stroke: string;
    glow: string;
    badgeBg: string;
    badgeText: string;
    badgeBorder: string;
    cardAccent: string;
    icon: typeof ShieldCheck;
  }
> = {
  SAFE: {
    label: "SAFE",
    stroke: "#10B981",
    glow: "rgba(16, 185, 129, 0.35)",
    badgeBg: "bg-emerald-500/15",
    badgeText: "text-emerald-300",
    badgeBorder: "border-emerald-400/40",
    cardAccent: "border-emerald-500/25",
    icon: ShieldCheck,
  },
  WATCH: {
    label: "WATCH",
    stroke: "#F59E0B",
    glow: "rgba(245, 158, 11, 0.35)",
    badgeBg: "bg-amber-500/15",
    badgeText: "text-amber-300",
    badgeBorder: "border-amber-400/45",
    cardAccent: "border-amber-500/30",
    icon: Eye,
  },
  AT_RISK: {
    label: "AT_RISK",
    stroke: "#F97316",
    glow: "rgba(249, 115, 22, 0.4)",
    badgeBg: "bg-orange-500/15",
    badgeText: "text-orange-300",
    badgeBorder: "border-orange-400/50",
    cardAccent: "border-orange-500/35",
    icon: AlertTriangle,
  },
  MISSED: {
    label: "MISSED",
    stroke: "#EF4444",
    glow: "rgba(239, 68, 68, 0.45)",
    badgeBg: "bg-rose-500/20",
    badgeText: "text-rose-300",
    badgeBorder: "border-rose-400/55",
    cardAccent: "border-rose-500/40",
    icon: XOctagon,
  },
};

export function RiskGaugeCard({
  riskScore,
  riskState,
  dataFreshness,
  lastUpdateAgeMins,
  stalenessPenaltyMins,
  availableBufferMins,
  requiredTransferMins,
  leg2TrainNo,
}: RiskGaugeCardProps) {
  const theme = RISK_THEME[riskState];
  const StatusIcon = theme.icon;

  const clampedScore = Math.max(0, Math.min(100, Math.round(riskScore)));
  // Semi-circle path arc length = pi * r = 3.14159 * 88 ≈ 276.46
  const radius = 88;
  const arcLength = Math.PI * radius;
  const dashOffset = arcLength * (1 - clampedScore / 100);

  const netMargin = Number(
    (availableBufferMins - requiredTransferMins).toFixed(1)
  );

  const summaryMessage = (() => {
    if (riskState === "SAFE") {
      return `Comfortable +${netMargin}m safety margin above your ${requiredTransferMins}m dynamic transfer requirement.`;
    }
    if (riskState === "WATCH") {
      return `Buffer narrowed to +${netMargin}m. Keep watch on inbound delays — backup trains are ready below.`;
    }
    if (riskState === "AT_RISK") {
      return netMargin >= 0
        ? `Only +${netMargin}m margin left — high danger of missing Train ${leg2TrainNo}. Review backup trains.`
        : `${Math.abs(netMargin)}m shortfall against your ${requiredTransferMins}m transfer window — connection likely broken.`;
    }
    return availableBufferMins <= 0
      ? `Inbound train arrives after Train ${leg2TrainNo} departs — connection missed.`
      : `${Math.abs(netMargin)}m deficit below physical transfer minimum — switch to a backup service.`;
  })();

  const isStale = dataFreshness === "STALE";

  return (
    <section
      className={`frost-card rounded-2xl border p-5 sm:p-6 ${theme.cardAccent}`}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">
            Connection Risk Engine
          </span>
          <h2 className="text-lg font-bold text-white">
            Live Risk Score &amp; Signal Integrity
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Signal Freshness Pill */}
          <div
            data-testid="signal-freshness-badge"
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-bold tracking-wide ${
              isStale
                ? "border-amber-400/50 bg-amber-500/15 text-amber-200 shadow-[0_0_20px_rgba(245,158,11,0.2)]"
                : "border-cyan-400/40 bg-cyan-500/15 text-cyan-200"
            }`}
          >
            {isStale ? (
              <>
                <WifiOff className="h-3.5 w-3.5 text-amber-300" />
                <span>PATCHY / STALE SIGNAL</span>
                <span className="rounded bg-amber-400/20 px-1.5 py-0.5 font-mono text-[10px] text-amber-100">
                  {lastUpdateAgeMins}m OLD
                </span>
              </>
            ) : (
              <>
                <Radio className="h-3.5 w-3.5 animate-pulse text-cyan-300" />
                <span>LIVE</span>
                <span className="rounded bg-cyan-400/20 px-1.5 py-0.5 font-mono text-[10px] text-cyan-100">
                  {lastUpdateAgeMins}m PING
                </span>
              </>
            )}
          </div>

          {/* Color-coded Risk State Badge */}
          <div
            data-testid="risk-state-badge"
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1 font-mono text-xs font-extrabold tracking-wider ${theme.badgeBg} ${theme.badgeText} ${theme.badgeBorder}`}
          >
            <StatusIcon className="h-3.5 w-3.5" />
            {theme.label}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 items-center gap-6 md:grid-cols-12">
        {/* Semi-circular SVG Risk Gauge */}
        <div className="flex flex-col items-center justify-center md:col-span-5">
          <div className="relative flex w-full max-w-[260px] flex-col items-center">
            <svg
              viewBox="0 0 220 132"
              className="w-full overflow-visible"
              aria-label={`Risk score ${clampedScore} out of 100, status ${riskState}`}
            >
              {/* Background gauge track */}
              <path
                d="M 22 114 A 88 88 0 0 1 198 114"
                fill="none"
                stroke="rgba(51, 65, 85, 0.55)"
                strokeWidth="16"
                strokeLinecap="round"
              />
              {/* Zone ticks */}
              <path
                d="M 22 114 A 88 88 0 0 1 198 114"
                fill="none"
                stroke="rgba(148, 163, 184, 0.12)"
                strokeWidth="16"
                strokeDasharray="2 12"
              />
              {/* Active score arc */}
              <path
                d="M 22 114 A 88 88 0 0 1 198 114"
                fill="none"
                stroke={theme.stroke}
                strokeWidth="16"
                strokeLinecap="round"
                strokeDasharray={arcLength}
                strokeDashoffset={dashOffset}
                style={{
                  transition:
                    "stroke-dashoffset 550ms cubic-bezier(0.22, 1, 0.36, 1), stroke 350ms ease",
                  filter: `drop-shadow(0 0 10px ${theme.glow})`,
                }}
              />
            </svg>

            <div className="-mt-16 flex flex-col items-center text-center">
              <span
                data-testid="risk-score-value"
                className="font-mono text-5xl font-black tracking-tight tabular-nums text-white"
              >
                {clampedScore}
              </span>
              <span className="mt-0.5 font-mono text-[11px] uppercase tracking-widest text-slate-400">
                Risk Index / 100
              </span>
            </div>

            <div className="mt-4 flex w-full justify-between px-3 font-mono text-[10px] text-slate-400">
              <span className="text-emerald-400">0 SAFE</span>
              <span className="text-amber-400">35 WATCH</span>
              <span className="text-orange-400">65 RISK</span>
              <span className="text-rose-400">90 MISS</span>
            </div>
          </div>
        </div>

        {/* Metrics & Verdict */}
        <div className="space-y-4 md:col-span-7">
          <div className="rounded-xl border border-slate-800 bg-[#070D1A]/90 p-3.5 text-sm leading-relaxed text-slate-200">
            {summaryMessage}
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-slate-800 bg-[#070D1A] p-3">
              <div className="text-[11px] text-slate-400">Available Buffer</div>
              <div
                className={`mt-1 font-mono text-xl font-bold tabular-nums sm:text-2xl ${
                  availableBufferMins <= 0 ? "text-rose-300" : "text-white"
                }`}
              >
                {availableBufferMins}m
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#070D1A] p-3">
              <div className="text-[11px] text-slate-400">Required Window</div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-sky-300 sm:text-2xl">
                {requiredTransferMins}m
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#070D1A] p-3">
              <div className="text-[11px] text-slate-400">Net Margin</div>
              <div
                className={`mt-1 font-mono text-xl font-bold tabular-nums sm:text-2xl ${
                  netMargin >= 15
                    ? "text-emerald-300"
                    : netMargin >= 5
                    ? "text-amber-300"
                    : netMargin >= 0
                    ? "text-orange-300"
                    : "text-rose-300"
                }`}
              >
                {netMargin >= 0 ? `+${netMargin}m` : `${netMargin}m`}
              </div>
            </div>
          </div>

          {/* Staleness Callout when STALE */}
          <div
            className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
              isStale
                ? "border-amber-400/40 bg-amber-950/35 text-amber-200"
                : "border-slate-800 bg-[#070D1A] text-slate-300"
            }`}
          >
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 shrink-0 text-sky-300" />
              <span>
                {isStale
                  ? `GPS blackout >15m (${lastUpdateAgeMins}m stale): added +${stalenessPenaltyMins}m uncertainty penalty.`
                  : "Telemetry fresh (<15m threshold): zero fog uncertainty penalty applied."}
              </span>
            </div>
            <span className="shrink-0 font-mono font-bold">
              {isStale ? `+${stalenessPenaltyMins}m` : "+0m"}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
