import { Anton, Inter_Tight, JetBrains_Mono } from "next/font/google";

// Shared by the portfolio (layout.tsx) and the admin site (layout.admin.tsx).
const anton = Anton({ weight: "400", subsets: ["latin"], variable: "--font-anton", display: "swap" });
const interTight = Inter_Tight({ subsets: ["latin"], variable: "--font-inter-tight", display: "swap" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap", preload: false });

export const fontVars = `${anton.variable} ${interTight.variable} ${jetbrains.variable}`;
