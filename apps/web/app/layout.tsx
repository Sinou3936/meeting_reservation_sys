import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans_KR } from "next/font/google";
import { Suspense } from "react";
import { SiteHeader } from "@/lib/site-header";
import "./globals.css";

// 한글 글꼴은 조각이 많아 미리 불러오지 않는다
const plexSans = IBM_Plex_Sans_KR({ variable: "--font-plex-sans", weight: ["400", "600", "700"], preload: false });
const plexMono = IBM_Plex_Mono({ variable: "--font-plex-mono", weight: ["400", "600"], subsets: ["latin"] });

export const metadata: Metadata = {
  title: "회의실 예약",
  description: "회의실 예약 현황과 승인",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className={`${plexSans.variable} ${plexMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex min-h-14 w-full max-w-4xl flex-wrap items-center justify-between gap-x-4 px-4">
            <span className="flex items-center gap-2 font-bold">
              <span aria-hidden className="size-3 rounded-sm bg-signal" />
              회의실
            </span>
            <Suspense fallback={null}>
              <SiteHeader />
            </Suspense>
          </div>
        </header>
        <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
