import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "tldraw/tldraw.css";
import { CommandPalette } from "@/components/command-palette/command-palette";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  applicationName: "LHY Canvas",
  title: "LHY Canvas · 本地 AI 图像工作台",
  description: "在本地无限画布中生成、批注并迭代图片。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="zh-CN"
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}
      style={{ colorScheme: "dark" }}
    >
      <body className="min-h-full flex flex-col">
        {/* Mounted once for the whole app: a shortcut that works on some
            screens and not others is worse than no shortcut, because the user
            has to remember where they are before pressing it. */}
        <TooltipProvider>
          {children}
          <CommandPalette />
        </TooltipProvider>
      </body>
    </html>
  );
}
