"use client";

import { useLang } from "@/components/auth/LanguageProvider";

/** Shown only in Hindi mode: long explanations on the page are still in English. */
export default function EnglishNote({ className = "" }: { className?: string }) {
  const { lang } = useLang();
  if (lang !== "hi") return null;
  return <p className={`text-[11.5px] text-slate-500 ${className}`} lang="hi">मुख्य लेबल हिन्दी में हैं; विस्तृत जानकारी अभी अंग्रेज़ी में है।</p>;
}
