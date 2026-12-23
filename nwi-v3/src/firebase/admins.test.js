import fs from "fs";
import { ADMIN_IDS } from "./admins";

test("the app and the database rules name the same admins", () => {
  const rules = fs.readFileSync("firestore.rules", "utf8");
  const ids = [...rules.match(/request\.auth\.uid in \[(.*?)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]).filter(id => id !== "ADMIN_ID_GOES_HERE");
  expect(ids).toEqual(ADMIN_IDS);
});
