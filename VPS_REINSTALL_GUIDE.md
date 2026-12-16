# CosmoQuantAI — Fresh VPS Reinstall, Auto-HTTPS & 1-Click Restore Plan

এই গাইডটি **একদম নতুন / Reinstall করা Ubuntu বা Debian VPS**-এ সবচেয়ে কম ধাপে `CosmoQuantAI` (**Zero-Touch Auto-HTTPS + Auto-SSL Renew + Admin Panel 1-Click Full Backup & Restore**) চালু করার সম্পূর্ণ ইমপ্লিমেন্টেশন প্ল্যান।

> **সুবিধা:** নতুন `docker-compose.prod.yml` ও Admin Panel আপডেটের কারণে এখন আর ম্যানুয়াল `certbot`, `crontab` বা `scp` কমান্ড চালাতে হয় না।

---

## মাস্টার চেকলিস্ট

- [ ] **ধাপ ০:** Reinstall-এর আগে Admin Panel → **`Download Full Backup`** (`.zip`) পিসিতে সেভ করা
- [ ] **ধাপ ১:** নতুন VPS-এ SSH কানেক্ট করা
- [ ] **ধাপ ২:** System Update, Firewall, Docker ও 4GB Swap সেটআপ
- [ ] **ধাপ ৩:** Repo Clone ও এক কমান্ডে Production Stack + Auto-HTTPS চালু
- [ ] **ধাপ ৪:** Admin Panel → **`Restore Backup`** দিয়ে `.zip` আপলোড করে ১০০% ডেটা রিস্টোর
- [ ] **ধাপ ৫:** *(ভবিষ্যতের জন্য)* নতুন Custom Paid Domain ও নিয়মিত কোড আপডেট গাইড

---

## ধাপ ০: Reinstall-এর আগে ফুল ব্যাকআপ (Admin Panel ১-ক্লিক)

1. ব্রাউজারে `https://cosmoquantai.duckdns.org/admin` খুলে Owner হিসেবে লগইন করুন।
2. উপরে **`Download Full Backup`** বাটনে ক্লিক করে **`cosmoquant_full_backup_YYYY-MM-DD_HHMMSS.zip`** ফাইলটি আপনার পিসিতে নিরাপদে সেভ করুন।
   - এই `.zip` ফাইলের ভেতরে সম্পূর্ণ PostgreSQL ডাটাবেস (সব ইউজার, পাসওয়ার্ড, এনক্রিপ্টেড API key, বট, পেমেন্ট, সাবস্ক্রিপশন, ট্রেড হিস্ট্রি), `uploads` ফোল্ডার এবং No-Code সেটিংস—সবকিছুই থাকে।

✅ **`.zip` ব্যাকআপ পিসিতে নিরাপদে জমা হলেই কেবল VPS Reinstall দিন।**

---

## ধাপ ১: নতুন VPS-এ SSH করে ঢুকুন

VPS Reinstall শেষ হলে নিজের **Windows PowerShell**-এ চালান *(নতুন IP পেলে `185.205.246.136`-এর জায়গায় নতুন IP বসাবেন)*:

```powershell
ssh-keygen -R 185.205.246.136
ssh root@185.205.246.136
```

---

## ধাপ ২: System Update, Firewall, Docker ও 4GB Swap সেটআপ

নতুন VPS-এ `root` হিসেবে নিচের কমান্ডগুলো একে একে চালান:

### ২.১ সিস্টেম আপডেট ও দরকারি টুলস
*(নতুন বুটের পর `Waiting for cache lock ... apt-get` দেখালে ৩০–৯০ সেকেন্ড অপেক্ষা করুন—ব্যাকগ্রাউন্ড আপডেট শেষ হলে নিজে থেকেই এগোবে।)*
```bash
apt update && apt upgrade -y
apt install -y git curl ca-certificates ufw
```

### ২.২ Firewall সেটআপ
> **সতর্কতা:** অবশ্যই `OpenSSH` আগে allow করবেন, নাহলে SSH সংযোগ বন্ধ হয়ে যেতে পারে।
```bash
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
```

### ২.৩ Docker ও Docker Compose v2 Install
```bash
curl -fsSL https://get.docker.com | sh
systemctl enable --now docker
docker --version && docker compose version
```

### ২.৪ 4GB Swap যোগ করা (Contabo VPS-এ Build Crash ঠেকাতে Recommended)
```bash
fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

---

## ধাপ ৩: Repo Clone ও এক কমান্ডেই Full Stack + Auto-HTTPS চালু

> যেহেতু এটি Private Repository, `Password` চাইলে আপনার GitHub account password নয়—**GitHub Personal Access Token (PAT)** ব্যবহার করবেন।

```bash
cd ~
git clone https://github.com/AnaAhamedAbir/CosmoCoreAI.git
cd CosmoCoreAI
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

