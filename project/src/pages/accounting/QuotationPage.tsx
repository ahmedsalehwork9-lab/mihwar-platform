import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FilePlus2, Printer, Search, Trash2, RefreshCw, ArrowRightLeft, Plus, X, Download, Copy, ScanLine, History, TrendingUp, Keyboard, ChevronDown, Save, Eye, User } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useLang } from "../../context/LanguageContext";
import { useOrgConfig } from "../../context/OrgConfigContext";
import OtherBranchStockHint from "../sales/OtherBranchStockHint";
import CostMarginMenu from "../sales/costMargin/CostMarginMenu";
import { useCostAccess, useCostCols } from "../sales/costMargin/useCostAccess";
import { priceFromMargin, priceFromProfit, r2 as round2 } from "../sales/salesInvoiceCalc";
import type { InvoiceLine, MarginLine } from "../sales/salesInvoiceCalc";
import LineMenu from "../sales/lineInsights/LineMenu";
import LineInsightsDrawer from "../sales/lineInsights/LineInsightsDrawer";
import { availableTabs, type InsightTab } from "../sales/lineInsights/insightsLogic";
import { buildMenuOptions } from "../sales/lineInsights/menuOptions";
import SubstituteHint from "../sales/SubstituteHint";
import { fetchPrintOrg, searchProducts, findProductExact, sellPrice, filterCustomers, receivableAccountOf, customerBalance } from "../sales/salesInvoiceApi";
import type { SaleProduct } from "../sales/salesInvoiceApi";
import { searchProductsByCodes } from "../sales/salesInvoiceApi";
import { VehicleFilterBar, useVehicleFilter } from "../inventory/fitment/VehicleFilter";
import { filterByCodes } from "../inventory/fitment/vehicleFilterLogic";
import { printHTML } from "../sales/salesInvoicePrint";
import { buildQuotationFormHTML } from "../print/quotationForm";
import { fetchBanks } from "../lib/orgBanks";
import type { OrgBank } from "../lib/orgBanks";
import { fetchBranchUsers } from "../branchSettings/branchApi";
import type { BranchUser } from "../branchSettings/branchApi";
import * as DB from "../lib/accountingDb";
import PartyQuickEditor from "../lib/PartyQuickEditor";
import type { GLAccount, GLParty, GLQuotation, GLTreasury, SalesItem, QuotationExtra } from "../lib/accountingDb";
import { cashBankOptions } from "../lib/cashAccounts";

