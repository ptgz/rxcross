import type { Metadata } from "next";
import { IBM_Plex_Sans, Newsreader } from "next/font/google";
import "./globals.css";

const ibmPlexSans = IBM_Plex_Sans({
  variable: "--font-ibm-plex-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "RxCross — FDA & ANVISA Drug Label Interaction Checker",
  description:
    "Clinical cross-referencing of drug interactions, warnings, contraindications, and boxed warnings directly from official U.S. FDA labels (openFDA / RxNorm) and Brazilian ANVISA bulas (Prescri API).",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${ibmPlexSans.variable} ${newsreader.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-paper text-ink font-sans selection:bg-[#FEF0C7] selection:text-[#7A2E0E]">
        {children}
      </body>
    </html>
  );
}
