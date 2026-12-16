# CosmoQuantAI — VPS Full Backup, Reinstall & Restore Implementation Plan

এই গাইডটি **পুরানো VPS থেকে সম্পূর্ণ ডেটা ব্যাকআপ নেওয়া → নতুন/Reinstall করা Ubuntu বা Debian VPS-এ `CosmoQuantAI` সেটআপ করা → এবং ১০০% ডেটা Restore করার** ধাপে ধাপে সম্পূর্ণ প্ল্যান।

> **গুরুত্বপূর্ণ সতর্কতা:** Admin Panel-এর `Download DB Backup` (`.json`) ফাইলটি শুধু ইউজার/সাবস্ক্রিপশন/বটের একটি আংশিক স্ন্যাপশট—এতে ইউজারদের পাসওয়ার্ড, Exchange API Keys, ট্রেড হিস্ট্রি বা সব বট টেবিল থাকে না। তাই VPS Reinstall-এর আগে অবশ্যই নিচের **ধাপ ০** অনুযায়ী সম্পূর্ণ PostgreSQL `.sql` ব্যাকআপ নিতে হবে।

---

## মাস্টার চেকলিস্ট (সঠিক ক্রম)

- [ ] **ধাপ ০:** পুরানো VPS থেকে Full DB (`.sql`), `uploads` ও `.env` ব্যাকআপ নিয়ে পিসিতে ডাউনলোড
- [ ] **ধাপ ১:** নতুন VPS-এ System Update, Firewall, Docker ও 4GB Swap সেটআপ
- [ ] **ধাপ ২:** Private GitHub Repo Clone করা
- [ ] **ধাপ ৩:** Nginx চালু করার আগেই ফ্রি Let's Encrypt SSL নেওয়া
- [ ] **ধাপ ৪:** Production Docker Stack Build ও চালু করা
- [ ] **ধাপ ৫:** পিসি থেকে ব্যাকআপ আপলোড করে Database, `.env` ও `uploads` Restore করা
- [ ] **ধাপ ৬:** অটোমেটিক SSL Renewal Cron সেট করা
- [ ] **ধাপ ৭:** ফাইনাল ভেরিফিকেশন ও Google Cloud Console চেকলিস্ট

---

## ধাপ ০: Reinstall-এর আগে পুরানো VPS থেকে Full Backup নেওয়া

> **সবচেয়ে সহজ উপায় (Admin Panel 1-Click):** আপনার নতুন আপডেটেড Admin Panel (`/admin`)-এ এখন **Download Full Backup** (`.zip`) এবং **Restore Backup** বাটন যুক্ত করা হয়েছে। এক ক্লিকেই পুরো PostgreSQL + `uploads` + No-Code Settings ডাউনলোড ও রিস্টোর করতে পারবেন! *(শুধু প্রথমবার এই আপডেটটি VPS-এ নেওয়ার সময় নিচের "ভবিষ্যতে কোড আপডেট করার নিয়ম" অনুযায়ী `--build` দিয়ে `backend` রিবিল্ড করে নেবেন, যাতে `postgresql-client-16` ইনস্টল হয়ে যায়।)*

> আর ম্যানুয়ালি SSH দিয়ে ব্যাকআপ নিতে চাইলে নিচের ধাপগুলো ফলো করুন (অবশ্যই VPS Reinstall দেওয়ার আগে সম্পন্ন করবেন):

### ০.১ পুরানো VPS-এ SSH করে Backup তৈরি করুন
```bash
cd /root/CosmoCoreAI
mkdir -p /root/vps_backup

# ১) সম্পূর্ণ PostgreSQL ডাটাবেস ডাম্প (সব ইউজার, পাসওয়ার্ড, API key, বট, পেমেন্ট, ট্রেড সহ)
docker exec -t cosmoquant_db pg_dump -U cosmouser -d cosmoquant_db --clean --if-exists > /root/vps_backup/cosmo_full_backup.sql

# ২) ইউজারদের uploads ফোল্ডার ও .env ফাইল ব্যাকআপ (ENCRYPTION_KEY ও SECRET_KEY সংরক্ষণের জন্য জরুরি)
tar -czf /root/vps_backup/uploads_backup.tar.gz backend/uploads
cp .env /root/vps_backup/root.env
cp backend/.env /root/vps_backup/backend.env 2>/dev/null || true
```

### ০.২ ব্যাকআপ ফাইল ঠিকমতো তৈরি হয়েছে কি না ভেরিফাই করুন
```bash
ls -lh /root/vps_backup/
grep -c "COPY public.users" /root/vps_backup/cosmo_full_backup.sql
tail -n 5 /root/vps_backup/cosmo_full_backup.sql
```
- নিশ্চিত হন `cosmo_full_backup.sql`-এর সাইজ **0 bytes নয়** এবং শেষে `PostgreSQL database dump complete` লেখা আছে।