*(নোট: VPS IP আগেরটাই `185.205.246.136` থাকলে DuckDNS-এ কিছু করতে হবে না। আর নতুন IP পেলে [duckdns.org](https://www.duckdns.org/)-এ নতুন IP আপডেট করে দিন অথবা `.env`-এ `DUCKDNS_TOKEN` বসিয়ে দিন—তাহলে অটো আপডেট হয়ে যাবে।)*

### ৩.১ Auto-SSL ও সব সার্ভিস লাইভ হয়েছে কি না চেক করুন
`nginx` ও `certbot` নিজে থেকেই Let's Encrypt ফ্রি SSL নিয়ে ৩০ সেকেন্ডের মধ্যে `https://cosmoquantai.duckdns.org/` লাইভ করে দেবে (এবং প্রতি ১২ ঘণ্টা পরপর অটো রিনিউ চেক করবে):

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f certbot nginx
```
লগে **`[NginxAutoSSL] HTTPS is now LIVE at https://cosmoquantai.duckdns.org/`** দেখলেই `Ctrl+C` চেপে বেরিয়ে আসুন।

---

## ধাপ ৪: Admin Panel থেকে ১-ক্লিক Restore

1. ব্রাউজারে **`https://cosmoquantai.duckdns.org/admin`** খুলুন এবং আপনার `.env`-এর Owner ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।
2. উপরে **`Restore Backup`** বাটনে ক্লিক করুন।
3. আপনার পিসি থেকে **`cosmoquant_full_backup_....zip`** (অথবা ম্যানুয়াল `.sql` / `.sql.gz`) ফাইলটি সিলেক্ট / ড্র্যাগ-অ্যান্ড-ড্রপ করুন।
4. প্রিভিউ কার্ডে ইউজার সংখ্যা ও সবুজ **`Encryption Key Matched`** ব্যাজ চেক করে বক্সে **`RESTORE`** লিখে **`Confirm & Restore Now`** ক্লিক করুন।
5. **`Full Platform Restore Completed!`** দেখালে **`Reload Admin Console`** ক্লিক করুন।

✅ **আপনার সব ইউজার, পাসওয়ার্ড, এনক্রিপ্টেড API key, বট, পেমেন্ট, সাবস্ক্রিপশন ও সেটিংস ১০০% ফিরে এসেছে!**

---

## ধাপ ৫: ভবিষ্যতে নতুন Custom Paid Domain (যেমন `cosmoquantai.com`) নিলে যা করবেন

প্রজেক্টটি **১০০% ডোমেইন-অ্যাগনস্টিক** — কোনো কোড বদলাতে হবে না:

1. **DNS সেটআপ (Namecheap / Cloudflare / GoDaddy):**
   - একটা **`A` Record** দিন: `Host = @`, `Value = আপনার VPS IP` *(Cloudflare হলে প্রথমবার SSL হওয়া পর্যন্ত Proxy `DNS only` / Grey cloud রাখবেন)।*
2. **`.env` ফাইলে ৪টি লাইন আপডেট করুন** *(এবং `backend/.env`-এ `FRONTEND_URL` ও `BACKEND_CORS_ORIGINS`)*:
   ```env
   DOMAIN_NAME=cosmoquantai.com
   FRONTEND_URL=https://cosmoquantai.com
   BACKEND_CORS_ORIGINS=["https://cosmoquantai.com","http://cosmoquantai.com","http://localhost:2026","http://127.0.0.1:2026"]
   DUCKDNS_TOKEN=
   ```
3. **VPS-এ Nginx, Certbot ও Backend রিস্টার্ট করুন:**
   ```bash
   cd ~/CosmoCoreAI && docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --force-recreate nginx certbot backend
   ```
   ৩০ সেকেন্ডের মধ্যে নতুন ডোমেইনের ফ্রি SSL হয়ে `https://cosmoquantai.com/` লাইভ হয়ে যাবে।
4. **Google Cloud Console (Google SSO-র জন্য):**
   - **Authorized JavaScript origins**-এ নতুন ডোমেইন (`https://cosmoquantai.com`, শেষে `/` ছাড়া) যোগ করুন।

---

## নিয়মিত কোড আপডেট করার নিয়ম

ভবিষ্যতে GitHub-এ নতুন কোড push করলে VPS-এ ঢুকে শুধু নিচের কমান্ডটি চালাবেন *(প্রয়োজন হলে `safe_update.sh` নিজেই `backend` রিবিল্ড করবে)*:

```bash
cd ~/CosmoCoreAI && git pull && bash scripts/safe_update.sh
```

---

## জরুরি বিকল্প: ম্যানুয়াল SSH Backup / Restore (যদি কখনো Admin Panel ছাড়া লাগে)

**ম্যানুয়াল Backup (VPS-এ):**
```bash
cd /root/CosmoCoreAI && docker exec -i cosmoquant_db pg_dump -U cosmouser -d cosmoquant_db --clean --if-exists > cosmo_full_backup.sql
```

**ম্যানুয়াল Restore (VPS-এ):**
```bash
cd /root/CosmoCoreAI
docker compose -f docker-compose.yml -f docker-compose.prod.yml stop backend celery_worker_default celery_worker_heavy celery_beat telegram_bot
cat cosmo_full_backup.sql | docker exec -i cosmoquant_db psql -U cosmouser -d cosmoquant_db
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```
