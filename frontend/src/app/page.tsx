import { TopNav } from "@/components/TopNav";
import { TripSetupForm } from "@/components/TripSetupForm";
import { CloudFog, ShieldAlert, RadioTower } from "lucide-react";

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

        <TripSetupForm />
      </main>
    </div>
  );
}
