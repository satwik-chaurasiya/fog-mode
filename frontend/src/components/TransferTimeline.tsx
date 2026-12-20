"use client";

import {
  TrainFront,
  ArrowRight,
  Footprints,
  Briefcase,
  CloudFog,
  Building2,
  AlertTriangle,
  CheckCircle2,
} from "lucide-react";
import { TripData } from "@/types/trip";
import { formatPlatformDisplay, formatTimeShort } from "@/lib/riskEngine";

interface TransferTimelineProps {
  trip: TripData;
}

export function TransferTimeline({ trip }: TransferTimelineProps) {
  const { leg1, leg2, breakdown, routeMeta, availableBufferMins, riskState } =
    trip;

  const isDelayed = leg1.delayMins > 0;
  const platformChanged =
    leg1.originalPlatform && leg1.platform !== leg1.originalPlatform;
  const platformsDiffer = leg1.platform !== leg2.platform;

  const totalBarDenominator = Math.max(
    breakdown.totalRequiredMins,
    Math.max(0, availableBufferMins),
    1
  );

  const segmentPct = (mins: number) =>
    `${Math.max(0, Math.min(100, (mins / totalBarDenominator) * 100))}%`;

  const availablePct = `${Math.max(
    0,
    Math.min(100, (Math.max(0, availableBufferMins) / totalBarDenominator) * 100)
  )}%`;

  const isBroken = availableBufferMins < breakdown.totalRequiredMins;

  return (
    <section className="frost-card rounded-2xl p-5 sm:p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">
            Chronological Connection Path
          </span>
          <h2 className="text-lg font-bold text-white">
            ETA &amp; Dynamic Transfer Window Breakdown
          </h2>
        </div>

        <span className="rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 py-1 font-mono text-xs text-slate-300">
          Hub: <strong className="text-white">{routeMeta.transferStation}</strong>{" "}
          ({trip.stationSize.toUpperCase()})
        </span>
      </div>

      {/* 3-Stage Visual Timeline */}
      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
        {/* Leg 1 Arrival Node */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-700/80 bg-[#070D1A] p-4 lg:col-span-4">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-sky-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-300">
                <TrainFront className="h-3.5 w-3.5" />
                LEG 1 INBOUND
              </span>
              {isDelayed ? (
                <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-300">
                  +{leg1.delayMins}m FOG DELAY
                </span>
              ) : (
                <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
                  ON SCHEDULE
                </span>
              )}
            </div>

            <div className="mt-2 font-mono text-lg font-bold text-white">
              {leg1.trainNo}{" "}
              <span className="text-sm font-normal text-slate-400">
                {routeMeta.leg1Name !== `Train ${leg1.trainNo}`
                  ? `• ${routeMeta.leg1Name}`
                  : ""}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              {routeMeta.originStation} → {routeMeta.transferStation}
            </p>
          </div>

          <div className="mt-4 flex items-end justify-between border-t border-slate-800 pt-3">
            <div>
              <div className="text-[11px] text-slate-400">
                {isDelayed ? "Live Adjusted ETA" : "Scheduled Arrival"}
              </div>
              <div className="flex items-baseline gap-2">
                <span
                  className={`font-mono text-2xl font-black tabular-nums ${
                    isDelayed ? "text-amber-300" : "text-white"
                  }`}
                >
                  {formatTimeShort(leg1.estimatedArrival)}
                </span>
                {isDelayed && (
                  <span className="font-mono text-xs text-slate-500 line-through">
                    {formatTimeShort(leg1.scheduledArrival)}
                  </span>
                )}
              </div>
            </div>

            <div className="text-right">
              <div className="text-[11px] text-slate-400">Arrival Platform</div>
              <div className="mt-0.5 flex items-center justify-end gap-1.5 font-mono text-sm font-bold">
                {platformChanged && (
                  <span className="text-slate-500 line-through">
                    {formatPlatformDisplay(leg1.originalPlatform)}
                  </span>
                )}
                <span
                  className={`rounded-md border px-2 py-0.5 ${
                    platformChanged
                      ? "border-orange-400/50 bg-orange-500/15 text-orange-300"
                      : "border-slate-700 bg-slate-800 text-slate-100"
                  }`}
                >
                  {formatPlatformDisplay(leg1.platform)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Center Dynamic Transfer Window */}
        <div className="flex flex-col justify-between rounded-xl border border-sky-400/25 bg-[#081224] p-4 lg:col-span-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-sky-300">
              Dynamic Transfer Window
            </span>
            <span className="font-mono text-sm font-extrabold text-white">
              {breakdown.totalRequiredMins}m req
            </span>
          </div>

          {/* Stacked Component Bar vs Available Track */}
          <div className="my-2 space-y-2">
            <div>
              <div className="mb-1 flex justify-between font-mono text-[10px] text-slate-400">
                <span>REQUIRED ({breakdown.totalRequiredMins}m)</span>
                <span>
                  {isBroken ? "EXCEEDS BUFFER" : "FITS INSIDE BUFFER"}
                </span>
              </div>
              <div className="flex h-4 w-full overflow-hidden rounded-full bg-slate-900 p-0.5 ring-1 ring-slate-700/80">
                <div
                  style={{ width: segmentPct(breakdown.baseStationMins) }}
                  title={`Base Station: ${breakdown.baseStationMins}m`}
                  className="h-full rounded-l-full bg-sky-400 transition-all duration-300"
                />
                {breakdown.platformPenaltyMins > 0 && (
                  <div
                    style={{ width: segmentPct(breakdown.platformPenaltyMins) }}
                    title={`Platform Change: +${breakdown.platformPenaltyMins}m`}
                    className="h-full bg-orange-400 transition-all duration-300"
                  />
                )}
                {breakdown.luggagePenaltyMins > 0 && (
                  <div
                    style={{ width: segmentPct(breakdown.luggagePenaltyMins) }}
                    title={`Luggage/Mobility: +${breakdown.luggagePenaltyMins}m`}
                    className="h-full bg-cyan-300 transition-all duration-300"
                  />
                )}
                {breakdown.stalenessPenaltyMins > 0 && (
                  <div
                    style={{ width: segmentPct(breakdown.stalenessPenaltyMins) }}
                    title={`Fog Uncertainty: +${breakdown.stalenessPenaltyMins}m`}
                    className="h-full rounded-r-full bg-amber-400 transition-all duration-300"
                  />
                )}
              </div>
            </div>

            <div>
              <div className="mb-1 flex justify-between font-mono text-[10px] text-slate-400">
                <span>AVAILABLE BUFFER ({availableBufferMins}m)</span>
                <span
                  className={
                    isBroken ? "font-bold text-rose-300" : "text-emerald-300"
                  }
                >
                  {availableBufferMins >= 0
                    ? `${availableBufferMins}m`
                    : `${availableBufferMins}m`}
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-900 ring-1 ring-slate-800">
                <div
                  style={{ width: availablePct }}
                  className={`h-full rounded-full transition-all duration-300 ${
                    isBroken ? "bg-rose-500" : "bg-emerald-400"
                  }`}
                />
              </div>
            </div>
          </div>

          {/* 4-Factor Breakdown Pills */}
          <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#060B16] px-2.5 py-1.5">
              <span className="flex items-center gap-1 text-slate-300">
                <Building2 className="h-3 w-3 text-sky-400" />
                Station
              </span>
              <span className="font-mono font-bold text-sky-300">
                {breakdown.baseStationMins}m
              </span>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#060B16] px-2.5 py-1.5">
              <span className="flex items-center gap-1 text-slate-300">
                <Footprints className="h-3 w-3 text-orange-400" />
                Platform
              </span>
              <span
                className={`font-mono font-bold ${
                  platformsDiffer ? "text-orange-300" : "text-emerald-300"
                }`}
              >
                +{breakdown.platformPenaltyMins}m
              </span>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#060B16] px-2.5 py-1.5">
              <span className="flex items-center gap-1 text-slate-300">
                <Briefcase className="h-3 w-3 text-cyan-300" />
                Luggage
              </span>
              <span className="font-mono font-bold text-cyan-200">
                +{breakdown.luggagePenaltyMins}m
              </span>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#060B16] px-2.5 py-1.5">
              <span className="flex items-center gap-1 text-slate-300">
                <CloudFog className="h-3 w-3 text-amber-400" />
                Fog Stale
              </span>
              <span
                className={`font-mono font-bold ${
                  breakdown.stalenessPenaltyMins > 0
                    ? "text-amber-300"
                    : "text-slate-400"
                }`}
              >
                +{breakdown.stalenessPenaltyMins}m
              </span>
            </div>
          </div>
        </div>

        {/* Leg 2 Departure Node */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-700/80 bg-[#070D1A] p-4 lg:col-span-4">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-cyan-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-cyan-300">
                <ArrowRight className="h-3.5 w-3.5" />
                LEG 2 CONNECTING
              </span>

              {riskState === "MISSED" || riskState === "AT_RISK" ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-rose-400/40 bg-rose-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-rose-300">
                  <AlertTriangle className="h-3 w-3" />
                  {riskState === "MISSED" ? "MISSED" : "AT RISK"}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  CATCHABLE
                </span>
              )}
            </div>

            <div className="mt-2 font-mono text-lg font-bold text-white">
              {leg2.trainNo}{" "}
              <span className="text-sm font-normal text-slate-400">
                {routeMeta.leg2Name !== `Train ${leg2.trainNo}`
                  ? `• ${routeMeta.leg2Name}`
                  : ""}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              {routeMeta.transferStation} → {routeMeta.destinationStation}
            </p>
          </div>

          <div className="mt-4 flex items-end justify-between border-t border-slate-800 pt-3">
            <div>
              <div className="text-[11px] text-slate-400">
                Scheduled Departure
              </div>
              <div className="font-mono text-2xl font-black tabular-nums text-white">
                {formatTimeShort(leg2.scheduledDeparture)}
              </div>
            </div>

            <div className="text-right">
              <div className="text-[11px] text-slate-400">
                Departure Platform
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold">
                <span className="rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 text-slate-100">
                  {formatPlatformDisplay(leg2.platform)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
