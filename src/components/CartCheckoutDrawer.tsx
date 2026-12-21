import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  CreditCard,
  MapPin,
  Minus,
  Plus,
  ShoppingBag,
  Smartphone,
  Tag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { apiFetch } from '../api.ts';
import { useBrand } from '../context/BrandContext.tsx';
import type { Address, CartItem, CustomerSession, IntegrationFlags } from '../types.ts';
import { KlassyLogo } from './KlassyLogo.tsx';

interface CartCheckoutDrawerProps {
  items: CartItem[];
  customer: CustomerSession | null;
  integrations: IntegrationFlags;
  shippingCharge: number;
  freeShippingAbove: number;
  codEnabled: boolean;
  onClose: () => void;
  onUpdateQty: (cartKey: string, delta: number) => void;
  onRemoveItem: (cartKey: string) => void;
  onClearCart: () => void;
  onRequireAuth: () => void;
  onOrderComplete: (orderNumber: string) => void;
}

export const CartCheckoutDrawer: React.FC<CartCheckoutDrawerProps> = ({
  items,
  customer,
  integrations,
  shippingCharge,
  freeShippingAbove,
  codEnabled,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onRequireAuth,
  onOrderComplete,
}) => {
  const { brand } = useBrand();
  const [step, setStep] = useState<'cart' | 'shipping' | 'payment' | 'confirmed'>('cart');
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<number>(0);
  const [useNewAddress, setUseNewAddress] = useState(false);
  const [newAddr, setNewAddr] = useState({
    label: 'Home',
    recipientName: customer?.fullName || '',
    mobile: '',
    line1: '',
    line2: '',
    city: '',
    state: '',
    pincode: '',
  });

  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountAmount: number } | null>(null);
  const [couponMsg, setCouponMsg] = useState('');

  const [paymentMethod, setPaymentMethod] = useState<'cod' | 'razorpay' | 'phonepe'>(
    codEnabled ? 'cod' : 'razorpay'
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [gatewaySetupNotice, setGatewaySetupNotice] = useState<{ gateway: string; vars: string[]; msg: string } | null>(
    null
  );
  const [confirmedOrder, setConfirmedOrder] = useState<{
    orderNumber: string;
    totalAmount: number;
    paymentStatus: string;
  } | null>(null);

  const subtotal = items.reduce((sum, it) => sum + it.product.sellingPrice * it.quantity, 0);
  const discount = appliedCoupon ? appliedCoupon.discountAmount : 0;
  const netAfterDiscount = Math.max(0, subtotal - discount);
  const effectiveShipping = items.length === 0 ? 0 : netAfterDiscount >= freeShippingAbove ? 0 : shippingCharge;
  const total = netAfterDiscount + effectiveShipping;

  useEffect(() => {
    if (!customer) return;
    apiFetch<{ addresses: Address[] }>('/api/customer/addresses')
      .then((res) => {
        setAddresses(res.addresses);
        if (res.addresses.length > 0) {
          const def = res.addresses.find((a) => a.isDefault) || res.addresses[0];
          setSelectedAddressId(def.id);
          setUseNewAddress(false);
        } else {
          setUseNewAddress(true);
        }
      })
      .catch(() => setUseNewAddress(true));
  }, [customer]);

  const handleApplyCoupon = async () => {
    setCouponMsg('');
    if (!couponInput.trim()) return;
    try {
      const res = await apiFetch<{ valid: boolean; code: string; discountAmount: number; description: string }>(
        '/api/coupons/validate',
        {
          method: 'POST',
          body: JSON.stringify({ code: couponInput, subtotal }),
        }
      );
      setAppliedCoupon({ code: res.code, discountAmount: res.discountAmount });
      setCouponMsg(`Applied ${res.code} (-₹${res.discountAmount})`);
    } catch (err) {
      setAppliedCoupon(null);
      setCouponMsg(err instanceof Error ? err.message : 'Invalid coupon');
    }
  };

  const handleProceedToCheckout = () => {
    if (!customer) {
      onRequireAuth();
      return;
    }
    setError('');
    setStep('shipping');
  };

  const handlePlaceOrder = async () => {
    setError('');
    setGatewaySetupNotice(null);
    setSubmitting(true);

    const idempotencyKey = `${customer?.id || 0}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    try {
      const payload: Record<string, unknown> = {
        items: items.map((it) => ({
          productId: it.product.id,
          quantity: it.quantity,
          customText: it.customText,
          customImageUrl: it.customImageUrl,
        })),
        couponCode: appliedCoupon?.code || '',
        paymentMethod,
        idempotencyKey,
      };

      if (useNewAddress || selectedAddressId === 0) {
        payload.address = newAddr;
      } else {
        payload.addressId = selectedAddressId;
      }

      const res = await apiFetch<{
        gateway?: string;
        order?: { orderNumber: string; totalAmount: number; paymentStatus: string };
        razorpayOrderId?: string;
        keyId?: string;
        amountPaise?: number;
        orderNumber?: string;
        totalAmount?: number;
        redirectUrl?: string;
      }>('/api/orders/checkout', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (res.gateway === 'cod' && res.order) {
        setConfirmedOrder(res.order);
        setStep('confirmed');
        onClearCart();
        onOrderComplete(res.order.orderNumber);
      } else if (res.gateway === 'phonepe' && res.redirectUrl) {
        window.location.href = res.redirectUrl;
      } else if (res.gateway === 'razorpay' && res.razorpayOrderId) {
        const win = window as unknown as {
          Razorpay?: new (opts: Record<string, unknown>) => { open: () => void };
        };
        if (!win.Razorpay) {
          await new Promise<void>((resolve, reject) => {
            const s = document.createElement('script');
            s.src = 'https://checkout.razorpay.com/v1/checkout.js';
            s.onload = () => resolve();
            s.onerror = () => reject(new Error('Failed to load Razorpay Checkout SDK.'));
            document.body.appendChild(s);
          });
        }
        const rzp = new win.Razorpay!({
          key: res.keyId,
          amount: res.amountPaise,
          currency: 'INR',
          name: 'Klassy Print',
          description: `Order ${res.orderNumber}`,
          order_id: res.razorpayOrderId,
          handler: async (resp: {
            razorpay_order_id: string;
            razorpay_payment_id: string;
            razorpay_signature: string;
          }) => {
            const verified = await apiFetch<{
              verified: boolean;
              order: { orderNumber: string; totalAmount: number; paymentStatus: string };
            }>('/api/payments/razorpay/verify', {
              method: 'POST',
              body: JSON.stringify(resp),
            });
            if (verified.verified) {
              setConfirmedOrder(verified.order);
              setStep('confirmed');
              onClearCart();
              onOrderComplete(verified.order.orderNumber);
            }
          },
        });
        rzp.open();
      }
    } catch (err) {
      const e = err as Error & { payload?: { configured?: boolean; gateway?: string; requiredVars?: string[] } };
      if (e.payload && e.payload.configured === false) {
        setGatewaySetupNotice({
          gateway: String(e.payload.gateway || paymentMethod),
          vars: e.payload.requiredVars || [],
          msg: e.message,
        });
      } else {
        setError(e.message || 'Unable to place order.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const selectedSavedAddress = addresses.find((a) => a.id === selectedAddressId);
  const addressPreviewLine =
    !useNewAddress && selectedSavedAddress
      ? `${selectedSavedAddress.line1}, ${selectedSavedAddress.city}, ${selectedSavedAddress.state} ${selectedSavedAddress.pincode}`
      : newAddr.line1
      ? `${newAddr.line1}, ${newAddr.city}, ${newAddr.state} ${newAddr.pincode}`
      : 'Select delivery address';

  const stepIndex = step === 'shipping' ? 1 : step === 'payment' ? 2 : 3;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex justify-end" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg bg-[#F5F6F8] h-full flex flex-col shadow-2xl">
        {/* Drawer Header matching Reference Screens #7 & #8 */}
        <div className="px-5 py-4 bg-white border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {step !== 'cart' && step !== 'confirmed' ? (
              <button
                type="button"
                onClick={() => setStep(step === 'payment' ? 'shipping' : 'cart')}
                className="p-2 rounded-xl bg-[#F5F6F8] hover:bg-[#0D0E12] hover:text-white text-slate-800 transition-colors"
                aria-label="Go back"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <KlassyLogo variant="dark" context="light" size="sm" showWordmark={false} disableAutoSize />
            )}
            <h2 className="font-display font-bold text-lg text-[#0A0B0E]">
              {step === 'cart'
                ? `My Cart (${items.reduce((s, i) => s + i.quantity, 0)})`
                : step === 'shipping' || step === 'payment'
                ? 'Checkout'
                : 'Order Confirmed'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-slate-100 text-slate-600"
            aria-label="Close cart drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Screen #8 Visual 1-2-3 Circular Checkout Stepper */}
        {(step === 'shipping' || step === 'payment' || step === 'confirmed') && (
          <div className="px-6 py-4 bg-white border-b border-slate-200">
            <div className="flex items-center justify-between max-w-xs mx-auto">
              {[
                { num: 1, label: 'Shipping' },
                { num: 2, label: 'Payment' },
                { num: 3, label: 'Confirm' },
              ].map((s, idx) => {
                const isDone = stepIndex > s.num || step === 'confirmed';
                const isActive = stepIndex === s.num && step !== 'confirmed';
                return (
                  <React.Fragment key={s.num}>
                    <div className="flex flex-col items-center gap-1">
                      <span
                        className={`w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center transition-colors ${
                          isDone
                            ? 'bg-emerald-600 text-white'
                            : isActive
                            ? 'bg-red-600 text-white'
                            : 'bg-slate-200 text-slate-500'
                        }`}
                      >
                        {isDone ? <Check className="w-3.5 h-3.5" /> : s.num}
                      </span>
                      <span
                        className={`text-[11px] font-semibold ${
                          isActive ? 'text-slate-950' : isDone ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {s.label}
                      </span>
                    </div>
                    {idx < 2 && (
                      <div
                        className={`flex-1 h-0.5 mx-2 mb-4 ${
                          stepIndex > s.num ? 'bg-emerald-600' : 'bg-slate-200'
                        }`}
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        )}

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {gatewaySetupNotice && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
              <p className="font-semibold">
                {gatewaySetupNotice.gateway.toUpperCase()} credentials not configured
              </p>
              <p>{gatewaySetupNotice.msg}</p>
              <p className="font-mono-tabular text-[11px] bg-white/80 p-2 rounded-lg border border-amber-200">
                Required server secrets: {gatewaySetupNotice.vars.join(', ')}
              </p>
              <p className="text-amber-800">
                Please select Cash on Delivery or configure these keys in your server environment / Cloudflare Secrets.
              </p>
            </div>
          )}

          {/* STEP 1: CART */}
          {step === 'cart' && (
            <>
              {items.length === 0 ? (
                <div className="py-16 text-center space-y-3 bg-white rounded-3xl border border-slate-200/80 p-6">
                  <div className="w-14 h-14 rounded-2xl bg-[#F5F6F8] mx-auto flex items-center justify-center text-slate-400">
                    <ShoppingBag className="w-7 h-7" />
                  </div>
                  <p className="font-display font-bold text-base text-slate-950">Your cart is empty</p>
                  <p className="text-xs text-slate-500 max-w-xs mx-auto">
                    Explore personalized photo frames, magic mugs, cushions, and gift hampers to begin customizing.
                  </p>
                </div>
              ) : (
                <>
                  <div className="space-y-3">
                    {items.map((item) => (
                      <div
                        key={item.cartKey}
                        className="flex gap-3 p-3.5 rounded-2xl border border-slate-200/80 bg-white shadow-xs"
                      >
                        <img
                          src={item.product.images[0]?.imageUrl}
                          alt={item.product.name}
                          referrerPolicy="no-referrer"
                          className="w-20 h-20 rounded-xl object-cover bg-[#F4F5F8] shrink-0"
                        />
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-semibold text-sm text-slate-950 line-clamp-1">
                              {item.product.name}
                            </p>
                            <button
                              type="button"
                              onClick={() => onRemoveItem(item.cartKey)}
                              className="text-slate-400 hover:text-red-600 p-1"
                              aria-label="Remove item"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          {item.customText && (
                            <p className="text-[11px] text-slate-600 truncate">
                              Custom text: “{item.customText}”
                            </p>
                          )}
                          {item.customImageUrl && (
                            <p className="text-[11px] text-emerald-700 font-semibold">Custom photo attached</p>
                          )}
                          <div className="flex items-center justify-between pt-1.5">
                            <span className="font-display font-bold text-sm text-[#0A0B0E] tabular-nums">
                              ₹{(item.product.sellingPrice * item.quantity).toLocaleString('en-IN')}
                            </span>
                            <div className="inline-flex items-center border border-slate-200 rounded-xl bg-[#F5F6F8]">
                              <button
                                type="button"
                                onClick={() => onUpdateQty(item.cartKey, -1)}
                                className="p-1.5 text-slate-700 hover:text-red-600"
                                aria-label="Decrease quantity"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="px-2.5 text-xs font-mono-tabular font-bold">{item.quantity}</span>
                              <button
                                type="button"
                                onClick={() => onUpdateQty(item.cartKey, 1)}
                                className="p-1.5 text-slate-700 hover:text-red-600"
                                aria-label="Increase quantity"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Coupon Box */}
                  <div className="p-4 rounded-2xl bg-white border border-slate-200/80 space-y-2.5">
                    <label className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-red-600" />
                      Apply Promo Coupon (KLASSY10 or GIFT150)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value)}
                        placeholder="Enter coupon code"
                        className="flex-1 px-3 py-2 rounded-xl bg-[#F5F6F8] border border-slate-200 text-xs uppercase font-mono-tabular focus:bg-white focus:outline-none focus:border-red-600"
                      />
                      <button
                        type="button"
                        onClick={handleApplyCoupon}
                        className="px-4 py-2 rounded-xl bg-[#0D0E12] text-white text-xs font-semibold hover:bg-red-600 transition-colors"
                      >
                        Apply
                      </button>
                    </div>
                    {couponMsg && (
                      <p className={`text-xs font-medium ${appliedCoupon ? 'text-emerald-700' : 'text-red-600'}`}>
                        {couponMsg}
                      </p>
                    )}
                  </div>
                </>
              )}
            </>
          )}

          {/* STEP 2: SHIPPING */}
          {step === 'shipping' && (
            <div className="space-y-4">
              {addresses.length > 0 && (
                <div className="space-y-2.5 bg-white p-4 rounded-2xl border border-slate-200/80">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-950">Shipping Address</span>
                    <button
                      type="button"
                      onClick={() => setUseNewAddress((v) => !v)}
                      className="text-xs font-bold text-red-600 hover:underline"
                    >
                      {useNewAddress ? 'Use saved address' : '+ New address'}
                    </button>
                  </div>

                  {!useNewAddress &&
                    addresses.map((addr) => (
                      <label
                        key={addr.id}
                        className={`flex items-start gap-3 p-3.5 rounded-2xl border cursor-pointer transition-colors ${
                          selectedAddressId === addr.id
                            ? 'border-red-600 bg-red-50/40'
                            : 'border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <input
                          type="radio"
                          name="savedAddr"
                          checked={selectedAddressId === addr.id}
                          onChange={() => setSelectedAddressId(addr.id)}
                          className="mt-1 accent-red-600"
                        />
                        <div className="text-xs space-y-0.5">
                          <p className="font-bold text-slate-950">
                            {addr.recipientName} · {addr.label}
                          </p>
                          <p className="text-slate-600">
                            {addr.line1}
                            {addr.line2 ? `, ${addr.line2}` : ''}, {addr.city}, {addr.state} — {addr.pincode}
                          </p>
                          <p className="text-slate-500 font-mono-tabular">{addr.mobileMasked}</p>
                        </div>
                      </label>
                    ))}
                </div>
              )}

              {(useNewAddress || addresses.length === 0) && (
                <div className="space-y-3 p-4 rounded-2xl border border-slate-200 bg-white">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-950">
                    <MapPin className="w-4 h-4 text-red-600" />
                    <span>Delivery Address Details</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      placeholder="Recipient full name"
                      value={newAddr.recipientName}
                      onChange={(e) => setNewAddr({ ...newAddr, recipientName: e.target.value })}
                      className="col-span-2 px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-[#F5F6F8] focus:bg-white focus:outline-none focus:border-red-600"
                    />
                    <input
                      type="tel"
                      placeholder="10-digit mobile"
                      value={newAddr.mobile}
                      onChange={(e) => setNewAddr({ ...newAddr, mobile: e.target.value })}
                      className="col-span-2 px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-[#F5F6F8] focus:bg-white focus:outline-none focus:border-red-600 font-mono-tabular"
                    />
                    <input
                      type="text"
                      placeholder="House / Flat / Street Address"
                      value={newAddr.line1}
                      onChange={(e) => setNewAddr({ ...newAddr, line1: e.target.value })}
                      className="col-span-2 px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-[#F5F6F8] focus:bg-white focus:outline-none focus:border-red-600"
                    />
                    <input
                      type="text"
                      placeholder="Landmark (optional)"
                      value={newAddr.line2}
                      onChange={(e) => setNewAddr({ ...newAddr, line2: e.target.value })}
                      className="col-span-2 px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-[#F5F6F8] focus:bg-white focus:outline-none focus:border-red-600"
                    />
                    <input
                      type="text"
                      placeholder="City"
                      value={newAddr.city}
                      onChange={(e) => setNewAddr({ ...newAddr, city: e.target.value })}
                      className="px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-[#F5F6F8] focus:bg-white focus:outline-none focus:border-red-600"
                    />
                    <input
                      type="text"
                      placeholder="State"
                      value={newAddr.state}
                      onChange={(e) => setNewAddr({ ...newAddr, state: e.target.value })}
                      className="px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-[#F5F6F8] focus:bg-white focus:outline-none focus:border-red-600"
                    />
                    <input
                      type="text"
                      placeholder="6-digit PIN Code"
                      maxLength={6}
                      value={newAddr.pincode}
                      onChange={(e) => setNewAddr({ ...newAddr, pincode: e.target.value })}
                      className="col-span-2 px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-[#F5F6F8] focus:bg-white focus:outline-none focus:border-red-600 font-mono-tabular"
                    />
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  if (
                    (useNewAddress || selectedAddressId === 0) &&
                    (!newAddr.recipientName || !newAddr.mobile || !newAddr.line1 || !newAddr.city || !newAddr.state || !/^\d{6}$/.test(newAddr.pincode))
                  ) {
                    setError('Please complete all required delivery address fields with a valid 6-digit PIN.');
                    return;
                  }
                  setError('');
                  setStep('payment');
                }}
                className="w-full py-3.5 rounded-full bg-[#0D0E12] text-white text-sm font-bold hover:bg-red-600 transition-colors inline-flex items-center justify-center gap-2"
              >
                <span>Continue to Payment</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* STEP 3: PAYMENT METHOD matching Screen #8 */}
          {step === 'payment' && (
            <div className="space-y-4">
              {/* Shipping Address Summary Card with Change > link */}
              <div className="p-4 rounded-2xl bg-white border border-slate-200/80 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-950">Shipping Address</span>
                  <button
                    type="button"
                    onClick={() => setStep('shipping')}
                    className="font-bold text-red-600 hover:underline"
                  >
                    Change &gt;
                  </button>
                </div>
                <div className="flex items-start gap-2.5 text-xs text-slate-600">
                  <MapPin className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{addressPreviewLine}</span>
                </div>
              </div>

              <div className="space-y-2.5">
                <p className="text-xs font-bold text-slate-950 px-1">Payment Method</p>

                {codEnabled && (
                  <label
                    className={`flex items-center justify-between p-4 rounded-2xl border bg-white cursor-pointer transition-colors ${
                      paymentMethod === 'cod' ? 'border-red-600 ring-2 ring-red-600/15' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="payMethod"
                        checked={paymentMethod === 'cod'}
                        onChange={() => setPaymentMethod('cod')}
                        className="accent-red-600"
                      />
                      <Truck className="w-5 h-5 text-slate-800" />
                      <div>
                        <p className="text-sm font-bold text-slate-950">Cash on Delivery</p>
                        <p className="text-[11px] text-slate-500">Pay via cash or UPI when delivered</p>
                      </div>
                    </div>
                  </label>
                )}

                <label
                  className={`flex items-center justify-between p-4 rounded-2xl border bg-white cursor-pointer transition-colors ${
                    paymentMethod === 'razorpay' ? 'border-red-600 ring-2 ring-red-600/15' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="radio"
                      name="payMethod"
                      checked={paymentMethod === 'razorpay'}
                      onChange={() => setPaymentMethod('razorpay')}
                      className="accent-red-600"
                    />
                    <CreditCard className="w-5 h-5 text-slate-800" />
                    <div>
                      <p className="text-sm font-bold text-slate-950">Credit / Debit Card · Razorpay UPI</p>
                      <p className="text-[11px] text-slate-500">
                        {integrations.razorpayConfigured
                          ? 'Verified server-signed Razorpay checkout'
                          : 'Requires RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET'}
                      </p>
                    </div>
                  </div>
                </label>

                <label
                  className={`flex items-center justify-between p-4 rounded-2xl border bg-white cursor-pointer transition-colors ${
                    paymentMethod === 'phonepe' ? 'border-red-600 ring-2 ring-red-600/15' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="radio"
                      name="payMethod"
                      checked={paymentMethod === 'phonepe'}
                      onChange={() => setPaymentMethod('phonepe')}
                      className="accent-red-600"
                    />
                    <Smartphone className="w-5 h-5 text-slate-800" />
                    <div>
                      <p className="text-sm font-bold text-slate-950">PhonePe UPI / Wallet</p>
                      <p className="text-[11px] text-slate-500">
                        {integrations.phonepeConfigured
                          ? 'Instant PhonePe UPI & Wallet checkout'
                          : 'Requires PHONEPE_MERCHANT_ID & PHONEPE_SALT_KEY'}
                      </p>
                    </div>
                  </div>
                </label>
              </div>
            </div>
          )}

          {/* STEP 4: CONFIRMED */}
          {step === 'confirmed' && confirmedOrder && (
            <div className="py-8 text-center space-y-4 bg-white rounded-3xl p-6 border border-slate-200/80">
              <div className="flex justify-center">
                <KlassyLogo variant="dark" context="light" size="md" />
              </div>
              <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 mx-auto flex items-center justify-center">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display font-bold text-xl text-slate-950">
                  Order {confirmedOrder.orderNumber} Confirmed
                </h3>
                <p className="text-xs text-slate-600">
                  Thank you for ordering with {brand.brandName}. Your custom print order is queued for studio proof preparation.
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-[#F5F6F8] border border-slate-200 text-xs space-y-1.5 text-left">
                <div className="flex justify-between">
                  <span className="text-slate-500">Order Total</span>
                  <span className="font-bold text-slate-950 tabular-nums">
                    ₹{confirmedOrder.totalAmount.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Payment Status</span>
                  <span className="font-semibold text-slate-900 uppercase">{confirmedOrder.paymentStatus}</span>
                </div>
              </div>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `Hi ${brand.brandName}! My order ${confirmedOrder.orderNumber} (Total ₹${confirmedOrder.totalAmount.toLocaleString('en-IN')}) is placed. Please share updates.`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="block w-full py-2.5 rounded-full bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition-colors"
              >
                Save Order Update on WhatsApp
              </a>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-3 rounded-full bg-[#0D0E12] text-white text-sm font-bold hover:bg-red-600 transition-colors"
              >
                Done
              </button>
            </div>
          )}
        </div>

        {/* Sticky Order Summary Footer */}
        {items.length > 0 && step !== 'confirmed' && (
          <div className="p-5 border-t border-slate-200 bg-white space-y-3">
            <div className="space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span>₹{subtotal.toLocaleString('en-IN')}</span>
              </div>
              {discount > 0 && (
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Coupon Discount ({appliedCoupon?.code})</span>
                  <span>-₹{discount.toLocaleString('en-IN')}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>Shipping (Free ₹{freeShippingAbove}+)</span>
                <span>{effectiveShipping === 0 ? 'FREE' : `₹${effectiveShipping}`}</span>
              </div>
              <div className="flex justify-between text-base font-display font-bold text-[#0A0B0E] pt-2 border-t border-slate-200">
                <span>Total</span>
                <span>₹{total.toLocaleString('en-IN')}</span>
              </div>
            </div>

            {step === 'cart' && (
              <button
                type="button"
                onClick={handleProceedToCheckout}
                className="w-full py-3.5 rounded-full bg-red-600 text-white text-sm font-bold hover:bg-red-700 transition-colors shadow-sm"
              >
                {customer ? 'Proceed to Checkout →' : 'Sign In to Checkout →'}
              </button>
            )}

            {step === 'payment' && (
              <button
                type="button"
                disabled={submitting}
                onClick={handlePlaceOrder}
                className="w-full py-3.5 rounded-full bg-red-600 text-white text-sm font-bold hover:bg-red-700 disabled:opacity-60 transition-colors shadow-sm"
              >
                {submitting
                  ? 'Processing...'
                  : paymentMethod === 'cod'
                  ? `Pay Now (COD) · ₹${total.toLocaleString('en-IN')}`
                  : `Pay Now · ₹${total.toLocaleString('en-IN')}`}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
