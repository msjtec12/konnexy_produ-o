"use client";

import { useEffect } from "react";

export function PwaRegistrar() {
  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      "serviceWorker" in navigator &&
      process.env.NODE_ENV !== "test"
    ) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Silencioso caso o browser bloqueie SW em contexto sem HTTPS
      });
    }
  }, []);

  return null;
}
