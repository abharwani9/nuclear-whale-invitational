import { cleanNick } from "./PostRound";
test("nicknames are tidied and kept short", () => {
  expect(cleanNick("  Big   Dawg ")).toBe("Big Dawg"); expect(cleanNick("   ")).toBe(""); expect(cleanNick("x".repeat(60))).toHaveLength(24);
});
