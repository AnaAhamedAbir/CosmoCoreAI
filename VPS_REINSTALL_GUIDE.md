# CosmoQuantAI — Fresh VPS Reinstall & Full Production Setup Guide

এই গাইডটি **একদম নতুন / Reinstall করা Ubuntu বা Debian VPS**-এ প্রথম থেকে শেষ পর্যন্ত `CosmoQuantAI` (HTTPS + DuckDNS + Google SSO + Docker Production Stack) চালু করার সম্পূর্ণ কমান্ড-লিস্ট।

> **নোট:** আপনার প্রজেক্টের [`.env`](.env), [`backend/.env`](backend/.env) (Google SSO Client ID/Secret ও `cosmoquantai.duckdns.org` CORS/Frontend URL সহ) এবং [`nginx/nginx.prod.conf`](nginx/nginx.prod.conf) ইতিমধ্যেই GitHub রিপোতে সেট করা আছে।

---

## ধাপ ১: নতুন VPS-এ System Update, Firewall ও Docker Install

VPS-এ `root` হিসেবে SSH করে কমান্ডগুলো একে একে চালান:

### ১.১ সিস্টেম আপডেট ও দরকারি টুলস
*(যদি নতুন বুটের পর `Waiting for cache lock ... apt-get` দেখায়, ৩০–৯০ সেকেন্ড অপেক্ষা করুন—ব্যাকগ্রাউন্ড আপডেট শেষ হলে নিজে থেকেই এগোবে।)*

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

> যেহেতু এটি Private Repository, `Password` চাইলে আপনার GitHub account password নয়—**GitHub Personal Access Token (PAT)** ব্যবহার করবেন।

```bash
cd ~
git clone https://github.com/AnaAhamedAbir/CosmoCoreAI.git
cd CosmoCoreAI
mkdir -p ./certbot/www ./certbot/conf
```

*(যদি VPS-এর IP পরিবর্তন হয়ে থাকে, আগে [duckdns.org](https://www.duckdns.org/)-এ গিয়ে `cosmoquantai`-এর IP নতুন VPS IP-তে আপডেট করে `ping -c 2 cosmoquantai.duckdns.org` দিয়ে নিশ্চিত করে নেবেন। নতুন VPS IP যদি আগেরটাই (`185.205.246.136`) থাকে তবে কিছু বদলাতে হবে না।)*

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

এবার এক কমান্ডেই Database, Redis, Backend (অটো Alembic DB migration সহ), Workers, Telegram Bot, Frontend এবং HTTPS Nginx চালু হবে:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

সব সার্ভিস ঠিকভাবে চলছে কি না দেখতে:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
```

*(কোনো সার্ভিসের লগ দেখতে চাইলে: `docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f backend` বা `nginx`।)*

---

## ধাপ ৫: অটোমেটিক SSL Renewal Cron সেট করা

প্রতি সপ্তাহে সোমবার রাত ৩টায় সার্টিফিকেট অটো-রিনিউ চেক করার জন্য নিচের কমান্ডটি চালান (রিনিউয়ের সময় মাত্র কয়েক সেকেন্ডের জন্য `nginx` থামিয়ে `--standalone` রিনিউ করে আবার চালু করবে):

```bash
(crontab -l 2>/dev/null; echo "0 3 * * 1 cd /root/CosmoCoreAI && docker compose -f docker-compose.yml -f docker-compose.prod.yml stop nginx && docker run --rm -p 80:80 -v /root/CosmoCoreAI/certbot/conf:/etc/letsencrypt certbot/certbot renew --quiet; docker compose -f docker-compose.yml -f docker-compose.prod.yml start nginx") | crontab -
```

---

## ধাপ ৬: Google Cloud Console চেকলিস্ট (আগে সেট করা থাকলে পুনরায় দরকার নেই)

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
