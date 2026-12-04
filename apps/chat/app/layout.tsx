import type { Metadata } from "next";
import "./globals.css";
import { DEFAULT_THEME, THEME_BOOT_SCRIPT } from "./lib/theme";

export const metadata: Metadata = {
  title: "Luxe Chat · Private Channels",
  description: "A restrained communication workspace with deterministic local affect analysis.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // The page is served in the default theme. The boot script changes data-luxe-theme before
    // hydration for a reader who chose the other one, so React mustn't flag the attribute.
    <html data-luxe-theme={DEFAULT_THEME === "quiet" ? "quiet" : undefined} lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
