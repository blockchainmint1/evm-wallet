import { create } from "zustand";
import type { ChainId } from "./chains";

export type Secret =
  | { kind: "mnemonic"; value: string }
  | { kind: "privkey"; value: string }
  | { kind: "ledger"; value: string } // value = account xpub
  | { kind: "vault"; value: string }; // value = JSON {fp, xpub}, watch-only

type WalletState = {
  secret: Secret | null;
  sessionId: number;
  selectedChain: ChainId;
  selectedIndex: number;
  unlock: (secret: Secret) => void;
  lock: () => void;
  setChain: (c: ChainId) => void;
  setIndex: (i: number) => void;
};

export const useWalletStore = create<WalletState>((set) => ({
  secret: null,
  sessionId: 0,
  selectedChain: "ethereum",
  selectedIndex: 0,
  unlock: (secret) => set(s => ({ secret, sessionId: s.sessionId + 1 })),
  lock: () => set(s => ({ secret: null, selectedIndex: 0, sessionId: s.sessionId + 1 })),
  setChain: (selectedChain) => set({ selectedChain }),
  setIndex: (selectedIndex) => set({ selectedIndex }),
}));
