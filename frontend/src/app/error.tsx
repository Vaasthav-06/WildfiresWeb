"use client";

import { useEffect } from "react";

export default function Error({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-[calc(100vh-64px)] flex-col items-center justify-center gap-3 p-6 text-center">
      <h2 className="text-lg font-semibold text-slate-800">Something went wrong</h2>
      <p className="max-w-md text-sm text-slate-500">
        This page hit an unexpected problem. Try again; if it keeps happening, the server may be unavailable.
      </p>
      <button onClick={() => unstable_retry()} className="rounded-md bg-slate-900 px-4 py-2 text-sm text-white hover:bg-slate-700">
        Try again
      </button>
    </div>
  );
}
