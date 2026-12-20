"use client";

import {
  TrainFront,
  ArrowUpRight,
  ShieldCheck,
  BellRing,
  Clock,
} from "lucide-react";
import { BackupTrain, RiskState } from "@/types/trip";
import { formatPlatformDisplay, formatTimeShort } from "@/lib/riskEngine";

interface BackupTrainsCardProps {
  riskState: RiskState;
  recommendedNextTrains: BackupTrain[];
  transferStation: string;
  destinationStation: string;
}

export function BackupTrainsCard({
  riskState,
  recommendedNextTrains,
  transferStation,
  destinationStation,
}: BackupTrainsCardProps) {
  const isElevated = riskState !== "SAFE" || recommendedNextTrains.length > 0;

  return (
    <section
      data-testid="backup-trains-card"
      className={`frost-card rounded-2xl border p-5 sm:p-6 ${
        isElevated
          ? "border-amber-400/35 shadow-[0_0_30px_rgba(245,158,11,0.1)]"
          : "border-slate-700/60"
      }`}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">
            Automated Reroute Matcher
          </span>
          <h2 className="text-lg font-bold text-white">
            Next Viable Backup Services
          </h2>
        </div>

        {isElevated ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/15 px-3 py-1 font-mono text-xs font-bold text-amber-200">
            <BellRing className="h-3.5 w-3.5" />
            {recommendedNextTrains.length} VIABLE OPTIONS ACTIVE
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 font-mono text-xs font-semibold text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            STANDBY (SAFE)
          </span>
        )}
      </div>

      {!isElevated || recommendedNextTrains.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-700/80 bg-[#070D1A]/80 p-5 text-sm text-slate-300">
          <p className="font-medium text-slate-200">
            Primary connection is currently SAFE — no backup reroute needed.
          </p>
          <p className="mt-1 text-xs text-slate-400">
            As soon as fog delays, patchy GPS staleness, or platform shifts push
            risk to <code className="font-mono text-amber-300">WATCH</code> or
            higher, viable departures from{" "}
            <span className="text-slate-200">{transferStation}</span> to{" "}
            <span className="text-slate-200">{destinationStation}</span> appear
            here and get attached to your AWS SNS alert.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {recommendedNextTrains.map((train, index) => (
            <article
              key={`${train.trainNo}-${index}`}
              className={`flex flex-col justify-between rounded-xl border p-4 transition-all ${
                index === 0
                  ? "border-sky-400/45 bg-sky-950/30"
                  : "border-slate-700/80 bg-[#070D1A]"
              }`}
            >
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-sm font-bold text-white">
                    <TrainFront className="h-4 w-4 text-sky-300" />
                    {train.trainNo}
                  </span>
                  {index === 0 ? (
                    <span className="rounded bg-sky-400/20 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-sky-200">
                      Best Match
                    </span>
                  ) : (
                    <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-300">
                      +{train.headwayMins}m
                    </span>
                  )}
                </div>

                <h3 className="text-sm font-semibold text-slate-100">
                  {train.trainName}
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  {train.reliabilityTag}
                </p>
              </div>

              <div className="mt-4 space-y-2 border-t border-slate-800/90 pt-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1 text-slate-400">
                    <Clock className="h-3.5 w-3.5 text-cyan-300" />
                    Departs Hub
                  </span>
                  <span className="font-mono font-bold text-white">
                    {train.departureTime
                      ? formatTimeShort(train.departureTime)
                      : "TBD"}{" "}
                    ({formatPlatformDisplay(train.platform)})
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Availability</span>
                  <span className="inline-flex items-center gap-1 font-mono font-semibold text-emerald-300">
                    {train.seatsStatus}
                    <ArrowUpRight className="h-3 w-3" />
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
