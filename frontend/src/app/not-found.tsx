"use client";

import Link from "next/link";
import { useLang } from "@/components/auth/LanguageProvider";

export default function NotFound() {
  const { tx } = useLang();
  return (
    <main className="flex h-[70vh] flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-[20px] font-bold text-slate-800">{tx("This page does not exist")}</h1>
      <p className="text-[14px] text-slate-500">{tx("Check the address, or use the menu above.")}</p>
      <Link href="/" className="rounded-lg bg-blue-600 px-4 py-2 text-[13px] font-medium text-white hover:bg-blue-700">{tx("Go to the Fire Risk Map")}</Link>
    </main>
  );
}
