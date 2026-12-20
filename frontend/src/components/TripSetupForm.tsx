"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@clerk/nextjs";
import {
  TrainFront,
  Sparkles,
  ArrowRight,
  Clock,
  MapPin,
  Briefcase,
  Accessibility,
  Feather,
  Mail,
  Phone,
  ShieldCheck,
  AlertCircle,
  Building2,
  Snowflake,
} from "lucide-react";
import { LuggageLevel, StationSize } from "@/types/trip";
import {
  BASE_STATION_MINS,
  LUGGAGE_PENALTY_MINS,
  computeRiskAssessment,
  computeTransferBreakdown,
  diffMinutes,
  getDemoWinterTripDefaults,
  toLocalDateTimeInputValue,
} from "@/lib/riskEngine";
import { createTrip } from "@/lib/api";

interface FormState {
  originStation: string;
  transferStation: string;
  destinationStation: string;
  leg1TrainNo: string;
  leg1Name: string;
  leg1Arrival: string;
  leg1Platform: string;
  leg2TrainNo: string;
  leg2Name: string;
  leg2Departure: string;
  leg2Platform: string;
  stationSize: StationSize;
  luggageLevel: LuggageLevel;
  userEmail: string;
  userPhone: string;
}

function createEmptyInitialForm(): FormState {
  return {
    originStation: "",
    transferStation: "",
    destinationStation: "",
    leg1TrainNo: "",
    leg1Name: "",
    leg1Arrival: "2026-12-20T08:00",
    leg1Platform: "1",
    leg2TrainNo: "",
    leg2Name: "",
    leg2Departure: "2026-12-20T08:45",
    leg2Platform: "1",
    stationSize: "medium",
    luggageLevel: "light",
    userEmail: "",
    userPhone: "",
  };
}

