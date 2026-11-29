// الصفحة التي يفتحها كل نوع تنبيه في الجرس (دالة نقية قابلة للاختبار).
export const NOTIF_TARGET: Record<string, string> = { new_order: 'orders', low_stock: 'inventory', out_stock: 'inventory', new_subscription: 'subscription-requests' };
export const notifTarget = (type: string | null | undefined): string => (type && Object.prototype.hasOwnProperty.call(NOTIF_TARGET, type) ? NOTIF_TARGET[type] : 'alerts');
