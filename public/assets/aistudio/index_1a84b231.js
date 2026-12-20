const { onRequest } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");

if (!admin.apps.length) {
  admin.initializeApp();
}

const db = admin.database();

async function sendTgMessage(botToken, chatId, text, replyMarkup = null) {
  const payload = {
    chat_id: chatId,
    text,
    parse_mode: "HTML"
  };
  if (replyMarkup) payload.reply_markup = replyMarkup;

  await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
}

async function findUserByTelegramId(tgId) {
  const snap = await db.ref("earningPlatform/users").orderByChild("telegramChatId").equalTo(String(tgId)).once("value");
  const val = snap.val();
  if (!val) return null;
  const uid = Object.keys(val)[0];
  return { uid, ...val[uid] };
}

async function findUserByAppIdOrEmail(query) {
  const q = String(query || "").trim();
  const usersSnap = await db.ref("earningPlatform/users").once("value");
  const users = usersSnap.val() || {};
  for (const [uid, u] of Object.entries(users)) {
    const appId = (u.appId || u.memberId || uid.slice(0, 6)).toString().toUpperCase();
    if (appId === q.toUpperCase() || (u.email || "").toLowerCase() === q.toLowerCase()) {
      return { uid, ...u };
    }
  }
  return null;
}

exports.telegramWebhook = onRequest({ cors: true }, async (req, res) => {
  try {
    let botToken = process.env.TELEGRAM_BOT_TOKEN || "";
    if (!botToken) {
      const tokSnap = await db.ref("earningPlatform/telegramSettings/botToken").once("value");
      botToken = (tokSnap.val() || "").trim();
    }
    if (!botToken) {
      return res.status(500).send("Telegram Bot Token not configured in Admin Panel");
    }

    const update = req.body || {};
    const msg = update.message || update.callback_query?.message;
    const text = (update.message?.text || update.callback_query?.data || "").trim();
    const chatId = msg?.chat?.id;
    const fromUser = update.message?.from || update.callback_query?.from;

    if (!chatId || !text) {
      return res.status(200).send("OK");
    }

    const parts = text.split(/\s+/);
    const cmd = parts[0].toLowerCase();

    // 1. /start or /help
    if (cmd === "/start" || cmd === "/help") {
      const menu = {
        inline_keyboard: [
          [{ text: "📊 Check Status & Balance", callback_data: "/status" }],
          [{ text: "📋 Available Tasks", callback_data: "/tasks" }],
          [{ text: "🔗 Link Account (/link APP_ID)", callback_data: "/link_help" }]
        ]
      };
      await sendTgMessage(
        botToken,
        chatId,
        `<b>Welcome to GmailPay Official Bot!</b>\n\nCommands:\n• <code>/link YOUR_APP_ID_OR_EMAIL</code> — Connect your account\n• <code>/status</code> — Check wallet balance & account status\n• <code>/tasks</code> — View active tasks\n• <code>/submit gmail@gmail.com password</code> — Submit Gmail task\n• <code>/withdraw 100 yourupi@upi</code> — Request withdrawal`,
        menu
      );
      return res.status(200).send("OK");
    }

    if (cmd === "/link_help") {
      await sendTgMessage(botToken, chatId, "Apna account link karne ke liye bhejein:\n<code>/link YOUR_APP_ID</code> ya <code>/link your@gmail.com</code>");
      return res.status(200).send("OK");
    }

    // 2. /link <APP_ID_OR_EMAIL>
    if (cmd === "/link") {
      const key = parts[1];
      if (!key) {
        await sendTgMessage(botToken, chatId, "Usage: <code>/link YOUR_APP_ID_OR_EMAIL</code>");
        return res.status(200).send("OK");
      }
      const user = await findUserByAppIdOrEmail(key);
      if (!user) {
        await sendTgMessage(botToken, chatId, "❌ Account not found. Please check your App ID or Email.");
        return res.status(200).send("OK");
      }
      await db.ref(`earningPlatform/users/${user.uid}`).update({
        telegramChatId: String(chatId),
        telegramUsername: fromUser?.username ? `@${fromUser.username}` : "",
        isTelegramVerified: true,
        telegramLinkedAt: Date.now()
      });
      await sendTgMessage(botToken, chatId, `✅ <b>Account Linked!</b>\nName: ${user.name || "User"}\nEmail: ${user.email || ""}\n\nAb aap <code>/status</code>, <code>/tasks</code>, <code>/submit</code> aur <code>/withdraw</code> use kar sakte hain.`);
      return res.status(200).send("OK");
    }

    // All commands below require linked account
    const user = await findUserByTelegramId(chatId);
    if (!user) {
      await sendTgMessage(botToken, chatId, "⚠️ Pehle apna account link karein:\n<code>/link YOUR_APP_ID_OR_EMAIL</code>");
      return res.status(200).send("OK");
    }

    // 3. /status
    if (cmd === "/status") {
      const bal = Number(user.balance || 0).toFixed(2);
      const st = (user.status || "active").toUpperCase();
      await sendTgMessage(
        botToken,
        chatId,
        `📊 <b>Account Status</b>\n👤 Name: ${user.name || "User"}\n🛡️ Status: <b>${st}</b>\n💰 Wallet Balance: <b>₹${bal}</b>\n📱 Mobile: ${user.mobile || "N/A"}`
      );
      return res.status(200).send("OK");
    }

    // 4. /tasks
    if (cmd === "/tasks") {
      const tasksSnap = await db.ref("earningPlatform/tasks").once("value");
      const tasks = Object.values(tasksSnap.val() || {}).filter((t) => t.active !== false);
      if (!tasks.length) {
        await sendTgMessage(botToken, chatId, "No active tasks available right now.");
        return res.status(200).send("OK");
      }
      const list = tasks.slice(0, 8).map((t, i) => `${i + 1}. <b>${t.title || "Task"}</b> — Up to ₹${t.maxReward || t.reward || 15}`).join("\n");
      await sendTgMessage(botToken, chatId, `📋 <b>Active Tasks</b>\n\n${list}\n\nSubmit karne ke liye:\n<code>/submit email@gmail.com password</code>`);
      return res.status(200).send("OK");
    }

    // 5. /submit <email> <password>
    if (cmd === "/submit") {
      const email = parts[1];
      const pass = parts[2];
      if (!email || !pass) {
        await sendTgMessage(botToken, chatId, "Usage: <code>/submit newgmail@gmail.com Password123</code>");
        return res.status(200).send("OK");
      }
      const subRef = db.ref("earningPlatform/submissions").push();
      await subRef.set({
        id: subRef.key,
        userId: user.uid,
        userName: user.name || "User",
        userEmail: user.email || "",
        taskTitle: "Telegram Bot Gmail Submission",
        submittedEmail: email,
        submittedPassword: pass,
        status: "pending",
        source: "telegram_bot",
        createdAt: Date.now()
      });
      await sendTgMessage(botToken, chatId, `✅ <b>Task Submitted!</b>\nGmail: <code>${email}</code>\nStatus: <b>Pending Verification</b>`);
      return res.status(200).send("OK");
    }

    // 6. /withdraw <amount> <upi>
    if (cmd === "/withdraw") {
      const amt = parseFloat(parts[1]);
      const upi = parts[2];
      if (!amt || amt < 100 || !upi) {
        await sendTgMessage(botToken, chatId, "Usage: <code>/withdraw 100 yourname@upi</code> (Min ₹100)");
        return res.status(200).send("OK");
      }
      const curBal = Number(user.balance || 0);
      if (curBal < amt) {
        await sendTgMessage(botToken, chatId, `❌ Insufficient balance. Your balance is ₹${curBal.toFixed(2)}`);
        return res.status(200).send("OK");
      }
      const wdRef = db.ref("earningPlatform/withdrawals").push();
      await wdRef.set({
        id: wdRef.key,
        userId: user.uid,
        userName: user.name || "User",
        userEmail: user.email || "",
        method: "UPI",
        details: upi,
        amount: amt,
        status: "pending",
        source: "telegram_bot",
        createdAt: Date.now()
      });
      await sendTgMessage(botToken, chatId, `💸 <b>Withdrawal Requested!</b>\nAmount: <b>₹${amt}</b>\nUPI: <code>${upi}</code>\nStatus: <b>Pending</b>`);
      return res.status(200).send("OK");
    }

    await sendTgMessage(botToken, chatId, "Unknown command. Send /help to see all commands.");
    return res.status(200).send("OK");
  } catch (err) {
    console.error("telegramWebhook error:", err);
    return res.status(200).send("OK");
  }
});
