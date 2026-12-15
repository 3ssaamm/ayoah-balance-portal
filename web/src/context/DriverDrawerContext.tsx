import React, { createContext, useCallback, useContext, useState } from "react";

interface DriverDrawerContextValue {
  activeDriverName: string | null;
  openDriverProfile: (driverName: string) => void;
  closeDriverProfile: () => void;
}

const DriverDrawerContext = createContext<DriverDrawerContextValue | undefined>(undefined);

export function DriverDrawerProvider({ children }: { children: React.ReactNode }) {
  const [activeDriverName, setActiveDriverName] = useState<string | null>(null);

  const openDriverProfile = useCallback((driverName: string) => {
    const trimmed = String(driverName || "").trim();
    if (trimmed) setActiveDriverName(trimmed);
  }, []);

  const closeDriverProfile = useCallback(() => {
    setActiveDriverName(null);
  }, []);

  return (
    <DriverDrawerContext.Provider value={{ activeDriverName, openDriverProfile, closeDriverProfile }}>
      {children}
    </DriverDrawerContext.Provider>
  );
}

export function useDriverDrawer(): DriverDrawerContextValue {
  const ctx = useContext(DriverDrawerContext);
  if (!ctx) throw new Error("useDriverDrawer must be used inside DriverDrawerProvider");
  return ctx;
}
