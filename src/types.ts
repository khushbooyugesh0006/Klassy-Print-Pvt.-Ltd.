export interface ProductImage {
  id?: number;
  imageUrl: string;
  sortOrder: number;
  isMain: number | boolean;
  caption: string;
  storageProvider?: string;
}

export interface Product {
  id: number;
  sku: string;
  name: string;
  slug: string;
  description: string;
  categoryId: number;
  categoryName: string;
  categorySlug: string;
  sellingPrice: number;
  originalPrice: number;
  discountPercent: number;
  stockQty: number;
  status: 'active' | 'draft' | 'hidden';
  isDemo: boolean;
  rating: number;
  reviewCount: number;
  customTextEnabled: boolean;
  customPhotoEnabled: boolean;
  dimensions: string;
  material: string;
  deliveryInfo: string;
  images: ProductImage[];
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  description: string;
  sortOrder: number;
  productCount?: number;
  is_active?: number;
}

export interface Banner {
  id: number;
  title: string;
  subtitle: string;
  ctaText: string;
  targetCategory: string;
  imageUrl: string;
}

export interface CustomerSession {
  id: number;
  fullName: string;
  mobileMasked: string;
  otpVerified: boolean;
  csrfToken: string;
}

export interface IntegrationFlags {
  smsOtpConfigured: boolean;
  whatsappOtpConfigured: boolean;
  razorpayConfigured: boolean;
  phonepeConfigured: boolean;
  turnstileConfigured: boolean;
  turnstileSiteKey: string;
  r2Active?: boolean;
  adminSecretSource?: string;
}

export interface CartItem {
  cartKey: string;
  product: Product;
  quantity: number;
  customText: string;
  customImageUrl: string;
}

export interface Address {
  id: number;
  label: string;
  recipientName: string;
  mobileMasked: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  pincode: string;
  isDefault: boolean;
}

export interface OrderItemSummary {
  productId?: number;
  productName: string;
  sku: string;
  imageUrl: string;
  unitPrice: number;
  quantity: number;
  customText: string;
  customImageUrl?: string;
}

export interface CustomerOrder {
  id: number;
  orderNumber: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  subtotal: number;
  discountAmount: number;
  shippingCharge: number;
  totalAmount: number;
  couponCode: string;
  deliveryPartner: string;
  trackingCode: string;
  createdAt: string;
  updatedAt: string;
  shippingAddress: {
    label?: string;
    recipientName?: string;
    mobileMasked?: string;
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    pincode?: string;
  };
  items: OrderItemSummary[];
}

export interface PaymentRecord {
  id: number;
  orderNumber: string;
  customerName?: string;
  gateway: string;
  gatewayOrderId: string;
  gatewayPaymentId: string;
  amount: number;
  currency: string;
  status: string;
  verifiedSignature: number;
  createdAt: string;
}

export interface BillingSettings {
  shopName: string;
  tagline: string;
  ownerName: string;
  contactPhone: string;
  contactEmail: string;
  shopAddress: string;
  gstNumber: string;
  invoicePrefix: string;
  challanPrefix: string;
  receiptPrefix: string;
  termsText: string;
  logoUrl: string;
  signatureUrl: string;
  stampUrl: string;
  updatedAt?: string;
}

export interface BillingAddress {
  label?: string;
  recipientName?: string;
  mobile?: string;
  mobileMasked?: string;
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  pincode?: string;
}

