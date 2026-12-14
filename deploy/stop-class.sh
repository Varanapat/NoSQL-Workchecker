#!/usr/bin/env bash
# จบคาบ: สำรองฐานข้อมูล แล้วปิดระบบและลิงก์ภายนอก (ข้อมูลยังอยู่ครบ เปิดใหม่คาบหน้าได้)
set -euo pipefail
cd "$(dirname "$0")"
./backup.sh || echo "⚠ สำรองข้อมูลไม่สำเร็จ (ระบบอาจปิดอยู่แล้ว)"
docker compose --profile tunnel down
rm -f .tunnel-url
if [ -f .caffeinate.pid ]; then kill "$(cat .caffeinate.pid)" 2>/dev/null || true; rm -f .caffeinate.pid; fi
echo "✓ ปิดระบบแล้ว ลิงก์เดิมใช้ไม่ได้อีก"
