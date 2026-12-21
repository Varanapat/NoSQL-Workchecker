#!/usr/bin/env bash
# เริ่มระบบสำหรับคาบเรียน: เปิด backend + ลิงก์ HTTPS ชั่วคราว แล้วแสดงลิงก์และ QR code
# ใช้: ./start-class.sh            (เปิดลิงก์ให้นักศึกษาเข้าจากเครือข่ายใดก็ได้)
#      ./start-class.sh --local    (เปิดแค่ในเครื่องนี้ http://localhost:4080 ไม่มีลิงก์ภายนอก)
#      ./start-class.sh --rebuild  (build image ใหม่ก่อน -- ใช้หลังแก้โค้ด; ปกติไม่ต้อง จะได้เปิดได้แม้เน็ตมีปัญหา)
set -euo pipefail
cd "$(dirname "$0")"
[ -f .env ] || ./setup.sh
docker info >/dev/null 2>&1 || { echo "Docker ยังไม่เปิด -- เปิด Docker Desktop ก่อน"; exit 1; }

# กันเครื่องหลับระหว่างคาบ (macOS) -- พับจอ MacBook อาจยังหลับอยู่ดี ให้เปิดฝาไว้และเสียบสายชาร์จ
if command -v caffeinate >/dev/null && ! { [ -f .caffeinate.pid ] && kill -0 "$(cat .caffeinate.pid)" 2>/dev/null; }; then
  nohup caffeinate -dims >/dev/null 2>&1 & echo $! > .caffeinate.pid
fi

LOCAL=0; BUILD=(); for a in "$@"; do case "$a" in --local) LOCAL=1;; --rebuild) BUILD=(--build);; esac; done
PROFILE=(); [ "$LOCAL" = 1 ] || PROFILE=(--profile tunnel)
docker compose ${PROFILE[@]+"${PROFILE[@]}"} up -d ${BUILD[@]+"${BUILD[@]}"}
echo -n "รอระบบพร้อม"
for i in $(seq 1 90); do
  if curl -fsS http://127.0.0.1:4080/api/health 2>/dev/null | grep -q '"ok":true'; then ok=1; break; fi
  echo -n "."; sleep 2
done
echo
[ "${ok:-}" = 1 ] || { echo "✗ ระบบยังไม่พร้อม ดู log: docker compose logs app"; exit 1; }
echo "✓ ระบบพร้อม  (ในเครื่องนี้: http://localhost:4080)"

[ "$LOCAL" = 1 ] && exit 0
rm -f .tunnel-url
# สร้างอุโมงค์ใหม่ทุกครั้ง: ลิงก์ quick tunnel หมดอายุได้ (เช่น เครื่องหลับหรือเปลี่ยนเครือข่าย) ถ้าใช้ตัวเดิมจะได้ลิงก์ที่ตายแล้ว
docker compose --profile tunnel up -d --force-recreate --no-deps tunnel >/dev/null 2>&1
URL=""
for i in $(seq 1 45); do
  URL="$(docker compose logs tunnel 2>/dev/null | grep -Eo 'https://[a-z0-9-]+\.trycloudflare\.com' | tail -1 || true)"
  # ลิงก์ใหม่ต้องรอ DNS สักครู่ ตรวจว่าเปิดได้จริงก่อนประกาศ
  if [ -n "$URL" ] && curl -fsS -m 5 "$URL/api/health" 2>/dev/null | grep -q '"ok":true'; then break; fi
  URL=""; sleep 2
done
[ -n "$URL" ] || { echo "✗ ยังไม่ได้ลิงก์ภายนอก ลอง: docker compose --profile tunnel logs tunnel (หรือใช้ --local)"; exit 1; }
echo "$URL" > .tunnel-url
echo; echo "================ ลิงก์สำหรับนักศึกษา ================"; echo "  $URL"; echo
node -e "require('qrcode-terminal').generate(process.argv[1],{small:true})" "$URL" 2>/dev/null || true
echo "TA เข้าที่ $URL/ta/login   (ลิงก์นี้เปลี่ยนทุกครั้งที่เปิดใหม่)"
echo "จบคาบให้รัน ./stop-class.sh"
