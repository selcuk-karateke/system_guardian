import { Inter } from "next/font/google";
import "./monitor.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-inter",
});

export default function MonitorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className={`${inter.variable} fixed inset-0 overflow-hidden`}>
      {children}
    </div>
  );
}
