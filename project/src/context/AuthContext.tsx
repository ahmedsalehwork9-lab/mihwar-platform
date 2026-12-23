import {
  createContext,
  useContext,
  useEffect,
  useState,
  ReactNode,
} from "react";

import { supabase } from "../pages/lib/supabase";
import { canDo, sanitize, type Action, type ActionMap } from "../pages/lib/permModel";
import { deviceCheckin, releaseDevice } from "../pages/lib/deviceApi";
import { HEARTBEAT_MS, setDeviceNotice } from "../pages/lib/deviceModel";
import { setBootError, setBootStage } from "../pwa/bootStage";
import { signOutAndClear, signOutLocalSafely } from "./signOutLogic";
import { AUTH_INIT_TIMEOUT_MS, raceTimeout, TIMED_OUT } from "./authTimeout";
import { effectiveBranchFilter, isBranchLocked, nextBranchFilter } from "./branchScope";

import {
  Session,
  User,
} from "@supabase/supabase-js";

export type Branch = { id: number; name: string };

type AuthType = {
  user: User | null;
  session: Session | null;
  ownedShopId: number | null;          // = الفرع النشط حاليًا
  branches: Branch[];                  // كل الفروع التي يصل إليها المستخدم
  setActiveBranchId: (id: number) => void;
  /** فلتر العرض: null = بيانات كل الفروع/المنشأة (الافتراضي)، رقم = فرع محدد اختاره المستخدم صراحةً */
  branchFilter: number | null;
  setBranchFilter: (id: number | null) => void;
  /** موظف مقيَّد بفروعه (دور employee بلا ملكية ولا عضوية مجموعة): لا يُسمح له بعرض «كل الفروع». الخادم هو الحارس الفعلي (my_branch_scope). */
  branchLocked: boolean;
  role: string | null;
  isAdmin: boolean;
  permissions: string[] | null; // null = وصول كامل لكل الصفحات؛ قائمة = الصفحات المسموحة فقط
  actionPermissions: ActionMap | null; // null = كل الإجراءات على الصفحات المسموحة (الحسابات القديمة)
  readOnly: boolean; // حساب بصلاحية قراءة فقط (الخادم يمنع الكتابة، والواجهة تُخفي أزرارها)
  can: (page: string, action: Action) => boolean; // تطبيق على مستوى الواجهة
  loading: boolean;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthType | null>(null);
const ACTIVE_KEY = "mihwar_active_branch";
const AUTH_CACHE_KEY = "mihwar_auth_cache_v1";

// ── العمل بلا إنترنت: نسخة محلية من (الدور/الصلاحيات/الفروع) تُستخدم عند فتح التطبيق بلا اتصال ──
type AuthCache = { userId: string; role: string | null; isAdmin: boolean; permissions: string[] | null; actionPermissions: ActionMap | null; branches: Branch[]; readOnly?: boolean; branchLocked?: boolean };
const isOffline = (): boolean => typeof navigator !== "undefined" && navigator.onLine === false;
function readAuthCache(userId: string): AuthCache | null {
  try { const raw = localStorage.getItem(AUTH_CACHE_KEY); if (!raw) return null; const c = JSON.parse(raw) as AuthCache; return c && c.userId === userId ? c : null; } catch { return null; }
}
function writeAuthCache(c: AuthCache) { try { localStorage.setItem(AUTH_CACHE_KEY, JSON.stringify(c)); } catch { /* ممتلئ/ممنوع */ } }
/** الجلسة المخزَّنة محليًا (تُستعمل فقط حين يتعذّر تجديدها بسبب انقطاع الإنترنت). */
function readStoredSession(): Session | null {
  try {
    const key = (supabase.auth as unknown as { storageKey?: string }).storageKey;
    if (!key) return null;
    const raw = localStorage.getItem(key); if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    return s && s.user && s.user.id ? s : null;
  } catch { return null; }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [ownedShopId, setOwnedShopId] = useState<number | null>(null);
  const [branchFilter, setBranchFilter] = useState<number | null>(null); // الافتراضي: كل الفروع، ولا يُحفظ بين الجلسات
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchLocked, setBranchLocked] = useState(false);
  const [role, setRole] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [permissions, setPermissions] = useState<string[] | null>(null);
  const [readOnly, setReadOnly] = useState<boolean>(false);
  const [actionPermissions, setActionPermissions] = useState<ActionMap | null>(null);
  const [loading, setLoading] = useState(true);
  const [deviceReady, setDeviceReady] = useState(false); // لا تُعرض الواجهة قبل أن يؤكد الخادم الجهاز

  useEffect(() => {
    getInitialSession();

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        // بلا إنترنت: فشل تجديد الجلسة لا يعني تسجيل خروج — نُبقي المستخدم الحالي
        if (!session && _event !== "SIGNED_OUT" && isOffline()) return;
        setSession(session);
        setUser(session?.user ?? null);

        if (session?.user) {
          loadAll(session.user.id);
        } else {
          setOwnedShopId(null);
          setBranches([]);
          setBranchLocked(false);
          setRole(null);
          setIsAdmin(false);
          setPermissions(null);
          setActionPermissions(null);
        }
      }
    );

    return () => {
      listener.subscription.unsubscribe();
    };
  }, []);

  // تتبع الأجهزة: التحقق الفعلي في الخادم (device_checkin). عند الرفض/الإلغاء: إنهاء الجلسة محليًا وعرض الرسالة في شاشة الدخول.
  const uid = user?.id ?? null;
  useEffect(() => {
    if (!uid) { setDeviceReady(false); return; }
    let alive = true;
    const run = async (first: boolean) => {
      if (first) setBootStage("4 فحص الجهاز");
      const r = await deviceCheckin();
      if (!alive) return;
      if (r.status === "ok") { if (first) { setDeviceReady(true); setBootStage("جاهز"); } return; }
      // رُفض الجهاز: نحفظ سبب الرفض لعرضه في شاشة الدخول، ثم ننهي الجلسة هنا ونعيد الحالة صراحةً — لا ننتظر حدث الخروج
      // (إن تعثّر الخروج بقيت شاشة البداية معلّقة بلا أي رسالة).
      setDeviceNotice(r.status);
      try { await signOutLocalSafely(supabase.auth as unknown as Parameters<typeof signOutLocalSafely>[0], localStorage); } catch (e) { console.error(e); }
      // بلا شرط alive: حدث الخروج يفكّ الـ effect قبل وصولنا إلى هنا، وإعادة الحالة آمنة (تكرارها لا يضر)
      setUser(null); setSession(null); setDeviceReady(false); setOwnedShopId(null); setBranches([]); setBranchLocked(false); setRole(null); setIsAdmin(false); setPermissions(null); setActionPermissions(null);
      setLoading(false);
    };
    void run(true);
    const iv = window.setInterval(() => { void run(false); }, HEARTBEAT_MS);
    const onVis = () => { if (document.visibilityState === "visible") void run(false); };
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; window.clearInterval(iv); document.removeEventListener("visibilitychange", onVis); };
  }, [uid]);

  const getInitialSession = async () => {
    let keepWaiting = false; // true = تحميل الصلاحيات متأخر وبلا نسخة محفوظة: لا نفتح الواجهة قبل وصوله
    try {
      setBootStage("1 قراءة الجلسة");
      const got = await raceTimeout(supabase.auth.getSession(), AUTH_INIT_TIMEOUT_MS);
      // تعلّق قراءة/تجديد الجلسة: ننتقل لصفحة الدخول بدل البقاء على شاشة البداية (لا مستخدم = لا صلاحيات تُخطَأ).
      // لو وصلت الجلسة لاحقًا يلتقطها مستمع onAuthStateChange.
      if (got === TIMED_OUT) { console.warn("[auth] getSession timed out"); setBootStage("1 قراءة الجلسة: انتهت المهلة"); }
      let session: Session | null = got === TIMED_OUT ? null : got.data.session;
      // فتح التطبيق بلا إنترنت بجلسة منتهية: التجديد يفشل فيرجع null — نستعمل الجلسة المخزَّنة (تُجدَّد تلقائيًا عند عودة الاتصال)
      if (!session && isOffline()) session = readStoredSession();
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        const uidNow = session.user.id;
        const loadP = loadAll(uidNow);
        const done = await raceTimeout(loadP, AUTH_INIT_TIMEOUT_MS);
        // تأخّر تحميل الصلاحيات: نستعمل النسخة المحفوظة إن وُجدت. بدونها لا نكمل (الصلاحيات الفارغة تعني كل الصفحات)،
        // وتبقى شاشة البداية مع زر الإنقاذ، والتحميل يكمل في الخلفية.
        if (done === TIMED_OUT) {
          const c = readAuthCache(uidNow);
          if (c) applyCache(c);
          else { keepWaiting = true; void loadP.finally(() => setLoading(false)); }
        }
      }
    } catch (err) {
      console.error("SESSION ERROR", err);
    } finally {
      if (!keepWaiting) setLoading(false);
    }
  };

  // يختار الفرع النشط من القائمة: المحفوظ سابقًا إن وُجد، وإلا أول فرع
  const applyActive = (list: Branch[]) => {
    const ids = list.map((b) => b.id);
    let saved: number | null = null;
    try { const s = localStorage.getItem(ACTIVE_KEY); if (s) saved = Number(s); } catch (e) {}
    const pick = saved && ids.includes(saved) ? saved : (ids[0] ?? null);
    setOwnedShopId(pick);
  };

  const setActiveBranchId = (id: number) => {
    setOwnedShopId(id);
    setBranchFilter(id);
    try { localStorage.setItem(ACTIVE_KEY, String(id)); } catch (e) {}
  };

  const applyCache = (c: AuthCache) => {
    setRole(c.role); setIsAdmin(c.isAdmin); setPermissions(c.permissions); setActionPermissions(c.actionPermissions); setReadOnly(c.readOnly === true && !c.isAdmin);
    setBranches(c.branches); applyActive(c.branches); setBranchLocked(c.branchLocked === true);
  };

  const loadAll = async (userId: string) => {
    // بلا إنترنت: نستخدم آخر نسخة محفوظة بدل ترك الصلاحيات فارغة (فارغ = كل الصفحات!) والفروع فارغة
    if (isOffline()) { const c = readAuthCache(userId); if (c) { applyCache(c); return; } }
    try {
      setBootStage("2 الملف الشخصي");
      // 1) الملف الشخصي (الدور + أدمن + الصلاحيات + الفرع الثابت)
      const { data: prof } = await supabase
        .from("profiles")
        .select("role, is_admin, page_permissions, store_id")
        .eq("id", userId)
        .single();

      if (!prof) {
        // فشل الاتصال أثناء القراءة: نفس القاعدة — النسخة المحفوظة أولًا
        const c = readAuthCache(userId); if (c) { applyCache(c); return; }
      }
      const admin = (prof as any)?.is_admin === true;
      setRole((prof as any)?.role || null);
      setIsAdmin(admin);
      const perms = (prof as any)?.page_permissions;
      setPermissions(Array.isArray(perms) && perms.length > 0 ? perms : null);
      // صلاحيات الإجراءات: عمود اختياري (قد لا يكون SQL طُبّق بعد) — أي خطأ = بلا قيود إجراءات (سلوك قديم)
      let actionsSnapshot: ActionMap | null = null;
      try {
        const { data: ap, error: apErr } = await supabase.from("profiles").select("action_permissions").eq("id", userId).single();
        actionsSnapshot = !apErr ? sanitize(null, (ap as any)?.action_permissions).actions : null;
        setActionPermissions(actionsSnapshot);
      } catch { setActionPermissions(null); }

      // مستوى «قراءة فقط»: عمود اختياري؛ أي خطأ = غير قراءة فقط (الخادم هو الحارس الحقيقي)
      let roSnapshot = false;
      try { const { data: ro, error: roErr } = await supabase.from("profiles").select("read_only").eq("id", userId).single(); roSnapshot = !roErr && (ro as any)?.read_only === true && !admin; } catch { roSnapshot = false; }
      setReadOnly(roSnapshot);

      // 2) قائمة الفروع — المصدر الأساسي دالة RPC محصّنة ضد RLS
      let list: Branch[] = [];
      setBootStage("3 الفروع");
      const { data: br, error: rpcErr } = await supabase.rpc("my_branches");
      if (!rpcErr && Array.isArray(br)) {
        list = br.map((r: any) => ({ id: Number(r.id), name: r.name || ("فرع " + r.id) }));
      } else {
        // احتياطي لو الدالة لسه متعملتش بعد
        if (admin) {
          const { data } = await supabase.from("shops").select("id, shop_name").order("id");
          list = (data || []).map((s: any) => ({ id: Number(s.id), name: s.shop_name || ("فرع " + s.id) }));
        } else {
          const { data: owned } = await supabase.from("shops").select("id, shop_name").eq("owner_id", userId).order("id");
          list = (owned || []).map((s: any) => ({ id: Number(s.id), name: s.shop_name || ("فرع " + s.id) }));
          const storeId = (prof as any)?.store_id;
          if (storeId && !list.some((b) => b.id === Number(storeId))) {
            const { data: sb } = await supabase.from("shops").select("id, shop_name").eq("id", storeId).maybeSingle();
            if (sb) list.push({ id: Number((sb as any).id), name: (sb as any).shop_name || ("فرع " + (sb as any).id) });
          }
        }
      }

      // موظف فرع مقيَّد؟ أي خطأ في القراءة = مقيَّد (الفشل المُغلق: التقييد لا يوسّع صلاحية أحد).
      let locked = false;
      if (!admin && (prof as any)?.role === "employee") {
        let isOrgMember = false, ownsShop = false, lookupFailed = false;
        try {
          const [om, own] = await Promise.all([
            supabase.from("organization_members").select("id").eq("user_id", userId).limit(1),
            supabase.from("shops").select("id").eq("owner_id", userId).limit(1),
          ]);
          if (om.error || own.error) lookupFailed = true;
          isOrgMember = !!(om.data && om.data.length); ownsShop = !!(own.data && own.data.length);
        } catch { lookupFailed = true; }
        locked = isBranchLocked({ isAdmin: admin, role: "employee", isOrgMember, ownsShop, lookupFailed });
      }
      setBranchLocked(locked);
      setBranches(list);
      applyActive(list);
      if (prof && list.length) {
        const ap = (prof as any)?.page_permissions;
        writeAuthCache({ userId, role: (prof as any)?.role || null, isAdmin: admin, permissions: Array.isArray(ap) && ap.length > 0 ? ap : null, actionPermissions: actionsSnapshot, branches: list, readOnly: roSnapshot, branchLocked: locked });
      }
    } catch (err) {
      console.error("LOAD AUTH FAILED", err); setBootError(err);
      setBranches([]);
      setOwnedShopId(null);
    }
  };

  const signOut = async () => {
    try {
      await releaseDevice(); // يحرّر مكان هذا الجهاز من حد الأجهزة قبل إنهاء الجلسة (قبل أن يبطل التوكن)
      // إلغاء الجلسة في الخادم ثم مسحها محليًا دائمًا: فشل الشبكة لحظة الخروج كان يترك الجلسة فتعود بعد إعادة التحميل
      await signOutAndClear(supabase.auth as unknown as Parameters<typeof signOutAndClear>[0], localStorage);
    } catch (err) {
      console.error(err);
    } finally {
      setUser(null);
      setSession(null);
      setOwnedShopId(null);
      setBranches([]);
      setBranchLocked(false);
      setRole(null);
      setIsAdmin(false);
      setPermissions(null);
      setActionPermissions(null);
      window.location.reload();
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user, session, ownedShopId, branches, setActiveBranchId,
        // الموظف المقيَّد لا يرى «كل الفروع» أبدًا: الفلتر الفارغ يعني فرعه النشط
        branchFilter: effectiveBranchFilter(branchLocked, branchFilter, ownedShopId),
        setBranchFilter: (id: number | null) => setBranchFilter(nextBranchFilter(branchLocked, id, ownedShopId)),
        branchLocked,
        role, isAdmin, permissions, actionPermissions, readOnly, loading: loading || (!!user && !deviceReady), signOut,
        can: (page: string, action: Action) => canDo({ pages: permissions, actions: actionPermissions, isAdmin, readOnly }, page, action),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
