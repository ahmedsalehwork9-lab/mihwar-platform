// الفوترة الإلكترونية (هيئة الزكاة والضريبة والجمارك ZATCA) خاصة بالمملكة العربية السعودية فقط.
// تظهر للمؤسسة التي دولتها SA؛ وأثناء تحميل إعداد المؤسسة لا تظهر (لتفادي وميضها لغير السعودي).
export const zatcaAvailable = (country: string | null | undefined, loading: boolean): boolean => !loading && (country || "").toUpperCase() === "SA";
