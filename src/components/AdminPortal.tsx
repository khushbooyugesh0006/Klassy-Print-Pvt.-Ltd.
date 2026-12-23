import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  CreditCard,
  Database,
  Download,
  Edit3,
  FileText,
  FolderTree,
  Image as ImageIcon,
  KeyRound,
  Lock,
  LogOut,
  Package,
  Palette,
  Plus,
  RotateCcw,
  Settings,
  Shield,
  ShoppingCart,
  Sparkles,
  Tag,
  Trash2,
  Users,
} from 'lucide-react';
import { apiFetch, setAdminCsrf } from '../api.ts';
import type { Category, IntegrationFlags, Product } from '../types.ts';
import { AdminBrandSettingsPanel } from './AdminBrandSettingsPanel.tsx';
import { AdminEnvSettingsPanel } from './AdminEnvSettingsPanel.tsx';
import { AdminFestivalManager } from './AdminFestivalManager.tsx';
import { AdminInvoicesPanel } from './AdminInvoicesPanel.tsx';
import { AdminProductFormModal } from './AdminProductFormModal.tsx';
import { KlassyLogo } from './KlassyLogo.tsx';

interface AdminDashboardData {
  metrics: {
    totalOrders: number;
    pendingOrders: number;
    completedOrders: number;
    totalSales: number;
    totalCustomers: number;
    totalProducts: number;
    realProductsCount: number;
    demoProductsCount: number;
    deletedDemoCount: number;
    deletedTotalCount?: number;
    backupCount?: number;
  };
  categorySales: Array<{ categoryName: string; itemsSold: number; revenue: number }>;
  integrations: IntegrationFlags;
}

interface AdminBackupRecord {
  id: number;
  filename: string;
  backupType: 'auto' | 'manual' | 'pre_restore';
  isProtected: boolean;
  summary: Record<string, number>;
  sizeBytes: number;
  createdBy: string;
  createdAt: string;
}

interface DeletedRecordRow {
  id: number;
  entityType: string;
  entityKey: string;
  entityName: string;
  deletedBy: string;
  deletedAt: string;
}

interface AdminPortalProps {
  onBackToStore: () => void;
}

