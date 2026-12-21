import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileText,
  Plus,
  ReceiptText,
  Save,
  Search,
  Settings2,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch } from '../api.ts';
import type {
  BillingDocType,
  BillingSettings,
  CustomerInvoiceDoc,
  DeliveryChallanDoc,
  PaymentReceiptDoc,
} from '../types.ts';
import { downloadChallanPdf, downloadInvoicePdf, downloadReceiptPdf } from '../utils/invoicePdf.ts';
import { useBrand } from '../context/BrandContext.tsx';
import { InvoiceDocumentModal } from './InvoiceDocumentModal.tsx';

interface BillingOrderSummary {
  id: number;
  orderNumber: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  totalAmount: number;
  createdAt: string;
  customerName: string;
  customerMobile: string;
  hasInvoice: boolean;
  hasChallan: boolean;
  hasReceipt: boolean;
  invoiceNumber: string;
  deliveryNumber: string;
  receiptNumber: string;
}

interface AdminInvoicesPanelProps {
  showAdminNotice: (type: 'success' | 'error', text: string) => void;
  onDataChanged: () => void;
}

const DEFAULT_BILLING: BillingSettings = {
  shopName: 'Klassy Print',
  tagline: 'Personalized Printing & Custom Gifts Studio',
  ownerName: 'Khushboo Gupta',
  contactPhone: '+91 92960 42661',
  contactEmail: 'support@klassyprint.in',
  shopAddress: '',
  gstNumber: '',
  invoicePrefix: 'INV-KP',
  challanPrefix: 'DLV-KP',
  receiptPrefix: 'RCP-KP',
  termsText:
    'Thank you for shopping with Klassy Print. Personalized items are crafted to order after quality inspection.',
  logoUrl: '',
  signatureUrl: '',
  stampUrl: '',
};

const DELIVERY_STATUS_OPTIONS = [
  'placed',
  'printing',
  'quality_check',
  'shipped',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'refunded',
];

const PAYMENT_STATUS_OPTIONS = ['pending', 'cod_pending', 'paid', 'failed', 'refunded'];

function fmtInr(n: number) {
  return `₹${Number(n || 0).toLocaleString('en-IN')}`;
}

