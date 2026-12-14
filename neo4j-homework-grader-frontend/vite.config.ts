import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// เรียก /api ผ่าน proxy ไปที่ backend (ดู neo4j-homework-grader-backend, พอร์ต 4000)
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': process.env.API_URL || 'http://localhost:4000' } },
});
