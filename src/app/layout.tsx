import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PwaRegistrar } from "@/components/pwa/PwaRegistrar";

export const metadata: Metadata = {
  title: "Konnexy Produção — Experiência Operacional Multi-Perfil",
  description:
    "Plataforma operacional multi-tenant para gestão de produção, chão de fábrica PWA, supervisão, TV 16:9 e portal white-label do cliente.",
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: "#0f172a",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body className="min-h-screen bg-slate-50 text-slate-900">
        <PwaRegistrar />
        {children}
      </body>
    </html>
  );
}