import { curAr } from "../lib/orgConfig";
import { exportXlsx } from "./journal/exportKit";
import DatePicker from '../../components/ui/DatePicker';
import SearchSelect from '../../components/ui/SearchSelect';
import { confirmAsync } from '../../components/ConfirmDialog';
import { notify } from '../../components/Toaster';
import ShareButton from '../share/ShareButton';
import ActivityButton from '../activity/ActivityButton';
import AttachmentsButton from '../attachments/AttachmentsButton';
import ApplyPriceListButton from '../sales/priceLists/ApplyPriceListDialog';
import { EMPTY_FILTERS, effStatus, filterQuotations, quoteNo, summarize } from "./quotation/quotationLogic";
import type { QFilters, QSort, QStatus } from "./quotation/quotationLogic";
const today = () => new Date().toISOString().slice(0, 10);
const firstDay = () => `${today().slice(0, 8)}01`;
const money = (v: number) => (Number(v) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const input = "w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-blue-500";
const btn = "inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold";
const kbd = "px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-mono text-slate-300";
type DraftItem = { key: string; productId?: number; code: string; unit?: string; description: string; qty: string; unit_price: string; cost?: number; stock?: number };
type FormSnapshot = { date: string; validUntil: string; branch: string; partyId: string; customerName: string; taxRate: string; taxInclusive: boolean; discount: string; discMode: "amt" | "pct"; notes: string; items: DraftItem[]; refNo?: string; deliveryTime?: string; custPhone?: string; custAddress?: string; custRep?: string; salesmanId?: string };
const newKey = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const STATUS_ORDER: QStatus[] = ["draft", "sent", "accepted", "rejected", "expired", "converted"];

export default function QuotationPage() {
  const { ownedShopId, branches, user, readOnly, isAdmin, permissions } = (useAuth() as any) ?? {};
  const roHide = readOnly ? ({ display: "none" } as const) : undefined;
  const { lang, t, isRTL } = useLang();
  const [org, setOrg] = useState<{id:number;name:string}|null>(null);
  const [accounts,setAccounts] = useState<GLAccount[]>([]);
  const [parties,setParties] = useState<GLParty[]>([]);
  const [treasuries,setTreasuries] = useState<GLTreasury[]>([]);
  const [rows,setRows] = useState<GLQuotation[]>([]);
  const [from,setFrom] = useState(firstDay());
  const [to,setTo] = useState(today());
  const [branchFilter,setBranchFilter] = useState("");
  const [flt,setFlt] = useState<QFilters>(EMPTY_FILTERS);
  const [openId,setOpenId] = useState<number|null>(null);
  const [loading,setLoading] = useState(true);
  const [showForm,setShowForm] = useState(false);
  const [date,setDate] = useState(today());
  const [validUntil,setValidUntil] = useState("");
  const [branch,setBranch] = useState("");
  const [partyId,setPartyId] = useState("");
  const [customerName,setCustomerName] = useState("");
  const { cfg: orgCfg } = useOrgConfig();
  const defTax = String(orgCfg?.default_tax_rate ?? 15); // نسبة الضريبة حسب إعداد المنشأة
  const [taxRate,setTaxRate] = useState(defTax);
  const [taxInclusive,setTaxInclusive] = useState(false);
  const [discount,setDiscount] = useState("0");
  const [discMode,setDiscMode] = useState<"amt"|"pct">("amt");
  const [notes,setNotes] = useState("");
  const [items,setItems] = useState<DraftItem[]>([]);
  const [saving,setSaving] = useState(false);
  const [showMargin,setShowMargin] = useState(false);
  const [cols,setCols] = useCostCols();
  const {canCost,canSetMargin} = useCostAccess();
  const [insight,setInsight] = useState<{key:string;tab:InsightTab}|null>(null);
  const [mDraft,setMDraft] = useState<{key:string;f:"m"|"p";v:string}|null>(null);
  const [showKeys,setShowKeys] = useState(false);
  const [convertRow,setConvertRow] = useState<GLQuotation|null>(null);
  const [payType,setPayType] = useState<DB.SalesPayType>("cash");
  const [treasuryAcc,setTreasuryAcc] = useState("");
  const [customerAcc,setCustomerAcc] = useState("");
  const [revenueAcc,setRevenueAcc] = useState("");
  const [taxAcc,setTaxAcc] = useState("");
  const [partyEditorOpen,setPartyEditorOpen] = useState(false);
  const [partyEditorRow,setPartyEditorRow] = useState<GLParty|null>(null);
  // بيانات النموذج الإضافية (مرجع، مدة التسليم، بيانات العميل، البائع) + بنوك المنشأة
  const [refNo,setRefNo] = useState("");
  const [deliveryTime,setDeliveryTime] = useState("");
  const [custPhone,setCustPhone] = useState("");
  const [custAddress,setCustAddress] = useState("");
  const [custRep,setCustRep] = useState("");
  const [salesmanId,setSalesmanId] = useState("");
  const [users,setUsers] = useState<BranchUser[]>([]);
  const [banks,setBanks] = useState<OrgBank[]>([]);

  // ── بحث الأصناف ──
  const [prodQ,setProdQ] = useState("");
  const [prodRes,setProdRes] = useState<SaleProduct[]>([]);
  const [prodOpen,setProdOpen] = useState(false);
  const [prodBusy,setProdBusy] = useState(false);
  const [hi,setHi] = useState(0);
  const searchSeq = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const focusAfterAdd = useRef<string|null>(null);
  // ── بحث العميل ──
  const [custQ,setCustQ] = useState("");
  const [custOpen,setCustOpen] = useState(false);
  const [custHi,setCustHi] = useState(0);
  const [balance,setBalance] = useState<number|null>(null);
  const custRef = useRef<HTMLInputElement>(null);
  // ── مسودة محلية ──
  const [hasDraft,setHasDraft] = useState(false);

  useEffect(() => {
    let live=true;
    (async()=>{
      const o=await DB.getOrgForBranch(ownedShopId ?? null);
      if(!live)return;
      setOrg(o);
      if(o){
        const [a,p,t]=await Promise.all([DB.fetchAccounts(o.id),DB.fetchParties(o.id,"customer"),DB.fetchTreasuries(o.id)]);
        if(live){setAccounts(a);setParties(p);setTreasuries(t);}
        const bk=await fetchBanks(o.id);
        if(live)setBanks(bk.rows);
      }
      setLoading(false);
    })();
    return()=>{live=false;};
  },[ownedShopId]);

  const reload=useCallback(async()=>{
    if(!org)return;
    setLoading(true);
    setRows(await DB.fetchQuotations(org.id,from,to,branchFilter?Number(branchFilter):null));
    setLoading(false);
  },[org,from,to,branchFilter]);
  useEffect(()=>{void reload();},[reload]);

  const branchId=branch?Number(branch):(branches?.length===1?Number(branches[0].id):(ownedShopId??null));
  useEffect(()=>{
    if(branchId==null){setUsers([]);return;}
    let live=true;
    void fetchBranchUsers(Number(branchId)).then(u=>{if(live)setUsers(u.filter(x=>x.is_active!==false));}).catch(()=>{if(live)setUsers([]);});
    return()=>{live=false;};
  },[branchId]);
  useEffect(()=>{if(!salesmanId&&user?.id&&users.some(u=>u.id===user.id))setSalesmanId(user.id);},[users,user,salesmanId]);
  const raw=useMemo(()=>{
    const its=items.map(i=>({qty:Number(i.qty)||0,unit_price:Number(i.unit_price)||0}));
    return DB.invoiceTotals(its,Number(taxRate)||0,taxInclusive);
  },[items,taxRate,taxInclusive]);
  const totals=useMemo(()=>{
    const d=Number(discount)||0;
    const disc=Math.max(0,Math.min(discMode==="pct"?Math.round(raw.subtotal*Math.min(d,100))/100:d,raw.subtotal));
    const subtotal=Math.max(0,raw.subtotal-disc);
    const tax=Math.round(subtotal*(Number(taxRate)||0)/100*100)/100;
    return {subtotal,discount:disc,tax,total:Math.round((subtotal+tax)*100)/100};
  },[raw,taxRate,discount,discMode]);
  const costTotal=useMemo(()=>items.reduce((s,i)=>s+(i.cost!=null?i.cost*(Number(i.qty)||0):0),0),[items]);
  const marginAmt=totals.subtotal-costTotal;
  const marginOn=showMargin&&canCost;
  const canMovement=!!isAdmin||!permissions||permissions.includes("item-movement");
  const insightTabs=useMemo(()=>availableTabs({movement:canMovement,cost:marginOn}),[canMovement,marginOn]);
  const menuOptions=useMemo(()=>buildMenuOptions(insightTabs,t),[insightTabs,t]);
  const taxRateNum=Number(taxRate)||0;
  // أسطر العرض بصيغة الفاتورة (لدرج الصنف) وهامش كل سطر قبل الخصم العام: مبيعات = كمية × سعر (÷ 1+ض إن كان شاملًا)
  const qLines=useMemo((): InvoiceLine[]=>items.map(i=>({key:i.key,productId:i.productId??0,code:i.code||null,name:i.description,barcode:null,unit:i.unit??null,stock:i.stock??0,cost:i.cost??0,qty:Number(i.qty)||0,unitPrice:Number(i.unit_price)||0,discountPct:0})),[items]);
  const qMargins=useMemo((): MarginLine[]=>qLines.map(l=>{const gross=round2(l.qty*l.unitPrice);const sales=taxInclusive?round2(gross/(1+taxRateNum/100)):gross;const cost=round2(l.cost*l.qty);const profit=round2(sales-cost);return {key:l.key,cost,sales,profit,pct:sales>0?round2((profit/sales)*100):null};}),[qLines,taxRateNum,taxInclusive]);
  const applyBulkMargin=(pct:number)=>setItems(old=>old.map(i=>{if(i.cost==null||!(i.cost>0))return i;const np=priceFromMargin(i.cost,pct,0,taxRateNum,taxInclusive);return np==null?i:{...i,unit_price:String(np)};}));
  const addByCode=async(code:string):Promise<boolean>=>{if(branchId==null)return false;const p=await findProductExact(Number(branchId),code,null,false);if(!p||p.quantity<=0)return false;addProduct(p);return true;};
  const setItem=(key:string,p:Partial<DraftItem>)=>setItems(old=>old.map(v=>v.key===key?{...v,...p}:v));
  const removeItem=(key:string)=>setItems(old=>old.filter(v=>v.key!==key));
  const reset=()=>{setDate(today());setValidUntil("");setBranch(branches?.length===1?String(branches[0].id):"");setPartyId("");setCustomerName("");setCustQ("");setTaxRate(defTax);setTaxInclusive(false);setDiscount("0");setDiscMode("amt");setNotes("");setItems([]);setProdQ("");setProdRes([]);setRefNo("");setDeliveryTime("");setCustPhone("");setCustAddress("");setCustRep("");setSalesmanId("");};

  // ── مسودة محلية (حفظ تلقائي) ──
  const draftKey=org?`mihwar.quotation.draft.${org.id}`:"";
  const snapshot=():FormSnapshot=>({date,validUntil,branch,partyId,customerName,taxRate,taxInclusive,discount,discMode,notes,items,refNo,deliveryTime,custPhone,custAddress,custRep,salesmanId});
  const isBlank=items.length===0&&!partyId&&!customerName&&!notes;
  useEffect(()=>{
    if(!draftKey)return;
    try{setHasDraft(!!localStorage.getItem(draftKey));}catch{/* */}
  },[draftKey,showForm]);
  useEffect(()=>{
    if(!draftKey||!showForm||isBlank)return;
    const h=window.setTimeout(()=>{try{localStorage.setItem(draftKey,JSON.stringify(snapshot()));}catch{/* */}},800);
    return()=>window.clearTimeout(h);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[draftKey,showForm,date,validUntil,branch,partyId,customerName,taxRate,taxInclusive,discount,discMode,notes,items,refNo,deliveryTime,custPhone,custAddress,custRep,salesmanId]);
  const applySnapshot=(s:FormSnapshot)=>{setDate(s.date);setValidUntil(s.validUntil);setBranch(s.branch);setPartyId(s.partyId);setCustomerName(s.customerName);setTaxRate(s.taxRate);setTaxInclusive(s.taxInclusive);setDiscount(s.discount);setDiscMode(s.discMode);setNotes(s.notes);setItems((s.items||[]).filter(i=>i.productId||i.description.trim()||i.unit_price));setRefNo(s.refNo||"");setDeliveryTime(s.deliveryTime||"");setCustPhone(s.custPhone||"");setCustAddress(s.custAddress||"");setCustRep(s.custRep||"");setSalesmanId(s.salesmanId||"");};
  const restoreDraft=()=>{
    try{const raw=localStorage.getItem(draftKey);if(raw)applySnapshot(JSON.parse(raw) as FormSnapshot);}catch{/* */}
    setShowForm(true);
  };
  const clearDraft=()=>{try{localStorage.removeItem(draftKey);}catch{/* */}setHasDraft(false);};

  // ── بحث الأصناف (مؤجّل 200ms ويتجاهل الردود القديمة) ──
  const vf=useVehicleFilter(branchId); // فلتر المركبة (لشركات قطع الغيار فقط)
  useEffect(()=>{if(vf.active)setProdOpen(true);},[vf.sig]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{
    const q=prodQ.trim();
    if((!q&&!vf.active)||branchId==null){setProdRes([]);return;}
    const seq=++searchSeq.current;
    const h=window.setTimeout(async()=>{
      setProdBusy(true);
      let res:SaleProduct[]=[];
      try{
        if(vf.codes)res=q?filterByCodes(await searchProducts(Number(branchId),q,null,false,300),vf.codes.keys):await searchProductsByCodes(Number(branchId),vf.codes.list,null,false);
        else res=await searchProducts(Number(branchId),q,null,false);
      }catch(e){console.error("quotation product search",e);}
      if(seq===searchSeq.current){setProdRes(res);setProdBusy(false);setHi(0);}
    },200);
    return()=>window.clearTimeout(h);
  },[prodQ,branchId,vf.sig]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{listRef.current?.querySelector<HTMLElement>('[data-hi="1"]')?.scrollIntoView({block:"nearest"});},[hi,prodRes]);

  const addProduct=(p:SaleProduct)=>{
    const sp=sellPrice(p);
    const desc=p.product_code?`${p.product_name} — ${p.product_code}`:p.product_name;
    setItems(old=>{
      const ex=old.find(i=>i.productId===p.id);
      if(ex){focusAfterAdd.current=ex.key;return old.map(i=>i.key===ex.key?{...i,qty:String((Number(i.qty)||0)+1)}:i);}
      const line:DraftItem={key:newKey(),productId:p.id,code:p.product_code||"",unit:p.unit||undefined,description:desc,qty:"1",unit_price:sp.price?String(sp.price):"",cost:p.cost,stock:p.quantity};
      focusAfterAdd.current=line.key;
      return [...old,line];
    });
    setProdQ("");setProdRes([]);setProdOpen(false);
  };
  useEffect(()=>{
    const k=focusAfterAdd.current;
    if(!k)return;
    focusAfterAdd.current=null;
    const el=document.querySelector<HTMLInputElement>(`[data-cell="qty"][data-row="${k}"]`);
    el?.focus();el?.select();
  },[items]);
  const onSearchKey=async(e:React.KeyboardEvent<HTMLInputElement>)=>{
    if(e.key==="ArrowDown"){e.preventDefault();setProdOpen(true);setHi(h=>Math.min(h+1,Math.max(prodRes.length-1,0)));}
    else if(e.key==="ArrowUp"){e.preventDefault();setHi(h=>Math.max(h-1,0));}
    else if(e.key==="Escape"){setProdOpen(false);}
    else if(e.key==="Enter"){
      e.preventDefault();
      const q=prodQ.trim();
      if(!q&&vf.active&&prodRes[hi]){addProduct(prodRes[hi]);return;}
      if(!q||branchId==null)return;
      const exact=await findProductExact(Number(branchId),q,null,false);
      if(exact){addProduct(exact);return;}
      const pick=prodRes[hi]??prodRes[0];
      if(pick)addProduct(pick);
    }
  };
  // تنقل الشبكة: Enter يتقدّم (كمية → سعر → بحث) والأسهم بين الصفوف
  const COLS=["qty","price"] as const;
  const onCellKey=(e:React.KeyboardEvent<HTMLInputElement>,rowIdx:number,col:(typeof COLS)[number])=>{
    const go=(r:number,c:number)=>{const row=items[r];if(!row)return;const el=document.querySelector<HTMLInputElement>(`[data-cell="${COLS[c]}"][data-row="${row.key}"]`);if(el){el.focus();el.select();}};
    const c=COLS.indexOf(col);
    if(e.key==="ArrowDown"){e.preventDefault();go(rowIdx+1,c);}
    else if(e.key==="ArrowUp"){e.preventDefault();go(rowIdx-1,c);}
    else if(e.key==="Enter"){e.preventDefault();if(c<COLS.length-1)go(rowIdx,c+1);else{searchRef.current?.focus();}}
  };

  // ── العميل ──
  const party=useMemo(()=>parties.find(p=>String(p.id)===partyId)??null,[parties,partyId]);
  const custList=useMemo(()=>filterCustomers(parties,custQ),[parties,custQ]);
  useEffect(()=>{
    let live=true;
    setBalance(null);
    const acc=party?receivableAccountOf(party,parties):null;
    if(!org||!acc)return;
    void customerBalance(org.id,acc).then(v=>{if(live)setBalance(v);}).catch(()=>{});
    return()=>{live=false;};
  },[party,parties,org]);
  const pickParty=(p:GLParty)=>{setPartyId(String(p.id));setCustPhone(v=>v||p.phone||"");setCustAddress(v=>v||p.address||"");setCustomerName("");setCustQ("");setCustOpen(false);searchRef.current?.focus();};
  const onCustKey=(e:React.KeyboardEvent<HTMLInputElement>)=>{
    if(e.key==="ArrowDown"){e.preventDefault();setCustOpen(true);setCustHi(h=>Math.min(h+1,Math.max(custList.length-1,0)));}
    else if(e.key==="ArrowUp"){e.preventDefault();setCustHi(h=>Math.max(h-1,0));}
    else if(e.key==="Escape"){setCustOpen(false);}
    else if(e.key==="Enter"){e.preventDefault();const p=custList[custHi]??custList[0];if(p)pickParty(p);}
  };
  useEffect(()=>{setCustHi(0);},[custQ]);

  const cleanItems=():SalesItem[]=>items.map(i=>({description:i.description.trim(),qty:Number(i.qty)||0,unit_price:Number(i.unit_price)||0,line_total:Math.round((Number(i.qty)||0)*(Number(i.unit_price)||0)*100)/100,...(i.productId?{product_id:i.productId}:{}),...(i.code?{code:i.code}:{}),...(i.unit?{unit:i.unit}:{})})).filter(i=>i.description&&i.qty>0&&i.line_total>0);

  const buildExtra=():QuotationExtra=>{
    const sm=users.find(u=>u.id===salesmanId);
    return {ref_no:refNo.trim()||undefined,delivery_time:deliveryTime.trim()||undefined,customer_phone:custPhone.trim()||undefined,customer_address:custAddress.trim()||undefined,customer_rep:custRep.trim()||undefined,customer_tax:party?.tax_number||undefined,salesman_id:sm?.id,salesman_name:sm?(sm.full_name||sm.email||undefined):undefined};
  };
  const save=async()=>{if(readOnly)return;
    if(!org||saving)return;
    const clean=cleanItems();
    if(!clean.length){notify(t("Enter at least one item with quantity and price.", "أدخل صنفًا واحدًا على الأقل مع الكمية والسعر."));return;}
    if(branches?.length>1&&!branch){notify(t("Select a branch.", "اختر الفرع."));return;}
    if(validUntil&&validUntil<date){notify(t("Validity date is before the quotation date.", "تاريخ الصلاحية قبل تاريخ العرض."));return;}
    setSaving(true);
    const r=await DB.createQuotation(org.id,{branch_id:branchId==null?null:Number(branchId),date,valid_until:validUntil||null,party_id:partyId?Number(partyId):null,customer_name:customerName.trim()||null,items:clean,discount_amount:totals.discount,tax_rate:Number(taxRate)||0,tax_inclusive:taxInclusive,notes:notes.trim()||null,extra:buildExtra()});
    setSaving(false);
    if(!r.ok){notify(t("Could not save the quotation: ", "تعذر حفظ العرض: ")+r.error);return;}
    notify(t(`Quotation no. ${r.quotationNo} saved`, `تم حفظ عرض السعر رقم ${r.quotationNo}`));
    if(Object.values(buildExtra()).some(Boolean)&&!r.extraSaved)notify(t("Saved, but the extra form data (salesman, ref, delivery time) needs the pending SQL to be stored.", "تم الحفظ، لكن بيانات النموذج الإضافية (البائع، المرجع، مدة التسليم) تحتاج تطبيق SQL المقترح لتُحفظ."));
    clearDraft();setShowForm(false);reset();await reload();
  };

  const duplicate=(q:GLQuotation)=>{if(readOnly)return;
    reset();
    setBranch(q.branch_id!=null?String(q.branch_id):(branches?.length===1?String(branches[0].id):""));
    setPartyId(q.party_id!=null?String(q.party_id):"");setCustomerName(q.customer_name||"");
    setTaxRate(String(q.tax_rate));setTaxInclusive(!!q.tax_inclusive);setDiscount(String(q.discount_amount||0));setDiscMode("amt");setNotes(q.notes||"");
    setItems((q.items||[]).map(i=>({key:newKey(),productId:i.product_id,code:i.code||"",unit:i.unit,description:i.description,qty:String(i.qty),unit_price:String(i.unit_price)})));
    const ex=q.extra||{};setRefNo(ex.ref_no||"");setDeliveryTime(ex.delivery_time||"");setCustPhone(ex.customer_phone||"");setCustAddress(ex.customer_address||"");setCustRep(ex.customer_rep||"");setSalesmanId(ex.salesman_id||"");
    setShowForm(true);
  };

  type PrintSrc={number:string;date:string;validUntil:string|null;party:GLParty|null;customerName:string;items:SalesItem[];subtotal:number;discount:number;taxRate:number;tax:number;total:number;taxInclusive:boolean;notes:string|null;branchId:number|null;extra:QuotationExtra;draft?:boolean};
  const buildPrint=async(d:PrintSrc)=>{
    const po=await fetchPrintOrg(org?.id??0, ownedShopId??null).catch(()=>({name:org?.name??null,tax_number:null,commercial_registration:null,phone:null,address:null,logo_url:null}));
    const br=(branches||[]).find((b:any)=>Number(b.id)===d.branchId);
    const ex=d.extra;
    const html=buildQuotationFormHTML({
      number:d.number,date:d.date,validUntil:d.validUntil,refNo:ex.ref_no,deliveryTime:ex.delivery_time,branchLabel:br?.name??null,
      customer:{name:d.party?.name||d.customerName||"—",taxNo:ex.customer_tax||d.party?.tax_number,phone:ex.customer_phone||d.party?.phone,address:ex.customer_address||d.party?.address,rep:ex.customer_rep},
      items:d.items.map(i=>({code:i.code,description:i.description,unit:i.unit,qty:i.qty,unit_price:i.unit_price,line_total:i.line_total})),
      subtotal:d.subtotal,discount:d.discount,taxRate:d.taxRate,tax:d.tax,total:d.total,taxInclusive:d.taxInclusive,
      banks,salesman:ex.salesman_name?{name:ex.salesman_name,phone:ex.salesman_phone}:null,notes:d.notes,currency:"",branchId:d.branchId??ownedShopId??null,draft:d.draft,
    },po as any,lang==="en"?"en":"ar");
    printHTML(html);
  };
  const print=(q:GLQuotation)=>buildPrint({number:quoteNo(q),date:q.date,validUntil:q.valid_until,party:parties.find(p=>p.id===q.party_id)??null,customerName:q.customer_name||"",items:q.items||[],subtotal:q.subtotal,discount:q.discount_amount,taxRate:q.tax_rate,tax:q.tax_amount,total:q.total,taxInclusive:!!q.tax_inclusive,notes:q.notes,branchId:q.branch_id,extra:q.extra||{}});
  const preview=()=>{
    const clean=cleanItems();
    if(!clean.length){notify(t("Enter at least one item with quantity and price.", "أدخل صنفًا واحدًا على الأقل مع الكمية والسعر."));return;}
    void buildPrint({number:t("Preview","معاينة"),date,validUntil:validUntil||null,party,customerName,items:clean,subtotal:totals.subtotal,discount:totals.discount,taxRate:Number(taxRate)||0,tax:totals.tax,total:totals.total,taxInclusive:taxInclusive,notes:notes.trim()||null,branchId:branchId==null?null:Number(branchId),extra:buildExtra(),draft:true});
  };

  const partyName=useCallback((q:GLQuotation)=>q.customer_name||parties.find(p=>p.id===q.party_id)?.name||"",[parties]);
  const todayStr=today();
  const base=useMemo(()=>filterQuotations(rows,partyName,{...flt,status:""},todayStr),[rows,partyName,flt,todayStr]);
  const filtered=useMemo(()=>flt.status?base.filter(q=>effStatus(q,todayStr)===flt.status):base,[base,flt.status,todayStr]);
  const sum=useMemo(()=>summarize(filtered,todayStr),[filtered,todayStr]);
  const counts=useMemo(()=>summarize(base,todayStr).byStatus,[base,todayStr]);
  const stTxt=(x:string)=>x==="converted"?t("Converted", "تم التحويل"):x==="accepted"?t("Accepted", "مقبول"):x==="rejected"?t("Rejected", "مرفوض"):x==="sent"?t("Sent", "مرسل"):x==="expired"?t("Expired", "منتهٍ"):t("Draft", "مسودة");
  const stCls=(x:string)=>x==="converted"?"bg-emerald-500/15 text-emerald-300":x==="accepted"?"bg-blue-500/15 text-blue-300":x==="rejected"||x==="expired"?"bg-red-500/15 text-red-300":x==="sent"?"bg-amber-500/15 text-amber-300":"bg-slate-700/60 text-slate-300";
  const hasFilters=!!(flt.text||flt.status||flt.partyId||flt.min||flt.max||branchFilter);
  const r2=(n:number)=>Math.round((Number(n)||0)*100)/100;
  const exportExcel=()=>{
    exportXlsx(`quotations_${from}_${to}.xlsx`,{
      title:t("Quotations log", "سجل عروض الأسعار"),
      cols:[{label:t("Quotation no.", "رقم العرض")},{label:t("Date", "التاريخ")},{label:t("Customer", "العميل")},{label:t("Items", "الأصناف"),num:true},{label:t("Total", "الإجمالي"),num:true},{label:t("Validity", "الصلاحية")},{label:t("Status", "الحالة")}],
      rows:filtered.map(q=>[quoteNo(q),q.date,partyName(q)||"—",(q.items||[]).length,r2(q.total),q.valid_until||"—",stTxt(effStatus(q,todayStr))]),
      totals:[t("Total", "الإجمالي"),"","","",r2(sum.total),"",""],
    },isRTL);
  };
  const postable=accounts.filter(a=>!a.is_group);
  const toggleSort=(asc:QSort,desc:QSort)=>setFlt(f=>({...f,sort:f.sort===desc?asc:desc}));

  // ── اختصارات لوحة المفاتيح (داخل الشاشة فقط) ──
  const saveRef=useRef(save);saveRef.current=save;
  const previewRef=useRef(preview);previewRef.current=preview;
  useEffect(()=>{
    if(!showForm)return;
    const onKey=(e:KeyboardEvent)=>{
      if(convertRow||partyEditorOpen)return;
      if(e.key==="F1"){e.preventDefault();searchRef.current?.focus();}
      else if(e.key==="F2"){e.preventDefault();custRef.current?.focus();}
      else if(e.key==="F4"){e.preventDefault();if(canCost)setShowMargin(v=>!v);}
      else if(e.key==="F9"){e.preventDefault();previewRef.current();}
      else if(e.key==="F10"||(e.key==="Enter"&&(e.ctrlKey||e.metaKey))){e.preventDefault();void saveRef.current();}
    };
    window.addEventListener("keydown",onKey);
    return()=>window.removeEventListener("keydown",onKey);
  },[showForm,convertRow,partyEditorOpen]);

  const convert=async()=>{
    if(!org||!convertRow)return;
    if(convertRow.invoice_id||convertRow.status==="converted"){notify(t("This quotation has already been converted.", "هذا العرض تم تحويله بالفعل."));return;}
    const paid=payType==="cash"?convertRow.total:payType==="credit"?0:Math.min(convertRow.total,Number((document.getElementById("quotation-paid") as HTMLInputElement)?.value)||0);
    const due=convertRow.total-paid;
    if(paid>0&&!treasuryAcc){notify(t("Select the collection cash account.", "اختر خزنة التحصيل."));return;}
    if(due>0&&!customerAcc){notify(t("Select the customer/receivables account.", "اختر حساب العميل/الذمم."));return;}
    if(!revenueAcc){notify(t("Select the sales revenue account.", "اختر حساب إيراد المبيعات."));return;}
    if(convertRow.tax_amount>0&&!taxAcc){notify(t("Select the output tax account.", "اختر حساب ضريبة المخرجات."));return;}
    if(!await confirmAsync(t("An invoice will be created and a journal entry posted. Continue?", "سيتم إنشاء فاتورة وترحيل قيد محاسبي. هل تريد المتابعة؟")))return;
    setSaving(true);
    const inv=await DB.createSalesInvoice(org.id,{
      branch_id:convertRow.branch_id,date:today(),party_id:convertRow.party_id,customer_name:convertRow.customer_name,
      payment_type:payType,treasury_account_id:treasuryAcc?Number(treasuryAcc):null,
      customer_account_id:customerAcc?Number(customerAcc):null,revenue_account_id:Number(revenueAcc),
      tax_account_id:taxAcc?Number(taxAcc):null,tax_rate:convertRow.tax_rate,tax_inclusive:false,
      items:convertRow.items.map(({code:_c,unit:_u,...i})=>{const unit=convertRow.subtotal>0?i.unit_price*convertRow.subtotal/Math.max(0.01,convertRow.items.reduce((s,x)=>s+x.line_total,0)):i.unit_price;return {...i,unit_price:unit,line_total:Math.round(i.qty*unit*100)/100};}),
      paid_amount:paid,notes:t(`Converted from quotation no. ${convertRow.quotation_no}. ${convertRow.notes||""}`, `تحويل من عرض السعر رقم ${convertRow.quotation_no}. ${convertRow.notes||""}`).trim()
    });
    if(!inv.ok||!inv.id){setSaving(false);notify(t("Could not create the invoice: ", "تعذر إنشاء الفاتورة: ")+inv.error);return;}
    const marked=await DB.markQuotationConverted(convertRow.id,inv.id);
    setSaving(false);setConvertRow(null);
    if(!marked.ok){notify(t("Invoice created, no. ", "تم إنشاء الفاتورة رقم ")+inv.invoiceNo+t(" but updating the quotation status failed: ", " لكن تعذر تحديث حالة العرض: ")+marked.error+t(". Review the invoice before retrying to avoid duplicates.", ". راجع الفاتورة قبل إعادة المحاولة لتجنب التكرار."));}
    else notify(t("Quotation converted to invoice no. ", "تم تحويل العرض إلى فاتورة رقم ")+inv.invoiceNo);
    await reload();
  };


  if(loading&&!org)return <div className="p-8 text-center text-slate-400">{t("Loading organization data…", "جارٍ تحميل بيانات المؤسسة…")}</div>;
  if(!org)return <div className="m-6 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 text-center text-amber-300" dir={isRTL ? "rtl" : "ltr"}>{t("The current branch is not linked to an organization. Link it first.", "الفرع الحالي غير مرتبط بمؤسسة. اربطه أولًا.")}</div>;

  const branchOpts=(branches||[]).map((b:any)=>({value:String(b.id),label:b.name}));
  const sortMark=(asc:QSort,desc:QSort)=>flt.sort===desc?" ▼":flt.sort===asc?" ▲":"";

  return <div className="min-h-screen p-4 lg:p-6 text-white" dir={isRTL ? "rtl" : "ltr"}>
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-black">{t("Quotations", "عروض الأسعار")}</h1><p className="mt-1 text-xs text-slate-400">{t("Create and track quotations and convert accepted ones into a sales invoice.", "أنشئ عروض الأسعار وتابعها وحوّل المقبول منها إلى فاتورة مبيعات.")}</p></div>
      <div className="flex items-center gap-2" role="tablist">
        <button role="tab" aria-selected={!showForm} data-testid="q-tab-log" className={`${btn} ${!showForm?"bg-blue-600 text-white":"bg-slate-800 text-slate-300"}`} onClick={()=>setShowForm(false)}><History size={15}/> {t("Log", "السجل")}</button>
        <button role="tab" aria-selected={showForm} style={roHide} data-testid="q-tab-new" className={`${btn} ${showForm?"bg-blue-600 text-white":"bg-slate-800 text-slate-300"}`} onClick={()=>{if(!showForm&&isBlank&&hasDraft){restoreDraft();return;}if(!showForm&&isBlank)reset();setShowForm(true);}}><FilePlus2 size={15}/> {t("New quotation", "عرض سعر جديد")}</button>
      </div>
    </div>

    {!showForm&&<>
    {hasDraft&&<div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200" data-testid="q-draft-banner">
      <span>{t("You have an unsaved quotation draft on this device.", "لديك مسودة عرض سعر غير محفوظة على هذا الجهاز.")}</span>
      <span className="flex gap-2"><button className={`${btn} bg-amber-500 text-black`} onClick={restoreDraft}>{t("Continue draft", "متابعة المسودة")}</button><button className={`${btn} bg-slate-800 text-slate-300`} onClick={clearDraft}>{t("Discard", "تجاهل")}</button></span>
    </div>}
    <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="q-kpis">
      {([[t("Quotations","عدد العروض"),String(sum.count)],[t("Total value","إجمالي القيمة"),`${money(sum.total)} ${curAr()}`],[t("Open (not converted)","مفتوحة (لم تُحوَّل)"),`${money(sum.open)} ${curAr()}`],[t("Converted","محوَّلة لفواتير"),`${money(sum.converted)} (${sum.convertedPct}%)`]] as [string,string][]).map(([l,v])=>
        <div key={l} className="rounded-2xl border border-slate-800 bg-slate-900 p-3"><div className="text-[11px] text-slate-400">{l}</div><div className="mt-1 text-lg font-black tabular-nums">{v}</div></div>)}
    </div>
    <div className="mb-3 rounded-2xl border border-slate-800 bg-slate-900 p-4">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-6">
        <label className="text-xs text-slate-400">{t("From date", "من تاريخ")}<DatePicker className={`${input} mt-1`} value={from} onChange={e=>setFrom(e.target.value)}/></label>
        <label className="text-xs text-slate-400">{t("To date", "إلى تاريخ")}<DatePicker className={`${input} mt-1`} value={to} onChange={e=>setTo(e.target.value)}/></label>
        <label className="text-xs text-slate-400">{t("Branch", "الفرع")}<div className="mt-1"><SearchSelect<string> value={branchFilter} onChange={(v)=>setBranchFilter(String(v))} className={`${input} flex items-center justify-between gap-2 text-start`} emptyLabel={t("All branches","كل الفروع")} options={branchOpts}/></div></label>
        <label className="text-xs text-slate-400">{t("Customer", "العميل")}<div className="mt-1"><SearchSelect<string> value={flt.partyId} onChange={(v)=>setFlt(f=>({...f,partyId:String(v)}))} className={`${input} flex items-center justify-between gap-2 text-start`} emptyLabel={t("All customers","كل العملاء")} options={parties.map(p=>({value:String(p.id),label:p.name,hint:p.phone??undefined,keywords:p.tax_number??""}))}/></div></label>
        <label className="text-xs text-slate-400 md:col-span-2">{t("Search (no., customer, item, notes)", "بحث (الرقم، العميل، الصنف، الملاحظات)")}<div className="relative mt-1"><Search className="pointer-events-none absolute top-2.5 text-slate-500 ltr:left-3 rtl:right-3" size={15}/><input data-testid="q-search" className={`${input} ltr:pl-9 rtl:pr-9`} value={flt.text} onChange={e=>setFlt(f=>({...f,text:e.target.value}))} placeholder={t("Type to search…","اكتب للبحث…")}/></div></label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" data-testid="q-st-all" onClick={()=>setFlt(f=>({...f,status:""}))} className={`rounded-full px-3 py-1 text-[11px] font-bold ${!flt.status?"bg-blue-600 text-white":"bg-slate-800 text-slate-300"}`}>{t("All","الكل")} ({Object.values(counts).reduce((a,b)=>a+b,0)})</button>
        {STATUS_ORDER.map(s=><button key={s} type="button" data-testid={`q-st-${s}`} onClick={()=>setFlt(f=>({...f,status:f.status===s?"":s}))} className={`rounded-full px-3 py-1 text-[11px] font-bold ${flt.status===s?"bg-blue-600 text-white":"bg-slate-800 text-slate-300"}`}>{stTxt(s)} ({counts[s]||0})</button>)}
        <span className="mx-1 h-4 w-px bg-slate-700"/>
        <label className="flex items-center gap-1 text-[11px] text-slate-400">{t("Amount","المبلغ")}
          <input className={`${input} !w-24 !py-1`} type="number" min="0" placeholder={t("Min","من")} value={flt.min} onChange={e=>setFlt(f=>({...f,min:e.target.value}))}/>
          <input className={`${input} !w-24 !py-1`} type="number" min="0" placeholder={t("Max","إلى")} value={flt.max} onChange={e=>setFlt(f=>({...f,max:e.target.value}))}/></label>
        {hasFilters&&<button type="button" className={`${btn} bg-slate-800 text-slate-300`} onClick={()=>{setFlt(EMPTY_FILTERS);setBranchFilter("");}}><X size={13}/> {t("Clear filters","مسح الفلاتر")}</button>}
      </div>
    </div>
    <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
      <div className="flex items-center justify-between border-b border-slate-800 p-4"><b className="text-sm">{t("Quotations log", "سجل عروض الأسعار")} <span className="text-slate-500">({filtered.length})</span></b><div className="flex gap-2"><button className={`${btn} bg-slate-800 text-slate-200`} onClick={()=>void reload()}><RefreshCw size={14}/> {t("Refresh","تحديث")}</button><button className={`${btn} bg-slate-800 text-slate-200`} onClick={exportExcel} disabled={!filtered.length}><Download size={14}/> Excel</button></div></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-right text-xs"><thead className="bg-slate-950 text-slate-400"><tr>
        <th className="cursor-pointer p-3" onClick={()=>toggleSort("no_asc","no_desc")}>{t("Quotation no.", "رقم العرض")}{sortMark("no_asc","no_desc")}</th>
        <th className="cursor-pointer p-3" onClick={()=>toggleSort("date_asc","date_desc")}>{t("Date", "التاريخ")}{sortMark("date_asc","date_desc")}</th>
        <th className="p-3">{t("Customer", "العميل")}</th><th className="p-3">{t("Items", "الأصناف")}</th>
        <th className="cursor-pointer p-3" onClick={()=>toggleSort("total_asc","total_desc")}>{t("Total", "الإجمالي")}{sortMark("total_asc","total_desc")}</th>
        <th className="p-3">{t("Validity", "الصلاحية")}</th><th className="p-3">{t("Status", "الحالة")}</th><th className="p-3">{t("Actions", "إجراءات")}</th></tr></thead><tbody>
        {filtered.map(q=>{const st=effStatus(q,todayStr);const canConvert=!readOnly&&!q.invoice_id&&st!=="converted"&&st!=="rejected";return <>
          <tr className="border-t border-slate-800 hover:bg-slate-800/40" key={q.id}>
            <td className="p-3 font-bold"><button type="button" className="flex items-center gap-1" onClick={()=>setOpenId(openId===q.id?null:q.id)} aria-expanded={openId===q.id}><ChevronDown size={13} className={openId===q.id?"rotate-180":""}/>{quoteNo(q)}</button></td>
            <td className="p-3 tabular-nums">{q.date}</td><td className="p-3">{partyName(q)||"—"}</td><td className="p-3 tabular-nums">{(q.items||[]).length}</td>
            <td className="p-3 font-bold tabular-nums">{money(q.total)}</td>
            <td className={`p-3 tabular-nums ${st==="expired"?"text-red-300":""}`}>{q.valid_until||"—"}</td>
            <td className="p-3"><span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${stCls(st)}`}>{stTxt(st)}</span></td>
            <td className="p-3"><div className="flex flex-wrap gap-1.5">
              <button title={t("Print","طباعة")} className={`${btn} bg-slate-800 text-slate-200 !px-2`} onClick={()=>void print(q)}><Printer size={13}/></button>
              {org&&<AttachmentsButton compact orgId={org.id} docType="quotation" docId={q.id} title={quoteNo(q)} canEdit={!readOnly} className={`${btn} bg-slate-800 text-slate-200 !px-2`}/>}
              {org&&<ActivityButton compact orgId={org.id} docType="quotation" docId={q.id} title={quoteNo(q)} className={`${btn} bg-slate-800 text-slate-200 !px-2`}/>}
              <ShareButton compact testId={`q-share-${q.id}`} doc={org?{orgId:org.id,type:"quotation",id:q.id}:undefined} className={`${btn} bg-slate-800 text-emerald-300 !px-2`} info={{kind:"quotation",docNo:quoteNo(q),party:partyName(q)||t("Customer","العميل"),orgName:org?.name||"",total:q.total,currency:curAr(),date:q.date,validUntil:q.valid_until}} phone={(q.extra as {customer_phone?:string}|null)?.customer_phone||parties.find(p=>p.id===q.party_id)?.phone||null} email={null} run={()=>print(q)}/>
              <button title={t("Duplicate","نسخ كعرض جديد")} style={roHide} data-testid={`q-dup-${q.id}`} className={`${btn} bg-slate-800 text-slate-200 !px-2`} onClick={()=>duplicate(q)}><Copy size={13}/></button>
              {canConvert&&<button title={t("Convert to invoice","تحويل إلى فاتورة")} className={`${btn} bg-emerald-600 text-white !px-2`} onClick={()=>{setConvertRow(q);setPayType("cash");}}><ArrowRightLeft size={13}/> {t("Convert","تحويل")}</button>}
              {!readOnly&&!q.invoice_id&&<button title={t("Delete","حذف")} className={`${btn} bg-red-600/20 text-red-300 !px-2`} onClick={async()=>{if(!await confirmAsync(t("Delete this quotation?","حذف عرض السعر؟")))return;const r=await DB.deleteQuotation(q.id);if(!r.ok)notify(t("Could not delete: ","تعذر الحذف: ")+r.error);else{notify(t("Quotation deleted","تم حذف العرض"));await reload();}}}><Trash2 size={13}/></button>}
            </div></td></tr>
          {openId===q.id&&<tr className="border-t border-slate-800 bg-slate-950/60" key={`${q.id}-d`}><td colSpan={8} className="p-3">
            <table className="w-full text-[11px]"><thead className="text-slate-500"><tr><th className="p-1 text-right">{t("Item","الصنف")}</th><th className="p-1">{t("Qty","الكمية")}</th><th className="p-1">{t("Price","السعر")}</th><th className="p-1">{t("Total","الإجمالي")}</th></tr></thead><tbody>
              {(q.items||[]).map((it,i)=><tr key={i} className="border-t border-slate-800/60"><td className="p-1">{it.description}</td><td className="p-1 text-center tabular-nums">{it.qty}</td><td className="p-1 text-center tabular-nums">{money(it.unit_price)}</td><td className="p-1 text-center tabular-nums">{money(it.line_total)}</td></tr>)}
            </tbody></table>
            {q.notes&&<p className="mt-2 text-[11px] text-slate-400">{t("Notes","ملاحظات")}: {q.notes}</p>}
          </td></tr>}
        </>;})}
        {!filtered.length&&<tr><td colSpan={8} className="p-10 text-center text-slate-500">{loading?t("Loading…", "جارٍ التحميل…"):hasFilters?t("No quotations match the filters.","لا توجد عروض مطابقة للفلاتر."):t("No quotations in the selected period.", "لا توجد عروض في الفترة المحددة.")}</td></tr>}
      </tbody></table></div>
    </div>
    </>}

    {showForm&&<section className="w-full rounded-2xl border border-slate-800 bg-slate-900 p-4 lg:p-6" data-testid="q-form">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-4"><div><h2 className="text-xl font-black">{t("Create quotation", "إنشاء عرض سعر")}</h2><p className="mt-1 text-xs text-slate-400">{t("Search items by name, code or barcode; the draft is kept automatically on this device.", "ابحث عن الصنف بالاسم أو الكود أو الباركود؛ تُحفظ المسودة تلقائيًا على هذا الجهاز.")}</p></div>
        <div className="flex flex-wrap gap-2"><button type="button" className={`${btn} bg-slate-800 text-slate-300`} onClick={()=>setShowKeys(v=>!v)}><Keyboard size={14}/> {t("Shortcuts","الاختصارات")}</button><button type="button" className={`${btn} bg-slate-800 text-slate-300`} onClick={()=>{void (async()=>{if(!isBlank&&!await confirmAsync({tone:"danger",icon:"trash",title:t("Discard this quotation?","تجاهل هذا العرض؟"),message:t("The items and details you entered will be lost.","ستُفقد الأصناف والبيانات التي أدخلتها."),confirmLabel:t("Discard","تجاهل"),cancelLabel:t("Keep editing","متابعة التعديل")}))return;clearDraft();reset();setShowForm(false);})();}}><X size={14}/> {t("Back","رجوع")}</button></div></div>
      {showKeys&&<div className="mb-4 flex flex-wrap gap-3 rounded-xl border border-slate-800 bg-slate-950 p-3 text-[11px] text-slate-300"><span><kbd className={kbd}>F1</kbd> {t("Item search","بحث صنف")}</span><span><kbd className={kbd}>F2</kbd> {t("Customer","العميل")}</span><span><kbd className={kbd}>F4</kbd> {t("Margin","هامش الربح")}</span><span><kbd className={kbd}>F9</kbd> {t("Preview","معاينة")}</span><span><kbd className={kbd}>F10</kbd>/<kbd className={kbd}>Ctrl+Enter</kbd> {t("Save","حفظ")}</span><span><kbd className={kbd}>↑↓</kbd> {t("Move rows","تنقل بين الصفوف")}</span><span><kbd className={kbd}>Enter</kbd> {t("Next field","الحقل التالي")}</span></div>}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        <label className="text-xs text-slate-400">{t("Date", "التاريخ")}<DatePicker className={`${input} mt-1`} value={date} onChange={e=>setDate(e.target.value)}/></label>
        <label className="text-xs text-slate-400">{t("Valid until", "صالح حتى")}<DatePicker className={`${input} mt-1`} value={validUntil} min={date} onChange={e=>setValidUntil(e.target.value)}/>
          <span className="mt-1 flex gap-1">{[7,15,30].map(n=><button key={n} type="button" className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700" onClick={()=>{const d=new Date(`${date}T00:00:00Z`);d.setUTCDate(d.getUTCDate()+n);setValidUntil(d.toISOString().slice(0,10));}}>+{n} {t("d","يوم")}</button>)}</span></label>
        <label className="text-xs text-slate-400">{t("Branch", "الفرع")}<div className="mt-1"><SearchSelect<string> value={branch} onChange={(v)=>setBranch(String(v))} className={`${input} flex items-center justify-between gap-2 text-start`} emptyLabel={t("Select branch","اختر الفرع")} options={branchOpts}/></div></label>
        <div className="relative text-xs text-slate-400">{t("Customer", "العميل")}
          {party?<div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-white" data-testid="q-party-chip"><span className="flex min-w-0 items-center gap-2"><User size={14} className="shrink-0 text-emerald-300"/><span className="truncate">{party.name}</span>{party.phone&&<span dir="ltr" className="text-[11px] text-slate-400">{party.phone}</span>}</span><button type="button" aria-label={t("Remove customer","إزالة العميل")} onClick={()=>setPartyId("")}><X size={14}/></button></div>
          :<div className="mt-1 flex gap-2"><div className="relative flex-1"><input ref={custRef} data-testid="q-cust" className={input} value={custQ} placeholder={t("Search customer by name / phone / tax no.","ابحث عن عميل بالاسم / الجوال / الرقم الضريبي")} onFocus={()=>setCustOpen(true)} onBlur={()=>window.setTimeout(()=>setCustOpen(false),150)} onChange={e=>{setCustQ(e.target.value);setCustOpen(true);}} onKeyDown={onCustKey}/>
            {custOpen&&custList.length>0&&<div className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">{custList.map((p,i)=><button type="button" key={p.id} onMouseDown={e=>{e.preventDefault();pickParty(p);}} onMouseEnter={()=>setCustHi(i)} className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-xs ${i===custHi?"bg-blue-600 text-white":"text-slate-200 hover:bg-slate-800"}`}><span className="truncate">{p.name}</span><span dir="ltr" className="shrink-0 opacity-70">{p.phone||p.tax_number||""}</span></button>)}</div>}</div>
            <button type="button" title={t("New customer","عميل جديد")} className={`${btn} bg-slate-800 text-emerald-300`} onClick={()=>{setPartyEditorRow(null);setPartyEditorOpen(true);}}><Plus size={14}/></button></div>}
          {party&&balance!=null&&<div className="mt-1 text-[11px]">{t("Balance:","الرصيد:")} <b className={balance>0?"text-amber-300":"text-emerald-300"} dir="ltr">{money(balance)} {curAr()}</b></div>}
        </div>
        {!partyId&&<label className="text-xs text-slate-400 md:col-span-2">{t("Customer name", "اسم العميل")}<input className={`${input} mt-1`} value={customerName} onChange={e=>setCustomerName(e.target.value)} placeholder={t("Customer or establishment name","اسم العميل أو المنشأة")}/></label>}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-4" data-testid="q-extra">
        <label className="text-xs text-slate-400">{t("Reference no.","المرجع")}<input className={`${input} mt-1`} value={refNo} onChange={e=>setRefNo(e.target.value)} placeholder={t("Customer PO / ref","رقم أمر الشراء / المرجع")}/></label>
        <label className="text-xs text-slate-400">{t("Delivery time","مدة التسليم")}<input className={`${input} mt-1`} value={deliveryTime} onChange={e=>setDeliveryTime(e.target.value)} placeholder={t("e.g. 3 days","مثال: 3 أيام")}/></label>
        <label className="text-xs text-slate-400">{t("Customer mobile","جوال العميل")}<input dir="ltr" className={`${input} mt-1`} value={custPhone} onChange={e=>setCustPhone(e.target.value)}/></label>
        <label className="text-xs text-slate-400">{t("Customer representative","ممثل العميل")}<input className={`${input} mt-1`} value={custRep} onChange={e=>setCustRep(e.target.value)}/></label>
        <label className="text-xs text-slate-400 md:col-span-3">{t("Customer address","عنوان العميل")}<input className={`${input} mt-1`} value={custAddress} onChange={e=>setCustAddress(e.target.value)}/></label>
        <label className="text-xs text-slate-400">{t("Sales man","البائع")}<div className="mt-1"><SearchSelect<string> value={salesmanId} onChange={(v)=>setSalesmanId(String(v))} className={`${input} flex items-center justify-between gap-2 text-start`} emptyLabel={t("— none —","— بدون —")} options={users.map(u=>({value:u.id,label:u.full_name||u.email||u.id,hint:u.email??undefined}))}/></div></label>
      </div>
      {banks.length===0&&<p className="mt-2 text-[11px] text-slate-500">{t("Bank accounts printed on the quotation are managed in Branch settings → Forms & printing.","الحسابات البنكية التي تظهر في العرض المطبوع تُضاف من إعدادات الفرع ← النماذج والطباعة.")}</p>}

      <div className="relative mt-5">
        <VehicleFilterBar vf={vf} selectClass={`${input} flex items-center justify-between gap-2 text-start`} className="mb-2"/>
        <div className="relative"><ScanLine size={16} className="pointer-events-none absolute top-3 text-slate-500 ltr:left-3 rtl:right-3"/><input ref={searchRef} data-testid="q-prod-search" className={`${input} !py-2.5 ltr:pl-10 rtl:pr-10`} value={prodQ} placeholder={t("Search items by name / code / barcode (F1)…","ابحث عن صنف بالاسم / الكود / الباركود (F1)…")} onFocus={()=>setProdOpen(true)} onBlur={()=>window.setTimeout(()=>setProdOpen(false),150)} onChange={e=>{setProdQ(e.target.value);setProdOpen(true);}} onKeyDown={e=>void onSearchKey(e)}/></div>
        {prodOpen&&(prodQ.trim()||vf.active)&&<div ref={listRef} className="absolute z-30 mt-1 max-h-80 w-full overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 shadow-2xl" data-testid="q-prod-list">
          {prodBusy&&<div className="p-3 text-center text-xs text-slate-400">{t("Searching…","جارٍ البحث…")}</div>}
          {!prodBusy&&prodRes.length===0&&<div className="p-3 text-center text-xs text-slate-500">{t("No items found — add a free line below.","لا توجد أصناف مطابقة — أضف بندًا حرًّا بالأسفل.")}</div>}
          {prodRes.map((p,i)=><button type="button" key={p.id} data-hi={i===hi?"1":undefined} onMouseDown={e=>{e.preventDefault();addProduct(p);}} onMouseEnter={()=>setHi(i)} className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-start text-xs ${i===hi?"bg-blue-600 text-white":"text-slate-200 hover:bg-slate-800"}`}>
            <span className="min-w-0"><span className="block truncate font-bold">{p.product_name}</span><span className="block truncate opacity-70" dir="ltr">{[p.product_code,p.brand,p.model].filter(Boolean).join(" · ")}</span></span>
            <span className="shrink-0 text-end tabular-nums"><span className="block font-bold">{money(sellPrice(p).price)}</span><span className={`block ${p.quantity>0?"opacity-70":"text-red-300"}`}>{t("Stock","المخزون")}: {p.quantity}</span></span></button>)}
        </div>}
      </div>

      <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[700px] text-xs"><thead className="text-slate-400"><tr><th className="p-2 text-center w-8">#</th><th className="p-2 text-right">{t("Item / description", "الصنف / البيان")}</th><th className="p-2 w-28">{t("Qty", "الكمية")}</th><th className="p-2 w-32">{t("Unit price", "سعر الوحدة")}</th>{marginOn&&cols.cost&&<th className="p-2 w-24 text-sky-300">{t("Cost","التكلفة")}</th>}{marginOn&&cols.profit&&<th className="p-2 w-24 text-sky-300">{t("Profit","الربح")}</th>}{marginOn&&cols.margin&&<th className="p-2 w-24 text-sky-300">{t("Margin %","الهامش %")}</th>}<th className="p-2 w-28">{t("Total", "الإجمالي")}</th><th className="w-16"/></tr></thead><tbody>
        {items.length===0&&<tr className="border-t border-slate-800"><td colSpan={9} className="p-6 text-center text-sm text-slate-500" data-testid="q-empty">{t("No items yet — search above by name / code / barcode and press Enter to add.","لا أصناف بعد — ابحث بالأعلى بالاسم / الكود / الباركود ثم Enter للإضافة.")}</td></tr>}
        {items.map((it,idx)=><tr key={it.key} className="border-t border-slate-800">
          <td className="p-2 text-center text-slate-500">{idx+1}</td>
          <td className="p-2">{it.productId?<div className="px-1 py-2 font-semibold text-slate-100" data-testid="q-line-name">{it.description}</div>:<input className={input} value={it.description} onChange={e=>setItem(it.key,{description:e.target.value})} placeholder={t("Description","الوصف")}/>}{it.stock!=null&&Number(it.qty)>it.stock&&<><div className="mt-1 text-[10px] text-amber-300">{t("Quantity exceeds current stock","الكمية أكبر من المخزون الحالي")} ({it.stock})</div>{org&&it.code&&<div className="mt-0.5"><OtherBranchStockHint orgId={org.id} branchId={branchId==null?null:Number(branchId)} code={it.code}/></div>}{it.code&&it.stock<=0&&<div className="mt-0.5"><SubstituteHint branchId={branchId==null?null:Number(branchId)} code={it.code}/></div>}</>}</td>
          <td className="p-2"><input data-cell="qty" data-row={it.key} className={`${input} text-center`} type="number" min="0" step="any" value={it.qty} onChange={e=>setItem(it.key,{qty:e.target.value})} onKeyDown={e=>onCellKey(e,idx,"qty")}/></td>
          <td className="p-2"><input data-cell="price" data-row={it.key} className={`${input} text-center`} type="number" min="0" step="any" value={it.unit_price} onChange={e=>setItem(it.key,{unit_price:e.target.value})} onKeyDown={e=>onCellKey(e,idx,"price")}/></td>
          {marginOn&&cols.cost&&<td className="p-2 text-center tabular-nums text-slate-300">{it.cost!=null?money(it.cost):"—"}</td>}
          {marginOn&&cols.profit&&(()=>{const m=qMargins[idx];if(it.cost==null||!(it.cost>0))return <td className="p-2 text-center text-slate-500">—</td>;
            return <td className="p-2 text-center" dir="ltr">{canSetMargin?<input type="number" step="0.01" dir="ltr" title={t("Type the profit amount; the unit price becomes cost + profit (before VAT)","اكتب مبلغ الربح فيصبح سعر الوحدة = التكلفة + الربح (قبل الضريبة)")} className={`${input} text-center ${m.profit<0?"!text-red-400":""}`} value={mDraft?.key===it.key&&mDraft.f==="p"?mDraft.v:m.profit} onFocus={()=>setMDraft({key:it.key,f:"p",v:String(m.profit)})} onBlur={()=>setMDraft(null)} onChange={e=>{const v=e.target.value;setMDraft({key:it.key,f:"p",v});if(v===""||v==="-")return;const np=priceFromProfit(it.cost as number,Number(it.qty)||0,Number(v),0,taxRateNum,taxInclusive);if(np!=null)setItem(it.key,{unit_price:String(np)});}}/>:<span className={`text-xs font-semibold ${m.profit<0?"text-red-400":"text-sky-300"}`}>{money(m.profit)}</span>}</td>;})()}
          {marginOn&&cols.margin&&(()=>{const m=qMargins[idx];if(it.cost==null||!(it.cost>0))return <td className="p-2 text-center text-slate-500">—</td>;return <td className="p-2 text-center" dir="ltr">{canSetMargin?<input type="number" step="0.1" max={99.9} dir="ltr" title={t("Type a margin % to set the unit price","اكتب نسبة هامش لتحديد سعر الوحدة")} className={`${input} text-center ${m.pct!=null&&m.pct<0?"!text-red-400":""}`} value={mDraft?.key===it.key&&mDraft.f==="m"?mDraft.v:(m.pct??"")} onFocus={()=>setMDraft({key:it.key,f:"m",v:m.pct==null?"":String(m.pct)})} onBlur={()=>setMDraft(null)} onChange={e=>{const v=e.target.value;setMDraft({key:it.key,f:"m",v});if(v===""||v==="-")return;const np=priceFromMargin(it.cost as number,Number(v),0,taxRateNum,taxInclusive);if(np!=null)setItem(it.key,{unit_price:String(np)});}}/>:<span className={`text-xs ${m.pct!=null&&m.pct<0?"text-red-400":"text-sky-300"}`}>{m.pct==null?"—":`${m.pct}%`}</span>}</td>;})()}
          <td className="p-2 text-center font-bold tabular-nums">{money((Number(it.qty)||0)*(Number(it.unit_price)||0))}</td>
          <td className="p-2 whitespace-nowrap">{it.productId!=null&&menuOptions.length>0&&<LineMenu options={menuOptions} onPick={tab=>setInsight({key:it.key,tab})}/>}<button type="button" aria-label={t("Remove line","حذف السطر")} className="p-1.5 text-red-400" onClick={()=>removeItem(it.key)}><X size={15}/></button></td></tr>)}
      </tbody></table></div>
      {insight&&org&&(()=>{const idx=qLines.findIndex(x=>x.key===insight.key);const l=qLines[idx];if(!l)return null;const tab=insightTabs.includes(insight.tab)?insight.tab:insightTabs[0];if(!tab)return null;
        return <LineInsightsDrawer tab={tab} tabs={insightTabs} onTab={x=>setInsight({key:insight.key,tab:x})} onClose={()=>setInsight(null)} line={l} margin={qMargins[idx]??null} orgId={org.id} branchId={branchId==null?null:Number(branchId)}
          partyId={partyId?Number(partyId):null} partyName={id=>(id==null?"":parties.find(p=>p.id===id)?.name??`#${id}`)} onUsePrice={price=>setItem(insight.key,{unit_price:String(price)})} onAddByCode={addByCode}/>;})()}
      <div className="mt-2 flex flex-wrap items-center gap-2">{!readOnly&&<ApplyPriceListButton orgId={org?.id} className={`${btn} bg-slate-800 text-slate-300`} lines={items.map(i=>({key:i.key,productId:i.productId??null,qty:Number(i.qty)||0,price:Number(i.unit_price)||0,code:i.code,description:i.description}))} onApply={(u,name)=>{const m=new Map(u.map(x=>[x.key,x.price]));setItems(old=>old.map(i=>m.has(i.key)?{...i,unit_price:String(m.get(i.key))}:i));notify(t(`Price list "${name}" applied to ${u.length} line(s). Save to keep it.`,`تم تطبيق قائمة «${name}» على ${u.length} بند. احفظ العرض للإبقاء عليها.`));}}/>}{canCost&&<CostMarginMenu marginOn={marginOn} showMargin={showMargin} setShowMargin={setShowMargin} cols={cols} setCols={setCols} canSetMargin={canSetMargin} hasLines={items.some(i=>i.cost!=null)} onBulk={applyBulkMargin}/>}{canCost&&<button type="button" className={`${btn} ${marginOn?"bg-blue-600 text-white":"bg-slate-800 text-slate-300"}`} onClick={()=>setShowMargin(v=>!v)}><TrendingUp size={14}/> {t("Margin (F4)","هامش الربح (F4)")}</button>}</div>

      <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-4">
        <label className="text-xs text-slate-400">{t("Tax rate %", "نسبة الضريبة %")}<input className={`${input} mt-1`} type="number" min="0" value={taxRate} onChange={e=>setTaxRate(e.target.value)}/></label>
        <label className="text-xs text-slate-400">{t("Discount", "الخصم")}<div className="mt-1 flex gap-2"><input className={input} type="number" min="0" value={discount} onChange={e=>setDiscount(e.target.value)}/><button type="button" className={`${btn} bg-slate-800 text-slate-200`} onClick={()=>setDiscMode(m=>m==="amt"?"pct":"amt")} aria-label={t("Discount type","نوع الخصم")}>{discMode==="pct"?"%":curAr()}</button></div></label>
        <label className="flex items-center gap-2 pt-5 text-xs text-slate-300"><input type="checkbox" checked={taxInclusive} onChange={e=>setTaxInclusive(e.target.checked)}/> {t("Prices include tax", "الأسعار شاملة الضريبة")}</label>
        <label className="text-xs text-slate-400">{t("Notes", "ملاحظات")}<textarea className={`${input} mt-1`} rows={2} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
        <div className="text-sm leading-7"><div>{t("Before tax:", "قبل الضريبة:")} <b className="tabular-nums">{money(totals.subtotal)}</b>{totals.discount>0&&<span className="text-slate-400"> ({t("after discount","بعد الخصم")} {money(totals.discount)})</span>}</div><div>{t("Tax:", "الضريبة:")} <b className="tabular-nums">{money(totals.tax)}</b></div><div className="text-lg text-emerald-400">{t("Total:", "الإجمالي:")} <b className="tabular-nums">{money(totals.total)} {curAr()}</b></div>
          {marginOn&&<div className="text-xs text-slate-400">{t("Estimated margin:","هامش الربح التقديري:")} <b className={marginAmt>=0?"text-emerald-300":"text-red-300"}>{money(marginAmt)}{totals.subtotal>0?` (${Math.round(marginAmt/totals.subtotal*100)}%)`:""}</b> <span className="opacity-70">{t("(lines linked to items only)","(للأسطر المرتبطة بأصناف فقط)")}</span></div>}</div>
        <div className="flex gap-2"><button type="button" className={`${btn} bg-slate-800 text-slate-200`} onClick={preview}><Eye size={14}/> {t("Preview (F9)","معاينة (F9)")}</button><button type="button" data-testid="q-save" disabled={saving} className={`${btn} bg-blue-600 text-white disabled:opacity-50`} onClick={()=>void save()}><Save size={14}/> {saving?t("Saving…","جارٍ الحفظ…"):t("Save quotation (F10)","حفظ العرض (F10)")}</button></div></div>
      <p className="mt-3 text-[11px] text-amber-300">{t("Saving the quotation does not create a journal entry or deduct stock.", "حفظ العرض لا ينشئ قيدًا محاسبيًا ولا يخصم المخزون.")}</p>
    </section>}

    {convertRow&&<div className="fixed inset-0 z-[110] flex items-center justify-center overflow-y-auto bg-black/70 p-3"><div className="my-6 w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-900 p-5">
      <div className="mb-4 flex justify-between"><h2 className="font-black">{t("Convert quotation to invoice", "تحويل العرض إلى فاتورة")}</h2><button onClick={()=>setConvertRow(null)}><X/></button></div>
      <p className="mb-4 text-sm text-slate-400">{t("Quotation no.", "عرض رقم")} {convertRow.quotation_no} {t("— Total", "— الإجمالي")} {money(convertRow.total)} {curAr()}</p>
      <label className="mb-3 block text-xs text-slate-400">{t("Payment method", "طريقة السداد")}<select className={`${input} mt-1`} value={payType} onChange={e=>setPayType(e.target.value as DB.SalesPayType)}><option value="cash">{t("Cash", "نقدي")}</option><option value="credit">{t("On credit", "آجل")}</option><option value="partial">{t("Partial", "جزئي")}</option></select></label>
      {payType!=="credit"&&<label className="mb-3 block text-xs text-slate-400">{t("Collection cash account", "خزنة التحصيل")}<div className="mt-1"><SearchSelect<string> value={treasuryAcc} onChange={v=>setTreasuryAcc(String(v))} className={`${input} flex items-center justify-between gap-2 text-start`} emptyLabel={t("Select cash account", "اختر الخزنة")} testId="qt-cv-treasury" options={cashBankOptions(accounts,treasuries).map(o=>({value:String(o.id),label:o.name}))}/></div></label>}
      {payType!=="cash"&&<label className="mb-3 block text-xs text-slate-400">{t("Customer / receivables account", "حساب العميل / الذمم")}<div className="mt-1"><SearchSelect<string> value={customerAcc} onChange={v=>setCustomerAcc(String(v))} className={`${input} flex items-center justify-between gap-2 text-start`} emptyLabel={t("Select account", "اختر الحساب")} testId="qt-cv-customer" options={postable.filter(a=>a.type==="asset").map(a=>({value:String(a.id),label:a.name,hint:a.code,keywords:a.name_en||""}))}/></div></label>}
      {payType==="partial"&&<label className="mb-3 block text-xs text-slate-400">{t("Amount paid", "المبلغ المدفوع")}<input id="quotation-paid" className={`${input} mt-1`} type="number" min="0" max={convertRow.total} defaultValue="0"/></label>}
      <label className="mb-3 block text-xs text-slate-400">{t("Sales revenue account", "حساب إيراد المبيعات")}<div className="mt-1"><SearchSelect<string> value={revenueAcc} onChange={v=>setRevenueAcc(String(v))} className={`${input} flex items-center justify-between gap-2 text-start`} emptyLabel={t("Select revenue account", "اختر حساب الإيراد")} testId="qt-cv-revenue" options={postable.filter(a=>a.type==="revenue").map(a=>({value:String(a.id),label:a.name,hint:a.code,keywords:a.name_en||""}))}/></div></label>
      {convertRow.tax_amount>0&&<label className="mb-4 block text-xs text-slate-400">{t("Output tax account", "حساب ضريبة المخرجات")}<div className="mt-1"><SearchSelect<string> value={taxAcc} onChange={v=>setTaxAcc(String(v))} className={`${input} flex items-center justify-between gap-2 text-start`} emptyLabel={t("Select tax account", "اختر حساب الضريبة")} testId="qt-cv-tax" options={postable.filter(a=>a.type==="liability").map(a=>({value:String(a.id),label:a.name,hint:a.code,keywords:a.name_en||""}))}/></div></label>}
      <div className="flex justify-end gap-2"><button className={`${btn} bg-slate-800 text-slate-300`} onClick={()=>setConvertRow(null)}>{t("Cancel", "إلغاء")}</button><button disabled={saving} className={`${btn} bg-emerald-600 text-white`} onClick={()=>void convert()}>{saving?t("Converting…", "جارٍ التحويل…"):t("Create invoice and post entry", "إنشاء الفاتورة وترحيل القيد")}</button></div>
      <p className="mt-3 text-[11px] text-amber-300">{t("Conversion creates an invoice and posts a journal entry. There is no atomic SQL transaction yet; do not retry if a message says the invoice was created but updating the quotation failed, before reviewing the invoice.", "التحويل ينشئ فاتورة ويرحّل قيدًا محاسبيًا. لا توجد معاملة SQL ذرّية حتى الآن؛ لا تعاود المحاولة إذا ظهرت رسالة تفيد بإنشاء الفاتورة مع فشل تحديث العرض قبل مراجعة الفاتورة.")}</p>
    </div></div>}
    <PartyQuickEditor open={partyEditorOpen} onClose={()=>setPartyEditorOpen(false)} orgId={org.id} branchId={branchId} type="customer" accounts={accounts} party={partyEditorRow} onSaved={async(saved)=>{setParties(await DB.fetchParties(org.id,"customer"));setPartyId(String(saved.id));setCustomerName("");}} />
  </div>;
}