export const AdminPortal: React.FC<AdminPortalProps> = ({ onBackToStore }) => {
  const [authState, setAuthState] = useState<{
    checked: boolean;
    authenticated: boolean;
    needsFirstRunSetup: boolean;
    envSecretConfigured: boolean;
  }>({ checked: false, authenticated: false, needsFirstRunSetup: false, envSecretConfigured: false });

  const [adminId, setAdminId] = useState('9296042661');
  const [password, setPassword] = useState('');
  const [authErr, setAuthErr] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [tab, setTab] = useState<
    'dashboard' | 'products' | 'orders' | 'invoices' | 'brand' | 'categories' | 'customers' | 'coupons' | 'banners' | 'festivals' | 'payments' | 'backups' | 'settings' | 'env' | 'logs'
  >('dashboard');

  const [dashboard, setDashboard] = useState<AdminDashboardData | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [deletedDemoProducts, setDeletedDemoProducts] = useState<Array<{ sku: string; productName: string; deletedAt: string }>>([]);
  const [productFilter, setProductFilter] = useState<'all' | 'real' | 'demo'>('all');
  const [categories, setCategories] = useState<Category[]>([]);
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);
  const [customers, setCustomers] = useState<Array<Record<string, unknown>>>([]);
  const [coupons, setCoupons] = useState<Array<Record<string, unknown>>>([]);
  const [banners, setBanners] = useState<Array<Record<string, unknown>>>([]);
  const [payments, setPayments] = useState<Array<Record<string, unknown>>>([]);
  const [backups, setBackups] = useState<AdminBackupRecord[]>([]);
  const [deletedRecords, setDeletedRecords] = useState<DeletedRecordRow[]>([]);
  const [logs, setLogs] = useState<Array<Record<string, unknown>>>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});

  // Notices & Busy State
  const [adminNotice, setAdminNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  // Product & Confirmation Modals
  const [showProductForm, setShowProductForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [deleteConfirmProd, setDeleteConfirmProd] = useState<Product | null>(null);
  const [deleteConfirmRecord, setDeleteConfirmRecord] = useState<{
    kind: 'category' | 'coupon' | 'banner';
    id: number;
    label: string;
    detail?: string;
  } | null>(null);
  const [restoreConfirmBackup, setRestoreConfirmBackup] = useState<AdminBackupRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Category Edit State
  const [editingCategoryId, setEditingCategoryId] = useState<number | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatDesc, setEditCatDesc] = useState('');

  // Quick Add Forms
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [newCoupon, setNewCoupon] = useState({ code: '', description: '', discountType: 'percent', discountValue: '10', minOrderAmount: '500' });
  const [newBanner, setNewBanner] = useState({ title: '', subtitle: '', ctaText: 'Shop Now', targetCategory: '', imageUrl: '/src/assets/images/hero_klassy_print_1797363480298.jpg' });
  const [settingsSavedMsg, setSettingsSavedMsg] = useState('');

  const showAdminNotice = (type: 'success' | 'error', text: string) => {
    setAdminNotice({ type, text });
    window.setTimeout(() => {
      setAdminNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const checkAdminSession = () => {
    apiFetch<{
      authenticated: boolean;
      csrfToken?: string;
      needsFirstRunSetup: boolean;
      envSecretConfigured: boolean;
    }>('/api/admin/auth/status', { isAdmin: true })
      .then((res) => {
        if (res.csrfToken) setAdminCsrf(res.csrfToken);
        setAuthState({
          checked: true,
          authenticated: res.authenticated,
          needsFirstRunSetup: res.needsFirstRunSetup,
          envSecretConfigured: res.envSecretConfigured,
        });
      })
      .catch(() => {
        setAuthState({ checked: true, authenticated: false, needsFirstRunSetup: false, envSecretConfigured: false });
      });
  };

  useEffect(() => {
    checkAdminSession();
  }, []);

  const loadAllAdminData = () => {
    apiFetch<AdminDashboardData>('/api/admin/dashboard', { isAdmin: true }).then(setDashboard).catch(() => {});
    apiFetch<{ products: Product[]; deletedDemoProducts: Array<{ sku: string; productName: string; deletedAt: string }> }>(
      '/api/admin/products',
      { isAdmin: true }
    )
      .then((res) => {
        setProducts(res.products);
        setDeletedDemoProducts(res.deletedDemoProducts);
      })
      .catch(() => {});
    apiFetch<{ categories: Category[] }>('/api/admin/categories', { isAdmin: true })
      .then((res) => setCategories(res.categories))
      .catch(() => {});
    apiFetch<{ orders: Array<Record<string, unknown>> }>('/api/admin/orders', { isAdmin: true })
      .then((res) => setOrders(res.orders))
      .catch(() => {});
    apiFetch<{ customers: Array<Record<string, unknown>> }>('/api/admin/customers', { isAdmin: true })
      .then((res) => setCustomers(res.customers))
      .catch(() => {});
    apiFetch<{ coupons: Array<Record<string, unknown>> }>('/api/admin/coupons', { isAdmin: true })
      .then((res) => setCoupons(res.coupons))
      .catch(() => {});
    apiFetch<{ banners: Array<Record<string, unknown>> }>('/api/admin/banners', { isAdmin: true })
      .then((res) => setBanners(res.banners))
      .catch(() => {});
    apiFetch<{ payments: Array<Record<string, unknown>> }>('/api/admin/payments', { isAdmin: true })
      .then((res) => setPayments(res.payments))
      .catch(() => {});
    apiFetch<{ backups: AdminBackupRecord[]; deletedRecords: DeletedRecordRow[] }>('/api/admin/backups', { isAdmin: true })
      .then((res) => {
        setBackups(res.backups);
        setDeletedRecords(res.deletedRecords);
      })
      .catch(() => {});
    apiFetch<{ logs: Array<Record<string, unknown>> }>('/api/admin/audit-logs', { isAdmin: true })
      .then((res) => setLogs(res.logs))
      .catch(() => {});
    apiFetch<{ settings: Record<string, string> }>('/api/admin/settings', { isAdmin: true })
      .then((res) => setSettings(res.settings))
      .catch(() => {});
  };

  useEffect(() => {
    if (authState.authenticated) {
      loadAllAdminData();
    }
  }, [authState.authenticated]);

  const handleAdminAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthErr('');
    setAuthBusy(true);
    try {
      const endpoint = authState.needsFirstRunSetup ? '/api/admin/auth/claim' : '/api/admin/auth/login';
      const res = await apiFetch<{ authenticated: boolean; csrfToken: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ adminId, password }),
        isAdmin: true,
      });
      setAdminCsrf(res.csrfToken);
      setPassword('');
      setAuthState((prev) => ({ ...prev, authenticated: true, needsFirstRunSetup: false }));
    } catch (err) {
      setAuthErr(err instanceof Error ? err.message : 'Admin authentication failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleConfirmDeleteProduct = async () => {
    if (!deleteConfirmProd || deleting) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/admin/products/${deleteConfirmProd.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ confirm: true }),
        isAdmin: true,
      });
      const deletedName = deleteConfirmProd.name;
      const deletedSku = deleteConfirmProd.sku;
      setDeleteConfirmProd(null);
      showAdminNotice('success', `Permanently deleted "${deletedName}" (${deletedSku}). It will not return on refresh or restart.`);
      loadAllAdminData();
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Failed to delete product.');
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmDeleteRecord = async () => {
    if (!deleteConfirmRecord || deleting) return;
    setDeleting(true);
    try {
      const endpoint =
        deleteConfirmRecord.kind === 'category'
          ? `/api/admin/categories/${deleteConfirmRecord.id}`
          : deleteConfirmRecord.kind === 'coupon'
          ? `/api/admin/coupons/${deleteConfirmRecord.id}`
          : `/api/admin/banners/${deleteConfirmRecord.id}`;
      await apiFetch(endpoint, {
        method: 'DELETE',
        body: JSON.stringify({ confirm: true }),
        isAdmin: true,
      });
      const kindLabel =
        deleteConfirmRecord.kind.charAt(0).toUpperCase() + deleteConfirmRecord.kind.slice(1);
      showAdminNotice(
        'success',
        `${kindLabel} "${deleteConfirmRecord.label}" permanently deleted from the database.`
      );
      setDeleteConfirmRecord(null);
      loadAllAdminData();
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Unable to delete record.');
    } finally {
      setDeleting(false);
    }
  };

  const handleCreateBackup = async () => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      const res = await apiFetch<{ backup: AdminBackupRecord }>('/api/admin/backups', {
        method: 'POST',
        isAdmin: true,
      });
      showAdminNotice('success', `Backup created safely (${res.backup.filename}).`);
      loadAllAdminData();
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Failed to create backup.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmRestoreBackup = async () => {
    if (!restoreConfirmBackup || busyAction) return;
    setBusyAction(true);
    try {
      const res = await apiFetch<{
        restored: Record<string, number>;
        skippedDeleted: Record<string, number>;
      }>(`/api/admin/backups/${restoreConfirmBackup.id}/restore`, {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
        isAdmin: true,
      });
      const totalRestored =
        (res.restored.products || 0) +
        (res.restored.categories || 0) +
        (res.restored.coupons || 0) +
        (res.restored.banners || 0);
      const totalSkipped =
        (res.skippedDeleted.products || 0) +
        (res.skippedDeleted.categories || 0) +
        (res.skippedDeleted.coupons || 0) +
        (res.skippedDeleted.banners || 0);
      setRestoreConfirmBackup(null);
      showAdminNotice(
        'success',
        `Restore complete: ${totalRestored} missing record(s) restored, ${totalSkipped} permanently deleted record(s) skipped.`
      );
      loadAllAdminData();
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Backup restore failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleOrderUpdate = async (orderId: number, updates: Record<string, string>) => {
    try {
      await apiFetch(`/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
        isAdmin: true,
      });
      showAdminNotice('success', 'Order updated and saved to database.');
      loadAllAdminData();
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Unable to update order.');
    }
  };

  const handleAdminLogout = async () => {
    await apiFetch('/api/admin/auth/logout', { method: 'POST', isAdmin: true }).catch(() => {});
    setAdminCsrf('');
    setAuthState((prev) => ({ ...prev, authenticated: false }));
  };

  if (!authState.checked) {
    return (
      <div className="min-h-screen bg-[#0F1115] text-white flex flex-col items-center justify-center gap-3 text-sm">
        <KlassyLogo variant="light" context="admin" size="lg" />
        <span className="text-slate-400 text-xs">Verifying Admin Portal...</span>
      </div>
    );
  }

  // ADMIN LOGIN / FIRST-RUN SECRET CLAIM SCREEN
  if (!authState.authenticated) {
    return (
      <div className="min-h-screen bg-[#0D0E12] text-white flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white text-slate-950 rounded-3xl shadow-2xl overflow-hidden">
          <div className="bg-[#0D0E12] text-white px-6 py-6 flex items-center justify-between border-b border-white/10">
            <div>
              <KlassyLogo variant="light" context="admin" size="sm" />
              <p className="text-xs text-slate-400 mt-1.5">Owner by Khushboo Gupta · Operations Console</p>
            </div>
            <Shield className="w-6 h-6 text-red-500" />
          </div>

          <form onSubmit={handleAdminAuthSubmit} className="p-6 space-y-4">
            {authState.needsFirstRunSetup ? (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                <p className="font-semibold">Initial Admin Password Setup</p>
                <p>
                  `ADMIN_PASSWORD` is not yet configured in environment secrets. Set your initial Admin password below
                  (min 8 chars) to lock and protect Admin ID 9296042661, or configure `ADMIN_PASSWORD` in Settings →
                  Secrets.
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Authorized Admin access only. Customer credentials cannot access Admin APIs.
              </p>
            )}

            {authErr && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">{authErr}</div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Admin ID</label>
              <input
                type="text"
                required
                value={adminId}
                onChange={(e) => setAdminId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono-tabular"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {authState.needsFirstRunSetup ? 'Create Admin Password' : 'Admin Password'}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={authState.needsFirstRunSetup ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter admin secret password"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={authBusy}
              className="w-full py-3 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 transition-colors"
            >
              {authBusy
                ? 'Authenticating...'
                : authState.needsFirstRunSetup
                ? 'Claim & Lock Admin Access'
                : 'Sign In to Admin Panel'}
            </button>

            <button
              type="button"
              onClick={onBackToStore}
              className="w-full py-2 text-xs text-slate-500 hover:text-slate-900"
            >
              ← Return to Public Storefront
            </button>
          </form>
        </div>
      </div>
    );
  }

  const filteredProducts = products.filter((p) => {
    if (productFilter === 'real') return !p.isDemo;
    if (productFilter === 'demo') return p.isDemo;
    return true;
  });

  const navTabs: Array<{ id: typeof tab; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'products', label: 'Products (7+ Photos)', icon: <Package className="w-4 h-4" /> },
    { id: 'orders', label: 'Orders', icon: <ShoppingCart className="w-4 h-4" /> },
    { id: 'invoices', label: 'Invoices & Billing', icon: <FileText className="w-4 h-4" /> },
    { id: 'brand', label: 'Brand & Logo Settings', icon: <Palette className="w-4 h-4" /> },
    { id: 'categories', label: 'Categories', icon: <FolderTree className="w-4 h-4" /> },
    { id: 'customers', label: 'Customers', icon: <Users className="w-4 h-4" /> },
    { id: 'coupons', label: 'Coupons', icon: <Tag className="w-4 h-4" /> },
    { id: 'banners', label: 'Banners', icon: <ImageIcon className="w-4 h-4" /> },
    { id: 'festivals', label: 'Festival Manager', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'payments', label: 'Payments', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'backups', label: 'Backups & Recovery', icon: <Database className="w-4 h-4" /> },
    { id: 'settings', label: 'Store & Secrets', icon: <Settings className="w-4 h-4" /> },
    { id: 'env', label: 'Environment & API Settings', icon: <KeyRound className="w-4 h-4" /> },
    { id: 'logs', label: 'Audit Logs', icon: <Activity className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-[#F5F6F8] flex flex-col lg:flex-row">
      {/* Admin Left Rail */}
      <aside className="lg:w-64 bg-[#0D0E12] text-white p-5 flex flex-col justify-between shrink-0">
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <KlassyLogo variant="light" context="admin" size="sm" />
            <span className="text-[11px] font-mono-tabular text-red-400">ADMIN</span>
          </div>

          <nav className="flex lg:flex-col gap-1 overflow-x-auto no-scrollbar pb-2 lg:pb-0">
            {navTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium whitespace-nowrap transition-colors ${
                  tab === t.id ? 'bg-red-600 text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="hidden lg:block space-y-2 pt-4 border-t border-white/10">
          <button
            type="button"
            onClick={onBackToStore}
            className="w-full py-2 px-3 rounded-xl bg-white/10 text-xs font-medium text-slate-200 hover:bg-white/20"
          >
            View Live Storefront
          </button>
          <button
            type="button"
            onClick={handleAdminLogout}
            className="w-full py-2 px-3 rounded-xl text-xs font-medium text-red-400 hover:bg-red-600/20 inline-flex items-center justify-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" /> Logout Admin
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <main className="flex-1 p-4 md:p-8 overflow-y-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display font-bold text-2xl text-slate-950">
              {navTabs.find((n) => n.id === tab)?.label}
            </h1>
            <p className="text-xs text-slate-500 font-mono-tabular">
              Owner: Khushboo Gupta · Admin ID: {adminId}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setEditingProduct(null);
                setShowProductForm(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Add Real Product</span>
            </button>
            <button
              type="button"
              onClick={onBackToStore}
              className="lg:hidden px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
            >
              Storefront
            </button>
          </div>
        </header>

        {adminNotice && (
          <div
            role="status"
            className={`px-4 py-3 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${
              adminNotice.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {adminNotice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{adminNotice.text}</span>
          </div>
        )}

        {/* DASHBOARD */}
        {tab === 'dashboard' && dashboard && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="p-4 rounded-2xl bg-white border border-slate-200/80">
                <p className="text-xs text-slate-500">Total Sales</p>
                <p className="font-display font-bold text-2xl text-slate-950 tabular-nums mt-1">
                  ₹{dashboard.metrics.totalSales.toLocaleString('en-IN')}
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-white border border-slate-200/80">
                <p className="text-xs text-slate-500">Orders (Pending / Done)</p>
                <p className="font-display font-bold text-2xl text-slate-950 tabular-nums mt-1">
                  {dashboard.metrics.totalOrders}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    ({dashboard.metrics.pendingOrders} / {dashboard.metrics.completedOrders})
                  </span>
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-white border border-slate-200/80">
                <p className="text-xs text-slate-500">Products (Real / Demo)</p>
                <p className="font-display font-bold text-2xl text-slate-950 tabular-nums mt-1">
                  {dashboard.metrics.totalProducts}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    ({dashboard.metrics.realProductsCount} real / {dashboard.metrics.demoProductsCount} demo)
                  </span>
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-white border border-slate-200/80">
                <p className="text-xs text-slate-500">Registered Customers</p>
                <p className="font-display font-bold text-2xl text-slate-950 tabular-nums mt-1">
                  {dashboard.metrics.totalCustomers}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Category Sales Breakdown */}
              <div className="p-5 rounded-2xl bg-white border border-slate-200/80 space-y-3">
                <h2 className="font-display font-bold text-base text-slate-950">Category Sales Report</h2>
                <div className="space-y-2">
                  {dashboard.categorySales.map((cs) => (
                    <div key={cs.categoryName} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100">
                      <span className="font-medium text-slate-800">{cs.categoryName}</span>
                      <span className="font-mono-tabular text-slate-600">
                        {cs.itemsSold} sold · ₹{cs.revenue.toLocaleString('en-IN')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Infrastructure & Provider Checklist */}
              <div className="p-5 rounded-2xl bg-white border border-slate-200/80 space-y-3">
                <h2 className="font-display font-bold text-base text-slate-950">
                  Cloudflare &amp; Gateway Readiness
                </h2>
                <div className="space-y-2 text-xs">
                  {[
                    { label: 'Persistent SQLite / D1 Schema', ok: true, note: 'Active & deletion-protected' },
                    { label: 'Cloudflare R2 Image Storage', ok: Boolean(dashboard.integrations.r2Active), note: dashboard.integrations.r2Active ? 'Connected to R2 Bucket' : 'Using persistent local disk (/uploads); add R2_* secrets for R2' },
                    { label: 'Razorpay Gateway', ok: dashboard.integrations.razorpayConfigured, note: dashboard.integrations.razorpayConfigured ? 'Configured' : 'Add RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET' },
                    { label: 'PhonePe Gateway', ok: dashboard.integrations.phonepeConfigured, note: dashboard.integrations.phonepeConfigured ? 'Configured' : 'Add PHONEPE_MERCHANT_ID & PHONEPE_SALT_KEY' },
                    { label: 'SMS / WhatsApp OTP', ok: dashboard.integrations.smsOtpConfigured || dashboard.integrations.whatsappOtpConfigured, note: (dashboard.integrations.smsOtpConfigured || dashboard.integrations.whatsappOtpConfigured) ? 'Configured' : 'Add TWILIO_* or WHATSAPP_* secrets' },
                    { label: 'Cloudflare Turnstile', ok: dashboard.integrations.turnstileConfigured, note: dashboard.integrations.turnstileConfigured ? 'Configured' : 'Add TURNSTILE_SITE_KEY & TURNSTILE_SECRET_KEY' },
                  ].map((item) => (
                    <div key={item.label} className="flex items-start justify-between gap-2 py-1.5 border-b border-slate-100">
                      <div>
                        <p className="font-semibold text-slate-900">{item.label}</p>
                        <p className="text-slate-500 text-[11px]">{item.note}</p>
                      </div>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${
                          item.ok ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {item.ok ? 'Active' : 'Setup Needed'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* PRODUCTS TAB */}
        {tab === 'products' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl">
                {[
                  { id: 'all', label: `All (${products.length})` },
                  { id: 'real', label: `Real Admin Products (${products.filter((p) => !p.isDemo).length})` },
                  { id: 'demo', label: `Demo Products (${products.filter((p) => p.isDemo).length})` },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setProductFilter(f.id as 'all' | 'real' | 'demo')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      productFilter === f.id ? 'bg-slate-950 text-white' : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              {deletedDemoProducts.length > 0 && (
                <span className="text-xs text-slate-500">
                  Permanently deleted demo SKUs ({deletedDemoProducts.length}):{' '}
                  <span className="font-mono-tabular">{deletedDemoProducts.map((d) => d.sku).join(', ')}</span>
                </span>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8F8FA] border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="p-3.5 font-semibold">Product</th>
                    <th className="p-3.5 font-semibold">Origin</th>
                    <th className="p-3.5 font-semibold">Category</th>
                    <th className="p-3.5 font-semibold">Price</th>
                    <th className="p-3.5 font-semibold">Stock</th>
                    <th className="p-3.5 font-semibold">Photos</th>
                    <th className="p-3.5 font-semibold">Status</th>
                    <th className="p-3.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="p-3.5">
                        <div className="flex items-center gap-3">
                          <img
                            src={p.images[0]?.imageUrl}
                            alt={p.name}
                            referrerPolicy="no-referrer"
                            className="w-11 h-11 rounded-lg object-cover bg-slate-100 shrink-0"
                          />
                          <div>
                            <p className="font-semibold text-slate-950">{p.name}</p>
                            <p className="font-mono-tabular text-[11px] text-slate-500">{p.sku}</p>
                          </div>
                        </div>
                      </td>
                      <td className="p-3.5 font-semibold">
                        {p.isDemo ? (
                          <span className="text-amber-700">Demo Product</span>
                        ) : (
                          <span className="text-emerald-700">Real Admin</span>
                        )}
                      </td>
                      <td className="p-3.5 text-slate-600">{p.categoryName}</td>
                      <td className="p-3.5 font-mono-tabular font-semibold text-slate-950">
                        ₹{p.sellingPrice.toLocaleString('en-IN')}
                      </td>
                      <td className="p-3.5 font-mono-tabular">{p.stockQty}</td>
                      <td className="p-3.5 font-mono-tabular">
                        <span className={p.images.length >= 7 ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'}>
                          {p.images.length} photos
                        </span>
                      </td>
                      <td className="p-3.5 uppercase font-semibold text-slate-700">{p.status}</td>
                      <td className="p-3.5 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingProduct(p);
                            setShowProductForm(true);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:border-slate-950"
                        >
                          <Edit3 className="w-3.5 h-3.5" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmProd(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-600 hover:text-white"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ORDERS TAB */}
        {tab === 'orders' && (
          <div className="space-y-4">
            {orders.length === 0 ? (
              <div className="p-8 rounded-2xl bg-white border border-slate-200 text-center text-sm text-slate-500">
                No customer orders placed yet.
              </div>
            ) : (
              orders.map((ord) => (
                <div key={String(ord.id)} className="p-5 rounded-2xl bg-white border border-slate-200/80 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <span className="font-mono-tabular font-bold text-sm text-slate-950">
                        {String(ord.orderNumber)}
                      </span>
                      <span className="text-slate-500 ml-2">
                        {String(ord.customerName)} ({String(ord.customerMobileMasked)})
                      </span>
                    </div>
                    <div className="font-display font-bold text-base text-slate-950 tabular-nums">
                      ₹{Number(ord.totalAmount).toLocaleString('en-IN')} · {String(ord.paymentMethod).toUpperCase()}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Order Status</label>
                      <select
                        value={String(ord.status)}
                        onChange={(e) => handleOrderUpdate(Number(ord.id), { status: e.target.value })}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white"
                      >
                        {['placed', 'printing', 'quality_check', 'shipped', 'out_for_delivery', 'delivered', 'cancelled', 'refunded'].map(
                          (st) => (
                            <option key={st} value={st}>
                              {st.replace(/_/g, ' ')}
                            </option>
                          )
                        )}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Payment Status</label>
                      <select
                        value={String(ord.paymentStatus)}
                        onChange={(e) => handleOrderUpdate(Number(ord.id), { paymentStatus: e.target.value })}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white"
                      >
                        {['pending', 'cod_pending', 'paid', 'failed', 'refunded'].map((pst) => (
                          <option key={pst} value={pst}>
                            {pst.replace(/_/g, ' ')}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Delivery Partner</label>
                      <input
                        type="text"
                        defaultValue={String(ord.deliveryPartner || '')}
                        onBlur={(e) => handleOrderUpdate(Number(ord.id), { deliveryPartner: e.target.value })}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Tracking Code</label>
                      <input
                        type="text"
                        defaultValue={String(ord.trackingCode || '')}
                        onBlur={(e) => handleOrderUpdate(Number(ord.id), { trackingCode: e.target.value })}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-200 font-mono-tabular"
                      />
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* CATEGORIES TAB */}
        {tab === 'categories' && (
          <div className="space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (busyAction) return;
                setBusyAction(true);
                try {
                  await apiFetch('/api/admin/categories', {
                    method: 'POST',
                    body: JSON.stringify({ name: newCatName, description: newCatDesc }),
                    isAdmin: true,
                  });
                  setNewCatName('');
                  setNewCatDesc('');
                  showAdminNotice('success', `Category "${newCatName.trim()}" saved permanently.`);
                  loadAllAdminData();
                } catch (err) {
                  showAdminNotice('error', err instanceof Error ? err.message : 'Unable to save category.');
                } finally {
                  setBusyAction(false);
                }
              }}
              className="p-4 rounded-2xl bg-white border border-slate-200 flex flex-wrap gap-3"
            >
              <input
                type="text"
                required
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="New Category Name"
                className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <input
                type="text"
                value={newCatDesc}
                onChange={(e) => setNewCatDesc(e.target.value)}
                placeholder="Short description"
                className="flex-1 min-w-[240px] px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <button
                type="submit"
                disabled={busyAction}
                className="px-4 py-2 rounded-xl bg-slate-950 text-white text-xs font-semibold hover:bg-red-600 disabled:bg-slate-400"
              >
                Add Category
              </button>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {categories.map((c) => (
                <div key={c.id} className="p-4 rounded-2xl bg-white border border-slate-200 flex items-center justify-between gap-3 text-xs">
                  {editingCategoryId === c.id ? (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (busyAction) return;
                        setBusyAction(true);
                        try {
                          await apiFetch(`/api/admin/categories/${c.id}`, {
                            method: 'PUT',
                            body: JSON.stringify({ name: editCatName, description: editCatDesc, isActive: true }),
                            isAdmin: true,
                          });
                          setEditingCategoryId(null);
                          showAdminNotice('success', `Category "${editCatName.trim()}" updated.`);
                          loadAllAdminData();
                        } catch (err) {
                          showAdminNotice('error', err instanceof Error ? err.message : 'Unable to update category.');
                        } finally {
                          setBusyAction(false);
                        }
                      }}
                      className="flex-1 flex flex-wrap gap-2"
                    >
                      <input
                        type="text"
                        required
                        value={editCatName}
                        onChange={(e) => setEditCatName(e.target.value)}
                        className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                      />
                      <input
                        type="text"
                        value={editCatDesc}
                        onChange={(e) => setEditCatDesc(e.target.value)}
                        className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                      />
                      <button type="submit" disabled={busyAction} className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold">
                        Save
                      </button>
                      <button type="button" onClick={() => setEditingCategoryId(null)} className="px-3 py-1.5 rounded-lg border border-slate-200">
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <>
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-950 truncate">{c.name}</p>
                        <p className="text-slate-500 line-clamp-1">{c.description}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono-tabular font-semibold text-slate-700">
                          {c.productCount ?? 0} items
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCategoryId(c.id);
                            setEditCatName(c.name);
                            setEditCatDesc(c.description);
                          }}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:border-slate-950"
                          title="Edit category"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteConfirmRecord({
                              kind: 'category',
                              id: c.id,
                              label: c.name,
                              detail:
                                (c.productCount ?? 0) > 0
                                  ? `Move or delete its ${c.productCount} product(s) first.`
                                  : 'This category will be permanently deleted and will not reappear on restart.',
                            })
                          }
                          className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-600 hover:text-white"
                          title="Delete category permanently"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* CUSTOMERS TAB */}
        {tab === 'customers' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8F8FA] border-b border-slate-200">
                <tr>
                  <th className="p-3.5">Customer</th>
                  <th className="p-3.5">Mobile (Masked)</th>
                  <th className="p-3.5">Orders</th>
                  <th className="p-3.5">Total Spent</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customers.map((c) => (
                  <tr key={String(c.id)}>
                    <td className="p-3.5 font-semibold text-slate-950">{String(c.fullName)}</td>
                    <td className="p-3.5 font-mono-tabular">{String(c.mobileMasked)}</td>
                    <td className="p-3.5 font-mono-tabular">{String(c.orderCount)}</td>
                    <td className="p-3.5 font-mono-tabular">₹{Number(c.totalSpent).toLocaleString('en-IN')}</td>
                    <td className="p-3.5 font-semibold">{c.isBlocked ? 'Blocked' : 'Active'}</td>
                    <td className="p-3.5 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiFetch(`/api/admin/customers/${c.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ isBlocked: !c.isBlocked }),
                              isAdmin: true,
                            });
                            showAdminNotice('success', c.isBlocked ? 'Customer unblocked.' : 'Customer blocked.');
                            loadAllAdminData();
                          } catch (err) {
                            showAdminNotice('error', err instanceof Error ? err.message : 'Unable to update customer.');
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 hover:border-red-600 text-xs font-medium"
                      >
                        {c.isBlocked ? 'Unblock' : 'Block'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* COUPONS TAB */}
        {tab === 'coupons' && (
          <div className="space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (busyAction) return;
                setBusyAction(true);
                try {
                  await apiFetch('/api/admin/coupons', {
                    method: 'POST',
                    body: JSON.stringify(newCoupon),
                    isAdmin: true,
                  });
                  showAdminNotice('success', `Coupon "${newCoupon.code.trim().toUpperCase()}" saved permanently.`);
                  setNewCoupon({ code: '', description: '', discountType: 'percent', discountValue: '10', minOrderAmount: '500' });
                  loadAllAdminData();
                } catch (err) {
                  showAdminNotice('error', err instanceof Error ? err.message : 'Unable to create coupon.');
                } finally {
                  setBusyAction(false);
                }
              }}
              className="p-4 rounded-2xl bg-white border border-slate-200 grid grid-cols-2 md:grid-cols-5 gap-3"
            >
              <input
                type="text"
                required
                placeholder="CODE (e.g. SAVE20)"
                value={newCoupon.code}
                onChange={(e) => setNewCoupon({ ...newCoupon, code: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs uppercase font-mono-tabular"
              />
              <select
                value={newCoupon.discountType}
                onChange={(e) => setNewCoupon({ ...newCoupon, discountType: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
              >
                <option value="percent">Percent (%)</option>
                <option value="flat">Flat (₹)</option>
              </select>
              <input
                type="number"
                required
                placeholder="Value"
                value={newCoupon.discountValue}
                onChange={(e) => setNewCoupon({ ...newCoupon, discountValue: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <input
                type="number"
                placeholder="Min Order ₹"
                value={newCoupon.minOrderAmount}
                onChange={(e) => setNewCoupon({ ...newCoupon, minOrderAmount: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <button type="submit" disabled={busyAction} className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold disabled:bg-slate-400">
                Create Coupon
              </button>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {coupons.map((cp) => (
                <div key={String(cp.id)} className="p-4 rounded-2xl bg-white border border-slate-200 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-mono-tabular font-bold text-sm text-slate-950">{String(cp.code)}</p>
                    <p className="text-slate-500">
                      {cp.discount_type === 'percent' ? `${cp.discount_value}% off` : `₹${cp.discount_value} off`} · Min ₹
                      {String(cp.min_order_amount)} · Used {String(cp.used_count)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteConfirmRecord({
                        kind: 'coupon',
                        id: Number(cp.id),
                        label: String(cp.code),
                        detail: 'This coupon will be permanently deleted and will never be recreated on restart.',
                      })
                    }
                    className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                    title="Delete coupon permanently"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* BANNERS TAB */}
        {tab === 'banners' && (
          <div className="space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (busyAction) return;
                setBusyAction(true);
                try {
                  await apiFetch('/api/admin/banners', { method: 'POST', body: JSON.stringify(newBanner), isAdmin: true });
                  showAdminNotice('success', `Banner "${newBanner.title.trim()}" saved permanently.`);
                  setNewBanner({ title: '', subtitle: '', ctaText: 'Shop Now', targetCategory: '', imageUrl: '/src/assets/images/hero_klassy_print_1797363480298.jpg' });
                  loadAllAdminData();
                } catch (err) {
                  showAdminNotice('error', err instanceof Error ? err.message : 'Unable to save banner.');
                } finally {
                  setBusyAction(false);
                }
              }}
              className="p-4 rounded-2xl bg-white border border-slate-200 grid grid-cols-1 md:grid-cols-4 gap-3"
            >
              <input
                type="text"
                required
                placeholder="Banner Headline"
                value={newBanner.title}
                onChange={(e) => setNewBanner({ ...newBanner, title: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <input
                type="text"
                placeholder="Subtitle"
                value={newBanner.subtitle}
                onChange={(e) => setNewBanner({ ...newBanner, subtitle: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <input
                type="text"
                placeholder="Image URL"
                value={newBanner.imageUrl}
                onChange={(e) => setNewBanner({ ...newBanner, imageUrl: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <button type="submit" disabled={busyAction} className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold disabled:bg-slate-400">
                Add Banner
              </button>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {banners.map((b) => (
                <div key={String(b.id)} className="rounded-2xl bg-white border border-slate-200 overflow-hidden flex">
                  <img src={String(b.image_url)} alt={String(b.title)} className="w-32 object-cover bg-slate-100" />
                  <div className="p-4 flex-1 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-semibold text-slate-950">{String(b.title)}</p>
                      <p className="text-slate-500 mt-0.5 line-clamp-2">{String(b.subtitle)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteConfirmRecord({
                          kind: 'banner',
                          id: Number(b.id),
                          label: String(b.title),
                          detail: 'This banner will be permanently deleted and will not reappear on refresh or restart.',
                        })
                      }
                      className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                      title="Delete banner permanently"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* PAYMENTS TAB */}
        {tab === 'payments' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8F8FA] border-b border-slate-200">
                <tr>
                  <th className="p-3.5">Order #</th>
                  <th className="p-3.5">Customer</th>
                  <th className="p-3.5">Gateway</th>
                  <th className="p-3.5">Amount</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5">Verified</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((p) => (
                  <tr key={String(p.id)}>
                    <td className="p-3.5 font-mono-tabular font-semibold">{String(p.orderNumber)}</td>
                    <td className="p-3.5">{String(p.customerName)}</td>
                    <td className="p-3.5 uppercase">{String(p.gateway)}</td>
                    <td className="p-3.5 font-mono-tabular">₹{Number(p.amount).toLocaleString('en-IN')}</td>
                    <td className="p-3.5 uppercase font-semibold">{String(p.status)}</td>
                    <td className="p-3.5">{p.verifiedSignature ? 'Verified' : 'Unverified'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* BACKUPS & RECOVERY TAB */}
        {tab === 'backups' && (
          <div className="space-y-6">
            <div className="p-5 rounded-2xl bg-white border border-slate-200/80 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="font-display font-bold text-base text-slate-950">Protected Database Backups</h2>
                <p className="text-xs text-slate-500">
                  Automatic daily backups are created safely. Restoring never brings back permanently deleted products, categories, coupons, or banners.
                </p>
              </div>
              <button
                type="button"
                disabled={busyAction}
                onClick={handleCreateBackup}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:bg-slate-400"
              >
                <Database className="w-4 h-4" />
                <span>{busyAction ? 'Creating Backup...' : 'Create Backup Now'}</span>
              </button>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8F8FA] border-b border-slate-200">
                  <tr>
                    <th className="p-3.5 font-semibold">Backup File</th>
                    <th className="p-3.5 font-semibold">Type</th>
                    <th className="p-3.5 font-semibold">Snapshot Contents</th>
                    <th className="p-3.5 font-semibold">Size</th>
                    <th className="p-3.5 font-semibold">Created</th>
                    <th className="p-3.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {backups.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-500">
                        No backups recorded yet.
                      </td>
                    </tr>
                  ) : (
                    backups.map((bk) => (
                      <tr key={bk.id}>
                        <td className="p-3.5 font-mono-tabular text-slate-900">{bk.filename}</td>
                        <td className="p-3.5 uppercase font-semibold text-slate-700">
                          {bk.backupType.replace(/_/g, ' ')}
                        </td>
                        <td className="p-3.5 text-slate-600">
                          {bk.summary.products ?? 0} products · {bk.summary.categories ?? 0} categories · {bk.summary.images ?? 0} photos
                        </td>
                        <td className="p-3.5 font-mono-tabular text-slate-600">
                          {(bk.sizeBytes / 1024).toFixed(1)} KB
                        </td>
                        <td className="p-3.5 font-mono-tabular text-slate-500">{bk.createdAt}</td>
                        <td className="p-3.5 text-right whitespace-nowrap space-x-2">
                          <a
                            href={`/api/admin/backups/${bk.id}/download`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:border-slate-950"
                          >
                            <Download className="w-3.5 h-3.5" /> Download
                          </a>
                          <button
                            type="button"
                            onClick={() => setRestoreConfirmBackup(bk)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-900 hover:bg-slate-950 hover:text-white"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Restore
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 overflow-x-auto">
              <div className="px-5 py-4 border-b border-slate-100">
                <h3 className="font-display font-bold text-sm text-slate-950">
                  Permanently Deleted Records Ledger ({deletedRecords.length})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  These items are permanently blocked from returning during refreshes, restarts, redeployments, or backup restores.
                </p>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8F8FA] border-b border-slate-200">
                  <tr>
                    <th className="p-3.5 font-semibold">Type</th>
                    <th className="p-3.5 font-semibold">Identifier</th>
                    <th className="p-3.5 font-semibold">Name</th>
                    <th className="p-3.5 font-semibold">Deleted By</th>
                    <th className="p-3.5 font-semibold">Deleted At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {deletedRecords.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-slate-500">
                        No records have been permanently deleted yet.
                      </td>
                    </tr>
                  ) : (
                    deletedRecords.map((dr) => (
                      <tr key={dr.id}>
                        <td className="p-3.5 uppercase font-semibold text-red-600">{dr.entityType}</td>
                        <td className="p-3.5 font-mono-tabular text-slate-900">{dr.entityKey}</td>
                        <td className="p-3.5 text-slate-700">{dr.entityName}</td>
                        <td className="p-3.5 font-mono-tabular text-slate-600">{dr.deletedBy}</td>
                        <td className="p-3.5 font-mono-tabular text-slate-500">{dr.deletedAt}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SETTINGS & SECRETS TAB */}
        {tab === 'settings' && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (busyAction) return;
              setBusyAction(true);
              try {
                await apiFetch('/api/admin/settings', { method: 'PUT', body: JSON.stringify(settings), isAdmin: true });
                setSettingsSavedMsg('Store settings saved.');
                showAdminNotice('success', 'Store settings saved permanently.');
                setTimeout(() => setSettingsSavedMsg(''), 3000);
              } catch (err) {
                showAdminNotice('error', err instanceof Error ? err.message : 'Unable to save store settings.');
              } finally {
                setBusyAction(false);
              }
            }}
            className="max-w-2xl p-6 rounded-2xl bg-white border border-slate-200 space-y-4 text-xs"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Store Name</label>
                <input
                  type="text"
                  value={settings.store_name || ''}
                  onChange={(e) => setSettings({ ...settings, store_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Support Email</label>
                <input
                  type="email"
                  value={settings.support_email || ''}
                  onChange={(e) => setSettings({ ...settings, support_email: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Standard Shipping Fee (₹)</label>
                <input
                  type="number"
                  value={settings.shipping_charge || '79'}
                  onChange={(e) => setSettings({ ...settings, shipping_charge: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Free Shipping Threshold (₹)</label>
                <input
                  type="number"
                  value={settings.free_shipping_above || '999'}
                  onChange={(e) => setSettings({ ...settings, free_shipping_above: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div className="md:col-span-2">
                <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.cod_enabled !== '0'}
                    onChange={(e) => setSettings({ ...settings, cod_enabled: e.target.checked ? '1' : '0' })}
                    className="accent-red-600"
                  />
                  Enable Cash on Delivery (COD) at Checkout
                </label>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <button type="submit" className="px-5 py-2.5 rounded-xl bg-red-600 text-white font-semibold hover:bg-red-700">
                Save Store Settings
              </button>
              {settingsSavedMsg && (
                <span className="text-emerald-700 font-semibold inline-flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" /> {settingsSavedMsg}
                </span>
              )}
            </div>
          </form>
        )}

        {/* AUDIT LOGS TAB */}
        {tab === 'logs' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8F8FA] border-b border-slate-200">
                <tr>
                  <th className="p-3.5">Time</th>
                  <th className="p-3.5">Actor</th>
                  <th className="p-3.5">Action</th>
                  <th className="p-3.5">Target</th>
                  <th className="p-3.5">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => (
                  <tr key={String(l.id)}>
                    <td className="p-3.5 font-mono-tabular text-slate-500">{String(l.created_at)}</td>
                    <td className="p-3.5 font-semibold">
                      {String(l.actor_type)} ({String(l.actor_id)})
                    </td>
                    <td className="p-3.5 font-mono-tabular text-slate-900">{String(l.action)}</td>
                    <td className="p-3.5">
                      {String(l.target_type)} #{String(l.target_id)}
                    </td>
                    <td className="p-3.5 font-mono-tabular text-slate-500 max-w-xs truncate">{String(l.details_json)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {/* INVOICES & BILLING TAB */}
        {tab === 'invoices' && (
          <AdminInvoicesPanel showAdminNotice={showAdminNotice} onDataChanged={loadAllAdminData} />
        )}

        {/* BRAND & LOGO SETTINGS TAB */}
        {tab === 'brand' && (
          <AdminBrandSettingsPanel showAdminNotice={showAdminNotice} />
        )}

        {/* FESTIVAL MANAGER TAB */}
        {tab === 'festivals' && (
          <AdminFestivalManager showAdminNotice={showAdminNotice} />
        )}

        {/* ENVIRONMENT & API SETTINGS TAB */}
        {tab === 'env' && (
          <AdminEnvSettingsPanel showAdminNotice={showAdminNotice} />
        )}
      </main>

      {/* ADD / EDIT PRODUCT MODAL */}
      {showProductForm && (
        <AdminProductFormModal
          categories={categories}
          editingProduct={editingProduct}
          onClose={() => setShowProductForm(false)}
          onSaved={(message) => {
            setShowProductForm(false);
            showAdminNotice('success', message);
            loadAllAdminData();
          }}
        />
      )}

      {/* EXPLICIT DELETE CONFIRMATION DIALOG (PRODUCTS) */}
      {deleteConfirmProd && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="max-w-md w-full bg-white rounded-3xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-base text-slate-950">
                  Confirm Product Deletion
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Are you sure you want to permanently delete <strong>{deleteConfirmProd.name}</strong> (
                  <span className="font-mono-tabular">{deleteConfirmProd.sku}</span>)?
                  {deleteConfirmProd.isDemo
                    ? ' This demo product SKU will be permanently blocked from returning on restarts or syncs.'
                    : ' Uploaded images will also be cleaned up if no longer needed, and the action will be logged.'}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmProd(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDeleteProduct}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
              >
                {deleting ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EXPLICIT DELETE CONFIRMATION DIALOG (CATEGORY / COUPON / BANNER) */}
      {deleteConfirmRecord && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="max-w-md w-full bg-white rounded-3xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-base text-slate-950 capitalize">
                  Confirm {deleteConfirmRecord.kind} Deletion
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Are you sure you want to permanently delete <strong>{deleteConfirmRecord.label}</strong>?{' '}
                  {deleteConfirmRecord.detail}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmRecord(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDeleteRecord}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
              >
                {deleting ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EXPLICIT BACKUP RESTORE CONFIRMATION DIALOG */}
      {restoreConfirmBackup && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="max-w-md w-full bg-white rounded-3xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-base text-slate-950">Confirm Safe Restore</h3>
                <p className="text-xs text-slate-600 mt-1">
                  Restore missing items from <strong className="font-mono-tabular">{restoreConfirmBackup.filename}</strong>?
                  A safety backup will be created automatically first. Permanently deleted records will be skipped and will never return.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setRestoreConfirmBackup(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={handleConfirmRestoreBackup}
                className="px-4 py-2 rounded-xl bg-slate-950 text-white text-xs font-semibold hover:bg-red-600"
              >
                {busyAction ? 'Restoring...' : 'Restore Safely'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