export function TripSetupForm() {
  const router = useRouter();
  const { getToken } = useAuth();
  const [form, setForm] = useState<FormState>(createEmptyInitialForm);
  const [demoLoaded, setDemoLoaded] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const preview = useMemo(() => {
    const gapMins =
      form.leg1Arrival && form.leg2Departure
        ? diffMinutes(form.leg2Departure, form.leg1Arrival)
        : 0;
    const { breakdown } = computeTransferBreakdown({
      stationSize: form.stationSize,
      luggageLevel: form.luggageLevel,
      leg1Platform: form.leg1Platform || "1",
      leg2Platform: form.leg2Platform || "1",
      lastUpdateAgeMins: 0,
    });
    const assessment = computeRiskAssessment(
      gapMins,
      breakdown.totalRequiredMins
    );
    return {
      gapMins,
      breakdown,
      ...assessment,
      slackMins: Number((gapMins - breakdown.totalRequiredMins).toFixed(1)),
    };
  }, [
    form.leg1Arrival,
    form.leg2Departure,
    form.stationSize,
    form.luggageLevel,
    form.leg1Platform,
    form.leg2Platform,
  ]);

  const handleLoadDemo = () => {
    const demo = getDemoWinterTripDefaults();
    setForm({
      originStation: demo.routeMeta.originStation,
      transferStation: demo.routeMeta.transferStation,
      destinationStation: demo.routeMeta.destinationStation,
      leg1TrainNo: demo.payload.leg1.trainNo,
      leg1Name: demo.routeMeta.leg1Name,
      leg1Arrival: toLocalDateTimeInputValue(
        new Date(demo.payload.leg1.scheduledArrival)
      ),
      leg1Platform: demo.payload.leg1.platform,
      leg2TrainNo: demo.payload.leg2.trainNo,
      leg2Name: demo.routeMeta.leg2Name,
      leg2Departure: toLocalDateTimeInputValue(
        new Date(demo.payload.leg2.scheduledDeparture)
      ),
      leg2Platform: demo.payload.leg2.platform,
      stationSize: demo.payload.stationSize,
      luggageLevel: demo.payload.luggageLevel,
      userEmail: demo.payload.userEmail,
      userPhone: demo.payload.userPhone,
    });
    setDemoLoaded(true);
    setError(null);
  };

  const handleLaunch = async (overrideDemo = false) => {
    setError(null);

    let activeForm = form;
    if (overrideDemo) {
      const demo = getDemoWinterTripDefaults();
      activeForm = {
        originStation: demo.routeMeta.originStation,
        transferStation: demo.routeMeta.transferStation,
        destinationStation: demo.routeMeta.destinationStation,
        leg1TrainNo: demo.payload.leg1.trainNo,
        leg1Name: demo.routeMeta.leg1Name,
        leg1Arrival: toLocalDateTimeInputValue(
          new Date(demo.payload.leg1.scheduledArrival)
        ),
        leg1Platform: demo.payload.leg1.platform,
        leg2TrainNo: demo.payload.leg2.trainNo,
        leg2Name: demo.routeMeta.leg2Name,
        leg2Departure: toLocalDateTimeInputValue(
          new Date(demo.payload.leg2.scheduledDeparture)
        ),
        leg2Platform: demo.payload.leg2.platform,
        stationSize: demo.payload.stationSize,
        luggageLevel: demo.payload.luggageLevel,
        userEmail: demo.payload.userEmail,
        userPhone: demo.payload.userPhone,
      };
      setForm(activeForm);
      setDemoLoaded(true);
    }

    if (!activeForm.leg1TrainNo.trim() || !activeForm.leg2TrainNo.trim()) {
      setError("Please enter train numbers for both Leg 1 and Leg 2.");
      return;
    }

    if (!activeForm.leg1Arrival || !activeForm.leg2Departure) {
      setError("Please provide both Leg 1 arrival and Leg 2 departure times.");
      return;
    }

    const gap = diffMinutes(activeForm.leg2Departure, activeForm.leg1Arrival);
    if (gap <= 0) {
      setError(
        "Leg 2 departure must be scheduled after Leg 1 arrival time."
      );
      return;
    }

    if (!activeForm.userEmail.trim() && !activeForm.userPhone.trim()) {
      setError("Provide at least an email or phone number for SNS alerts.");
      return;
    }

    setSubmitting(true);
    try {
      const token = await getToken();
      const created = await createTrip(
        {
          userEmail: activeForm.userEmail.trim() || "traveler@fogmode.in",
          userPhone: activeForm.userPhone.trim() || "+919876543210",
          leg1: {
            trainNo: activeForm.leg1TrainNo.trim(),
            scheduledArrival: new Date(activeForm.leg1Arrival).toISOString(),
            platform: activeForm.leg1Platform.trim() || "1",
          },
          leg2: {
            trainNo: activeForm.leg2TrainNo.trim(),
            scheduledDeparture: new Date(activeForm.leg2Departure).toISOString(),
            platform: activeForm.leg2Platform.trim() || "1",
          },
          stationSize: activeForm.stationSize,
          luggageLevel: activeForm.luggageLevel,
        },
        {
          originStation: activeForm.originStation.trim() || "Origin Station",
          transferStation:
            activeForm.transferStation.trim() || "Transfer Junction",
          destinationStation:
            activeForm.destinationStation.trim() || "Final Destination",
          leg1Name:
            activeForm.leg1Name.trim() ||
            `Train ${activeForm.leg1TrainNo.trim()}`,
          leg2Name:
            activeForm.leg2Name.trim() ||
            `Train ${activeForm.leg2TrainNo.trim()}`,
        },
        token
      );

      router.push(`/trip/${encodeURIComponent(created.tripId)}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to create trip. Try switching to Mock Fallback in the header."
      );
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handleLaunch(false);
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Main 2-Leg Trip Setup Form */}
      <form
        onSubmit={handleSubmit}
        className="frost-card min-w-0 rounded-2xl p-5 sm:p-7 lg:col-span-8"
      >
        {/* Quick-Fill Demo Banner */}
        <div className="mb-6 flex flex-col justify-between gap-4 rounded-xl border border-sky-400/30 bg-gradient-to-r from-sky-950/70 via-slate-900/90 to-cyan-950/50 p-4 md:flex-row md:items-center">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-300">
              <Snowflake className="h-3.5 w-3.5 shrink-0" />
              1-Click Hackathon Demo Preset
            </div>
            <p className="text-sm text-slate-200">
              Pre-loads the North India winter fog corridor:{" "}
              <span className="font-semibold text-white">
                Delhi → Kanpur → Varanasi
              </span>{" "}
              (47m gap, Major Hub, PF 2).
            </p>
          </div>
          <div className="shrink-0 max-w-full">
            <button
              type="button"
              onClick={handleLoadDemo}
              className="inline-flex w-full max-w-full items-center justify-center gap-2 rounded-xl border border-sky-300/50 bg-sky-400 px-4 py-2.5 text-center text-sm font-bold text-slate-950 shadow-[0_0_24px_rgba(56,189,248,0.35)] transition-all hover:bg-sky-300 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-white md:w-auto"
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              <span>Load Demo Winter Trip</span>
            </button>
          </div>
        </div>

        {demoLoaded && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-400/30 bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-200">
            <span>
              Demo preset loaded: <strong>12302 Howrah Rajdhani</strong> (06:15
              PF 2) → <strong>12560 Shiv Ganga Exp</strong> (07:02 PF 2).
            </span>
            <button
              type="button"
              onClick={() => void handleLaunch(false)}
              disabled={submitting}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-400 px-3 py-1 font-bold text-slate-950 hover:bg-emerald-300"
            >
              Launch Dashboard
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-400/40 bg-rose-950/50 p-3.5 text-sm text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {/* Corridor Names (Optional UI context) */}
        <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label
              htmlFor="originStation"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-300"
            >
              <MapPin className="h-3.5 w-3.5 text-sky-400" />
              Origin Station
            </label>
            <input
              id="originStation"
              type="text"
              placeholder="e.g. New Delhi (NDLS)"
              value={form.originStation}
              onChange={(e) =>
                setForm((p) => ({ ...p, originStation: e.target.value }))
              }
              className="w-full rounded-xl border border-slate-700/80 bg-[#070D1A] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400"
            />
          </div>
          <div>
            <label
              htmlFor="transferStation"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-300"
            >
              <Building2 className="h-3.5 w-3.5 text-amber-400" />
              Transfer Hub
            </label>
            <input
              id="transferStation"
              type="text"
              placeholder="e.g. Kanpur Central (CNB)"
              value={form.transferStation}
              onChange={(e) =>
                setForm((p) => ({ ...p, transferStation: e.target.value }))
              }
              className="w-full rounded-xl border border-slate-700/80 bg-[#070D1A] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400"
            />
          </div>
          <div>
            <label
              htmlFor="destinationStation"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-300"
            >
              <MapPin className="h-3.5 w-3.5 text-emerald-400" />
              Final Destination
            </label>
            <input
              id="destinationStation"
              type="text"
              placeholder="e.g. Varanasi Jn (BSB)"
              value={form.destinationStation}
              onChange={(e) =>
                setForm((p) => ({ ...p, destinationStation: e.target.value }))
              }
              className="w-full rounded-xl border border-slate-700/80 bg-[#070D1A] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400"
            />
          </div>
        </div>

        {/* Two-Leg Cards */}
        <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Leg 1 */}
          <div className="rounded-xl border border-slate-700/70 bg-[#081020]/90 p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-sky-500/20 font-mono text-xs font-bold text-sky-300">
                  L1
                </span>
                <h2 className="text-sm font-semibold text-white">
                  Leg 1 — Inbound Train
                </h2>
              </div>
              <span className="font-mono text-[11px] text-slate-400">
                Fog Exposed
              </span>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2">
                  <label
                    htmlFor="leg1TrainNo"
                    className="mb-1 block text-xs text-slate-300"
                  >
                    Train Number *
                  </label>
                  <input
                    id="leg1TrainNo"
                    type="text"
                    required
                    placeholder="e.g. 12302"
                    value={form.leg1TrainNo}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, leg1TrainNo: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#050A14] px-3 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="leg1Platform"
                    className="mb-1 block text-xs text-slate-300"
                  >
                    Platform *
                  </label>
                  <input
                    id="leg1Platform"
                    type="text"
                    required
                    placeholder="2"
                    value={form.leg1Platform}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, leg1Platform: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#050A14] px-3 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="leg1Arrival"
                  className="mb-1 flex items-center gap-1.5 text-xs text-slate-300"
                >
                  <Clock className="h-3.5 w-3.5 text-sky-400" />
                  Scheduled Arrival at Transfer Hub *
                </label>
                <input
                  id="leg1Arrival"
                  type="datetime-local"
                  required
                  value={form.leg1Arrival}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, leg1Arrival: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#050A14] px-3 py-2 font-mono text-sm text-white focus:border-sky-400 focus:outline-none [color-scheme:dark]"
                />
              </div>
            </div>
          </div>

          {/* Leg 2 */}
          <div className="rounded-xl border border-slate-700/70 bg-[#081020]/90 p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-cyan-500/20 font-mono text-xs font-bold text-cyan-300">
                  L2
                </span>
                <h2 className="text-sm font-semibold text-white">
                  Leg 2 — Connecting Train
                </h2>
              </div>
              <span className="font-mono text-[11px] text-slate-400">
                Hard Cutoff
              </span>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2">
                  <label
                    htmlFor="leg2TrainNo"
                    className="mb-1 block text-xs text-slate-300"
                  >
                    Train Number *
                  </label>
                  <input
                    id="leg2TrainNo"
                    type="text"
                    required
                    placeholder="e.g. 12560"
                    value={form.leg2TrainNo}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, leg2TrainNo: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#050A14] px-3 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="leg2Platform"
                    className="mb-1 block text-xs text-slate-300"
                  >
                    Platform *
                  </label>
                  <input
                    id="leg2Platform"
                    type="text"
                    required
                    placeholder="2"
                    value={form.leg2Platform}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, leg2Platform: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#050A14] px-3 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="leg2Departure"
                  className="mb-1 flex items-center gap-1.5 text-xs text-slate-300"
                >
                  <Clock className="h-3.5 w-3.5 text-cyan-400" />
                  Scheduled Departure from Hub *
                </label>
                <input
                  id="leg2Departure"
                  type="datetime-local"
                  required
                  value={form.leg2Departure}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, leg2Departure: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#050A14] px-3 py-2 font-mono text-sm text-white focus:border-sky-400 focus:outline-none [color-scheme:dark]"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Station Size & Luggage / Mobility */}
        <div className="mb-6 grid grid-cols-1 gap-5 md:grid-cols-2">
          {/* Station Size */}
          <div>
            <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-300">
              Transfer Station Size
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "small", label: "Small", desc: "5m base" },
                  { id: "medium", label: "Medium", desc: "10m base" },
                  { id: "major", label: "Major", desc: "15m base" },
                ] as const
              ).map((option) => {
                const selected = form.stationSize === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() =>
                      setForm((p) => ({ ...p, stationSize: option.id }))
                    }
                    className={`rounded-xl border px-3 py-2.5 text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                      selected
                        ? "border-sky-400 bg-sky-500/15 text-white shadow-[0_0_18px_rgba(56,189,248,0.18)]"
                        : "border-slate-700/80 bg-[#070D1A] text-slate-300 hover:border-slate-500"
                    }`}
                  >
                    <div className="text-sm font-semibold">{option.label}</div>
                    <div className="font-mono text-[11px] text-sky-300">
                      {option.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Luggage / Mobility */}
          <div>
            <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-300">
              Luggage &amp; Mobility Profile
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  {
                    id: "light",
                    label: "Light",
                    desc: "+0m",
                    icon: Feather,
                  },
                  {
                    id: "heavy",
                    label: "Heavy",
                    desc: "+5m",
                    icon: Briefcase,
                  },
                  {
                    id: "assisted",
                    label: "Assisted",
                    desc: "+10m",
                    icon: Accessibility,
                  },
                ] as const
              ).map((option) => {
                const selected = form.luggageLevel === option.id;
                const Icon = option.icon;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() =>
                      setForm((p) => ({ ...p, luggageLevel: option.id }))
                    }
                    className={`rounded-xl border px-3 py-2.5 text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                      selected
                        ? "border-cyan-400 bg-cyan-500/15 text-white shadow-[0_0_18px_rgba(34,211,238,0.18)]"
                        : "border-slate-700/80 bg-[#070D1A] text-slate-300 hover:border-slate-500"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-sm font-semibold">
                      <Icon className="h-3.5 w-3.5 text-cyan-300" />
                      {option.label}
                    </div>
                    <div className="font-mono text-[11px] text-cyan-300">
                      {option.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* SNS Alert Destinations */}
        <div className="mb-6 rounded-xl border border-slate-700/70 bg-[#081020]/80 p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Alert Channels (Escalation Only — Deduplicated)
            </span>
            <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
              NO SPAM
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="userEmail"
                className="mb-1 flex items-center gap-1.5 text-xs text-slate-300"
              >
                <Mail className="h-3.5 w-3.5 text-sky-400" />
                Alert Email *
              </label>
              <input
                id="userEmail"
                type="email"
                placeholder="traveler@fogmode.in"
                value={form.userEmail}
                onChange={(e) =>
                  setForm((p) => ({ ...p, userEmail: e.target.value }))
                }
                className="w-full rounded-lg border border-slate-700 bg-[#050A14] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="userPhone"
                className="mb-1 flex items-center gap-1.5 text-xs text-slate-300"
              >
                <Phone className="h-3.5 w-3.5 text-sky-400" />
                SMS Number (E.164) *
              </label>
              <input
                id="userPhone"
                type="tel"
                placeholder="+919876543210"
                value={form.userPhone}
                onChange={(e) =>
                  setForm((p) => ({ ...p, userPhone: e.target.value }))
                }
                className="w-full rounded-lg border border-slate-700 bg-[#050A14] px-3 py-2 font-mono text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Submit */}
        <div className="flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
          <p className="text-xs text-slate-400">
            Submits <code className="font-mono text-sky-300">POST /api/trips</code>{" "}
            and arms the Vercel Schedules connection evaluator.
          </p>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-400 to-cyan-300 px-6 py-3 text-sm font-bold text-slate-950 shadow-[0_0_28px_rgba(56,189,248,0.35)] transition-all hover:brightness-105 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <TrainFront className="h-4 w-4" />
            {submitting
              ? "Arming Fog Monitor..."
              : "Start Live Connection Monitor"}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </form>

      {/* Right Column: Live Pre-flight Transfer Window Preview */}
      <aside className="min-w-0 space-y-4 lg:col-span-4">
        <div className="frost-card rounded-2xl p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-sky-300">
              Dynamic Transfer Preview
            </h3>
            <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 font-mono text-[11px] text-slate-300">
              LIVE FORMULA
            </span>
          </div>

          <div className="mb-4 grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-800 bg-[#070D1A] p-3">
              <div className="text-[11px] text-slate-400">
                Scheduled Buffer
              </div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
                {preview.gapMins > 0 ? `${preview.gapMins}m` : "--"}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#070D1A] p-3">
              <div className="text-[11px] text-slate-400">
                Required Window
              </div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-sky-300">
                {preview.breakdown.totalRequiredMins}m
              </div>
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-800 bg-[#070D1A] p-3.5 text-xs">
            <div className="flex items-center justify-between text-slate-300">
              <span>Base Station ({form.stationSize})</span>
              <span className="font-mono font-semibold text-white">
                {BASE_STATION_MINS[form.stationSize]}m
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span>
                Platform Change (PF {form.leg1Platform || "1"} → PF{" "}
                {form.leg2Platform || "1"})
              </span>
              <span
                className={`font-mono font-semibold ${
                  preview.breakdown.platformPenaltyMins > 0
                    ? "text-amber-300"
                    : "text-emerald-300"
                }`}
              >
                +{preview.breakdown.platformPenaltyMins}m
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span>Luggage / Mobility ({form.luggageLevel})</span>
              <span className="font-mono font-semibold text-white">
                +{LUGGAGE_PENALTY_MINS[form.luggageLevel]}m
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span>Fog Staleness Uncertainty</span>
              <span className="font-mono font-semibold text-sky-300">
                +0m (LIVE)
              </span>
            </div>
            <div className="my-1 border-t border-slate-800 pt-2 flex items-center justify-between font-semibold">
              <span className="text-slate-200">Initial Net Margin</span>
              <span
                className={`font-mono ${
                  preview.slackMins >= 15
                    ? "text-emerald-300"
                    : preview.slackMins >= 5
                    ? "text-amber-300"
                    : "text-rose-300"
                }`}
              >
                {preview.slackMins >= 0
                  ? `+${preview.slackMins}m`
                  : `${preview.slackMins}m`}
              </span>
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between rounded-xl border border-slate-800 bg-[#070D1A] px-3.5 py-2.5 text-xs">
            <span className="text-slate-300">Baseline Risk Estimate</span>
            <span
              className={`inline-flex items-center gap-1.5 font-mono font-bold ${
                preview.riskState === "SAFE"
                  ? "text-emerald-300"
                  : preview.riskState === "WATCH"
                  ? "text-amber-300"
                  : preview.riskState === "AT_RISK"
                  ? "text-orange-300"
                  : "text-rose-300"
              }`}
            >
              <ShieldCheck className="h-4 w-4" />
              {preview.riskState} ({preview.riskScore}/100)
            </span>
          </div>
        </div>

        <div className="frost-card rounded-2xl p-5 text-xs text-slate-300">
          <h4 className="mb-2 font-semibold uppercase tracking-wider text-slate-200">
            Why Fog Mode Exists
          </h4>
          <ul className="space-y-2 leading-relaxed">
            <li className="flex gap-2">
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400" />
              <span>
                <strong className="text-white">Patchy Signal Protection:</strong>{" "}
                When fog drops GPS feeds for &gt;15m, Fog Mode adds{" "}
                <code className="font-mono text-sky-300">
                  (age - 15) × 0.5m
                </code>{" "}
                uncertainty instead of assuming zero delay.
              </span>
            </li>
            <li className="flex gap-2">
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-400" />
              <span>
                <strong className="text-white">Personal Transfer Window:</strong>{" "}
                Accounts for footbridge platform shifts (+6m) and heavy winter
                luggage (+5m/+10m).
              </span>
            </li>
            <li className="flex gap-2">
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
              <span>
                <strong className="text-white">Smart SNS Deduplication:</strong>{" "}
                Only texts/emails on risk escalation or new viable backups.
              </span>
            </li>
          </ul>
        </div>
      </aside>
    </div>
  );
}
