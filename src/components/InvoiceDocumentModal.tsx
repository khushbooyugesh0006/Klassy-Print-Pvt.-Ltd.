import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, FileText, Printer, ReceiptText, Truck, X } from 'lucide-react';
import type {
  BillingAddress,
  BillingDocType,
  BillingSettings,
  CustomerInvoiceDoc,
  DeliveryChallanDoc,
  PaymentReceiptDoc,
} from '../types.ts';
import { downloadChallanPdf, downloadInvoicePdf, downloadReceiptPdf } from '../utils/invoicePdf.ts';
import { useBrand } from '../context/BrandContext.tsx';
import { KlassyLogo } from './KlassyLogo.tsx';

interface InvoiceDocumentModalProps {
  invoice?: CustomerInvoiceDoc | null;
  challan?: DeliveryChallanDoc | null;
  receipt?: PaymentReceiptDoc | null;
  billingSettings?: Partial<BillingSettings> | null;
  initialDoc?: BillingDocType;
  onClose: () => void;
}

function formatInr(val: number): string {
  const num = Number(val || 0);
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatLabel(raw: string): string {
  return String(raw || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

function renderAddressLines(addr?: BillingAddress): string[] {
  if (!addr) return [];
  const lines: string[] = [];
  if (addr.line1) lines.push(addr.line1);
  if (addr.line2) lines.push(addr.line2);
  const cityState = [addr.city, addr.state].filter(Boolean).join(', ');
  const tail = [cityState, addr.pincode ? `- ${addr.pincode}` : ''].filter(Boolean).join(' ');
  if (tail) lines.push(tail);
  return lines;
}

function resolveShop(settings?: Partial<BillingSettings> | null, snapshot?: Partial<BillingSettings>) {
  return {
    shopName: settings?.shopName || snapshot?.shopName || 'Klassy Print',
    tagline: settings?.tagline || snapshot?.tagline || 'Personalized Printing & Custom Gifts Studio',
    ownerName: settings?.ownerName || snapshot?.ownerName || 'Khushboo Gupta',
    contactPhone: settings?.contactPhone || snapshot?.contactPhone || '+91 92960 42661',
    contactEmail: settings?.contactEmail || snapshot?.contactEmail || 'support@klassyprint.in',
    shopAddress: settings?.shopAddress || snapshot?.shopAddress || '',
    gstNumber: settings?.gstNumber || snapshot?.gstNumber || '',
    termsText:
      settings?.termsText ||
      snapshot?.termsText ||
      'Thank you for shopping with Klassy Print. Personalized items are crafted to order after quality inspection.',
    logoUrl: settings?.logoUrl || snapshot?.logoUrl || '',
    signatureUrl: settings?.signatureUrl || snapshot?.signatureUrl || '',
    stampUrl: settings?.stampUrl || snapshot?.stampUrl || '',
  };
}

export const InvoiceDocumentModal: React.FC<InvoiceDocumentModalProps> = ({
  invoice,
  challan,
  receipt,
  billingSettings,
  initialDoc,
  onClose,
}) => {
  const { brand, getLogoUrl } = useBrand();
  const centralInvoiceLogo = getLogoUrl('invoice');
  const mergedBillingSettings = {
    ...billingSettings,
    shopName: billingSettings?.shopName || brand.brandName,
    tagline: billingSettings?.tagline || brand.brandTagline,
    logoUrl: centralInvoiceLogo || billingSettings?.logoUrl || '',
  };

  const pickFirstAvailable = (): BillingDocType => {
    if (initialDoc === 'invoice' && invoice) return 'invoice';
    if (initialDoc === 'challan' && challan) return 'challan';
    if (initialDoc === 'receipt' && receipt) return 'receipt';
    if (invoice) return 'invoice';
    if (challan) return 'challan';
    return 'receipt';
  };

  const [activeDoc, setActiveDoc] = useState<BillingDocType>(pickFirstAvailable);
  const [pdfBusy, setPdfBusy] = useState(false);

  useEffect(() => {
    const cleanup = () => document.body.classList.remove('kp-printing-doc');
    window.addEventListener('afterprint', cleanup);
    return () => {
      window.removeEventListener('afterprint', cleanup);
      cleanup();
    };
  }, []);

  const handlePrint = () => {
    document.body.classList.add('kp-printing-doc');
    setTimeout(() => {
      window.print();
      setTimeout(() => document.body.classList.remove('kp-printing-doc'), 400);
    }, 60);
  };

  const handleDownloadPdf = async () => {
    setPdfBusy(true);
    try {
      if (activeDoc === 'invoice' && invoice) {
        await downloadInvoicePdf(invoice, mergedBillingSettings);
      } else if (activeDoc === 'challan' && challan) {
        await downloadChallanPdf(challan, mergedBillingSettings);
      } else if (activeDoc === 'receipt' && receipt) {
        await downloadReceiptPdf(receipt, mergedBillingSettings);
      }
    } finally {
      setPdfBusy(false);
    }
  };

  const tabs: Array<{ id: BillingDocType; label: string; icon: React.ReactNode; show: boolean }> = [
    { id: 'invoice', label: 'Customer Invoice', icon: <FileText className="w-3.5 h-3.5" />, show: Boolean(invoice) },
    { id: 'challan', label: 'Delivery Challan', icon: <Truck className="w-3.5 h-3.5" />, show: Boolean(challan) },
    { id: 'receipt', label: 'Payment Receipt', icon: <ReceiptText className="w-3.5 h-3.5" />, show: Boolean(receipt) },
  ];

  const renderShopLogo = (logoUrl: string, darkBg: boolean) => {
    const effective = centralInvoiceLogo || logoUrl;
    if (effective) {
      return (
        <img
          src={effective}
          alt={brand.brandName}
          referrerPolicy="no-referrer"
          className="w-12 h-12 rounded-xl object-contain bg-white p-1 border border-blue-200/60"
        />
      );
    }
    return (
      <div className={darkBg ? 'bg-white rounded-xl px-2.5 py-2 inline-flex items-center' : ''}>
        <KlassyLogo variant="dark" context="invoice" size="sm" showWordmark={false} disableAutoSize />
      </div>
    );
  };

  return (
    <div
      className="kp-print-portal fixed inset-0 z-[80] bg-slate-950/75 backdrop-blur-sm flex flex-col overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="A4 Invoice Document Viewer"
    >
      {/* Top Toolbar (Hidden when printing) */}
      <div className="kp-no-print sticky top-0 z-10 bg-[#0F172A] text-white border-b border-blue-900/60 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {tabs
            .filter((t) => t.show)
            .map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveDoc(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  activeDoc === t.id
                    ? 'bg-blue-600 text-white'
                    : 'bg-white/10 text-slate-200 hover:bg-white/20'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={pdfBusy}
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{pdfBusy ? 'Generating PDF...' : 'Download A4 PDF'}</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-slate-900 hover:bg-slate-100 text-xs font-semibold"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print A4</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close document preview"
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Document Canvas */}
      <div className="flex-1 p-3 sm:p-6 md:p-8 flex justify-center items-start">
        {/* ================= A. CUSTOMER INVOICE (Royal Blue & White) ================= */}
        {activeDoc === 'invoice' && invoice && (() => {
          const shop = resolveShop(billingSettings, invoice.shopSnapshot);
          const addrLines = renderAddressLines(invoice.customerAddress);
          return (
            <article
              className="kp-a4-sheet w-full max-w-[210mm] min-h-[297mm] bg-white text-slate-900 shadow-2xl rounded-lg overflow-hidden border flex flex-col justify-between"
              style={{ borderColor: '#DBEAFE' }}
            >
              <div>
                {/* Royal Blue Gradient Banner */}
                <div
                  className="px-6 sm:px-8 py-6 flex flex-wrap items-start justify-between gap-4 text-white"
                  style={{ background: 'linear-gradient(135deg, #1E3A8A 0%, #1D4ED8 100%)', borderBottom: '4px solid #60A5FA' }}
                >
                  <div className="flex items-start gap-3.5">
                    {renderShopLogo(shop.logoUrl, true)}
                    <div>
                      <h2 className="font-display font-bold text-xl sm:text-2xl tracking-tight text-white">
                        {shop.shopName.toUpperCase()}
                      </h2>
                      <p className="text-xs text-blue-100 mt-0.5">{shop.tagline}</p>
                      <p className="text-[11px] text-blue-200 mt-1">Owner: {shop.ownerName}</p>
                    </div>
                  </div>
                  <div className="text-left sm:text-right">
                    <p className="text-lg sm:text-xl font-display font-extrabold tracking-wide text-white">
                      CUSTOMER INVOICE
                    </p>
                    <p className="text-xs font-mono-tabular text-blue-100 mt-1">
                      Invoice No: <strong>{invoice.invoiceNumber}</strong>
                    </p>
                    <p className="text-xs text-blue-100">Date: {invoice.invoiceDate}</p>
                    <p className="text-xs font-mono-tabular text-blue-200">Order ID: {invoice.orderNumber}</p>
                  </div>
                </div>

                <div className="p-6 sm:p-8 space-y-6">
                  {/* Bill To & Seller Boxes */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl border" style={{ backgroundColor: '#F8FAFC', borderColor: '#CBD5E1' }}>
                      <p className="text-[10px] font-bold tracking-wider uppercase" style={{ color: '#1D4ED8' }}>
                        Billed To Customer
                      </p>
                      <p className="font-bold text-base text-slate-900 mt-1">{invoice.customerName}</p>
                      <p className="text-xs font-mono-tabular text-slate-700 mt-0.5">Mobile: {invoice.customerMobile}</p>
                      <div className="text-xs text-slate-600 mt-1.5 space-y-0.5">
                        {addrLines.map((ln, idx) => (
                          <p key={idx}>{ln}</p>
                        ))}
                      </div>
                    </div>

                    <div className="p-4 rounded-xl border" style={{ backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }}>
                      <p className="text-[10px] font-bold tracking-wider uppercase" style={{ color: '#1D4ED8' }}>
                        Shop & Payment Details
                      </p>
                      <p className="text-xs text-slate-800 mt-1.5">
                        <strong>{shop.shopName}</strong>
                      </p>
                      <p className="text-xs text-slate-700 mt-0.5">Phone: {shop.contactPhone}</p>
                      <p className="text-xs text-slate-700">Email: {shop.contactEmail}</p>
                      {shop.gstNumber && <p className="text-xs font-mono-tabular text-slate-700">GSTIN: {shop.gstNumber}</p>}
                      {shop.shopAddress && <p className="text-xs text-slate-600 mt-0.5">{shop.shopAddress}</p>}
                      <div className="mt-2 pt-2 border-t flex flex-wrap items-center gap-2 text-xs" style={{ borderColor: '#BFDBFE' }}>
                        <span className="font-semibold" style={{ color: '#1E3A8A' }}>
                          {invoice.paymentMethod.toUpperCase()}
                        </span>
                        <span
                          className="px-2 py-0.5 rounded font-bold text-[10px] uppercase"
                          style={{
                            backgroundColor: invoice.paymentStatus === 'paid' ? '#DCFCE7' : '#FEF3C7',
                            color: invoice.paymentStatus === 'paid' ? '#166534' : '#92400E',
                          }}
                        >
                          {formatLabel(invoice.paymentStatus)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Product Items Table WITH Product Images */}
                  <div className="overflow-x-auto rounded-xl border" style={{ borderColor: '#DBEAFE' }}>
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr style={{ backgroundColor: '#1E3A8A', color: '#FFFFFF' }}>
                          <th className="py-2.5 px-3 font-semibold w-8">#</th>
                          <th className="py-2.5 px-3 font-semibold">Product</th>
                          <th className="py-2.5 px-3 font-semibold text-center w-16">Qty</th>
                          <th className="py-2.5 px-3 font-semibold text-right w-24">Price</th>
                          <th className="py-2.5 px-3 font-semibold text-right w-28">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {invoice.items.map((it, idx) => (
                          <tr
                            key={idx}
                            style={{
                              backgroundColor: idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF',
                              borderBottom: '1px solid #E2E8F0',
                            }}
                          >
                            <td className="py-3 px-3 text-slate-500">{idx + 1}</td>
                            <td className="py-3 px-3">
                              <div className="flex items-center gap-3">
                                <img
                                  src={it.imageUrl}
                                  alt={it.productName}
                                  referrerPolicy="no-referrer"
                                  className="w-11 h-11 rounded-lg object-cover border shrink-0 bg-slate-50"
                                  style={{ borderColor: '#CBD5E1' }}
                                />
                                <div className="min-w-0">
                                  <p className="font-semibold text-slate-900">{it.productName}</p>
                                  {it.sku && <p className="text-[10px] font-mono-tabular text-slate-500">SKU: {it.sku}</p>}
                                  {it.customText && (
                                    <p className="text-[10px] text-blue-700">Custom: “{it.customText}”</p>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-3 text-center font-bold text-slate-900">{it.quantity}</td>
                            <td className="py-3 px-3 text-right font-mono-tabular text-slate-700">
                              {formatInr(it.unitPrice)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono-tabular font-bold text-slate-900">
                              {formatInr(it.unitPrice * it.quantity)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Terms + Totals */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-start">
                    <div className="sm:col-span-7 space-y-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#1D4ED8' }}>
                        Notes & Terms
                      </p>
                      {invoice.notes && <p className="text-xs text-slate-800 whitespace-pre-line">{invoice.notes}</p>}
                      <p className="text-[11px] text-slate-500 leading-relaxed">{shop.termsText}</p>
                    </div>
                    <div
                      className="sm:col-span-5 rounded-xl border p-4 space-y-2 text-xs"
                      style={{ backgroundColor: '#F8FAFC', borderColor: '#CBD5E1' }}
                    >
                      <div className="flex justify-between text-slate-600">
                        <span>Subtotal</span>
                        <span className="font-mono-tabular">{formatInr(invoice.subtotal)}</span>
                      </div>
                      <div className="flex justify-between" style={{ color: '#047857' }}>
                        <span>Discount{invoice.couponCode ? ` (${invoice.couponCode})` : ''}</span>
                        <span className="font-mono-tabular">- {formatInr(invoice.discountAmount)}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Shipping</span>
                        <span className="font-mono-tabular">
                          {invoice.shippingCharge > 0 ? formatInr(invoice.shippingCharge) : 'FREE'}
                        </span>
                      </div>
                      <div
                        className="mt-2 px-3 py-2.5 rounded-lg flex justify-between items-center font-bold text-sm text-white"
                        style={{ backgroundColor: '#1E3A8A' }}
                      >
                        <span>TOTAL</span>
                        <span className="font-mono-tabular">{formatInr(invoice.totalAmount)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Signature & Footer */}
              <div>
                <div className="px-6 sm:px-8 pb-6 pt-4 border-t flex items-end justify-between gap-4" style={{ borderColor: '#E2E8F0' }}>
                  <div className="text-[11px] text-slate-500">
                    <p className="font-semibold text-slate-700">{shop.shopName}</p>
                    <p>{shop.contactPhone} · {shop.contactEmail}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-slate-500 mb-2">For {shop.shopName}</p>
                    <div className="flex items-center justify-end gap-3 h-14">
                      {shop.stampUrl && (
                        <img src={shop.stampUrl} alt="Business Stamp" className="h-14 w-14 object-contain" />
                      )}
                      {shop.signatureUrl && (
                        <img src={shop.signatureUrl} alt="Authorized Signature" className="h-12 max-w-[130px] object-contain" />
                      )}
                    </div>
                    <div className="w-40 ml-auto border-t-2 pt-1 mt-1" style={{ borderColor: '#1E3A8A' }}>
                      <p className="text-xs font-bold text-slate-900">Authorized Signature</p>
                      <p className="text-[10px] text-slate-500">{shop.ownerName}</p>
                    </div>
                  </div>
                </div>
                <div className="py-2.5 px-6 text-center text-[10px] font-medium" style={{ backgroundColor: '#EFF6FF', color: '#1E3A8A' }}>
                  Thank you for ordering from {shop.shopName}. Every gift is crafted with precision and care.
                </div>
              </div>
            </article>
          );
        })()}

        {/* ================= B. DELIVERY CHALLAN (Navy Dispatch Stripe Design) ================= */}
        {activeDoc === 'challan' && challan && (() => {
          const shop = resolveShop(billingSettings, challan.shopSnapshot);
          const addrLines = renderAddressLines(challan.deliveryAddress);
          const totalQty = challan.items.reduce((s, it) => s + Number(it.quantity || 0), 0);
          return (
            <article
              className="kp-a4-sheet w-full max-w-[210mm] min-h-[297mm] bg-white text-slate-900 shadow-2xl rounded-lg overflow-hidden flex flex-col justify-between"
              style={{ borderLeft: '14px solid #0F172A', boxShadow: 'inset 3px 0 0 #38BDF8' }}
            >
              <div className="p-6 sm:p-8 space-y-6">
                {/* Header */}
                <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b-2" style={{ borderColor: '#CBD5E1' }}>
                  <div className="flex items-center gap-3.5">
                    {renderShopLogo(shop.logoUrl, false)}
                    <div>
                      <h2 className="font-display font-bold text-xl text-slate-950">{shop.shopName.toUpperCase()}</h2>
                      <p className="text-xs text-slate-500">{shop.tagline}</p>
                    </div>
                  </div>
                  <div className="px-5 py-3 rounded-xl text-white text-center" style={{ backgroundColor: '#1D4ED8' }}>
                    <p className="font-display font-extrabold text-sm tracking-wider">DELIVERY CHALLAN</p>
                    <p className="font-mono-tabular text-xs text-blue-100 mt-0.5">{challan.deliveryNumber}</p>
                  </div>
                </div>

                {/* 4-Column Dispatch Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-xl" style={{ backgroundColor: '#F1F5F9' }}>
                  <div>
                    <p className="text-[10px] font-bold uppercase" style={{ color: '#1D4ED8' }}>Order ID</p>
                    <p className="text-xs font-mono-tabular font-bold text-slate-900 mt-0.5">{challan.orderNumber}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase" style={{ color: '#1D4ED8' }}>Order Date</p>
                    <p className="text-xs font-bold text-slate-900 mt-0.5">{challan.orderDate || '-'}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase" style={{ color: '#1D4ED8' }}>Delivery Date</p>
                    <p className="text-xs font-bold text-slate-900 mt-0.5">{challan.deliveryDate || 'Pending'}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase" style={{ color: '#1D4ED8' }}>Delivery Status</p>
                    <p className="text-xs font-bold uppercase mt-0.5" style={{ color: '#0F172A' }}>
                      {formatLabel(challan.deliveryStatus)}
                    </p>
                  </div>
                </div>

                {/* Recipient & Delivery Executive */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-xl border overflow-hidden" style={{ borderColor: '#BFDBFE' }}>
                    <div className="px-4 py-2 text-[10px] font-bold uppercase tracking-wider" style={{ backgroundColor: '#EFF6FF', color: '#1E3A8A' }}>
                      Deliver To (Recipient)
                    </div>
                    <div className="p-4 space-y-1">
                      <p className="font-bold text-base text-slate-950">{challan.customerName}</p>
                      <p className="text-xs font-mono-tabular text-slate-700">Mobile: {challan.customerMobile}</p>
                      <div className="text-xs text-slate-600 pt-1 space-y-0.5">
                        {addrLines.map((ln, idx) => (
                          <p key={idx}>{ln}</p>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border overflow-hidden" style={{ borderColor: '#CBD5E1' }}>
                    <div className="px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-white" style={{ backgroundColor: '#0F172A' }}>
                      Delivery Person Details
                    </div>
                    <div className="p-4 space-y-2 text-xs text-slate-800">
                      <p>
                        <span className="text-slate-500">Name:</span>{' '}
                        <strong className="text-slate-950">{challan.deliveryPersonName || 'Not Assigned Yet'}</strong>
                      </p>
                      <p className="font-mono-tabular">
                        <span className="text-slate-500 font-sans">Mobile:</span>{' '}
                        <strong className="text-slate-950">{challan.deliveryPersonMobile || 'N/A'}</strong>
                      </p>
                      <div className="pt-2 border-t text-[11px] text-slate-500" style={{ borderColor: '#E2E8F0' }}>
                        <p>Dispatched By: {shop.shopName}</p>
                        <p>Support: {shop.contactPhone}</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Package Items Table (NO Prices) */}
                <div className="rounded-xl border overflow-hidden" style={{ borderColor: '#CBD5E1' }}>
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr style={{ backgroundColor: '#0F172A', color: '#FFFFFF' }}>
                        <th className="py-2.5 px-3 w-10">#</th>
                        <th className="py-2.5 px-3">Product Name</th>
                        <th className="py-2.5 px-3 w-32">SKU</th>
                        <th className="py-2.5 px-3 text-right w-20">Quantity</th>
                      </tr>
                    </thead>
                    <tbody>
                      {challan.items.map((it, idx) => (
                        <tr
                          key={idx}
                          style={{
                            backgroundColor: idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF',
                            borderBottom: '1px solid #E2E8F0',
                          }}
                        >
                          <td className="py-3 px-3 text-slate-500">{idx + 1}</td>
                          <td className="py-3 px-3 font-semibold text-slate-900">
                            {it.productName}
                            {it.customText && (
                              <span className="block text-[10px] font-normal text-blue-700 mt-0.5">
                                Custom Text: “{it.customText}”
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 font-mono-tabular text-slate-500">{it.sku || '-'}</td>
                          <td className="py-3 px-3 text-right font-bold text-sm" style={{ color: '#1D4ED8' }}>
                            {it.quantity}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="px-4 py-2.5 text-right text-xs font-bold" style={{ backgroundColor: '#EFF6FF', color: '#1E3A8A' }}>
                    Total Items / Quantity Dispatched: {totalQty}
                  </div>
                </div>

                {challan.notes && (
                  <div className="p-3.5 rounded-xl border text-xs text-slate-700" style={{ backgroundColor: '#F8FAFC', borderColor: '#CBD5E1' }}>
                    <span className="font-bold uppercase text-[10px] block mb-1" style={{ color: '#1D4ED8' }}>
                      Delivery Notes
                    </span>
                    {challan.notes}
                  </div>
                )}
              </div>

              {/* Dual Signature Boxes */}
              <div className="p-6 sm:p-8 pt-0 space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div className="h-28 rounded-xl border-2 border-dashed flex flex-col justify-end items-center pb-3" style={{ borderColor: '#94A3B8' }}>
                    <p className="text-xs font-bold" style={{ color: '#1E3A8A' }}>Customer Signature</p>
                    <p className="text-[10px] text-slate-500">Received parcel in good condition</p>
                  </div>
                  <div className="h-28 rounded-xl border-2 border-dashed flex flex-col justify-end items-center pb-3" style={{ borderColor: '#94A3B8' }}>
                    <p className="text-xs font-bold" style={{ color: '#1E3A8A' }}>Delivery Person Signature</p>
                    <p className="text-[10px] text-slate-500">{challan.deliveryPersonName || 'Authorized Courier'}</p>
                  </div>
                </div>
                <p className="text-center text-[10px] text-slate-500">
                  Non-Price Dispatch Challan · {shop.shopName} · {shop.contactPhone}
                </p>
              </div>
            </article>
          );
        })()}

        {/* ================= C. PAYMENT RECEIPT (Framed Official Voucher Design) ================= */}
        {activeDoc === 'receipt' && receipt && (() => {
          const shop = resolveShop(billingSettings, receipt.shopSnapshot);
          const isPaid = receipt.paymentStatus === 'paid';
          return (
            <article
              className="kp-a4-sheet w-full max-w-[210mm] min-h-[297mm] bg-white text-slate-900 shadow-2xl rounded-lg p-3 sm:p-4 flex flex-col"
            >
              <div
                className="flex-1 rounded-md p-6 sm:p-10 flex flex-col justify-between"
                style={{ border: '3px solid #1E3A8A', boxShadow: 'inset 0 0 0 4px #FFFFFF, inset 0 0 0 5.5px #93C5FD' }}
              >
                <div className="space-y-7">
                  {/* Centered Crest Header */}
                  <div className="text-center space-y-2">
                    <div className="flex justify-center">{renderShopLogo(shop.logoUrl, false)}</div>
                    <h2 className="font-display font-extrabold text-2xl tracking-wide" style={{ color: '#1E3A8A' }}>
                      {shop.shopName.toUpperCase()}
                    </h2>
                    <p className="text-xs text-slate-500">
                      {shop.tagline} · {shop.contactPhone}
                    </p>
                    <div className="pt-2">
                      <span
                        className="inline-block px-7 py-2 rounded-full text-xs sm:text-sm font-bold tracking-widest uppercase text-white"
                        style={{ backgroundColor: '#1E3A8A' }}
                      >
                        Official Payment Receipt
                      </span>
                    </div>
                  </div>

                  {/* Receipt Meta Strip */}
                  <div
                    className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 rounded-xl border text-center"
                    style={{ backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }}
                  >
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#1D4ED8' }}>
                        Receipt Number
                      </p>
                      <p className="font-mono-tabular font-bold text-sm text-slate-950 mt-0.5">{receipt.receiptNumber}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#1D4ED8' }}>
                        Order ID
                      </p>
                      <p className="font-mono-tabular font-bold text-sm text-slate-950 mt-0.5">{receipt.orderNumber}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#1D4ED8' }}>
                        Payment Date
                      </p>
                      <p className="font-bold text-sm text-slate-950 mt-0.5">{receipt.paymentDate}</p>
                    </div>
                  </div>

                  {/* Customer Info */}
                  <div className="space-y-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#1D4ED8' }}>
                      Received With Thanks From
                    </p>
                    <div className="p-5 rounded-xl border space-y-1.5" style={{ borderColor: '#CBD5E1', backgroundColor: '#FFFFFF' }}>
                      <p className="font-display font-bold text-xl text-slate-950">{receipt.customerName}</p>
                      <p className="text-xs font-mono-tabular text-slate-700">Mobile: {receipt.customerMobile}</p>
                      <p className="text-xs text-slate-700">
                        Payment Method: <strong className="uppercase">{receipt.paymentMethod}</strong>
                        {receipt.transactionRef && (
                          <span className="font-mono-tabular ml-3">Ref: {receipt.transactionRef}</span>
                        )}
                      </p>
                    </div>
                  </div>

                  {/* 3 Financial Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="p-5 rounded-xl border text-center" style={{ backgroundColor: '#F8FAFC', borderColor: '#CBD5E1' }}>
                      <p className="text-[10px] font-bold uppercase text-slate-500">Total Bill Amount</p>
                      <p className="font-display font-extrabold text-2xl text-slate-950 mt-1 tabular-nums">
                        {formatInr(receipt.totalBillAmount)}
                      </p>
                    </div>
                    <div className="p-5 rounded-xl border text-center" style={{ backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }}>
                      <p className="text-[10px] font-bold uppercase" style={{ color: '#047857' }}>Paid Amount</p>
                      <p className="font-display font-extrabold text-2xl mt-1 tabular-nums" style={{ color: '#047857' }}>
                        {formatInr(receipt.paidAmount)}
                      </p>
                    </div>
                    <div
                      className="p-5 rounded-xl border text-center"
                      style={{
                        backgroundColor: receipt.remainingBalance > 0 ? '#FEF2F2' : '#EFF6FF',
                        borderColor: receipt.remainingBalance > 0 ? '#FECACA' : '#BFDBFE',
                      }}
                    >
                      <p className="text-[10px] font-bold uppercase text-slate-600">Remaining Balance</p>
                      <p
                        className="font-display font-extrabold text-2xl mt-1 tabular-nums"
                        style={{ color: receipt.remainingBalance > 0 ? '#B91C1C' : '#1E3A8A' }}
                      >
                        {formatInr(receipt.remainingBalance)}
                      </p>
                    </div>
                  </div>

                  {/* Payment Confirmation Banner */}
                  <div
                    className="py-3.5 px-5 rounded-xl flex items-center justify-center gap-2 text-white font-bold text-sm uppercase tracking-wider"
                    style={{ backgroundColor: isPaid ? '#059669' : '#1D4ED8' }}
                  >
                    <CheckCircle2 className="w-5 h-5" />
                    <span>
                      Payment Status: {formatLabel(receipt.paymentStatus)}
                      {isPaid ? ' — Confirmed' : ''}
                    </span>
                  </div>

                  {receipt.notes && (
                    <div className="text-xs text-slate-700 px-1">
                      <span className="font-bold uppercase text-[10px] block mb-1" style={{ color: '#1D4ED8' }}>
                        Remarks
                      </span>
                      <p>{receipt.notes}</p>
                    </div>
                  )}
                </div>

                {/* Owner Stamp & Signature Footer */}
                <div className="pt-8 space-y-5">
                  <div className="pt-5 border-t flex items-end justify-between gap-4" style={{ borderColor: '#CBD5E1' }}>
                    <div className="flex items-center gap-3">
                      {shop.stampUrl ? (
                        <img src={shop.stampUrl} alt="Business Stamp" className="w-20 h-20 object-contain" />
                      ) : (
                        <div
                          className="w-20 h-20 rounded-full border-2 flex flex-col items-center justify-center text-center"
                          style={{ borderColor: '#1E3A8A', color: '#1E3A8A' }}
                        >
                          <span className="text-xs font-extrabold leading-none">{isPaid ? 'PAID' : 'VERIFIED'}</span>
                          <span className="text-[7px] font-bold uppercase mt-1 px-1">{shop.shopName}</span>
                        </div>
                      )}
                    </div>

                    <div className="text-right">
                      <div className="h-14 flex items-end justify-end">
                        {shop.signatureUrl && (
                          <img src={shop.signatureUrl} alt="Owner Signature" className="h-12 max-w-[140px] object-contain" />
                        )}
                      </div>
                      <div className="w-44 ml-auto border-t-2 pt-1 mt-1" style={{ borderColor: '#1E3A8A' }}>
                        <p className="text-xs font-bold text-slate-900">Owner Signature</p>
                        <p className="text-[11px] text-slate-500">{shop.ownerName} · {shop.shopName}</p>
                      </div>
                    </div>
                  </div>
                  <p className="text-center text-[10px] text-slate-500">
                    This is an official computer-generated payment receipt issued by {shop.shopName}.
                  </p>
                </div>
              </div>
            </article>
          );
        })()}
      </div>
    </div>
  );
};