export const AdminInvoicesPanel: React.FC<AdminInvoicesPanelProps> = ({ showAdminNotice, onDataChanged }) => {
  const { brand, applyBrandUpdate, getLogoUrl } = useBrand();
  const [subTab, setSubTab] = useState<'invoices' | 'challans' | 'receipts' | 'orders' | 'settings'>('invoices');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');

  const [invoices, setInvoices] = useState<CustomerInvoiceDoc[]>([]);
  const [challans, setChallans] = useState<DeliveryChallanDoc[]>([]);
  const [receipts, setReceipts] = useState<PaymentReceiptDoc[]>([]);
  const [orders, setOrders] = useState<BillingOrderSummary[]>([]);
  const [settings, setSettings] = useState<BillingSettings>(DEFAULT_BILLING);
  const [settingsForm, setSettingsForm] = useState<BillingSettings>(DEFAULT_BILLING);

  // Preview Modal
  const [previewBundle, setPreviewBundle] = useState<{
    invoice?: CustomerInvoiceDoc | null;
    challan?: DeliveryChallanDoc | null;
    receipt?: PaymentReceiptDoc | null;
    initialDoc: BillingDocType;
  } | null>(null);

  // Edit Modals
  const [editingInvoice, setEditingInvoice] = useState<CustomerInvoiceDoc | null>(null);
  const [editingChallan, setEditingChallan] = useState<DeliveryChallanDoc | null>(null);
  const [editingReceipt, setEditingReceipt] = useState<PaymentReceiptDoc | null>(null);

  const loadBillingData = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{
        invoices: CustomerInvoiceDoc[];
        challans: DeliveryChallanDoc[];
        receipts: PaymentReceiptDoc[];
        orders: BillingOrderSummary[];
        billingSettings: BillingSettings;
      }>('/api/admin/invoices', { isAdmin: true });
      setInvoices(data.invoices || []);
      setChallans(data.challans || []);
      setReceipts(data.receipts || []);
      setOrders(data.orders || []);
      if (data.billingSettings) {
        setSettings(data.billingSettings);
        setSettingsForm(data.billingSettings);
      }
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Unable to load invoices and billing data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBillingData();
  }, []);

  const q = search.trim().toLowerCase();
  const filteredInvoices = useMemo(
    () =>
      !q
        ? invoices
        : invoices.filter(
            (x) =>
              x.invoiceNumber.toLowerCase().includes(q) ||
              x.orderNumber.toLowerCase().includes(q) ||
              x.customerName.toLowerCase().includes(q) ||
              x.customerMobile.toLowerCase().includes(q)
          ),
    [invoices, q]
  );

  const filteredChallans = useMemo(
    () =>
      !q
        ? challans
        : challans.filter(
            (x) =>
              x.deliveryNumber.toLowerCase().includes(q) ||
              x.orderNumber.toLowerCase().includes(q) ||
              x.customerName.toLowerCase().includes(q) ||
              x.deliveryPersonName.toLowerCase().includes(q)
          ),
    [challans, q]
  );

  const filteredReceipts = useMemo(
    () =>
      !q
        ? receipts
        : receipts.filter(
            (x) =>
              x.receiptNumber.toLowerCase().includes(q) ||
              x.orderNumber.toLowerCase().includes(q) ||
              x.customerName.toLowerCase().includes(q) ||
              x.transactionRef.toLowerCase().includes(q)
          ),
    [receipts, q]
  );

  const filteredOrders = useMemo(
    () =>
      !q
        ? orders
        : orders.filter(
            (o) =>
              o.orderNumber.toLowerCase().includes(q) ||
              o.customerName.toLowerCase().includes(q) ||
              o.customerMobile.toLowerCase().includes(q)
          ),
    [orders, q]
  );

  const openOrderPreview = (orderId: number, initialDoc: BillingDocType) => {
    setPreviewBundle({
      invoice: invoices.find((i) => i.orderId === orderId) || null,
      challan: challans.find((c) => c.orderId === orderId) || null,
      receipt: receipts.find((r) => r.orderId === orderId) || null,
      initialDoc,
    });
  };

  const handleGenerate = async (orderId: number, type: 'invoice' | 'challan' | 'receipt' | 'all') => {
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; receiptSkipped?: boolean }>(`/api/admin/invoices/generate/${orderId}`, {
        method: 'POST',
        isAdmin: true,
        body: JSON.stringify({ type }),
      });
      await loadBillingData();
      onDataChanged();
      if (res.receiptSkipped) {
        showAdminNotice(
          'success',
          'Invoice & Delivery Challan generated. Payment Receipt was skipped because payment is not confirmed yet.'
        );
      } else {
        showAdminNotice('success', `Document (${type}) generated and saved permanently.`);
      }
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Unable to generate document.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInvoice) return;
    setBusy(true);
    try {
      await apiFetch(`/api/admin/invoices/${editingInvoice.id}`, {
        method: 'PUT',
        isAdmin: true,
        body: JSON.stringify({
          invoiceDate: editingInvoice.invoiceDate,
          customerName: editingInvoice.customerName,
          customerMobile: editingInvoice.customerMobile,
          customerAddress: editingInvoice.customerAddress,
          paymentStatus: editingInvoice.paymentStatus,
          notes: editingInvoice.notes,
        }),
      });
      setEditingInvoice(null);
      await loadBillingData();
      onDataChanged();
      showAdminNotice('success', 'Customer Invoice updated and saved permanently.');
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Failed to update invoice.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveChallan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingChallan) return;
    setBusy(true);
    try {
      await apiFetch(`/api/admin/challans/${editingChallan.id}`, {
        method: 'PUT',
        isAdmin: true,
        body: JSON.stringify({
          orderDate: editingChallan.orderDate,
          deliveryDate: editingChallan.deliveryDate,
          deliveryStatus: editingChallan.deliveryStatus,
          deliveryPersonName: editingChallan.deliveryPersonName,
          deliveryPersonMobile: editingChallan.deliveryPersonMobile,
          customerName: editingChallan.customerName,
          customerMobile: editingChallan.customerMobile,
          deliveryAddress: editingChallan.deliveryAddress,
          notes: editingChallan.notes,
        }),
      });
      setEditingChallan(null);
      await loadBillingData();
      showAdminNotice('success', 'Delivery Challan updated and saved permanently.');
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Failed to update delivery challan.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReceipt) return;
    setBusy(true);
    try {
      await apiFetch(`/api/admin/receipts/${editingReceipt.id}`, {
        method: 'PUT',
        isAdmin: true,
        body: JSON.stringify({
          paymentDate: editingReceipt.paymentDate,
          paidAmount: Number(editingReceipt.paidAmount),
          paymentMethod: editingReceipt.paymentMethod,
          transactionRef: editingReceipt.transactionRef,
          notes: editingReceipt.notes,
        }),
      });
      setEditingReceipt(null);
      await loadBillingData();
      showAdminNotice('success', 'Payment Receipt updated and saved permanently.');
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Failed to update payment receipt.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ settings: BillingSettings }>('/api/admin/billing/settings', {
        method: 'PUT',
        isAdmin: true,
        body: JSON.stringify(settingsForm),
      });
      setSettings(res.settings);
      setSettingsForm(res.settings);
      showAdminNotice('success', 'Shop details, prefixes, and invoice settings saved permanently.');
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Unable to save billing settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleAssetUpload = async (assetType: 'logo' | 'signature' | 'stamp', file: File) => {
    setBusy(true);
    try {
      const formData = new FormData();
      formData.append('assetType', assetType);
      formData.append('file', file);
      const res = await apiFetch<{ settings: BillingSettings; brand?: typeof brand }>('/api/admin/billing/upload-asset', {
        method: 'POST',
        isAdmin: true,
        isFormData: true,
        body: formData,
      });
      setSettings(res.settings);
      setSettingsForm(res.settings);
      if (res.brand) {
        applyBrandUpdate(res.brand, true);
      }
      showAdminNotice('success', `${assetType.charAt(0).toUpperCase() + assetType.slice(1)} uploaded and saved permanently.`);
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : `Failed to upload ${assetType}.`);
    } finally {
      setBusy(false);
    }
  };

  const clearAsset = async (assetType: 'logo' | 'signature' | 'stamp') => {
    const key = assetType === 'logo' ? 'logoUrl' : assetType === 'signature' ? 'signatureUrl' : 'stampUrl';
    setBusy(true);
    try {
      const res = await apiFetch<{ settings: BillingSettings }>('/api/admin/billing/settings', {
        method: 'PUT',
        isAdmin: true,
        body: JSON.stringify({ ...settingsForm, [key]: '' }),
      });
      setSettings(res.settings);
      setSettingsForm(res.settings);
      showAdminNotice('success', `${assetType.charAt(0).toUpperCase() + assetType.slice(1)} cleared.`);
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Unable to remove asset.');
    } finally {
      setBusy(false);
    }
  };

  const subTabs: Array<{ id: typeof subTab; label: string; count?: number; icon: React.ReactNode }> = [
    { id: 'invoices', label: 'Customer Invoices', count: invoices.length, icon: <FileText className="w-3.5 h-3.5" /> },
    { id: 'challans', label: 'Delivery Challans', count: challans.length, icon: <Truck className="w-3.5 h-3.5" /> },
    { id: 'receipts', label: 'Payment Receipts', count: receipts.length, icon: <ReceiptText className="w-3.5 h-3.5" /> },
    { id: 'orders', label: 'All Orders & Generate', count: orders.length, icon: <Plus className="w-3.5 h-3.5" /> },
    { id: 'settings', label: 'Shop & Signature Setup', icon: <Settings2 className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-white border border-slate-200/80">
          <p className="text-[11px] font-semibold text-slate-500">Customer Invoices</p>
          <p className="font-display font-bold text-2xl text-blue-900 tabular-nums mt-0.5">{invoices.length}</p>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-slate-200/80">
          <p className="text-[11px] font-semibold text-slate-500">Delivery Challans</p>
          <p className="font-display font-bold text-2xl text-slate-900 tabular-nums mt-0.5">{challans.length}</p>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-slate-200/80">
          <p className="text-[11px] font-semibold text-slate-500">Paid Receipts</p>
          <p className="font-display font-bold text-2xl text-emerald-700 tabular-nums mt-0.5">{receipts.length}</p>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-slate-200/80">
          <p className="text-[11px] font-semibold text-slate-500">Awaiting Payment Receipt</p>
          <p className="font-display font-bold text-2xl text-amber-700 tabular-nums mt-0.5">
            {orders.filter((o) => !o.hasReceipt && o.paymentStatus !== 'paid').length}
          </p>
        </div>
      </div>

      {/* Sub-navigation + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {subTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                subTab === t.id
                  ? 'bg-slate-950 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
              {t.count !== undefined && (
                <span className={`font-mono-tabular text-[10px] ${subTab === t.id ? 'text-slate-300' : 'text-slate-400'}`}>
                  ({t.count})
                </span>
              )}
            </button>
          ))}
        </div>

        {subTab !== 'settings' && (
          <div className="relative min-w-[220px] flex-1 max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search doc #, order #, customer..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:border-blue-600 focus:outline-none"
            />
          </div>
        )}
      </div>

      {loading && (
        <div className="p-8 bg-white rounded-2xl border border-slate-200 text-center text-xs text-slate-500">
          Loading saved invoices, challans, and receipts...
        </div>
      )}

      {/* A. CUSTOMER INVOICES TABLE */}
      {!loading && subTab === 'invoices' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8F8FA] border-b border-slate-200 text-slate-600">
              <tr>
                <th className="p-3.5">Invoice #</th>
                <th className="p-3.5">Order ID</th>
                <th className="p-3.5">Date</th>
                <th className="p-3.5">Customer</th>
                <th className="p-3.5 text-right">Total</th>
                <th className="p-3.5">Payment</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-500">
                    No customer invoices found. New orders automatically create one.
                  </td>
                </tr>
              ) : (
                filteredInvoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/70">
                    <td className="p-3.5 font-mono-tabular font-bold text-blue-900">{inv.invoiceNumber}</td>
                    <td className="p-3.5 font-mono-tabular text-slate-700">{inv.orderNumber}</td>
                    <td className="p-3.5 text-slate-600">{inv.invoiceDate}</td>
                    <td className="p-3.5">
                      <p className="font-semibold text-slate-900">{inv.customerName}</p>
                      <p className="text-[11px] font-mono-tabular text-slate-500">{inv.customerMobile}</p>
                    </td>
                    <td className="p-3.5 text-right font-mono-tabular font-bold text-slate-900">
                      {fmtInr(inv.totalAmount)}
                    </td>
                    <td className="p-3.5">
                      <span
                        className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${
                          inv.paymentStatus === 'paid'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {inv.paymentMethod} · {inv.paymentStatus.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="p-3.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openOrderPreview(inv.orderId, 'invoice')}
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-blue-50 hover:text-blue-700"
                          title="View & Print A4"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void downloadInvoicePdf(inv, {
                              ...settings,
                              logoUrl: getLogoUrl('invoice') || settings.logoUrl,
                            })
                          }
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-blue-50 hover:text-blue-700"
                          title="Download A4 PDF"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingInvoice({ ...inv, customerAddress: { ...inv.customerAddress } })}
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100"
                          title="Edit Invoice"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* B. DELIVERY CHALLANS TABLE */}
      {!loading && subTab === 'challans' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8F8FA] border-b border-slate-200 text-slate-600">
              <tr>
                <th className="p-3.5">Delivery #</th>
                <th className="p-3.5">Order ID</th>
                <th className="p-3.5">Customer</th>
                <th className="p-3.5">Delivery Person</th>
                <th className="p-3.5">Dates</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredChallans.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-500">
                    No delivery challans found. New orders automatically create one.
                  </td>
                </tr>
              ) : (
                filteredChallans.map((ch) => (
                  <tr key={ch.id} className="hover:bg-slate-50/70">
                    <td className="p-3.5 font-mono-tabular font-bold text-slate-900">{ch.deliveryNumber}</td>
                    <td className="p-3.5 font-mono-tabular text-slate-700">{ch.orderNumber}</td>
                    <td className="p-3.5">
                      <p className="font-semibold text-slate-900">{ch.customerName}</p>
                      <p className="text-[11px] font-mono-tabular text-slate-500">{ch.customerMobile}</p>
                    </td>
                    <td className="p-3.5">
                      <p className="font-medium text-slate-800">{ch.deliveryPersonName || 'Not Assigned'}</p>
                      {ch.deliveryPersonMobile && (
                        <p className="text-[11px] font-mono-tabular text-slate-500">{ch.deliveryPersonMobile}</p>
                      )}
                    </td>
                    <td className="p-3.5 text-[11px] text-slate-600">
                      <p>Order: {ch.orderDate}</p>
                      <p>Delivery: {ch.deliveryDate || 'Pending'}</p>
                    </td>
                    <td className="p-3.5">
                      <span className="px-2 py-0.5 rounded font-bold uppercase text-[10px] bg-blue-50 text-blue-800">
                        {ch.deliveryStatus.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="p-3.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openOrderPreview(ch.orderId, 'challan')}
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-blue-50 hover:text-blue-700"
                          title="View & Print A4"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void downloadChallanPdf(ch, settings)}
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-blue-50 hover:text-blue-700"
                          title="Download A4 PDF"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingChallan({ ...ch, deliveryAddress: { ...ch.deliveryAddress } })}
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100"
                          title="Assign Delivery Person / Edit"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* C. PAYMENT RECEIPTS TABLE */}
      {!loading && subTab === 'receipts' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8F8FA] border-b border-slate-200 text-slate-600">
              <tr>
                <th className="p-3.5">Receipt #</th>
                <th className="p-3.5">Order ID</th>
                <th className="p-3.5">Payment Date</th>
                <th className="p-3.5">Customer</th>
                <th className="p-3.5 text-right">Bill</th>
                <th className="p-3.5 text-right">Paid</th>
                <th className="p-3.5 text-right">Balance</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredReceipts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-slate-500">
                    No payment receipts yet. Receipts are automatically generated once an order payment is confirmed as Paid.
                  </td>
                </tr>
              ) : (
                filteredReceipts.map((rc) => (
                  <tr key={rc.id} className="hover:bg-slate-50/70">
                    <td className="p-3.5 font-mono-tabular font-bold text-emerald-800">{rc.receiptNumber}</td>
                    <td className="p-3.5 font-mono-tabular text-slate-700">{rc.orderNumber}</td>
                    <td className="p-3.5 text-slate-600">{rc.paymentDate}</td>
                    <td className="p-3.5">
                      <p className="font-semibold text-slate-900">{rc.customerName}</p>
                      <p className="text-[11px] font-mono-tabular text-slate-500">{rc.customerMobile}</p>
                    </td>
                    <td className="p-3.5 text-right font-mono-tabular text-slate-700">{fmtInr(rc.totalBillAmount)}</td>
                    <td className="p-3.5 text-right font-mono-tabular font-bold text-emerald-700">
                      {fmtInr(rc.paidAmount)}
                    </td>
                    <td className="p-3.5 text-right font-mono-tabular font-bold text-slate-900">
                      {fmtInr(rc.remainingBalance)}
                    </td>
                    <td className="p-3.5">
                      <span
                        className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${
                          rc.paymentStatus === 'paid'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-blue-50 text-blue-800'
                        }`}
                      >
                        {rc.paymentStatus}
                      </span>
                    </td>
                    <td className="p-3.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openOrderPreview(rc.orderId, 'receipt')}
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-blue-50 hover:text-blue-700"
                          title="View & Print A4"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void downloadReceiptPdf(rc, settings)}
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-blue-50 hover:text-blue-700"
                          title="Download A4 PDF"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingReceipt({ ...rc })}
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100"
                          title="Edit Receipt"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* D. ALL ORDERS & GENERATE */}
      {!loading && subTab === 'orders' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8F8FA] border-b border-slate-200 text-slate-600">
              <tr>
                <th className="p-3.5">Order ID</th>
                <th className="p-3.5">Customer</th>
                <th className="p-3.5">Amount & Payment</th>
                <th className="p-3.5">Customer Invoice</th>
                <th className="p-3.5">Delivery Challan</th>
                <th className="p-3.5">Payment Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-500">
                    No customer orders found yet.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/70">
                    <td className="p-3.5">
                      <p className="font-mono-tabular font-bold text-slate-950">{o.orderNumber}</p>
                      <p className="text-[11px] text-slate-500">{new Date(o.createdAt).toLocaleDateString('en-IN')}</p>
                    </td>
                    <td className="p-3.5">
                      <p className="font-semibold text-slate-900">{o.customerName}</p>
                      <p className="text-[11px] font-mono-tabular text-slate-500">{o.customerMobile}</p>
                    </td>
                    <td className="p-3.5">
                      <p className="font-mono-tabular font-bold text-slate-950">{fmtInr(o.totalAmount)}</p>
                      <span
                        className={`text-[10px] font-bold uppercase ${
                          o.paymentStatus === 'paid' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {o.paymentMethod} · {o.paymentStatus.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="p-3.5">
                      {o.hasInvoice ? (
                        <button
                          type="button"
                          onClick={() => openOrderPreview(o.id, 'invoice')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 font-semibold hover:bg-blue-100"
                        >
                          <CheckCircle2 className="w-3 h-3" /> {o.invoiceNumber}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleGenerate(o.id, 'invoice')}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-semibold hover:bg-blue-700"
                        >
                          Generate Invoice
                        </button>
                      )}
                    </td>
                    <td className="p-3.5">
                      {o.hasChallan ? (
                        <button
                          type="button"
                          onClick={() => openOrderPreview(o.id, 'challan')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-semibold hover:bg-slate-200"
                        >
                          <CheckCircle2 className="w-3 h-3" /> {o.deliveryNumber}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleGenerate(o.id, 'challan')}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-semibold hover:bg-blue-700"
                        >
                          Generate Challan
                        </button>
                      )}
                    </td>
                    <td className="p-3.5">
                      {o.hasReceipt ? (
                        <button
                          type="button"
                          onClick={() => openOrderPreview(o.id, 'receipt')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-semibold hover:bg-emerald-100"
                        >
                          <CheckCircle2 className="w-3 h-3" /> {o.receiptNumber}
                        </button>
                      ) : o.paymentStatus === 'paid' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleGenerate(o.id, 'receipt')}
                          className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white font-semibold hover:bg-emerald-800"
                        >
                          Generate Receipt
                        </button>
                      ) : (
                        <span
                          className="inline-block px-2.5 py-1 rounded-lg bg-slate-100 text-slate-500 font-medium text-[11px]"
                          title="Mark payment as Paid in Orders tab first before generating a Paid Receipt"
                        >
                          Payment not confirmed
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* E. SHOP LOGO, DETAILS, SIGNATURE & STAMP SETUP */}
      {!loading && subTab === 'settings' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <form onSubmit={handleSaveSettings} className="xl:col-span-7 bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
            <h3 className="font-display font-bold text-base text-slate-950">Shop & Document Settings</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Shop Name</label>
                <input
                  type="text"
                  required
                  value={settingsForm.shopName}
                  onChange={(e) => setSettingsForm({ ...settingsForm, shopName: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Owner Name</label>
                <input
                  type="text"
                  required
                  value={settingsForm.ownerName}
                  onChange={(e) => setSettingsForm({ ...settingsForm, ownerName: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Studio Tagline</label>
                <input
                  type="text"
                  value={settingsForm.tagline}
                  onChange={(e) => setSettingsForm({ ...settingsForm, tagline: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Contact Phone</label>
                <input
                  type="text"
                  value={settingsForm.contactPhone}
                  onChange={(e) => setSettingsForm({ ...settingsForm, contactPhone: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-tabular"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Contact Email</label>
                <input
                  type="email"
                  value={settingsForm.contactEmail}
                  onChange={(e) => setSettingsForm({ ...settingsForm, contactEmail: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Shop Address</label>
                <textarea
                  rows={2}
                  value={settingsForm.shopAddress}
                  onChange={(e) => setSettingsForm({ ...settingsForm, shopAddress: e.target.value })}
                  placeholder="Enter full shop/studio address shown on invoices"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">GSTIN (Optional)</label>
                <input
                  type="text"
                  value={settingsForm.gstNumber}
                  onChange={(e) => setSettingsForm({ ...settingsForm, gstNumber: e.target.value.toUpperCase() })}
                  placeholder="Leave blank if unregistered"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-tabular"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Inv Prefix</label>
                  <input
                    type="text"
                    value={settingsForm.invoicePrefix}
                    onChange={(e) => setSettingsForm({ ...settingsForm, invoicePrefix: e.target.value.toUpperCase() })}
                    className="w-full px-2 py-2 rounded-xl border border-slate-200 font-mono-tabular text-[11px]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Challan</label>
                  <input
                    type="text"
                    value={settingsForm.challanPrefix}
                    onChange={(e) => setSettingsForm({ ...settingsForm, challanPrefix: e.target.value.toUpperCase() })}
                    className="w-full px-2 py-2 rounded-xl border border-slate-200 font-mono-tabular text-[11px]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Receipt</label>
                  <input
                    type="text"
                    value={settingsForm.receiptPrefix}
                    onChange={(e) => setSettingsForm({ ...settingsForm, receiptPrefix: e.target.value.toUpperCase() })}
                    className="w-full px-2 py-2 rounded-xl border border-slate-200 font-mono-tabular text-[11px]"
                  />
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Terms & Footer Note</label>
                <textarea
                  rows={2}
                  value={settingsForm.termsText}
                  onChange={(e) => setSettingsForm({ ...settingsForm, termsText: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-slate-950 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{busy ? 'Saving...' : 'Save Billing Settings'}</span>
            </button>
          </form>

          {/* Logo, Signature & Stamp Uploads */}
          <div className="xl:col-span-5 space-y-4">
            {(
              [
                { key: 'logo', label: 'Shop Logo', url: settings.logoUrl, hint: 'PNG/JPG logo for all 3 A4 document headers' },
                { key: 'signature', label: 'Owner Signature', url: settings.signatureUrl, hint: 'Transparent PNG works best above signature line' },
                { key: 'stamp', label: 'Business Stamp', url: settings.stampUrl, hint: 'Official round/rectangular shop stamp for Invoice & Receipt' },
              ] as const
            ).map((item) => (
              <div key={item.key} className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="font-display font-bold text-sm text-slate-950">{item.label}</h4>
                    <p className="text-[11px] text-slate-500">{item.hint}</p>
                  </div>
                  {item.url && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void clearAsset(item.key)}
                      className="p-1.5 rounded-lg text-red-600 hover:bg-red-50"
                      title={`Remove ${item.label}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-20 h-16 rounded-xl border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                    {item.url ? (
                      <img src={item.url} alt={item.label} className="w-full h-full object-contain p-1" />
                    ) : (
                      <span className="text-[10px] text-slate-400">Default</span>
                    )}
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload {item.label}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void handleAssetUpload(item.key, f);
                      }}
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* A4 DOCUMENT PREVIEW / PRINT / PDF MODAL */}
      {previewBundle && (
        <InvoiceDocumentModal
          invoice={previewBundle.invoice}
          challan={previewBundle.challan}
          receipt={previewBundle.receipt}
          billingSettings={settings}
          initialDoc={previewBundle.initialDoc}
          onClose={() => setPreviewBundle(null)}
        />
      )}

      {/* EDIT CUSTOMER INVOICE MODAL */}
      {editingInvoice && (
        <div className="fixed inset-0 z-[70] bg-slate-950/65 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSaveInvoice} className="max-w-lg w-full bg-white rounded-3xl p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-slate-950">
                Edit Invoice {editingInvoice.invoiceNumber}
              </h3>
              <button type="button" onClick={() => setEditingInvoice(null)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Invoice Date</label>
                <input
                  type="date"
                  value={editingInvoice.invoiceDate}
                  onChange={(e) => setEditingInvoice({ ...editingInvoice, invoiceDate: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Payment Status</label>
                <select
                  value={editingInvoice.paymentStatus}
                  onChange={(e) => setEditingInvoice({ ...editingInvoice, paymentStatus: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                >
                  {PAYMENT_STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s.replace(/_/g, ' ').toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Customer Name</label>
                <input
                  type="text"
                  required
                  value={editingInvoice.customerName}
                  onChange={(e) => setEditingInvoice({ ...editingInvoice, customerName: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Customer Mobile</label>
                <input
                  type="text"
                  required
                  value={editingInvoice.customerMobile}
                  onChange={(e) => setEditingInvoice({ ...editingInvoice, customerMobile: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-tabular"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Address Line 1</label>
                <input
                  type="text"
                  value={editingInvoice.customerAddress.line1 || ''}
                  onChange={(e) =>
                    setEditingInvoice({
                      ...editingInvoice,
                      customerAddress: { ...editingInvoice.customerAddress, line1: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={editingInvoice.notes}
                  onChange={(e) => setEditingInvoice({ ...editingInvoice, notes: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              Setting Payment Status to PAID will also automatically generate the confirmed Payment Receipt for this order.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingInvoice(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-slate-950 text-white text-xs font-semibold hover:bg-blue-700">
                {busy ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT DELIVERY CHALLAN MODAL */}
      {editingChallan && (
        <div className="fixed inset-0 z-[70] bg-slate-950/65 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSaveChallan} className="max-w-lg w-full bg-white rounded-3xl p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-slate-950">
                Edit Challan {editingChallan.deliveryNumber}
              </h3>
              <button type="button" onClick={() => setEditingChallan(null)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Delivery Person Name</label>
                <input
                  type="text"
                  value={editingChallan.deliveryPersonName}
                  onChange={(e) => setEditingChallan({ ...editingChallan, deliveryPersonName: e.target.value })}
                  placeholder="Courier / Executive Name"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Delivery Person Mobile</label>
                <input
                  type="text"
                  value={editingChallan.deliveryPersonMobile}
                  onChange={(e) => setEditingChallan({ ...editingChallan, deliveryPersonMobile: e.target.value })}
                  placeholder="10-digit mobile"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-tabular"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Order Date</label>
                <input
                  type="date"
                  value={editingChallan.orderDate}
                  onChange={(e) => setEditingChallan({ ...editingChallan, orderDate: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Delivery Date</label>
                <input
                  type="date"
                  value={editingChallan.deliveryDate}
                  onChange={(e) => setEditingChallan({ ...editingChallan, deliveryDate: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Delivery Status</label>
                <select
                  value={editingChallan.deliveryStatus}
                  onChange={(e) => setEditingChallan({ ...editingChallan, deliveryStatus: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                >
                  {DELIVERY_STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s.replace(/_/g, ' ').toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Recipient Name</label>
                <input
                  type="text"
                  required
                  value={editingChallan.customerName}
                  onChange={(e) => setEditingChallan({ ...editingChallan, customerName: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Recipient Mobile</label>
                <input
                  type="text"
                  required
                  value={editingChallan.customerMobile}
                  onChange={(e) => setEditingChallan({ ...editingChallan, customerMobile: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-tabular"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Delivery Notes</label>
                <textarea
                  rows={2}
                  value={editingChallan.notes}
                  onChange={(e) => setEditingChallan({ ...editingChallan, notes: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingChallan(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-slate-950 text-white text-xs font-semibold hover:bg-blue-700">
                {busy ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT PAYMENT RECEIPT MODAL */}
      {editingReceipt && (
        <div className="fixed inset-0 z-[70] bg-slate-950/65 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSaveReceipt} className="max-w-lg w-full bg-white rounded-3xl p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-slate-950">
                Edit Receipt {editingReceipt.receiptNumber}
              </h3>
              <button type="button" onClick={() => setEditingReceipt(null)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Payment Date</label>
                <input
                  type="date"
                  value={editingReceipt.paymentDate}
                  onChange={(e) => setEditingReceipt({ ...editingReceipt, paymentDate: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Payment Method</label>
                <input
                  type="text"
                  value={editingReceipt.paymentMethod}
                  onChange={(e) => setEditingReceipt({ ...editingReceipt, paymentMethod: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Paid Amount (Max {fmtInr(editingReceipt.totalBillAmount)})
                </label>
                <input
                  type="number"
                  min={0}
                  max={editingReceipt.totalBillAmount}
                  step="0.01"
                  value={editingReceipt.paidAmount}
                  onChange={(e) => {
                    const paid = Number(e.target.value || 0);
                    setEditingReceipt({
                      ...editingReceipt,
                      paidAmount: paid,
                      remainingBalance: Math.max(0, Number((editingReceipt.totalBillAmount - paid).toFixed(2))),
                    });
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-tabular"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Remaining Balance (Auto)</label>
                <input
                  type="text"
                  readOnly
                  value={fmtInr(editingReceipt.remainingBalance)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono-tabular font-bold"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Transaction Reference / UTR</label>
                <input
                  type="text"
                  value={editingReceipt.transactionRef}
                  onChange={(e) => setEditingReceipt({ ...editingReceipt, transactionRef: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-tabular"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Remarks</label>
                <textarea
                  rows={2}
                  value={editingReceipt.notes}
                  onChange={(e) => setEditingReceipt({ ...editingReceipt, notes: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingReceipt(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-slate-950 text-white text-xs font-semibold hover:bg-blue-700">
                {busy ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
