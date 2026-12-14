"use client";

import dynamic from "next/dynamic";
import { FileDown } from "lucide-react";
import TopBar from "@/components/layout/TopBar";
import Legend from "@/components/panels/Legend";
import LayerControls from "@/components/panels/LayerControls";
import BaseMapSwitch from "@/components/panels/BaseMapSwitch";
import ForestFilter from "@/components/panels/ForestFilter";
import TopRisksPanel from "@/components/panels/TopRisksPanel";
import HeatmapNotice from "@/components/overlays/HeatmapNotice";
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
    <main className="relative h-[calc(100vh-64px)] w-full overflow-hidden">
      <h1 className="sr-only">{t("dashboard", "title")}</h1>
      <MapView />
      <HeatmapNotice />
      <BaseMapSwitch />
      <ForestFilter />
      <LayerControls />
      <TopBar />
      <TopRisksPanel />
      <Legend />
      <PredictionModal />
      <a
        href={api(`/api/v1/reports/fire-risk?lang=${lang}`)}
        download
        className="absolute bottom-6 right-[18rem] z-30 hidden items-center gap-2 rounded-xl bg-white px-3.5 py-2 text-[12px] font-semibold text-blue-600 shadow-lg ring-1 ring-slate-200/80 transition-colors hover:bg-blue-50 md:flex"
      >
        <FileDown className="h-4 w-4" />
        {t("dashboard", "report")}
      </a>
    </main>
  );
}
