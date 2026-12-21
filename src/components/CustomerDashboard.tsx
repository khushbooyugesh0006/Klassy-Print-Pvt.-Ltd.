import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  FileText,
  Heart,
  KeyRound,
  LogOut,
  MapPin,
  Package,
  Plus,
  Search,
  Trash2,
  Truck,
  User,
  X,
} from 'lucide-react';
import { apiFetch, setCustomerCsrf } from '../api.ts';
import type {
  Address,
  BillingDocType,
  BillingSettings,
  CustomerInvoiceDoc,
  CustomerOrder,
  CustomerSession,
  DeliveryChallanDoc,
  PaymentReceiptDoc,
  PaymentRecord,
  Product,
} from '../types.ts';
import { InvoiceDocumentModal } from './InvoiceDocumentModal.tsx';
import { KlassyLogo } from './KlassyLogo.tsx';
import { ProductCard } from './ProductCard.tsx';

interface CustomerDashboardProps {
  customer: CustomerSession;
  initialSection?: 'profile' | 'orders' | 'wishlist' | 'addresses' | 'payments' | 'track' | 'password';
  initialTrackOrder?: string;
  onClose: () => void;
  onLogout: () => void;
  onUpdateCustomer: (c: CustomerSession) => void;
  onOpenProduct: (p: Product) => void;
  onToggleWishlist: (productId: number) => void;
  onQuickAdd: (p: Product) => void;
  onBuyNow?: (p: Product) => void;
}

const ORDER_STEPS = [
  { key: 'placed', label: 'Order Placed' },
  { key: 'printing', label: 'Studio Printing' },
  { key: 'quality_check', label: 'Quality Check' },
  { key: 'shipped', label: 'Shipped' },
  { key: 'out_for_delivery', label: 'Out for Delivery' },
  { key: 'delivered', label: 'Delivered' },
];