### ০.৩ ব্যাকআপ আপনার পিসিতে ডাউনলোড করুন (Windows PowerShell)
নিজের **Windows PowerShell** থেকে চালান (`185.205.246.136`-এর বদলে আপনার বর্তমান VPS IP দিন):
```powershell
scp -r root@185.205.246.136:/root/vps_backup C:\Users\ahmed\Desktop\vps_backup
```
ডাউনলোড শেষ হলে ফোল্ডার খুলে ফাইলগুলো (`cosmo_full_backup.sql`, `root.env`, `backend.env`, `uploads_backup.tar.gz`) নিশ্চিত করুন:
```powershell
explorer C:\Users\ahmed\Desktop\vps_backup
```

✅ **এই ৪টি ফাইল পিসিতে নিরাপদে জমা হলেই কেবল VPS Reinstall দিন।**

---

## ধাপ ১: নতুন VPS-এ System Update, Firewall ও Docker Install

> **SSH টিপস (Reinstall-এর পর):** একই IP (`185.205.246.136`)-তে আবার SSH করলে যদি `REMOTE HOST IDENTIFICATION HAS CHANGED` দেখায়, আগে নিজের Windows PowerShell-এ নিচের কমান্ডটি চালিয়ে নিন:
> ```powershell
> ssh-keygen -R 185.205.246.136
> ```

নতুন VPS-এ `root` হিসেবে SSH করে নিচের কমান্ডগুলো একে একে চালান:

### ১.১ সিস্টেম আপডেট ও দরকারি টুলস
*(নতুন বুটের পর `Waiting for cache lock ... apt-get` দেখালে ৩০–৯০ সেকেন্ড অপেক্ষা করুন—ব্যাকগ্রাউন্ড আপডেট শেষ হলে নিজে থেকেই এগোবে।)*
```bash
apt update && apt upgrade -y
apt install -y git curl ca-certificates ufw
```

### ১.২ Firewall সেটআপ
> **সতর্কতা:** অবশ্যই `OpenSSH` আগে allow করবেন, নাহলে SSH সংযোগ বন্ধ হয়ে যেতে পারে।
```bash
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
```

### ১.৩ Docker ও Docker Compose v2 Install
```bash
curl -fsSL https://get.docker.com | sh
systemctl enable --now docker
docker --version && docker compose version
```

### ১.৪ 4GB Swap যোগ করা (Contabo VPS-এ Build Crash ঠেকাতে Recommended)
```bash
fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

---

## ধাপ ২: Private GitHub Repo Clone করা

> যেহেতু এটি Private Repository, `Password` চাইলে GitHub account password নয়—**GitHub Personal Access Token (PAT)** ব্যবহার করবেন।

```bash
cd ~
git clone https://github.com/AnaAhamedAbir/CosmoCoreAI.git
cd CosmoCoreAI
mkdir -p ./certbot/www ./certbot/conf
```

*(যদি VPS-এর IP পরিবর্তন হয়ে থাকে, আগে [duckdns.org](https://www.duckdns.org/)-এ গিয়ে `cosmoquantai`-এর IP নতুন VPS IP-তে আপডেট করে `ping -c 2 cosmoquantai.duckdns.org` দিয়ে নিশ্চিত করে নেবেন। IP আগেরটাই (`185.205.246.136`) থাকলে কিছু বদলাতে হবে না।)*

---

## ধাপ ৩: Nginx চালু করার আগেই ফ্রি Let's Encrypt SSL নেওয়া

আপনার [`nginx/nginx.prod.conf`](nginx/nginx.prod.conf)-এ আগেই `https://cosmoquantai.duckdns.org`-এর SSL কনফিগারেশন বসানো আছে। তাই Docker stack চালু করার আগে Port `80` ফাঁকা থাকা অবস্থাতেই `--standalone` মোডে প্রথম SSL সার্টিফিকেটটি নিতে হবে:

```bash
docker run --rm -p 80:80 \
  -v "$(pwd)/certbot/www:/var/www/certbot" \
  -v "$(pwd)/certbot/conf:/etc/letsencrypt" \
  certbot/certbot certonly --standalone \
  -d cosmoquantai.duckdns.org \
  --email abir.ahamed.01931645993@gmail.com \
  --agree-tos --no-eff-email
```

সফল হলে **`Successfully received certificate.`** দেখাবে এবং `./certbot/conf/live/cosmoquantai.duckdns.org/`-এ সার্টিফিকেট সেভ হবে।

---

## ধাপ ৪: Production Stack Build ও চালু করা

এবার এক কমান্ডেই Database (`cosmoquant_db`), Redis, Backend (অটো Alembic DB migration সহ), Workers, Telegram Bot, Frontend এবং HTTPS Nginx চালু হবে:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

