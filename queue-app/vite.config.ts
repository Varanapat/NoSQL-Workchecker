import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// npm run dev      = หน้าเว็บ (พอร์ต 5173) เรียก /api ผ่าน proxy ไปที่ npm run dev:api (พอร์ต 4300, ใช้ที่เก็บในหน่วยความจำ)
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': process.env.API_URL || 'http://localhost:4300' } },
});
