import { useEffect } from "react";
import { startAutoLock } from "@/lib/wallet/auto-lock";
import { useWalletStore } from "@/lib/wallet/store";

export function WalletAutoLock() {
  const secret = useWalletStore(s => s.secret);
  const lock = useWalletStore(s => s.lock);
  useEffect(() => {
    if (!secret) return;
    return startAutoLock(window, document, lock);
  }, [secret, lock]);
  return null;
}