সব সার্ভিস চালু হয়েছে কি না দেখুন:
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
```

---

## ধাপ ৫: ব্যাকআপ Upload ও সম্পূর্ণ Restore করা

> **লক্ষ্য:** ধাপ ৪-এ `cosmoquant_db` চালু হয়ে যাওয়ার পর এবার আপনার পিসির ব্যাকআপ ফাইলগুলো নতুন VPS-এ তুলে রিস্টোর করব।

### ৫.১ পিসি থেকে ব্যাকআপ ফোল্ডার নতুন VPS-এ আপলোড করুন (Windows PowerShell)
নিজের **Windows PowerShell** থেকে চালান (নতুন VPS IP আলাদা হলে বদলে দেবেন):
```powershell
scp -r C:\Users\ahmed\Desktop\vps_backup root@185.205.246.136:/root/vps_backup
```

### ৫.২ নতুন VPS-এ SSH করে Database, `.env` ও `uploads` Restore করুন
```bash
cd /root/CosmoCoreAI

# ১) রিস্টোরের সময় যেন কোনো DB lock না হয়, তাই backend ও worker গুলো থামান (db চালু থাকবে)
docker compose -f docker-compose.yml -f docker-compose.prod.yml stop backend celery_worker_default celery_worker_heavy celery_beat telegram_bot

# ২) পুরানো .env ফাইলগুলো বসিয়ে দিন (যাতে ENCRYPTION_KEY ও SECRET_KEY হুবহু মেলে)
cp /root/vps_backup/root.env /root/CosmoCoreAI/.env
cp /root/vps_backup/backend.env /root/CosmoCoreAI/backend/.env 2>/dev/null || true

# ৩) সম্পূর্ণ PostgreSQL ডাটাবেস Restore করুন
cat /root/vps_backup/cosmo_full_backup.sql | docker exec -i cosmoquant_db psql -U cosmouser -d cosmoquant_db

# ৪) uploads ফোল্ডার Restore করুন
tar -xzf /root/vps_backup/uploads_backup.tar.gz -C /root/CosmoCoreAI/

# ৫) সব সার্ভিস আবার চালু করুন
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

### ৫.৩ Restore ভেরিফিকেশন (সব ইউজার ফিরেছে কি না চেক)
```bash
# ১) সব কন্টেইনার Up (healthy) আছে কি না দেখুন
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps

# ২) ডাটাবেসে ইউজার সংখ্যা চেক করুন
docker exec -t cosmoquant_db psql -U cosmouser -d cosmoquant_db -c "SELECT count(*) AS total_users FROM users;"

# ৩) রিস্টোর সফল নিশ্চিত হলে VPS থেকে অস্থায়ী ব্যাকআপ ফোল্ডার মুছে ফেলুন (নিরাপত্তার জন্য)
rm -rf /root/vps_backup
```
*(কোনো সার্ভিসের লগ দেখতে চাইলে: `docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f backend` বা `nginx`।)*

---

## ধাপ ৬: অটোমেটিক SSL Renewal Cron সেট করা

প্রতি সপ্তাহে সোমবার রাত ৩টায় সার্টিফিকেট অটো-রিনিউ চেক করার জন্য নিচের কমান্ডটি চালান (রিনিউয়ের সময় মাত্র কয়েক সেকেন্ডের জন্য `nginx` থামিয়ে `--standalone` রিনিউ করে আবার চালু করবে):

```bash
(crontab -l 2>/dev/null; echo "0 3 * * 1 cd /root/CosmoCoreAI && docker compose -f docker-compose.yml -f docker-compose.prod.yml stop nginx && docker run --rm -p 80:80 -v /root/CosmoCoreAI/certbot/conf:/etc/letsencrypt certbot/certbot renew --quiet; docker compose -f docker-compose.yml -f docker-compose.prod.yml start nginx") | crontab -
```

---

## ধাপ ৭: Google Cloud Console চেকলিস্ট (আগে সেট করা থাকলে পুনরায় দরকার নেই)

নতুন ডোমেইন বা OAuth Client পরিবর্তন না করলে এটা একবার সেট করাই যথেষ্ট:
- **Authorized JavaScript origins** (শেষে `/` ছাড়া):
  - `https://cosmoquantai.duckdns.org`
  - `http://localhost:2026`
  - `http://127.0.0.1:2026`

---

## ভবিষ্যতে কোড আপডেট করার নিয়ম

ভবিষ্যতে GitHub-এ নতুন কোড push করলে VPS-এ ঢুকে শুধু নিচের কমান্ডটি চালাবেন:

```bash
cd ~/CosmoCoreAI && git pull origin main && bash scripts/safe_update.sh --prod
```

আর যদি কখনো `Dockerfile` বা Python requirements বদলানো হয়, তখন:

```bash
cd ~/CosmoCoreAI && git pull origin main && docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```
