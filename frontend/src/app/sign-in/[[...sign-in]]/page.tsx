import { Suspense } from "react";
import { SignIn } from "@clerk/nextjs";
import { TopNav } from "@/components/TopNav";

export default function SignInPage() {
  return (
    <div className="frost-grid flex min-h-screen flex-col">
      <TopNav />
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <Suspense
          fallback={
            <div className="text-sm text-slate-400">
              Loading sign-in form...
            </div>
          }
        >
          <SignIn />
        </Suspense>
      </main>
    </div>
  );
}
