import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Poppins } from "next/font/google";
import "./globals.css";

// Plex: an engineered grotesque that holds up in dense tables; its mono is reserved for permanent IDs.
const plexSans = IBM_Plex_Sans({ variable: "--font-plex-sans", subsets: ["latin"], weight: ["400", "500", "600"] });
const plexMono = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["400", "500"] });
// Poppins: the geometric display face of the sign-in screens (headlines and numbers only).
const poppins = Poppins({ variable: "--font-poppins", subsets: ["latin"], weight: ["500", "600", "700", "800"] });

export const metadata: Metadata = {
  title: { default: "TSB Portal", template: "%s · TSB Portal" },
  description: "TSB Technologies — Work, Project, Candidate, Vendor & Finance Management Portal",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${plexSans.variable} ${plexMono.variable} ${poppins.variable} h-full antialiased`}>
      <body className="min-h-full font-sans text-sm">{children}</body>
    </html>
  );
}
