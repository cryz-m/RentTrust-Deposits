import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Bricolage_Grotesque, Instrument_Sans } from "next/font/google";
import "./globals.css";

const heading = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-heading",
  display: "swap",
});
const body = Instrument_Sans({ subsets: ["latin"], variable: "--font-body", display: "swap" });

// The CSP nonce is generated per request in middleware.ts; statically prerendered pages
// would ship inline scripts without it, so every page must render at request time.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "RentTrust Deposits",
  description:
    "Plataforma de depósitos de garantía para hoteles y Airbnb impulsada por Trustless Work y Stellar.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es" className={`${heading.variable} ${body.variable}`}>
      <body className="min-h-screen font-sans antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:z-50 focus:m-3 focus:inline-block focus:rounded-lg focus:bg-slate-900 focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white"
        >
          Saltar al contenido principal
        </a>
        {children}
      </body>
    </html>
  );
}
