import { isPracticeHost, practiceStore, resetPractice, withPractice } from "./practice";

const real = { rounds: [{ id: "r1", name: "One", order: 1 }, { id: "r2", name: "Two", order: 2 }] };
const store = practiceStore(async (col, id) => real[col]?.find(d => d.id === id) || null);
const view = () => withPractice("rounds", real.rounds, "order").map(r => r.name);

beforeEach(resetPractice);

test("only the real site saves for real", () => {
  expect(isPracticeHost("nuclear-whale-invitational.vercel.app")).toBe(false);
  expect(isPracticeHost("nuclear-whale-invitational-abharwani9-8263s-projects.vercel.app")).toBe(false);
  expect(isPracticeHost("nuclear-whale-invitational-git-main-abharwani9-8263s-projects.vercel.app")).toBe(false);
  expect(isPracticeHost("nuclear-whale-invitational-76s3e4nue-abharwani9-8263s-projects.vercel.app")).toBe(true);
  expect(isPracticeHost("nuclear-whale-invitational-git-nwi-upgrade-abharwani9-8263s-projects.vercel.app")).toBe(true);
  expect(isPracticeHost("nwi.example.com")).toBe(false);
});

test("changes show up, real data is untouched, and starting over restores it", async () => {
  await store.update("rounds", "r1", { name: "Changed" });
  await store.delete("rounds", "r2");
  await store.add("rounds", { name: "New", order: 3 });
  expect(view()).toEqual(["Changed", "New"]);
  expect(real.rounds.map(r => r.name)).toEqual(["One", "Two"]);
  resetPractice();
  expect(view()).toEqual(["One", "Two"]);
});

test("a batch that fails changes nothing", async () => {
  await expect(store.batch(b => { b.delete("rounds", "r1"); b.update("rounds", "gone", { name: "x" }); })).rejects.toThrow("deleted");
  expect(view()).toEqual(["One", "Two"]);
  await expect(store.set("rounds", "r1", { name: undefined })).rejects.toThrow("Missing value");
});

test("transactions build on earlier practice changes", async () => {
  await store.transact("rounds", "r1", d => ({ order: d.order + 5 }));
  await store.transact("rounds", "r1", d => ({ order: d.order + 5 }));
  expect((await store.getDoc("rounds", "r1"))).toMatchObject({ id: "r1", name: "One", order: 11 });
});
