const fs = require("fs");
const admin = require("./functions/node_modules/firebase-admin");

const serviceAccount = require("C:/Users/Sunnny kumar/Downloads/onlineearning-cv-firebase-adminsdk-fbsvc-7ffbb9e3fa.json");
if (!admin.apps.length) {
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
}

const firestore = admin.firestore();

async function writeCollection(colName, docsObj) {
  const entries = Object.entries(docsObj || {});
  if (!entries.length) return 0;
  let batch = firestore.batch();
  let count = 0;
  for (const [id, data] of entries) {
    const docData = typeof data === "object" && data !== null ? data : { value: data };
    batch.set(firestore.collection(colName).doc(String(id)), docData, { merge: true });
    count++;
    if (count % 400 === 0) {
      await batch.commit();
      batch = firestore.batch();
    }
  }
  await batch.commit();
  return count;
}

async function main() {
  const dbBackup = JSON.parse(fs.readFileSync("./backup_db_2026-12-20.json", "utf8"));
  const ep = dbBackup.earningPlatform || dbBackup;

  const collections = ["users", "tasks", "submissions", "withdrawals", "complaints", "workers", "specialTaskRequests"];
  for (const name of collections) {
    const cnt = await writeCollection(name, ep[name]);
    console.log(`Firestore '${name}': ${cnt} docs imported`);
  }

  if (ep.settings) await firestore.collection("config").doc("settings").set(ep.settings, { merge: true });
  if (ep.specialTaskConfig) await firestore.collection("config").doc("specialTaskConfig").set(ep.specialTaskConfig, { merge: true });
  if (ep.telegramSettings) await firestore.collection("config").doc("telegramSettings").set(ep.telegramSettings, { merge: true });
  console.log("Firestore 'config' docs imported");
  console.log("Firestore Backup Import Complete!");
  process.exit(0);
}

main().catch((err) => {
  console.error("Firestore migration error:", err);
  process.exit(1);
});
