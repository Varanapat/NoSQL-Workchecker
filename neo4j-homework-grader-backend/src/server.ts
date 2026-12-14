import { createApp } from './app.js';
import { config } from './config.js';
import { syncUsers } from './db.js';
import { requeuePending } from './grader/queue.js';

syncUsers(config.taUsers);
requeuePending(); // ตรวจ submission ที่ค้าง Pending ต่อหลังเริ่มระบบใหม่
createApp().listen(config.port, () => console.log(`API listening on http://localhost:${config.port}`));
