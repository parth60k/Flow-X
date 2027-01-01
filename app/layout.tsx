import type { Metadata } from "next";
import "./globals.css";
import { FlowNav } from "@/components/FlowNav";
import { CinematicCharacterBackdrop } from "@/components/CinematicCharacterBackdrop";
import { WeaponAwakeningIntro } from "@/components/WeaponAwakeningIntro";
import { EnergyEffectsOverlay } from "@/components/EnergyEffectsOverlay";

export const metadata: Metadata = {
  title: "Flow — Zero-Knowledge n8n Workflow Packer",
  description:
    "Inspect, rewrite, archive, and encrypt n8n workflows entirely in your browser with Argon2id + AES-256-GCM. Zero plaintext leaves your device.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen overflow-x-hidden antialiased">
        <CinematicCharacterBackdrop />
        <WeaponAwakeningIntro />
        <EnergyEffectsOverlay />
        <FlowNav />
        <main className="relative z-10 mx-auto max-w-5xl px-5 pb-20 pt-8">
          {children}
        </main>
      </body>
    </html>
  );
}
