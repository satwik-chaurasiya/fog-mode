import { Suspense } from "react";
import { TripDashboardClient } from "@/components/TripDashboardClient";

function DashboardSkeleton() {
  return (
    <div className="frost-grid flex min-h-screen items-center justify-center bg-[#060B14] text-sm text-slate-300">
      Loading Fog Mode live telemetry...
    </div>
  );
}

export default function TripDashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <TripDashboardClient />
    </Suspense>
  );
}
