import { Suspense } from "react";
import { SignInForm } from "@/components/SignInForm";
import { safeNext } from "@/lib/session";

export const metadata = { title: "Sign in · Rental Tracker" };

/** The site password's sign-in page; the proxy sends signed-out visitors here. */
export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <div className="mx-auto w-full max-w-sm px-4 pt-16">
      <h1 className="text-xl font-semibold text-slate-900">Sign in</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">Enter the site password. You&apos;ll stay signed in on this device for 90 days.</p>
      <Suspense fallback={<div className="h-32 animate-pulse rounded-xl bg-slate-100" />}>
        <WithNext searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function WithNext({ searchParams }: Pick<PageProps<"/sign-in">, "searchParams">) {
  return <SignInForm next={safeNext((await searchParams).next)} />;
}
