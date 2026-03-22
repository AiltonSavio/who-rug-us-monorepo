import type { Metadata } from "next";
import "./globals.css";
import { WalletContextProvider } from "@/contexts/WalletContext";
import { SolanaConnectionProvider } from "@/contexts/SolanaConnectionContext";
import { GameWalletProvider } from "@/contexts/GameWalletContext";

export const metadata: Metadata = {
  title: "WHO RUG US?",
  description: "Find the scammer before they rug you.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body suppressHydrationWarning>
        <SolanaConnectionProvider>
          <WalletContextProvider>
            <GameWalletProvider>{children}</GameWalletProvider>
          </WalletContextProvider>
        </SolanaConnectionProvider>
      </body>
    </html>
  );
}
