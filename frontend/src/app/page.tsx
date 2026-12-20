import { Suspense } from "react";
import { Show, SignInButton, SignUpButton } from "@clerk/nextjs";
import { TopNav } from "@/components/TopNav";
import { TripSetupForm } from "@/components/TripSetupForm";
import { CloudFog, ShieldAlert, RadioTower, LockKeyhole } from "lucide-react";

export default function HomePage() {
  return (
    <div className="frost-grid flex min-h-screen flex-col">
      <TopNav />

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-7 sm:px-6 lg:py-10">
        {/* Hero Header */}
        <section className="mb-7 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div className="max-w-3xl space-y-2.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-sky-400/30 bg-sky-500/10 px-3 py-1 text-xs font-semibold text-sky-300">
              <CloudFog className="h-3.5 w-3.5" />
              Vercel Services • Serverless Connection Monitor
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Never Miss a Winter Rail Connection to Silent Fog Delays
            </h1>
            <p className="text-sm leading-relaxed text-slate-300 sm:text-base">
              Configure your 2-leg itinerary below. Fog Mode combines hub transfer
              physics, platform changes, luggage mobility, and patchy GPS
              staleness decay into a live 0–100 connection risk engine.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5 text-xs">
            <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-2 text-slate-300">
              <RadioTower className="h-4 w-4 text-sky-400" />
              <span>Vercel Schedules Eval</span>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-2 text-slate-300">
              <ShieldAlert className="h-4 w-4 text-amber-400" />
              <span>Deduplicated Escalation Alerts</span>
            </div>
          </div>
        </section>

        <Suspense
          fallback={
            <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-8 text-sm text-slate-400">
              Checking authentication session...
            </div>
          }
        >
          <Show
            when="signed-in"
            fallback={
              <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-8 shadow-2xl backdrop-blur">
                <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
                  <div className="max-w-2xl space-y-2">
                    <div className="inline-flex items-center gap-2 rounded-full border border-sky-400/30 bg-sky-500/10 px-3 py-1 text-xs font-semibold text-sky-300">
                      <LockKeyhole className="h-3.5 w-3.5" />
                      Authenticated Workspace Required
                    </div>
                    <h2 className="text-xl font-semibold text-white">
                      Sign in to configure and monitor live connections
                    </h2>
                    <p className="text-sm text-slate-300">
                      Trips, recipient alert contacts, and simulation logs are
                      scoped to your authenticated Clerk account and persisted in
                      encrypted Upstash Redis storage.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <SignInButton>
                      <button
                        type="button"
                        className="rounded-xl border border-slate-700 bg-slate-800 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:border-sky-400/50 hover:bg-slate-700"
                      >
                        Sign in
                      </button>
                    </SignInButton>
                    <SignUpButton>
                      <button
                        type="button"
                        className="rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-400"
                      >
                        Create account
                      </button>
                    </SignUpButton>
                  </div>
                </div>
              </div>
            }
          >
            <TripSetupForm />
          </Show>
        </Suspense>
      </main>
    </div>
  );
}