export const CustomerDashboard: React.FC<CustomerDashboardProps> = ({
  customer,
  initialSection = 'profile',
  initialTrackOrder = '',
  onClose,
  onLogout,
  onUpdateCustomer,
  onOpenProduct,
  onToggleWishlist,
  onQuickAdd,
  onBuyNow,
}) => {
  const [section, setSection] = useState(initialSection);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [wishlist, setWishlist] = useState<Product[]>([]);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [fullName, setFullName] = useState(customer.fullName);
  const [profileMsg, setProfileMsg] = useState('');
  const [docLoadingOrder, setDocLoadingOrder] = useState<string | null>(null);
  const [docError, setDocError] = useState('');
  const [docModal, setDocModal] = useState<{
    invoice: CustomerInvoiceDoc | null;
    challan: DeliveryChallanDoc | null;
    receipt: PaymentReceiptDoc | null;
    billingSettings: Partial<BillingSettings> | null;
    initialDoc: BillingDocType;
  } | null>(null);

  const openOrderDocument = async (orderNumber: string, initialDoc: BillingDocType) => {
    setDocLoadingOrder(orderNumber);
    setDocError('');
    try {
      const data = await apiFetch<{
        invoice: CustomerInvoiceDoc | null;
        challan: DeliveryChallanDoc | null;
        receipt: PaymentReceiptDoc | null;
        billingSettings: Partial<BillingSettings> | null;
      }>(`/api/customer/orders/${encodeURIComponent(orderNumber)}/documents`);
      if (!data.invoice && !data.challan && !data.receipt) {
        setDocError('Documents are not ready for this order yet.');
        return;
      }
      setDocModal({ ...data, initialDoc });
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Unable to load order documents.');
    } finally {
      setDocLoadingOrder(null);
    }
  };

  // Address form
  const [showAddrForm, setShowAddrForm] = useState(false);
  const [addrForm, setAddrForm] = useState({
    label: 'Home',
    recipientName: customer.fullName,
    mobile: '',
    line1: '',
    line2: '',
    city: '',
    state: '',
    pincode: '',
    isDefault: true,
  });

  // Track Order
  const [trackInput, setTrackInput] = useState(initialTrackOrder);
  const [trackedOrder, setTrackedOrder] = useState<CustomerOrder | null>(null);
  const [trackErr, setTrackErr] = useState('');

  // Password form
  const [currPass, setCurrPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [passMsg, setPassMsg] = useState('');

  const loadOrders = () => {
    apiFetch<{ orders: CustomerOrder[] }>('/api/customer/orders')
      .then((res) => setOrders(res.orders))
      .catch(() => {});
  };
  const loadWishlist = () => {
    apiFetch<{ items: Product[] }>('/api/customer/wishlist')
      .then((res) => setWishlist(res.items))
      .catch(() => {});
  };
  const loadAddresses = () => {
    apiFetch<{ addresses: Address[] }>('/api/customer/addresses')
      .then((res) => setAddresses(res.addresses))
      .catch(() => {});
  };
  const loadPayments = () => {
    apiFetch<{ payments: PaymentRecord[] }>('/api/customer/payments')
      .then((res) => setPayments(res.payments))
      .catch(() => {});
  };

  useEffect(() => {
    loadOrders();
    loadWishlist();
    loadAddresses();
    loadPayments();
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg('');
    try {
      const res = await apiFetch<{ ok: boolean; fullName: string }>('/api/customer/profile', {
        method: 'PUT',
        body: JSON.stringify({ fullName }),
      });
      onUpdateCustomer({ ...customer, fullName: res.fullName });
      setProfileMsg('Profile updated.');
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/customer/addresses', {
        method: 'POST',
        body: JSON.stringify(addrForm),
      });
      setShowAddrForm(false);
      setAddrForm({
        label: 'Home',
        recipientName: customer.fullName,
        mobile: '',
        line1: '',
        line2: '',
        city: '',
        state: '',
        pincode: '',
        isDefault: false,
      });
      loadAddresses();
    } catch {
      // handled gracefully
    }
  };

  const handleDeleteAddress = async (id: number) => {
    await apiFetch(`/api/customer/addresses/${id}`, { method: 'DELETE' });
    loadAddresses();
  };

  const handleTrackLookup = async (orderNumberToFind: string) => {
    setTrackErr('');
    setTrackedOrder(null);
    if (!orderNumberToFind.trim()) return;
    try {
      const res = await apiFetch<{ order: CustomerOrder }>('/api/orders/track', {
        method: 'POST',
        body: JSON.stringify({ orderNumber: orderNumberToFind.trim() }),
      });
      setTrackedOrder(res.order);
    } catch (err) {
      setTrackErr(err instanceof Error ? err.message : 'Order not found.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassMsg('');
    try {
      await apiFetch('/api/customer/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: currPass, newPassword: newPass }),
      });
      setCurrPass('');
      setNewPass('');
      setPassMsg('Password updated successfully.');
    } catch (err) {
      setPassMsg(err instanceof Error ? err.message : 'Failed to update password.');
    }
  };

  const handleLogoutClick = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setCustomerCsrf('');
    onLogout();
  };

  const navItems: Array<{ id: typeof section; label: string; icon: React.ReactNode }> = [
    { id: 'profile', label: 'My Profile', icon: <User className="w-4 h-4" /> },
    { id: 'orders', label: 'My Orders', icon: <Package className="w-4 h-4" /> },
    { id: 'wishlist', label: 'My Wishlist', icon: <Heart className="w-4 h-4" /> },
    { id: 'addresses', label: 'My Addresses', icon: <MapPin className="w-4 h-4" /> },
    { id: 'payments', label: 'Payment Methods', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'track', label: 'Track Order', icon: <Truck className="w-4 h-4" /> },
    { id: 'password', label: 'Change Password', icon: <KeyRound className="w-4 h-4" /> },
  ];

  const getStepIndex = (status: string) => ORDER_STEPS.findIndex((s) => s.key === status);

  return (
    <div className="fixed inset-0 z-40 bg-slate-950/70 backdrop-blur-xs overflow-y-auto" role="dialog" aria-modal="true">
      <div className="min-h-full flex items-start md:items-center justify-center p-0 md:p-6">
        <div className="w-full max-w-5xl bg-white md:rounded-3xl shadow-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[82vh]">
          {/* Left Obsidian Profile Rail matching Reference Screen #10 */}
          <aside className="md:col-span-4 bg-[#0D0E12] text-white p-6 flex flex-col justify-between">
            <div className="space-y-6">
              <div className="hidden md:flex items-center justify-between pb-3 border-b border-white/10">
                <KlassyLogo variant="light" context="dark" size="sm" />
              </div>
              <div className="flex items-start justify-between">
                <div className="flex flex-col items-center text-center w-full space-y-2.5 pt-2">
                  <div className="w-16 h-16 rounded-full bg-gradient-to-br from-red-600 to-red-800 border-2 border-white/25 text-white font-display font-bold text-2xl flex items-center justify-center shadow-lg">
                    {customer.fullName.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <p className="font-display font-bold text-lg leading-tight">{customer.fullName}</p>
                    <p className="text-xs text-slate-400 font-mono-tabular mt-0.5">{customer.mobileMasked}</p>
                  </div>
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/40 text-amber-300 text-[11px] font-semibold">
                    <Award className="w-3.5 h-3.5 text-amber-400" />
                    <span>Studio Member</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="md:hidden p-2 rounded-xl bg-white/10 text-white shrink-0"
                  aria-label="Close dashboard"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <nav className="space-y-1 bg-white/5 rounded-2xl p-2">
                {navItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSection(item.id)}
                    className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                      section === item.id
                        ? 'bg-red-600 text-white'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span className="inline-flex items-center gap-3">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                    <ChevronRight className="w-4 h-4 opacity-70" />
                  </button>
                ))}
              </nav>
            </div>

            <button
              type="button"
              onClick={handleLogoutClick}
              className="mt-6 w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 text-slate-200 hover:bg-red-600 hover:text-white text-sm font-semibold transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span>Logout</span>
            </button>
          </aside>

          {/* Right Workspace */}
          <div className="md:col-span-8 p-5 md:p-8 flex flex-col bg-[#F5F6F8]">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-6">
              <h2 className="font-display font-bold text-xl text-[#0A0B0E]">
                {navItems.find((n) => n.id === section)?.label}
              </h2>
              <button
                type="button"
                onClick={onClose}
                className="hidden md:inline-flex p-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
                aria-label="Close dashboard"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-5">
              {/* PROFILE */}
              {section === 'profile' && (
                <form onSubmit={handleSaveProfile} className="max-w-md bg-white p-6 rounded-2xl border border-slate-200/80 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:border-red-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Registered Mobile (Masked for Privacy)
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={customer.mobileMasked}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F5F6F8] text-sm font-mono-tabular text-slate-600"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-xl bg-[#0D0E12] text-white text-xs font-semibold hover:bg-red-600 transition-colors"
                  >
                    Save Profile
                  </button>
                  {profileMsg && <p className="text-xs text-emerald-700 font-semibold">{profileMsg}</p>}
                </form>
              )}

              {/* ORDERS */}
              {section === 'orders' && (
                <div className="space-y-4">
                  {orders.length === 0 ? (
                    <div className="p-8 bg-white rounded-2xl border border-slate-200 text-center text-sm text-slate-500">
                      You have not placed any orders yet.
                    </div>
                  ) : (
                    orders.map((order) => (
                      <div key={order.id} className="p-5 rounded-2xl bg-white border border-slate-200/80 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-mono-tabular font-bold text-sm text-slate-950">
                              {order.orderNumber}
                            </span>
                            <span className="text-xs text-slate-500 ml-2">
                              {new Date(order.createdAt).toLocaleDateString('en-IN')}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 text-xs">
                            <span className="font-bold uppercase text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg">
                              {order.status.replace(/_/g, ' ')}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setTrackedOrder(order);
                                setTrackInput(order.orderNumber);
                                setSection('track');
                              }}
                              className="text-red-600 font-bold hover:underline"
                            >
                              Track →
                            </button>
                          </div>
                        </div>

                        <div className="space-y-2">
                          {order.items.map((it, i) => (
                            <div key={i} className="flex items-center gap-3 text-xs">
                              <img
                                src={it.imageUrl}
                                alt={it.productName}
                                referrerPolicy="no-referrer"
                                className="w-12 h-12 rounded-xl object-cover bg-[#F4F5F8]"
                              />
                              <div className="flex-1 min-w-0">
                                <p className="font-semibold text-slate-900 truncate">{it.productName}</p>
                                <p className="text-slate-500 tabular-nums">
                                  Qty {it.quantity} × ₹{it.unitPrice.toLocaleString('en-IN')}
                                </p>
                                {it.customText && (
                                  <p className="text-slate-600 truncate">Text: “{it.customText}”</p>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                          <span className="text-slate-500">
                            {order.paymentMethod.toUpperCase()} · {order.paymentStatus.replace(/_/g, ' ')}
                          </span>
                          <span className="font-display font-bold text-sm text-slate-950">
                            Total: ₹{order.totalAmount.toLocaleString('en-IN')}
                          </span>
                        </div>

                        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            disabled={docLoadingOrder === order.orderNumber}
                            onClick={() => void openOrderDocument(order.orderNumber, 'invoice')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 text-blue-800 font-semibold hover:bg-blue-100"
                          >
                            <FileText className="w-3 h-3" /> Invoice
                          </button>
                          <button
                            type="button"
                            disabled={docLoadingOrder === order.orderNumber}
                            onClick={() => void openOrderDocument(order.orderNumber, 'challan')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 font-semibold hover:bg-slate-100"
                          >
                            <Truck className="w-3 h-3" /> Delivery Challan
                          </button>
                          {order.paymentStatus === 'paid' && (
                            <button
                              type="button"
                              disabled={docLoadingOrder === order.orderNumber}
                              onClick={() => void openOrderDocument(order.orderNumber, 'receipt')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 font-semibold hover:bg-emerald-100"
                            >
                              <CreditCard className="w-3 h-3" /> Payment Receipt
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                  {docError && (
                    <p className="text-xs font-semibold text-red-600 px-1">{docError}</p>
                  )}
                </div>
              )}

              {/* WISHLIST */}
              {section === 'wishlist' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {wishlist.length === 0 ? (
                    <div className="sm:col-span-2 p-8 bg-white rounded-2xl border border-slate-200 text-center text-sm text-slate-500">
                      Your wishlist is currently empty.
                    </div>
                  ) : (
                    wishlist.map((prod) => (
                      <ProductCard
                        key={prod.id}
                        product={prod}
                        isWishlisted={true}
                        onOpenProduct={onOpenProduct}
                        onToggleWishlist={(id) => {
                          onToggleWishlist(id);
                          setWishlist((prev) => prev.filter((p) => p.id !== id));
                        }}
                        onQuickAdd={onQuickAdd}
                        onBuyNow={onBuyNow}
                      />
                    ))
                  )}
                </div>
              )}

              {/* ADDRESSES */}
              {section === 'addresses' && (
                <div className="space-y-4">
                  <button
                    type="button"
                    onClick={() => setShowAddrForm((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0D0E12] text-white text-xs font-semibold hover:bg-red-600 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add New Address</span>
                  </button>

                  {showAddrForm && (
                    <form onSubmit={handleAddAddress} className="p-4 rounded-2xl border border-slate-200 bg-white grid grid-cols-2 gap-3">
                      <input
                        type="text"
                        required
                        placeholder="Label (Home / Office)"
                        value={addrForm.label}
                        onChange={(e) => setAddrForm({ ...addrForm, label: e.target.value })}
                        className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-[#F5F6F8]"
                      />
                      <input
                        type="text"
                        required
                        placeholder="Recipient Name"
                        value={addrForm.recipientName}
                        onChange={(e) => setAddrForm({ ...addrForm, recipientName: e.target.value })}
                        className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-[#F5F6F8]"
                      />
                      <input
                        type="tel"
                        required
                        placeholder="10-digit mobile"
                        value={addrForm.mobile}
                        onChange={(e) => setAddrForm({ ...addrForm, mobile: e.target.value })}
                        className="col-span-2 px-3 py-2 rounded-xl border border-slate-200 text-xs bg-[#F5F6F8] font-mono-tabular"
                      />
                      <input
                        type="text"
                        required
                        placeholder="Street Address"
                        value={addrForm.line1}
                        onChange={(e) => setAddrForm({ ...addrForm, line1: e.target.value })}
                        className="col-span-2 px-3 py-2 rounded-xl border border-slate-200 text-xs bg-[#F5F6F8]"
                      />
                      <input
                        type="text"
                        required
                        placeholder="City"
                        value={addrForm.city}
                        onChange={(e) => setAddrForm({ ...addrForm, city: e.target.value })}
                        className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-[#F5F6F8]"
                      />
                      <input
                        type="text"
                        required
                        placeholder="State"
                        value={addrForm.state}
                        onChange={(e) => setAddrForm({ ...addrForm, state: e.target.value })}
                        className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-[#F5F6F8]"
                      />
                      <input
                        type="text"
                        required
                        maxLength={6}
                        placeholder="6-digit PIN"
                        value={addrForm.pincode}
                        onChange={(e) => setAddrForm({ ...addrForm, pincode: e.target.value })}
                        className="col-span-2 px-3 py-2 rounded-xl border border-slate-200 text-xs bg-[#F5F6F8] font-mono-tabular"
                      />
                      <button
                        type="submit"
                        className="col-span-2 py-2.5 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700"
                      >
                        Save Address
                      </button>
                    </form>
                  )}

                  <div className="space-y-3">
                    {addresses.map((addr) => (
                      <div key={addr.id} className="p-4 rounded-2xl bg-white border border-slate-200 flex items-start justify-between">
                        <div className="text-xs space-y-0.5">
                          <p className="font-bold text-slate-950">
                            {addr.recipientName} · {addr.label} {addr.isDefault ? '(Default)' : ''}
                          </p>
                          <p className="text-slate-600">
                            {addr.line1}, {addr.city}, {addr.state} — {addr.pincode}
                          </p>
                          <p className="font-mono-tabular text-slate-500">{addr.mobileMasked}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteAddress(addr.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600"
                          aria-label="Delete address"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* PAYMENTS */}
              {section === 'payments' && (
                <div className="space-y-3">
                  {payments.length === 0 ? (
                    <div className="p-8 bg-white rounded-2xl border border-slate-200 text-center text-sm text-slate-500">
                      No payment transactions recorded yet.
                    </div>
                  ) : (
                    payments.map((p) => (
                      <div key={p.id} className="p-4 rounded-2xl bg-white border border-slate-200 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-mono-tabular font-bold text-slate-950">{p.orderNumber}</p>
                          <p className="text-slate-500">
                            {p.gateway.toUpperCase()} · {new Date(p.createdAt).toLocaleString('en-IN')}
                          </p>
                        </div>
                        <div className="text-right tabular-nums">
                          <p className="font-display font-bold text-sm text-slate-950">
                            ₹{p.amount.toLocaleString('en-IN')}
                          </p>
                          <p className="uppercase text-[11px] font-bold text-emerald-700">
                            {p.status.replace(/_/g, ' ')}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* TRACK ORDER matching Reference Screen #9 */}
              {section === 'track' && (
                <div className="space-y-5">
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={trackInput}
                        onChange={(e) => setTrackInput(e.target.value)}
                        placeholder="Enter Order Number (e.g. KP-2026-123456)"
                        className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-mono-tabular uppercase focus:border-red-600 focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleTrackLookup(trackInput)}
                      className="px-5 py-2.5 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 transition-colors"
                    >
                      Track
                    </button>
                  </div>

                  {trackErr && <p className="text-xs text-red-600">{trackErr}</p>}

                  {trackedOrder && (
                    <div className="p-5 rounded-2xl bg-white border border-slate-200 space-y-5">
                      <div className="flex items-start justify-between gap-2 pb-4 border-b border-slate-100">
                        <div>
                          <p className="font-mono-tabular font-bold text-base text-slate-950">
                            Order #{trackedOrder.orderNumber}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {new Date(trackedOrder.createdAt).toLocaleDateString('en-IN')} · {trackedOrder.items.length} item(s)
                          </p>
                        </div>
                        <span className="text-xs font-bold uppercase text-emerald-700 bg-emerald-100 px-3 py-1 rounded-full">
                          {trackedOrder.status.replace(/_/g, ' ')}
                        </span>
                      </div>

                      {/* Vertical Green Checkmark Progress Timeline */}
                      <div className="relative pl-1 space-y-4">
                        {ORDER_STEPS.map((st, idx) => {
                          const currentIdx = Math.max(0, getStepIndex(trackedOrder.status));
                          const completed = currentIdx >= idx;
                          const isLast = idx === ORDER_STEPS.length - 1;
                          return (
                            <div key={st.key} className="flex items-start gap-3.5 relative">
                              {!isLast && (
                                <span
                                  className={`absolute left-[11px] top-6 w-0.5 h-6 ${
                                    currentIdx > idx ? 'bg-emerald-600' : 'bg-slate-200'
                                  }`}
                                />
                              )}
                              <div
                                className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 z-10 ${
                                  completed ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-400'
                                }`}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </div>
                              <div className="pt-0.5">
                                <span className={`text-xs font-bold block ${completed ? 'text-slate-950' : 'text-slate-400'}`}>
                                  {st.label}
                                </span>
                                {idx === currentIdx && (
                                  <span className="text-[11px] text-emerald-700 font-medium">Current Stage</span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Delivery Partner Card matching Screen #9 */}
                      <div className="p-4 rounded-2xl bg-[#F5F6F8] border border-slate-200 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0">
                            <Truck className="w-5 h-5" />
                          </div>
                          <div>
                            <p className="text-[11px] text-slate-500">Delivery Partner</p>
                            <p className="text-sm font-bold text-slate-950">
                              {trackedOrder.deliveryPartner || 'Klassy Express'}
                            </p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-[11px] text-slate-500">Tracking ID</p>
                          <p className="font-mono-tabular text-xs font-semibold text-slate-900">
                            {trackedOrder.trackingCode || 'Pending dispatch'}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* CHANGE PASSWORD */}
              {section === 'password' && (
                <form onSubmit={handleChangePassword} className="max-w-md bg-white p-6 rounded-2xl border border-slate-200/80 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Current Password</label>
                    <input
                      type="password"
                      required
                      value={currPass}
                      onChange={(e) => setCurrPass(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:border-red-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">New Password</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={newPass}
                      onChange={(e) => setNewPass(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:border-red-600 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-xl bg-[#0D0E12] text-white text-xs font-semibold hover:bg-red-600 transition-colors"
                  >
                    Update Password
                  </button>
                  {passMsg && <p className="text-xs font-semibold text-slate-800">{passMsg}</p>}
                </form>
              )}
            </div>
          </div>
        </div>
      </div>

      {docModal && (
        <InvoiceDocumentModal
          invoice={docModal.invoice}
          challan={docModal.challan}
          receipt={docModal.receipt}
          billingSettings={docModal.billingSettings}
          initialDoc={docModal.initialDoc}
          onClose={() => setDocModal(null)}
        />
      )}
    </div>
  );
};
