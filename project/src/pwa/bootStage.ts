// أين تقف شاشة البداية؟ تُعرض داخل لوحة الإنقاذ ليسهل تشخيص أي جهاز يعلق (لقطة شاشة واحدة تكفي).
let stage = "start"; let lastError = "";
export const setBootStage = (s: string): void => { stage = s; };
export const setBootError = (e: unknown): void => { lastError = String((e as { message?: string } | null)?.message ?? e).slice(0, 160); };
export const getBootInfo = (): { stage: string; error: string } => ({ stage, error: lastError });
