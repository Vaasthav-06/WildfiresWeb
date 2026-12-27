"use client";

import dynamic from "next/dynamic";
import TopBar from "@/components/layout/TopBar";
import Legend from "@/components/panels/Legend";
import LayerControls from "@/components/panels/LayerControls";
import BaseMapSwitch from "@/components/panels/BaseMapSwitch";
import ForestFilter from "@/components/panels/ForestFilter";
import TopRisksPanel from "@/components/panels/TopRisksPanel";
import MobilePanels from "@/components/panels/MobilePanels";
import HeatmapNotice from "@/components/overlays/HeatmapNotice";
import PdfButton from "@/components/ui/pdf-button";
import { api } from "@/lib/constants";
import { useLang } from "@/components/auth/LanguageProvider";

const MapView = dynamic(() => import("@/components/map/MapView"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 bg-[#1f1f1f]" />,
});
const PredictionModal = dynamic(() => import("@/components/overlays/PredictionModal"), { ssr: false });

export default function Home() {
  const { lang, t } = useLang();

  return (
    <main className="relative h-[calc(100dvh-65px)] w-full overflow-hidden">
      <h1 className="sr-only">{t("dashboard", "title")}</h1>
      <MapView />
      <HeatmapNotice />
      <BaseMapSwitch />
      <TopBar />
      {/* Side columns: panels share the height and scroll instead of covering each other on low screens. */}
      <div className="pointer-events-none absolute bottom-7 left-4 top-[88px] z-20 hidden w-60 flex-col justify-between gap-3 md:flex">
        <ForestFilter />
        <LayerControls />
      </div>
      <div className="pointer-events-none absolute bottom-6 right-4 top-[72px] z-20 hidden w-64 flex-col justify-between gap-3 md:flex">
        <TopRisksPanel />
        <div className="mt-auto shrink-0"><Legend /></div>
      </div>
      <MobilePanels />
      <PredictionModal />
      <div className="absolute bottom-6 right-[18rem] z-30 hidden md:block">
        <PdfButton url={api(`/api/v1/reports/fire-risk?lang=${lang}`)} filename="india_fire_report.pdf"
          className="flex items-center gap-2 rounded-xl bg-white px-3.5 py-2 text-[12px] font-semibold text-blue-600 shadow-lg ring-1 ring-slate-200/80 transition-colors hover:bg-blue-50 disabled:opacity-70">
          {t("dashboard", "report")}
        </PdfButton>
      </div>
    </main>
  );
}
