"use client";

import { createContext, useContext, useState, useCallback, useEffect, useMemo, type ReactNode } from "react";

const translations = {
  en: {
    nav: { dashboard: "Fire Risk Map", gis: "Reserve Fire Alerts", monitoring: "NDVI Change", deforestation: "NDVI Trend", encroachment: "Land Cover Change", reserveRisk: "Reserve Risk Analysis", metrics: "Model Metrics", research: "Research Paper" },
    lang: { toggle: "हिन्दी", label: "Language" },
    dashboard: { title: "Fire Risk Map", loading: "Loading the fire risk map...", predict: "Check a point", predictOn: "Click the map", report: "Fire report (PDF)", highest: "Highest-risk cells", legend: "Fire risk score", cells: "cells", updated: "Updated", weatherOf: "Weather of", scoreNote: "Model score for each 0.5° cell from the weather, season, vegetation and elevation. It ranks places by risk; it is not the exact chance of a fire.", missing: "cells have no weather data and are left blank.", layersTitle: "Layers", heatmap: "Fire risk map", fires: "Satellite fires (24 h)", alerts: "Fires inside reserves", reserves: "Reserves", allIndia: "All India", approx: "approx. area", official: "OSM outline", hover: "Point at the map to read a cell" },
    deforestation: { title: "NDVI Trend", subtitle: "Yearly greenness (NDVI) from Sentinel-2 satellite images, 2019 onward", drawArea: "Draw Area", drawing: "Drawing...", report: "PDF Report", select: "Select Reserve", baseline: "Baseline", compare: "Compare", years: "Comparison Years", ndvi: "NDVI Guide", source: "Data Source", legend: { declining: "Declining", stable: "Stable", improving: "Improving" } },
  },
  hi: {
    nav: { dashboard: "अग्नि जोखिम मानचित्र", gis: "रिजर्व अग्नि अलर्ट", monitoring: "एनडीवीआई परिवर्तन", deforestation: "एनडीवीआई प्रवृत्ति", encroachment: "भूमि आवरण परिवर्तन", reserveRisk: "रिजर्व जोखिम विश्लेषण", metrics: "मॉडल मेट्रिक्स", research: "शोध पत्र" },
    lang: { toggle: "English", label: "भाषा" },
    dashboard: { title: "अग्नि जोखिम मानचित्र", loading: "अग्नि जोखिम मानचित्र लोड हो रहा है...", predict: "बिंदु जांचें", predictOn: "मानचित्र पर क्लिक करें", report: "अग्नि रिपोर्ट (PDF)", highest: "सबसे अधिक जोखिम वाले सेल", legend: "अग्नि जोखिम स्कोर", cells: "सेल", updated: "अपडेट", weatherOf: "मौसम का समय", scoreNote: "मौसम, ऋतु, वनस्पति और ऊंचाई से हर 0.5° सेल के लिए मॉडल स्कोर। यह स्थानों को जोखिम के अनुसार क्रम देता है; यह आग की सटीक संभावना नहीं है।", missing: "सेल में मौसम का डेटा नहीं है और वे खाली हैं।", layersTitle: "परतें", heatmap: "अग्नि जोखिम मानचित्र", fires: "उपग्रह से दिखी आग (24 घंटे)", alerts: "रिजर्व के अंदर आग", reserves: "रिजर्व", allIndia: "पूरा भारत", approx: "अनुमानित क्षेत्र", official: "OSM सीमा", hover: "सेल पढ़ने के लिए मानचित्र पर इंगित करें" },
    deforestation: { title: "एनडीवीआई प्रवृत्ति", subtitle: "Sentinel-2 उपग्रह चित्रों से वार्षिक हरियाली (NDVI), 2019 से", drawArea: "क्षेत्र बनाएं", drawing: "बनाया जा रहा है...", report: "पीडीएफ रिपोर्ट", select: "रिजर्व चुनें", baseline: "आधारभूत", compare: "तुलना", years: "तुलना वर्ष", ndvi: "एनडीवीआई गाइड", source: "डेटा स्रोत", legend: { declining: "गिरावट", stable: "स्थिर", improving: "सुधार" } },
  },
};

type LangKey = "en" | "hi";
type LangContextType = {
  lang: LangKey;
  setLang: (l: LangKey) => void;
  t: (section: keyof typeof translations.en, key: string) => string;
  /** Hindi for a plain English label (lib/hindi.ts); the same text when there is none or in English mode. */
  tx: (english: string) => string;
};

const LangContext = createContext<LangContextType>({ lang: "en", setLang: () => {}, t: () => "", tx: (s) => s });

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<LangKey>("en");

  useEffect(() => {
    const saved = localStorage.getItem("wf_lang") as LangKey | null;
    if (saved === "en" || saved === "hi") setLangState(saved);
  }, []);

  const setLang = useCallback((l: LangKey) => {
    setLangState(l);
    localStorage.setItem("wf_lang", l);
  }, []);

  const t = useCallback(
    (section: keyof typeof translations.en, key: string) => {
      const dict = translations[lang] as Record<string, unknown>;
      const sec = dict[section] as Record<string, string> | undefined;
      return sec?.[key] || (translations.en[section] as Record<string, string>)?.[key] || key;
    },
    [lang]
  );

  // The Hindi word list is downloaded only when Hindi is chosen.
  const [hindi, setHindi] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    if (lang === "hi" && !hindi) import("@/lib/hindi").then((m) => setHindi(m.HINDI)).catch(() => {});
  }, [lang, hindi]);
  const tx = useCallback((english: string) => (lang === "hi" ? hindi?.[english] ?? english : english), [lang, hindi]);

  // Tells browsers and screen readers which language the labels are in.
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  const value = useMemo(() => ({ lang, setLang, t, tx }), [lang, setLang, t, tx]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang() {
  return useContext(LangContext);
}
