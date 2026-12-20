# 🚀 GmailPay Website Migration Guide (Vercel + MongoDB + Render)

Ye complete guide GmailPay platform ko **Firebase** se **Vercel + MongoDB Atlas + Render** par migrate karne ke liye hai.

---

## 🏗️ Architecture Overview

| Component | Provider | Role | Free Tier |
|-----------|----------|------|-----------|
| **Database** | MongoDB Atlas | Cloud NoSQL DB for Users, Tasks, Withdrawals | ✅ 512 MB Free M0 Cluster |
| **Backend API** | Render.com | Node.js Express Server (`server.js`) | ✅ Free Web Service |
| **Telegram Bot** | Render.com | Python Bot (`bot.py`) Background Worker | ✅ Free Worker |
| **Frontend UI** | Vercel | Single-Page Application (`index.html` + `app.js`) | ✅ Free Unlimited Static/Edge |

---

## 📋 STEP 1: MongoDB Atlas Free Cluster Setup

1. **Account Banayein:**
   - [https://www.mongodb.com/cloud/atlas/register](https://www.mongodb.com/cloud/atlas/register) par free account banayein.
2. **Free Cluster Create Karein:**
   - **M0 Free Cluster** choose karein (Shared, Free forever).
   - Region: `AWS / Mumbai (ap-south-1)` ya `Singapore` select karein.
3. **Database User Create Karein:**
   - Username: `admin`
   - Password: `YourSecurePassword123!` (isse save karke rakhein).
4. **Network Access (IP Whitelist):**
   - **Network Access** menu me jaakar **Add IP Address** par click karein.
   - **Allow Access From Anywhere (`0.0.0.0/0`)** select karein (Vercel aur Render ke dynamic IPs ke liye zaroori hai).
5. **Connection String Copy Karein:**
   - **Database** -> **Connect** -> **Drivers (Node.js)** select karein.
   - Connection URI copy karein:
     ```
     mongodb+srv://admin:YourSecurePassword123!@cluster0.xxxxx.mongodb.net/gmailpay?retryWrites=true&w=majority
     ```

---

## 📋 STEP 2: One-Click Firebase to MongoDB Data Migration

Aapka saara existing data (users, submissions, withdrawals, balances, telegram settings) MongoDB me transfer karne ke liye:

1. Apne computer me folder open karein:
   ```bash
   cd migration_package
   npm install
   ```
2. `.env` file banayein aur apna MongoDB URI daalein:
   ```ini
   MONGODB_URI=mongodb+srv://admin:YourPassword@cluster0.mongodb.net/gmailpay?retryWrites=true&w=majority
   ```
3. Migration script run karein:
   ```bash
   npm run migrate
   ```
   *Script automatically Firebase se sara live data lekar aapke MongoDB Atlas me insert kar degi!*

---

## 📋 STEP 3: Deploy Backend on Render.com

1. [https://render.com](https://render.com) par free account banayein.
2. **New +** -> **Web Service** par click karein.
3. Apni GitHub repository connect karein (jisme `migration_package` files hain).
4. Settings:
   - **Runtime:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `node server.js`
   - **Plan:** `Free`
5. **Environment Variables** add karein:
   - `MONGODB_URI`: *Aapka MongoDB connection string*
   - `JWT_SECRET`: *Koi bhi strong random key (e.g. `gp_sec_2026_xyz`)*
   - `ADMIN_EMAIL`: `sunnyroy121521@gmail.com`
   - `PORT`: `5000`
6. Click **Create Web Service**. 2 minute me aapki live API URL mil jayegi:
   `https://gmailpay-api.onrender.com`

---

## 📋 STEP 4: Deploy Frontend on Vercel

1. [https://vercel.com](https://vercel.com) par login karein.
2. **Add New...** -> **Project** par click karein.
3. GitHub repository choose karein.
4. Framework Preset: `Other` (Static HTML/JS).
5. `vercel.json` already included hai jo saare routes handle karega.
6. Click **Deploy**. Aapki live website URL ready ho jayegi:
   `https://gmailpay.vercel.app`

---

## 📋 STEP 5: Telegram Bot on Render (Worker)

1. Render dashboard me **New +** -> **Background Worker** click karein.
2. Settings:
   - **Runtime:** `Python 3`
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `python bot.py`
3. Environment variables:
   - `BOT_TOKEN`: *Aapka Telegram Bot token from @BotFather*
   - `DEFAULT_BOT_USERNAME`: `GmailPay1bot`
4. Deploy! Bot 24/7 bina rukawat background me run hoga.
