import { defineConfig } from 'vitest/config';

// اختبارات الوحدة فقط (منطق نقي) — بيئة node، لا تؤثر على بناء Vite.
export default defineConfig({
  test: { environment: 'node', include: ['src/**/*.test.ts', 'supabase/functions/**/*.test.ts'] },
});
