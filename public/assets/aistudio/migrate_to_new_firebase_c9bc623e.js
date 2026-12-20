const fs = require("fs");
const admin = require("./functions/node_modules/firebase-admin");

const serviceAccount = require("C:/Users/Sunnny kumar/Downloads/onlineearning-cv-firebase-adminsdk-fbsvc-7ffbb9e3fa.json");
const databaseURL = "https://onlineearning-cv-default-rtdb.asia-southeast1.firebasedatabase.app";

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
  databaseURL
});

async function main() {
  // 1. Restore Full Realtime Database
  const dbData = JSON.parse(fs.readFileSync("./backup_db_2026-12-20.json", "utf8"));
  await admin.database().ref("/").set(dbData);
  console.log("1. Full Realtime Database imported to:", databaseURL);

  // 2. Apply database.rules.json via REST + Service Account OAuth token
  if (fs.existsSync("./database.rules.json")) {
    const rules = fs.readFileSync("./database.rules.json", "utf8");
    const tokenObj = await admin.app().options.credential.getAccessToken();
    const res = await fetch(`${databaseURL}/.settings/rules.json?access_token=${tokenObj.access_token}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: rules
    });
    console.log("2. Realtime Database Rules status:", res.status, await res.text());
  }

  // 3. Import Auth Users (email/displayName/uid)
  if (fs.existsSync("./auth_users_2026-12-20.json")) {
    const authJson = JSON.parse(fs.readFileSync("./auth_users_2026-12-20.json", "utf8"));
    const users = (authJson.users || []).map((u) => ({
      uid: u.localId,
      email: u.email,
      emailVerified: !!u.emailVerified,
      displayName: u.displayName || undefined,
      disabled: !!u.disabled
    })).filter((u) => u.uid && u.email);

    if (users.length) {
      const result = await admin.auth().importUsers(users);
      console.log(`3. Auth Users imported: ${result.successCount} success, ${result.failureCount} failed`);
    }
  }

  console.log("New Firebase Migration Complete!");
  process.exit(0);
}

main().catch((err) => {
  console.error("Migration error:", err);
  process.exit(1);
});
