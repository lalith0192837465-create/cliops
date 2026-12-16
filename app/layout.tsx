import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Client Reporting Ops Desk", description: "Automated client reporting operations" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
