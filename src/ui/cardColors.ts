import type { CardColor } from "@/core/types";

/** Card faces an account can wear, in the order the dialog offers them. */
export const CARD_FACES: Record<CardColor, { bg: string; ink: string }> = {
  gold: { bg: "linear-gradient(135deg,#E9D28A,#B8913A 55%,#E7CF86)", ink: "#3b2d08" },
  red: { bg: "linear-gradient(135deg,#E0263E,#9E0F22)", ink: "#fff" },
  navy: { bg: "linear-gradient(135deg,#2A3F7A,#0E1838)", ink: "#fff" },
  green: { bg: "linear-gradient(135deg,#3FA37A,#1D6B4C)", ink: "#fff" },
  violet: { bg: "linear-gradient(135deg,#7B5CD6,#4A2F9E)", ink: "#fff" },
  teal: { bg: "linear-gradient(135deg,#2FA3A8,#16676B)", ink: "#fff" },
  graphite: { bg: "linear-gradient(135deg,#9aa0a8,#5f646b)", ink: "#fff" },
  slate: { bg: "linear-gradient(135deg,#6E7F99,#3E4C63)", ink: "#fff" },
};

export const CARD_COLORS = Object.keys(CARD_FACES) as CardColor[];
