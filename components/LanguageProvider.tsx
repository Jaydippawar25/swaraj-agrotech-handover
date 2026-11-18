"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { TRANSLATIONS, type Language } from "@/lib/i18n/translations";

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: string, fallback?: string) => string;
}

const LanguageContext = createContext<LanguageContextType>({
  language: "en",
  setLanguage: () => {},
  t: (key: string, fallback?: string) => fallback ?? key,
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>("en");

  useEffect(() => {
    try {
      const stored = localStorage.getItem("swaraj-language") as Language | null;
      if (stored === "en" || stored === "mr" || stored === "hi") {
        setLanguageState(stored);
        document.documentElement.lang = stored;
      }
    } catch {}
  }, []);

  const setLanguage = useCallback((newLang: Language) => {
    setLanguageState(newLang);
    try {
      localStorage.setItem("swaraj-language", newLang);
      document.documentElement.lang = newLang;
    } catch {}
  }, []);

  const t = useCallback(
    (key: string, fallback?: string): string => {
      if (!key || typeof key !== "string") return fallback ?? "";
      const cleanKey = key.trim();
      const entry =
        TRANSLATIONS[cleanKey] ||
        TRANSLATIONS[cleanKey.toLowerCase()] ||
        TRANSLATIONS[key];
      if (entry && entry[language]) {
        return entry[language];
      }
      return fallback ?? key;
    },
    [language]
  );

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
