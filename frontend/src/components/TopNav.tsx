"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Show, SignInButton, SignUpButton, UserButton } from "@clerk/nextjs";
import {
  CloudFog,
  Cpu,
  Database,
  Radio,
  ArrowLeft,
  Info,
  ShieldCheck,
} from "lucide-react";
import {
  getConfiguredApiUrl,
  getDataSourcePreference,
  setDataSourcePreference,
  subscribeDataSourcePreference,
} from "@/lib/api";

interface TopNavProps {
  activeTripId?: string;
  onSourceModeChange?: (useMock: boolean) => void;
  rightSlot?: React.ReactNode;
}

export function TopNav({
  activeTripId,
  onSourceModeChange,
  rightSlot,
}: TopNavProps) {
  const apiUrl = getConfiguredApiUrl();
  const pref = useSyncExternalStore(
    subscribeDataSourcePreference,
    getDataSourcePreference,
    () => (apiUrl ? "live" : "mock")
  );
  const useMock = !apiUrl || pref === "mock";
  const [showEnvNote, setShowEnvNote] = useState<boolean>(false);

  const handleToggle = () => {
    if (!apiUrl) {
      setShowEnvNote((prev) => !prev);
      setDataSourcePreference("mock");
      onSourceModeChange?.(true);
      return;
    }

    const nextUseMock = !useMock;
    setDataSourcePreference(nextUseMock ? "mock" : "live");
    onSourceModeChange?.(nextUseMock);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#060B14]/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="group flex items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/10 text-sky-300 shadow-[0_0_20px_rgba(56,189,248,0.2)] transition-transform group-hover:scale-105">
              <CloudFog className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-slate-50">
                  FOG MODE
                </span>
                <span className="hidden rounded-full border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-sky-300 sm:inline-block">
                  Winter Corridor Telemetry
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                2-Leg Connection Risk &amp; Staleness Engine
              </p>
            </div>
          </Link>

          {activeTripId && (
            <Link
              href="/"
              className="ml-2 hidden items-center gap-1.5 rounded-lg border border-slate-700/70 bg-slate-900/80 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-sky-400/40 hover:text-white md:inline-flex"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              New Trip
            </Link>
          )}
        </div>

        <div className="relative flex flex-wrap items-center gap-2.5">
          {rightSlot}

          <button
            type="button"
            onClick={handleToggle}
            title={
              apiUrl
                ? `API URL: ${apiUrl}. Click to toggle between Live Vercel Backend and Local Mock Fallback.`
                : "NEXT_PUBLIC_API_URL not set — Local Mock Fallback active."
            }
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
              useMock
                ? "border-sky-400/35 bg-sky-950/60 text-sky-200 hover:border-sky-300/60"
                : "border-emerald-400/40 bg-emerald-950/60 text-emerald-200 hover:border-emerald-300/70"
            }`}
          >
            {useMock ? (
              <>
                <Cpu className="h-3.5 w-3.5 text-sky-300" />
                <span>Mock Fallback</span>
                <span className="rounded bg-sky-400/20 px-1.5 py-0.5 font-mono text-[10px] text-sky-200">
                  LOCAL
                </span>
              </>
            ) : (
              <>
                <Radio className="h-3.5 w-3.5 animate-pulse text-emerald-400" />
                <span>Live Backend</span>
                <span className="rounded bg-emerald-400/20 px-1.5 py-0.5 font-mono text-[10px] text-emerald-200">
                  VERCEL
                </span>
              </>
            )}
          </button>

          {!apiUrl && (
            <button
              type="button"
              onClick={() => setShowEnvNote((prev) => !prev)}
              aria-label="API URL Configuration Info"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-700/80 bg-slate-900/80 text-slate-300 hover:border-sky-400/40 hover:text-sky-200"
            >
              <Info className="h-3.5 w-3.5" />
            </button>
          )}

          {showEnvNote && (
            <div className="absolute right-0 top-12 z-50 w-80 rounded-xl border border-sky-400/30 bg-[#0B1426] p-3.5 text-xs text-slate-200 shadow-2xl">
              <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-sky-300">
                <Database className="h-3.5 w-3.5" />
                Backend URL Configuration
              </div>
              <p className="leading-relaxed text-slate-300">
                <code className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[11px] text-sky-200">
                  NEXT_PUBLIC_API_URL
                </code>{" "}
                is currently empty, so the local Risk Engine &amp; alert
                deduplication fallback is active. Set{" "}
                <code className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[11px] text-sky-200">
                  NEXT_PUBLIC_API_URL=/api
                </code>{" "}
                to route requests to the FastAPI + Upstash Redis service.
              </p>
            </div>
          )}

          <Show when="signed-out">
            <div className="flex items-center gap-2">
              <SignInButton>
                <button
                  type="button"
                  className="rounded-full border border-slate-700/80 bg-slate-900/80 px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:border-sky-400/50 hover:text-white"
                >
                  Sign in
                </button>
              </SignInButton>
              <SignUpButton>
                <button
                  type="button"
                  className="rounded-full bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400"
                >
                  Sign up
                </button>
              </SignUpButton>
            </div>
          </Show>

          <Show when="signed-in">
            <div className="flex items-center gap-2.5">
              <Link
                href="/admin"
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/80 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-amber-400/50 hover:text-amber-200"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
                <span>Admin</span>
              </Link>
              <UserButton />
            </div>
          </Show>
        </div>
      </div>
    </header>
  );
}
