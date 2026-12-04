import { useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import { useLang } from '../context/LanguageContext';
import { smartMatch } from './lib/smartSearch';
import UserAccessModal from "../components/UserAccessModal";
import { useAuth } from "../context/AuthContext";
import { loadUsers, loadTemplates, type UserRow, type ShopLite } from "./admin/permApi";
import type { Template } from "./lib/permModel";
import CreateUserModal from "../components/CreateUserModal";
import { 
  Users, 
  UserCheck, 
  ShieldAlert, 
  Search, 
  RefreshCw, 
  Mail, 
  Phone, 
  Store, 
  ShieldCheck,
  MoreHorizontal,
  UserX,
  Smartphone,
  Pencil,
  X,
  KeyRound
} from 'lucide-react';

import { confirmAsync } from '../components/ConfirmDialog';
import { notify } from '../components/Toaster';
// تعريف أنواع البيانات بدقة
interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  role: string | null;
  is_active: boolean;
  is_admin: boolean;
  store_id: number | null;
  shops: {
    shop_name: string;
  } | null;
  page_permissions?: string[] | null;
}

export default function UsersPage() {
  const { t, isRTL } = useLang();
  const [users, setUsers] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [editingUser, setEditingUser] = useState<Profile | null>(null);
  const { user: authUser } = useAuth();
  const [accessCtx, setAccessCtx] = useState<{ user: UserRow; shops: ShopLite[]; custom: Template[]; actionsSupported: boolean } | null>(null);
  const [accessErr, setAccessErr] = useState<string | null>(null);
  const [accessBusy, setAccessBusy] = useState<string | null>(null);
  const openAccess = async (id: string) => {
    setAccessBusy(id); setAccessErr(null);
    try {
      const [u, tp] = await Promise.all([loadUsers(), loadTemplates()]);
      const row = u.users.find((x) => x.id === id);
      if (!row) throw new Error(t('User not found', 'المستخدم غير موجود'));
      setAccessCtx({ user: row, shops: u.shops, custom: tp.templates, actionsSupported: u.actionsSupported });
    } catch (e) { setAccessErr(e instanceof Error ? e.message : String(e)); }
    setAccessBusy(null);
  };
  const [showCreate, setShowCreate] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [savingEmail, setSavingEmail] = useState(false);

  // حساب الإحصائيات
  const stats = {
    total: users.length,
    active: users.filter(u => u.is_active).length,
    admins: users.filter(u => u.is_admin).length,
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const fetchUsers = async () => {
    try {
      setLoading(true);
      // جلب المستخدمين مع ربط جدول المحلات لجلب اسم المحل
      const { data, error } = await supabase
        .from('profiles')
        .select(`
          *,
          shops:store_id (
            shop_name
          )
        `)
        .order('full_name', { ascending: true });

      if (error) throw error;
      setUsers(data || []);
    } catch (error) {
      console.error('Error fetching users:', error);
    } finally {
      setLoading(false);
    }
  };

  // منطق البحث
  const filteredUsers = users.filter(user => {
    return smartMatch(searchTerm.trim(), user.full_name, user.email, user.phone);
  });

  const handleEditEmail = (user: Profile) => {
    setEditingUser(user);
    setNewEmail(user.email || '');
    setNewName(user.full_name || '');
  };

  const handleSaveEmail = async () => {
    if (!editingUser) return;

    const email = newEmail.trim().toLowerCase();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      notify(t('Please enter a valid email address', 'يرجى إدخال بريد إلكتروني صحيح'));
      return;
    }

    const name = newName.trim().replace(/\s+/g, ' ');
    const nameChanged = name !== (editingUser.full_name || '').trim();
    const emailChanged = email !== (editingUser.email || '').trim().toLowerCase();

    if (nameChanged && (name.length < 2 || name.length > 120)) {
      notify(t('The name must be 2 to 120 characters', 'الاسم يجب أن يكون من حرفين إلى 120 حرفًا'));
      return;
    }

    if (!nameChanged && !emailChanged) {
      setEditingUser(null);
      setNewEmail('');
      setNewName('');
      return;
    }

    // الاسم فقط: تحديث الملف الشخصي دون المساس بإيميل الدخول
    if (!emailChanged) {
      try {
        setSavingEmail(true);
        const { data: upd, error: nameErr } = await supabase.from('profiles').update({ full_name: name }).eq('id', editingUser.id).select('id');
        if (nameErr) throw nameErr;
        if (!upd || upd.length === 0) throw new Error(t('You do not have permission to change this name', 'لا تملك صلاحية تعديل هذا الاسم'));
        setUsers(currentUsers => currentUsers.map(u => (u.id === editingUser.id ? { ...u, full_name: name } : u)));
        setEditingUser(null);
        setNewEmail('');
        setNewName('');
        notify(t('Name updated successfully', 'تم تحديث الاسم بنجاح'));
      } catch (error) {
        console.error('Error updating user name:', error);
        notify.error(error instanceof Error ? error.message : t('An error occurred while updating the name', 'حدث خطأ أثناء تحديث الاسم'));
      } finally {
        setSavingEmail(false);
      }
      return;
    }

    const confirmed = await confirmAsync(
      t(
        `Change the login email to:\n${email}\n\nThe same account, password and permissions will be kept.`,
        `هل تريد تغيير إيميل تسجيل الدخول إلى:\n${email}\n\nسيبقى نفس الحساب وكلمة المرور والصلاحيات.`,
      )
    );

    if (!confirmed) return;

    try {
      setSavingEmail(true);

      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;

      if (!accessToken) {
        throw new Error(t('Your session has expired. Please sign in again.', 'انتهت جلسة تسجيل الدخول، يرجى تسجيل الدخول مرة أخرى'));
      }

      const { data, error } = await supabase.functions.invoke(
        'update-user-email',
        {
          body: {
            userId: editingUser.id,
            newEmail: email,
          },
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      );

      if (error) {
        let message = error.message || t('Could not update the email', 'تعذر تحديث البريد الإلكتروني');

        try {
          const context = (error as any).context;
          if (context && typeof context.json === 'function') {
            const responseBody = await context.json();
            if (responseBody?.error) {
              message = responseBody.error;
            }
          }
        } catch {
          // Keep the original error message if the response cannot be parsed.
        }

        throw new Error(message);
      }

      if (!data?.success) {
        throw new Error(data?.error || t('Could not update the email', 'تعذر تحديث البريد الإلكتروني'));
      }

      let savedName: string | null = null;
      if (nameChanged) {
        const { data: upd, error: nameErr } = await supabase.from('profiles').update({ full_name: name }).eq('id', editingUser.id).select('id');
        if (!nameErr && upd && upd.length > 0) savedName = name;
      }

      setUsers(currentUsers =>
        currentUsers.map(user =>
          user.id === editingUser.id
            ? { ...user, email, ...(savedName ? { full_name: savedName } : {}) }
            : user
        )
      );

      setEditingUser(null);
      setNewEmail('');
      setNewName('');
      notify(t('Email updated successfully', 'تم تحديث البريد الإلكتروني بنجاح') + (nameChanged && !savedName ? t(' (the name could not be updated)', ' (تعذّر تحديث الاسم)') : ''));
    } catch (error) {
      console.error('Error updating user email:', error);
      notify.error(
        error instanceof Error
          ? error.message
          : t('An error occurred while updating the email', 'حدث خطأ أثناء تحديث البريد الإلكتروني')
      );
    } finally {
      setSavingEmail(false);
    }
  };

  return (
    <div className="p-1 space-y-6 animate-in fade-in duration-500 text-start" dir={isRTL ? 'rtl' : 'ltr'}>
      
      {/* HEADER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-white flex items-center gap-3">
            <Users className="text-blue-500" size={28} />
            {t('User Management', 'إدارة المستخدمين')}
          </h1>
          <p className="text-slate-400 text-sm mt-1">{t('Manage employee and shop-manager accounts and their permissions', 'التحكم في حسابات الموظفين ومدراء المحلات وصلاحياتهم')}</p>
        </div>
        <div className="flex items-center gap-3">
        <button onClick={() => setShowCreate(true)} className="flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-5 py-2.5 rounded-2xl transition-all shadow-lg">
          {t('+ Add Employee', '+ إضافة موظف')}
        </button>
        <button 
          onClick={fetchUsers}
          className="flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-white px-5 py-2.5 rounded-2xl transition-all border border-slate-700 shadow-lg"
        >
          <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
          {t('Refresh data', 'تحديث البيانات')}
        </button>
        </div>
      </div>

      {/* STATS CARDS */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-slate-900 border border-slate-800/50 p-6 rounded-[2rem] shadow-xl relative overflow-hidden group">
          <Users className="absolute -left-4 -bottom-4 w-24 h-24 text-blue-500/5 group-hover:scale-110 transition-transform" />
          <p className="text-slate-500 text-xs font-bold uppercase tracking-widest">{t('Total accounts', 'إجمالي الحسابات')}</p>
          <div className="text-4xl font-black text-white mt-2">{stats.total}</div>
        </div>

        <div className="bg-slate-900 border border-slate-800/50 p-6 rounded-[2rem] shadow-xl relative overflow-hidden group">
          <UserCheck className="absolute -left-4 -bottom-4 w-24 h-24 text-emerald-500/5 group-hover:scale-110 transition-transform" />
          <p className="text-slate-500 text-xs font-bold uppercase tracking-widest text-emerald-500/50">{t('Active now', 'نشط الآن')}</p>
          <div className="text-4xl font-black text-emerald-500 mt-2">{stats.active}</div>
        </div>

        <div className="bg-slate-900 border border-slate-800/50 p-6 rounded-[2rem] shadow-xl relative overflow-hidden group">
          <ShieldAlert className="absolute -left-4 -bottom-4 w-24 h-24 text-purple-500/5 group-hover:scale-110 transition-transform" />
          <p className="text-slate-500 text-xs font-bold uppercase tracking-widest text-purple-500/50">{t('Admins', 'المدراء (Admins)')}</p>
          <div className="text-4xl font-black text-purple-500 mt-2">{stats.admins}</div>
        </div>
      </div>

      {/* SEARCH & TABLE SECTION */}
      <div className="bg-slate-900 border border-slate-800/60 rounded-[2.5rem] overflow-hidden shadow-2xl backdrop-blur-sm">
        
        {/* Search Box */}
        <div className="p-6 border-b border-slate-800 bg-slate-900/50">
          <div className="relative">
            <Search className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500" size={20} />
            <input 
              type="text" 
              placeholder={t('Search by name, email or phone...', 'ابحث بالاسم، البريد الإلكتروني، أو رقم الهاتف...')}
              className="w-full bg-slate-950 border border-slate-700/50 rounded-2xl py-4 pr-12 pl-4 text-white placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-all text-sm shadow-inner"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-start border-collapse">
            <thead>
              <tr className="bg-slate-950/50 text-slate-500 text-[11px] font-black uppercase tracking-tighter border-b border-slate-800">
                <th className="px-6 py-5">{t('User', 'المستخدم')}</th>
                <th className="px-6 py-5">{t('Contact info', 'معلومات الاتصال')}</th>
                <th className="px-6 py-5">{t('Linked shop', 'المحل المرتبط')}</th>
                <th className="px-6 py-5">{t('Role', 'الدور')}</th>
                <th className="px-6 py-5 text-center">{t('Account type', 'نوع الحساب')}</th>
                <th className="px-6 py-5 text-center">{t('Status', 'الحالة')}</th>
                <th className="px-6 py-5 text-center">{t('Actions', 'الإجراءات')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/40">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-6 py-20 text-center">
                    <div className="flex flex-col items-center gap-4">
                      <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
                      <span className="text-slate-500 font-medium text-sm">{t('Loading user records...', 'جاري جلب سجلات المستخدمين...')}</span>
                    </div>
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-20 text-center">
                    <div className="flex flex-col items-center gap-2 opacity-40">
                      <UserX size={48} className="text-slate-500 mb-2" />
                      <span className="text-slate-400 font-medium">{t('No users match your search', 'لا توجد بيانات مستخدمين تتوافق مع بحثك')}</span>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredUsers.map((user) => (
                  <tr key={user.id} className="hover:bg-slate-800/20 transition-all group">
                    <td className="px-6 py-5">
                      <div className="flex items-center gap-4">
                        <div className={`w-12 h-12 rounded-2xl flex items-center justify-center font-black text-xl shadow-inner ${
                          user.is_active ? 'bg-blue-600/10 text-blue-500' : 'bg-slate-800 text-slate-600'
                        }`}>
                          {(user.full_name || user.email || '?').charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <p className="text-white font-bold text-base">{user.full_name || t('No name', 'بدون اسم')}</p>
                          <p className="text-slate-500 text-xs mt-0.5 flex items-center gap-1">
                            <ShieldCheck size={12} className={user.is_admin ? 'text-purple-400' : 'text-slate-600'} />
                            ID: {user.id.substring(0, 8)}...
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-5">
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2 text-slate-300 text-xs font-medium">
                          <Mail size={14} className="text-slate-500" />
                          {user.email}
                        </div>
                        <div className="flex items-center gap-2 text-slate-500 text-[11px]">
                          <Smartphone size={14} />
                          {user.phone || t('Not registered', 'غير مسجل')}
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-5">
                      <div className="inline-flex items-center gap-2 bg-slate-800/50 px-3 py-1.5 rounded-xl border border-slate-700/50">
                        <Store size={14} className="text-slate-500" />
                        <span className="text-slate-300 text-xs font-bold">
                          {user.shops?.shop_name || t('Not linked to a shop', 'غير مرتبط بمحل')}
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-5">
                      <span className="text-slate-400 text-xs font-medium capitalize">
                        {user.role || t('Employee', 'موظف')}
                      </span>
                    </td>
                    <td className="px-6 py-5 text-center">
                      {user.is_admin ? (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[10px] font-black tracking-widest bg-purple-500/10 text-purple-400 border border-purple-500/20">
                          ADMIN
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-600 font-bold tracking-widest">USER</span>
                      )}
                    </td>
                    <td className="px-6 py-5 text-center">
                      <span className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-[11px] font-black tracking-tight border ${
                        user.is_active 
                        ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20' 
                        : 'bg-red-500/10 text-red-500 border-red-500/20'
                      }`}>
                        <div className={`w-1.5 h-1.5 rounded-full ${user.is_active ? 'bg-emerald-500 animate-pulse' : 'bg-red-500'}`} />
                        {user.is_active ? t('Active', 'نشط') : t('Suspended', 'موقوف')}
                      </span>
                    </td>
                    <td className="px-6 py-5 text-center">
                      <button type="button" onClick={() => void openAccess(user.id)} disabled={accessBusy === user.id} title={t('Permissions (pages, actions and branches)', 'الصلاحيات (صفحات وإجراءات وفروع)')} aria-label={t('Permissions', 'الصلاحيات')} className="inline-flex items-center justify-center p-2 rounded-xl bg-slate-800 hover:bg-emerald-600/20 text-slate-400 hover:text-emerald-400 border border-slate-700/60 hover:border-emerald-500/30 transition-all mr-1">
                        <KeyRound size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditEmail(user)}
                        className="inline-flex items-center justify-center p-2 rounded-xl bg-slate-800 hover:bg-blue-600/20 text-slate-400 hover:text-blue-400 border border-slate-700/60 hover:border-blue-500/30 transition-all"
                        title={t('Edit account', 'تعديل الحساب')}
                        aria-label={t('Change login email', 'تغيير إيميل تسجيل الدخول')}
                      >
                        <Pencil size={16} />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {editingUser && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
            <div
              className="w-full max-w-md rounded-[2rem] border border-slate-700 bg-slate-900 p-6 shadow-2xl"
              dir={isRTL ? 'rtl' : 'ltr'}
            >
              <div className="flex items-start justify-between gap-4 mb-6">
                <div>
                  <h2 className="text-xl font-black text-white">{t('Change login email', 'تغيير إيميل تسجيل الدخول')}</h2>
                  <p className="text-sm text-slate-400 mt-1">
                    {t('Account', 'الحساب')}: {editingUser.full_name || editingUser.email}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (!savingEmail) {
                      setEditingUser(null);
                      setNewEmail('');
                      setNewName('');
                    }
                  }}
                  disabled={savingEmail}
                  className="p-2 rounded-xl bg-slate-800 text-slate-400 hover:text-white transition-all disabled:opacity-50"
                  title={t('Close', 'إغلاق')}
                  aria-label={t('Close', 'إغلاق')}
                >
                  <X size={18} />
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-bold text-slate-300 mb-2">
                    {t('Account name', 'اسم الحساب')}
                  </label>
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder={t('Full name', 'الاسم الكامل')}
                    data-testid="edit-account-name"
                    disabled={savingEmail}
                    className="w-full rounded-2xl bg-slate-950 border border-slate-700 px-4 py-3 text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-300 mb-2">
                    {t('New email', 'الإيميل الجديد')}
                  </label>
                  <input
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder={t('e.g. madina_loco@gmail.com', 'مثل: madina_loco@gmail.com')}
                    dir="ltr"
                    autoFocus
                    disabled={savingEmail}
                    className="w-full rounded-2xl bg-slate-950 border border-slate-700 px-4 py-3 text-white placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                  />
                  <p className="text-[11px] text-slate-500 mt-2">
                    {t('The same account, password and permissions are kept; changing the email only changes the login address.', 'يبقى نفس الحساب وكلمة المرور والصلاحيات؛ تغيير الإيميل يغيّر عنوان الدخول فقط.')}
                  </p>
                </div>

                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!savingEmail) {
                        setEditingUser(null);
                        setNewEmail('');
                        setNewName('');
                      }
                    }}
                    disabled={savingEmail}
                    className="flex-1 px-4 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold transition-all disabled:opacity-50"
                  >
                    {t('Cancel', 'إلغاء')}
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveEmail}
                    disabled={savingEmail || !newEmail.trim()}
                    className="flex-1 px-4 py-3 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-black transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {savingEmail ? t('Saving...', 'جاري الحفظ...') : t('Save', 'حفظ')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Footer info */}
        <div className="p-4 bg-slate-950/30 border-t border-slate-800 text-center text-slate-600 text-[10px] font-bold uppercase tracking-widest">
          {t('Records shown', 'مجموع السجلات المعروضة')}: {filteredUsers.length} {t('of', 'من أصل')} {users.length}
        </div>
      </div>
      {accessErr && <div role="alert" className="fixed bottom-4 start-4 z-50 rounded-xl border border-red-500/30 bg-red-950 px-4 py-3 text-xs text-red-200">{accessErr}</div>}
      {accessCtx && (
        <UserAccessModal
          user={accessCtx.user} shops={accessCtx.shops} customTemplates={accessCtx.custom} actionsSupported={accessCtx.actionsSupported} selfId={authUser?.id ?? null}
          onClose={() => setAccessCtx(null)}
          onSaved={(u) => { setUsers((us) => us.map((x) => (x.id === u.id ? { ...x, page_permissions: u.access.pages, role: u.role, is_active: u.is_active } : x))); setAccessCtx(null); }}
        />
      )}
      {showCreate && (
        <CreateUserModal isAr={true} onClose={() => setShowCreate(false)} onCreated={() => fetchUsers()} />
      )}
    </div>
  );
}
