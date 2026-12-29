import os from 'node:os';
import { defineConfig } from 'vitest/config';

// اختبارات الوحدة فقط (منطق نقي) — بيئة node، لا تؤثر على بناء Vite.
// نترك نواة واحدة حرة للعملية الرئيسية: هي التي تُجيب طلبات العمال (fetch/resolveSnapshotPath)؛ إشباع كل الأنوية بالعمال
// كان يُسبّب «Timeout calling fetch» على الأجهزة المزدحمة. min/max يُضبطان معًا لتفادي خطأ minThreads/maxThreads.
const workers = Math.max(1, os.cpus().length - 1);

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'supabase/functions/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/*.deno.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    poolOptions: { threads: { minThreads: 1, maxThreads: workers } },
  },
});
