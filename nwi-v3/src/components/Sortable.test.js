import { act } from "react";
import { createRoot } from "react-dom/client";
import Sortable, { landing, moved } from "./Sortable";

test("a dragged row lands where its leading edge has got to", () => {
  const middles = [50, 150, 350, 550]; // rows of 100, 100, 300 and 100
  expect(landing(middles, 0, 10, 110)).toBe(0);
  expect(landing(middles, 0, 60, 160)).toBe(1);
  expect(landing(middles, 0, 260, 360)).toBe(2);
  expect(landing(middles, 3, 340, 440)).toBe(2);
  expect(landing(middles, 3, -20, 80)).toBe(0);
  expect(moved(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
});
test("arrow keys on the dots move a row and save the whole new order", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const box = document.createElement("div"), root = createRoot(box), saved = [];
  await act(async () => { root.render(<Sortable items={["a", "b", "c"]} keyOf={x => x} nameOf={x => x} onSave={async l => { saved.push(l); }}>{(x, i, handle) => <p>{handle}{x}</p>}</Sortable>); });
  const press = (name, key) => act(async () => { box.querySelector(`[aria-label="Move ${name}"]`).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });
  await press("a", "ArrowUp"); expect(saved).toEqual([]);
  await press("a", "ArrowDown"); expect(saved).toEqual([["b", "a", "c"]]);
  expect([...box.querySelectorAll("p")].map(p => p.textContent)).toEqual(["⠿b", "⠿a", "⠿c"]);
  await act(async () => { root.unmount(); });
});