export interface CustomerInvoiceDoc {
  id: number;
  orderId: number;
  orderNumber: string;
  invoiceNumber: string;
  invoiceDate: string;
  customerName: string;
  customerMobile: string;
  customerAddress: BillingAddress;
  items: OrderItemSummary[];
  subtotal: number;
  discountAmount: number;
  shippingCharge: number;
  totalAmount: number;
  couponCode: string;
  paymentMethod: string;
  paymentStatus: string;
  notes: string;
  shopSnapshot: Partial<BillingSettings>;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryChallanDoc {
  id: number;
  orderId: number;
  orderNumber: string;
  deliveryNumber: string;
  orderDate: string;
  deliveryDate: string;
  deliveryStatus: string;
  deliveryPersonName: string;
  deliveryPersonMobile: string;
  customerName: string;
  customerMobile: string;
  deliveryAddress: BillingAddress;
  items: OrderItemSummary[];
  notes: string;
  shopSnapshot: Partial<BillingSettings>;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentReceiptDoc {
  id: number;
  orderId: number;
  orderNumber: string;
  receiptNumber: string;
  paymentDate: string;
  customerName: string;
  customerMobile: string;
  totalBillAmount: number;
  paidAmount: number;
  remainingBalance: number;
  paymentMethod: string;
  paymentStatus: string;
  transactionRef: string;
  notes: string;
  shopSnapshot: Partial<BillingSettings>;
  createdAt: string;
  updatedAt: string;
}

export type BillingDocType = 'invoice' | 'challan' | 'receipt';

export type BrandLogoSlot =
  | 'mainLogo'
  | 'darkLogo'
  | 'lightLogo'
  | 'squareLogo'
  | 'mobileLogo'
  | 'favicon'
  | 'invoiceLogo'
  | 'adminLogo';

export type BrandLogoContext = 'dark' | 'light' | 'mobile' | 'square' | 'admin' | 'invoice' | 'favicon';

export interface BrandSettings {
  brandName: string;
  brandTagline: string;
  mainLogoUrl: string;
  darkLogoUrl: string;
  lightLogoUrl: string;
  squareLogoUrl: string;
  mobileLogoUrl: string;
  faviconUrl: string;
  invoiceLogoUrl: string;
  adminLogoUrl: string;
  showLogo: boolean;
  showWordmark: boolean;
  logoWidth: number;
  logoHeight: number;
  mobileLogoWidth: number;
  mobileLogoHeight: number;
  logoAlignment: 'left' | 'center' | 'right';
  version: number;
  updatedAt: string;
}

export type FestivalPresetKey =
  | 'happy-new-year'
  | 'makar-sankranti'
  | 'valentines-day'
  | 'holi'
  | 'eid'
  | 'raksha-bandhan'
  | 'independence-day'
  | 'janmashtami'
  | 'ganesh-chaturthi'
  | 'navratri'
  | 'dussehra'
  | 'diwali'
  | 'chhath-puja'
  | 'christmas'
  | 'custom';

export interface FestivalThemeConfig {
  bgFrom: string;
  bgVia: string;
  bgTo: string;
  accentColor: string;
  secondaryAccent: string;
  textColor: string;
  badgeText: string;
  typographyStyle: 'gold-silver' | 'classic-festive' | 'vibrant' | 'royal' | 'minimal';
}

export interface FestivalEffectsConfig {
  fireworks: boolean;
  flowers: boolean;
  confetti: boolean;
  snowfall: boolean;
  lights: boolean;
  music: boolean;
  speed: 'slow' | 'normal' | 'fast';
  intensity: 'low' | 'medium' | 'high';
}

export interface FestivalBannerItem {
  id: number;
  campaignId: number;
  title: string;
  subtitle: string;
  desktopImageUrl: string;
  mobileImageUrl: string;
  ctaText: string;
  targetLink: string;
  startAt: string | null;
  endAt: string | null;
  isVisible: boolean;
  sortOrder: number;
  createdAt?: string;
}

export type FestivalComputedState = 'live' | 'scheduled' | 'ended' | 'paused' | 'draft';

export interface FestivalCampaign {
  id: number;
  name: string;
  presetKey: FestivalPresetKey;
  headline: string;
  subtitle: string;
  offerLine: string;
  ctaText: string;
  ctaLink: string;
  theme: FestivalThemeConfig;
  effects: FestivalEffectsConfig;
  startAt: string | null;
  endAt: string | null;
  countdownTarget: string | null;
  showCountdown: boolean;
  isEnabled: boolean;
  status: 'draft' | 'published' | 'paused';
  priority: number;
  computedState?: FestivalComputedState;
  banners: FestivalBannerItem[];
  createdAt?: string;
  updatedAt?: string;
}


