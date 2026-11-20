import type { Metadata } from "next";
import { AppHeader } from "@/components/app-header";
import "./globals.css";

export const metadata: Metadata = {
  title: "RubricMark",
  description:
    "Rubric-driven grading with cited evidence, teacher overrides, and an eval gate.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <AppHeader />
        {children}
      </body>
    </html>
  );
}
