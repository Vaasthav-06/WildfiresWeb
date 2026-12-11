"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { LazyMotion, domAnimation } from "framer-motion";
import { AuthProvider } from "@/components/auth/AuthProvider";
import { LanguageProvider } from "@/components/auth/LanguageProvider";

export default function Providers({ children }: { children: React.ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, retry: 1 } } }));
  return (
    <QueryClientProvider client={qc}>
      <LanguageProvider>
        <LazyMotion features={domAnimation} strict>
          <AuthProvider>{children}</AuthProvider>
        </LazyMotion>
      </LanguageProvider>
    </QueryClientProvider>
  );
}
