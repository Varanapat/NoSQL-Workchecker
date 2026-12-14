#!/usr/bin/env bash
# สำรองฐานข้อมูล (นักศึกษา คะแนน คิว โจทย์) ไปที่ deploy/backups/ -- ทำได้ขณะระบบเปิดอยู่ เก็บ 30 ชุดล่าสุด
# ควรก๊อปโฟลเดอร์ backups/ ไป Google Drive หรือดิสก์ภายนอกด้วย
set -euo pipefail
cd "$(dirname "$0")"
NAME="app-$(date +%Y%m%d-%H%M%S).db"
docker compose exec -T app node -e "
const {DatabaseSync}=require('node:sqlite');
const d=new DatabaseSync('/data/app.db'); d.exec(\"VACUUM INTO '/backups/$NAME'\"); d.close();"
ls -1t backups/app-*.db 2>/dev/null | tail -n +31 | xargs -I{} rm -f {}
echo "✓ สำรองไว้ที่ deploy/backups/$NAME"
