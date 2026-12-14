#!/usr/bin/env bash
# ตั้งค่าครั้งแรก (รันซ้ำได้ ไม่ทับของเดิม): สร้าง .env, โฟลเดอร์ข้อมูล, คัดลอกฐานข้อมูลเดิม, build image
set -euo pipefail
cd "$(dirname "$0")"
BACKEND=../neo4j-homework-grader-backend

command -v docker >/dev/null || { echo "ไม่พบ docker -- ติดตั้ง Docker Desktop ก่อน"; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker ยังไม่เปิด -- เปิด Docker Desktop แล้วลองใหม่"; exit 1; }

# ค่าใน backend/.env ที่ต้องใช้ต่อ (อ่านเฉพาะคีย์ที่ต้องการ ไม่แสดงค่า)
getenv() { [ -f "$BACKEND/.env" ] && grep -E "^$1=" "$BACKEND/.env" | head -1 | cut -d= -f2- || true; }

if [ ! -f .env ]; then
  TA_USERS="$(getenv TA_USERS)"
  if [ -z "$TA_USERS" ]; then
    echo "ไม่พบ TA_USERS ใน $BACKEND/.env -- ใส่บัญชี TA (user:password:ชื่อ,...) ก่อนแล้วรันใหม่"; exit 1
  fi
  umask 077
  {
    echo "# สร้างโดย setup.sh -- ไฟล์ลับ ห้ามแชร์/อัปโหลด"
    echo "AUTH_SECRET=$(openssl rand -hex 32)"
    echo "NEO4J_PASSWORD=$(openssl rand -hex 16)"
    echo "TA_USERS='${TA_USERS//\'/}'"
    echo "QUEUE_SHEET_URL='$(getenv QUEUE_SHEET_URL | tr -d "'")'"
  } > .env
  echo "✓ สร้าง .env (รหัสลับสุ่มใหม่ + บัญชี TA + ลิงก์ชีทจาก backend/.env)"
else
  echo "• มี .env อยู่แล้ว ใช้ของเดิม"
fi

mkdir -p data/app data/neo4j backups
chmod 777 data/app backups  # ให้ผู้ใช้ node ใน container เขียนได้ (บน Linux)

if [ ! -f data/app/app.db ] && [ -f "$BACKEND/data/app.db" ]; then
  if command -v sqlite3 >/dev/null; then sqlite3 "$BACKEND/data/app.db" ".backup 'data/app/app.db'"; else cp "$BACKEND/data/app.db" data/app/app.db; fi
  echo "✓ คัดลอกฐานข้อมูลเดิม (โจทย์ การบ้าน dataset ผลที่ส่ง) มาไว้ใน data/app/ (ต้นฉบับไม่ถูกแตะ)"
  echo "  ข้อมูลกราฟใน Neo4j ชุดใหม่ยังว่าง: เปิดหน้า TA > Datasets > Edit > Load into Neo4j ให้ครบทุก dataset"
fi

(cd . && npm install --silent --no-audit --no-fund) && echo "✓ ติดตั้งตัวสร้าง QR"
docker compose build
echo; echo "เสร็จแล้ว -- เริ่มคาบด้วย: ./start-class.sh"
