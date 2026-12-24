import type { Metadata } from "next";
import "@xyflow/react/dist/style.css";
import "./globals.css";
import Nav from "@/components/Nav";

export const metadata: Metadata = { title: "Flowbase", description: "Workflow automation for our team" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Nav />
        <main>{children}</main>
      </body>
    </html>
  );
}
