"use client";

import dynamic from "next/dynamic";
import Link from "next/link";

const HudMount = dynamic(
  () =>
    import("@/jsos-hud/GuardianHudMount").then((mod) => mod.GuardianHudMount),
  {
    ssr: false,
    loading: () => (
      <div className="fixed inset-0 grid place-items-center bg-[#050508]">
        <div
          aria-hidden="true"
          className="h-[min(434px,80vmin)] w-[min(434px,80vmin)] rounded-full border-2 border-[rgba(255,190,90,0.22)]"
        />
      </div>
    ),
  },
);

export function HudClient() {
  return (
    <>
      <HudMount />
      <Link
        href="/"
        className="fixed bottom-3 left-3 z-[80] rounded-lg border border-[rgba(255,190,90,0.35)] bg-[rgba(5,5,8,0.88)] px-2 py-1 text-[11px] tracking-wide text-[#fff5e1]"
      >
        Dashboard
      </Link>
    </>
  );
}
