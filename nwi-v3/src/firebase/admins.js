// src/firebase/admins.js
// Firebase account IDs allowed into the admin section. An ID is not a secret: it only
// works after signing in to that Google account.
// Keep this list the same as firestore.rules, which is what actually protects the data.
export const ADMIN_IDS = [
  "hSrJeOrAcURHXCa4gtx2HYtMilV2", // Google
  "lWPCcmTtIiO7g2qLjFQ8ugClTrt1", // Backup: email and password
];
