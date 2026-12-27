"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLang } from "@/components/auth/LanguageProvider";
import { Languages, Menu, X } from "lucide-react";
import { useState } from "react";

export default function Navbar() {
  const path = usePathname();
  const { lang, setLang, t } = useLang();
  const [open, setOpen] = useState(false);

  const links = [
    { href: "/", label: t("nav", "dashboard") },
    { href: "/gis-portal", label: t("nav", "gis") },
    { href: "/monitoring", label: t("nav", "monitoring") },
    { href: "/deforestation", label: t("nav", "deforestation") },
    { href: "/encroachment", label: t("nav", "encroachment") },
    { href: "/forest-ops", label: t("nav", "reserveRisk") },
    { href: "/model-explanation", label: t("nav", "metrics") },
    { href: "/research", label: t("nav", "research") },
  ];

  return (
    <nav className="sticky top-0 z-50 border-b border-slate-200 bg-white">
      <div className="mx-auto flex h-16 max-w-[1400px] items-center px-4 md:px-6">
        <Link href="/" className="flex flex-col leading-none shrink-0">
          <span className="text-[28px] font-black tracking-tight text-orange-500">
            Wildfires
          </span>
          <span className="text-[13px] font-bold tracking-[0.2em] text-blue-600 uppercase -mt-0.5">
            India
          </span>
        </Link>

        <div className="hidden xl:flex flex-1 min-w-0 ml-4 items-center justify-center gap-0.5 2xl:gap-1 overflow-x-auto">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={path === l.href ? "page" : undefined}
              className={`relative shrink-0 whitespace-nowrap rounded-lg px-2.5 2xl:px-3 py-1.5 text-[13px] font-medium transition-colors ${
                path === l.href
                  ? "bg-blue-50 text-blue-700"
                  : "text-slate-500 hover:bg-slate-50 hover:text-slate-800"
              }`}
            >
              {l.label}
            </Link>
          ))}
        </div>

        <div className="ml-auto xl:ml-0 flex items-center gap-2">
          <button
            onClick={() => setLang(lang === "en" ? "hi" : "en")}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-bold text-slate-600 hover:bg-orange-50 hover:text-orange-600 transition-colors"
            title={t("lang", "label")}
          >
            <Languages className="h-4 w-4" />
            {t("lang", "toggle")}
          </button>
          <button
            onClick={() => setOpen((o) => !o)}
            className="xl:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-50"
            aria-label="Toggle menu"
            aria-expanded={open}
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>
      {open && (
        <div className="xl:hidden border-t border-slate-200 bg-white px-4 py-2 flex flex-col">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              onClick={() => setOpen(false)}
              aria-current={path === l.href ? "page" : undefined}
              className={`rounded-lg px-3 py-2.5 text-[14px] font-medium ${path === l.href ? "bg-blue-50 text-blue-700" : "text-slate-600"}`}
            >
              {l.label}
            </Link>
          ))}
        </div>
      )}
    </nav>
  );
}
