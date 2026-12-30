import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Geist, Geist_Mono, Inter } from "next/font/google";
import { AppShell } from "@/components/dashboard/app-shell";
import { BackgroundJobsOverlay } from "@/components/jobs/background-jobs-overlay";
import { ActionToastHost } from "@/components/ui/action-toast";
import { isAuthEnabled } from "@/lib/auth/config";
import { getSessionUser } from "@/lib/auth/session";
import { isTotpRequired } from "@/lib/auth/users";
import "./globals.css";
import "./dashboard.css";
import "./jsos.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
});

const appUrl = process.env.APP_URL?.replace(/\/$/, "") || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: {
    default: "K.I.B.O.",
    template: "%s · K.I.B.O.",
  },
  description:
    "Agentless SSH monitoring and security for Linux servers",
  applicationName: "K.I.B.O.",
  openGraph: {
    title: "K.I.B.O.",
    description:
      "Agentless SSH monitoring and security for Linux servers",
    type: "website",
    locale: "de_DE",
    siteName: "K.I.B.O.",
  },
  twitter: {
    card: "summary_large_image",
    title: "K.I.B.O.",
    description:
      "Agentless SSH monitoring and security for Linux servers",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  if (isAuthEnabled()) {
    const user = await getSessionUser();
    if (user) {
      const path = (await headers()).get("x-sg-pathname") ?? "";
      const totpOn = await isTotpRequired(user).catch(() => false);
      if (
        !totpOn &&
        path &&
        !path.startsWith("/login") &&
        !path.startsWith("/settings") &&
        !path.startsWith("/api/")
      ) {
        redirect("/settings");
      }
    }
  }

  return (
    <html
      lang="de"
      className={`${geistSans.variable} ${geistMono.variable} ${inter.variable} h-full antialiased`}
    >
      <body className="h-full overflow-hidden bg-[#050508] text-[#fff5e1]">
        <AppShell>{children}</AppShell>
        <BackgroundJobsOverlay />
        <ActionToastHost />
      </body>
    </html>
  );
}
