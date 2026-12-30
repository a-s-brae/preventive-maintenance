"use client";

import { useEffect } from "react";
import { Logo } from "@/components/logo";

/** Shown instead of a page that failed to load. */
export default function ErrorPage({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => console.error(error), [error]);
  return (
    <main className="mx-auto max-w-md px-4 py-24 text-center">
      <title>Something went wrong · PM System</title>
      <Logo className="mx-auto mb-8 h-6" />
      <h1 className="page-title">Something went wrong</h1>
      <p className="mt-2 text-sm text-neutral-600">This page couldn&apos;t load. Try again; if it keeps happening, tell an admin.</p>
      <div className="mt-6 flex justify-center gap-2">
        {/* Full page loads, so the server is asked again and no broken state is carried along. */}
        <button type="button" onClick={() => location.reload()} className="btn-primary">
          Try again
        </button>
        <a href="/" className="btn-secondary">
          Back to dashboard
        </a>
      </div>
      {error.digest && <p className="mt-6 text-xs text-neutral-500">Error code: {error.digest}</p>}
    </main>
  );
}
