// MongoDB Full Backup & Migration Script for OnlineEarning
// Usage:
//   npm install mongodb
//   node migrate_to_mongodb.js "mongodb+srv://USER:PASS@cluster0.xxxxx.mongodb.net/onlineearning"

const fs = require("fs");
const { MongoClient } = require("mongodb");

async function main() {
  const uri = process.argv[2] || process.env.MONGODB_URI;
  if (!uri) {
    console.error("Usage: node migrate_to_mongodb.js <MONGODB_URI>");
    process.exit(1);
  }

  const dbBackup = JSON.parse(fs.readFileSync("./backup_db_2026-12-20.json", "utf8"));
  const ep = dbBackup.earningPlatform || dbBackup;

  let authUsers = [];
  if (fs.existsSync("./auth_users_2026-12-20.json")) {
    const authJson = JSON.parse(fs.readFileSync("./auth_users_2026-12-20.json", "utf8"));
    authUsers = authJson.users || [];
  }

  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db("onlineearning");
  console.log("Connected to MongoDB:", db.databaseName);

  const mapToDocs = (obj) =>
    Object.entries(obj || {}).map(([id, val]) => ({ _id: id, ...(typeof val === "object" && val !== null ? val : { value: val }) }));

  const collections = {
    users: mapToDocs(ep.users),
    tasks: mapToDocs(ep.tasks),
    submissions: mapToDocs(ep.submissions),
    withdrawals: mapToDocs(ep.withdrawals),
    complaints: mapToDocs(ep.complaints),
    workers: mapToDocs(ep.workers),
    specialTaskRequests: mapToDocs(ep.specialTaskRequests),
    authUsers: authUsers.map((u) => ({ _id: u.localId, ...u })),
  };

  for (const [name, docs] of Object.entries(collections)) {
    if (!docs.length) {
      console.log(`Skipping ${name} (0 records)`);
      continue;
    }
    const col = db.collection(name);
    for (const doc of docs) {
      await col.replaceOne({ _id: doc._id }, doc, { upsert: true });
    }
    console.log(`Imported ${docs.length} records into '${name}'`);
  }

  if (ep.settings || ep.specialTaskConfig || ep.telegramSettings) {
    const cfgCol = db.collection("config");
    if (ep.settings) await cfgCol.replaceOne({ _id: "settings" }, { _id: "settings", ...ep.settings }, { upsert: true });
    if (ep.specialTaskConfig) await cfgCol.replaceOne({ _id: "specialTaskConfig" }, { _id: "specialTaskConfig", ...ep.specialTaskConfig }, { upsert: true });
    if (ep.telegramSettings) await cfgCol.replaceOne({ _id: "telegramSettings" }, { _id: "telegramSettings", ...ep.telegramSettings }, { upsert: true });
    console.log("Imported settings & config into 'config'");
  }

  await client.close();
  console.log("MongoDB Full Backup & Migration Complete!");
}

main().catch((err) => {
  console.error("Migration error:", err);
  process.exit(1);
});
