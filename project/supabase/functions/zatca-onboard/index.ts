// zatca-onboard — تفعيل الفوترة الإلكترونية لفرع. يستدعيها مالك المنشأة (أو أدمن المنصة) ويُدخل رمز OTP من بوابة فاتورة بنفسه.
// المفتاح الخاص يُولَّد هنا ويُحفظ في Vault ولا يخرج. لا يُخزَّن الـOTP.
import { createClient } from "npm:@supabase/supabase-js@2";
import { generateKeyPair, nobleSigner } from "../_shared/zatca/noble-signer.ts";
import { onboard, type OnboardDeps } from "../_shared/zatca/onboard-core.ts";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "content-type": "application/json" } });
const ENVS = ["sandbox", "simulation", "production"] as const;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ error: "unauthenticated" }, 401);
  const url = Deno.env.get("SUPABASE_URL")!;
  const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  let body: { branchId?: number; environment?: string; otp?: string };
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  const env = ENVS.find((e) => e === body.environment);
  if (!Number.isInteger(body.branchId) || !env || typeof body.otp !== "string") return json({ error: "branchId, environment, otp required" }, 400);

  const { data: u } = await asUser.auth.getUser();
  const uid = u?.user?.id;
  if (!uid) return json({ error: "unauthenticated" }, 401);

  const { data: shop } = await admin.from("shops").select("id,shop_name,organization_id,commercial_registration,street_name,building_number,district,postal_code,city,print_prefs").eq("id", body.branchId!).maybeSingle();
  if (!shop?.organization_id) return json({ error: "branch not found" }, 404);
  const { data: org } = await admin.from("organizations").select("id,name,legal_name,owner_id,tax_number").eq("id", shop.organization_id).maybeSingle();
  if (!org) return json({ error: "organization not found" }, 404);
  const { data: prof } = await admin.from("profiles").select("is_admin").eq("id", uid).maybeSingle();
  if (org.owner_id !== uid && !prof?.is_admin) return json({ error: "forbidden: only the organization owner can activate e-invoicing" }, 403);

  const arabic = (s?: string | null) => !!s && /[\u0600-\u06FF]/.test(s);
  const sellerName = arabic(org.legal_name) ? org.legal_name : org.name;

  const deps: OnboardDeps = {
    genKey: generateKeyPair, makeSigner: nobleSigner,
    vaultPut: async (name, secret) => {
      const { data, error } = await admin.rpc("zatca_vault_put", { p_name: name, p_secret: secret });
      if (error || typeof data !== "string") throw new Error("vault: " + (error?.message ?? "empty"));
      return data;
    },
    insertUnit: async (row) => {
      const { data, error } = await admin.from("zatca_units").insert(row).select("id").single();
      if (error) throw new Error(error.message);
      return data.id as number;
    },
    updateUnit: async (id, patch) => { const { error } = await admin.from("zatca_units").update(patch).eq("id", id); if (error) throw new Error(error.message); },
    revokeStale: async (branchId, e) => {
      const { data: act } = await admin.from("zatca_units").select("id").eq("branch_id", branchId).eq("environment", e).eq("status", "active").limit(1);
      if (act && act.length) throw new Error("ZATCA_UNIT_EXISTS: this branch already has an active unit in this environment");
      await admin.from("zatca_units").update({ status: "revoked" }).eq("branch_id", branchId).eq("environment", e).in("status", ["draft", "compliance"]);
    },
    post: async (u2, headers, payload) => {
      const r = await fetch(u2, { method: "POST", headers, body: payload });
      const text = await r.text(); let b: unknown = text; try { b = JSON.parse(text); } catch { /* نص */ }
      return { http: r.status, body: b };
    },
    now: () => new Date(), uuid: () => crypto.randomUUID(),
  };

  try {
    const r = await onboard(deps, {
      organizationId: org.id, branchId: shop.id, environment: env, otp: body.otp!.trim(), orgName: sellerName,
      branchName: shop.shop_name ?? "Branch", invPrefix: (shop.print_prefs as { invPrefix?: string } | null)?.invPrefix ?? "",
      seller: { name: sellerName, vat: String(org.tax_number ?? ""), crn: String(shop.commercial_registration ?? ""), street: shop.street_name ?? "", building: shop.building_number ?? "", district: shop.district ?? "", city: (shop.city ?? "").trim(), postal: shop.postal_code ?? "" },
    });
    return json(r);
  } catch (e) {
    const m = String((e as Error)?.message ?? e);
    return json({ error: m }, /INVALID_INPUT/.test(m) ? 422 : /UNIT_EXISTS/.test(m) ? 409 : /ONBOARD_/.test(m) ? 502 : 500);
  }
});
