import { readable, themeChoice } from "./theme";
import { readTeams, teamsConfig, tint } from "./teams";

test("the saved choice is used, and anything else is dark", () => {
  localStorage.setItem("nwi_theme", "light"); expect(themeChoice()).toBe("light");
  localStorage.setItem("nwi_theme", "phone"); expect(themeChoice()).toBe("dark");
  localStorage.removeItem("nwi_theme"); expect(themeChoice()).toBe("dark");
});
test("bright team colors are only deepened on the light page", () => {
  expect(readable("#00aaff", "dark")).toBe("#00aaff");
  expect(readable("#00aaff", "light")).not.toBe("#00aaff");
  expect(readable("#102030", "light")).toBe("#102030");
});
test("saving teams always keeps the color the admin picked", () => {
  const T = readTeams({ list: { nukes: { color: "#ffee00" } } });
  T.byId.nukes.color = "#000000";
  expect(teamsConfig(T).list.nukes.color).toBe("#ffee00");
});
test("tint takes hex and shared colors", () => {
  expect(tint("#ff0000", 0.5)).toBe("rgba(255,0,0,0.5)");
  expect(tint("var(--gold)", 0.5)).toBe("rgba(var(--gold-rgb),0.5)");
});
