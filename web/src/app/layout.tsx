import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ErrorReporter } from "@/components/error-reporter";

export const metadata: Metadata = {
  title: { default: "Yahia Academy · يحيى أكاديمي", template: "%s · Yahia Academy" },
  applicationName: "Yahia Academy",
  description: "أكاديميتك الرقمية: أقسام، دروس، واجبات، ومتابعة طلابك في مكان واحد.",
};

export const viewport: Viewport = {
  themeColor: "#0b0e11",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body className="antialiased">
        <ErrorReporter />
        {children}
      </body>
    </html>
  );
}
