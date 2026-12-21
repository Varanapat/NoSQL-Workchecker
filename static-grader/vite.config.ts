import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' = ใช้ได้ทั้งที่ https://<user>.github.io/<repo>/ และเปิดจากโฟลเดอร์ใดก็ได้
export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  server: { fs: { allow: ['..'] } }, // อ่านโค้ดตรวจร่วมกับ backend (compare.ts / logic.ts)
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
});
