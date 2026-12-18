import { Schema, model, type Document, type Types } from 'mongoose';
import type { ApprovalStatus } from '@/constants/domainRules';

export interface ShopDocumentEntity extends Document {
  _id: Types.ObjectId;
  vendorId: Types.ObjectId;
  code: string;
  name: string;
  description?: string;
  categoriesSummary: string;
  addressLine: string;
  area: string;
  city: string;
  state?: string;
  pinCode: string;
  latitude: number;
  longitude: number;
  mapLink?: string;
  serviceRadiusKm: number;
  rating: number;
  reviewsCount: number;
  deliveryEtaMins: number;
  isOpen: boolean;
  approvalStatus: ApprovalStatus;
  isSuspended: boolean;
  logoUrl?: string;
  coverUrl?: string;
  imageKey: string;
  deletedAt?: Date;
}

const shopSchema = new Schema<ShopDocumentEntity>(
  {
    vendorId: { type: Schema.Types.ObjectId, ref: 'Vendor', required: true, index: true },
    code: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    description: { type: String },
    categoriesSummary: { type: String, default: 'Groceries & Staples' },
    addressLine: { type: String, required: true },
    area: { type: String, required: true },
    city: { type: String, default: 'Bengaluru' },
    state: { type: String, default: 'Karnataka' },
    pinCode: { type: String, default: '560038' },
    latitude: { type: Number, default: 12.9784 },
    longitude: { type: Number, default: 77.6408 },
    mapLink: { type: String, trim: true },
    serviceRadiusKm: { type: Number, default: 5 },
    rating: { type: Number, default: 4.8 },
    reviewsCount: { type: Number, default: 0 },
    deliveryEtaMins: { type: Number, default: 20 },
    isOpen: { type: Boolean, default: true },
    approvalStatus: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED', 'DOCS_REQUESTED'],
      default: 'PENDING',
    },
    isSuspended: { type: Boolean, default: false },
    logoUrl: { type: String },
    coverUrl: { type: String },
    imageKey: { type: String, default: 'sharmaGrocery' },
    deletedAt: { type: Date },
  },
  { timestamps: true }
);
shopSchema.index({ approvalStatus: 1, isSuspended: 1, isOpen: 1 });

export interface ShopOperatingHourDocument extends Document {
  _id: Types.ObjectId;
  shopId: Types.ObjectId;
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
  isClosed: boolean;
}

const shopOperatingHourSchema = new Schema<ShopOperatingHourDocument>(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    dayOfWeek: { type: Number, required: true },
    openTime: { type: String, required: true },
    closeTime: { type: String, required: true },
    isClosed: { type: Boolean, default: false },
  },
  { timestamps: false }
);
shopOperatingHourSchema.index({ shopId: 1, dayOfWeek: 1 }, { unique: true });

export interface ShopVerificationDocDocument extends Document {
  _id: Types.ObjectId;
  shopId: Types.ObjectId;
  title: string;
  documentType: string;
  referenceNumber: string;
  privateAssetKey: string;
  iconName: string;
  status: ApprovalStatus;
  reviewNote?: string;
}

const shopVerificationDocSchema = new Schema<ShopVerificationDocDocument>(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    title: { type: String, required: true },
    documentType: { type: String, required: true },
    referenceNumber: { type: String, required: true },
    privateAssetKey: { type: String, required: true },
    iconName: { type: String, default: 'description' },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED', 'DOCS_REQUESTED'],
      default: 'PENDING',
    },
    reviewNote: { type: String },
  },
  { timestamps: true }
);

export interface CategoryDocument extends Document {
  _id: Types.ObjectId;
  slug: string;
  name: string;
  iconName: string;
  imageUrl?: string;
  parentCategoryId?: Types.ObjectId;
  displayOrder: number;
  isActive: boolean;
}

const categorySchema = new Schema<CategoryDocument>(
  {
    slug: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    iconName: { type: String, default: 'category' },
    imageUrl: { type: String },
    parentCategoryId: { type: Schema.Types.ObjectId, ref: 'Category' },
    displayOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export interface ProductDocument extends Document {
  _id: Types.ObjectId;
  sku: string;
  shopId: Types.ObjectId;
  categoryId: Types.ObjectId;
  subcategoryName?: string;
  name: string;
  brand: string;
  description: string;
  unitLabel: string;
  packSizeLabel: string;
  mrp: number;
  sellingPrice: number;
  discountPercent: number;
  imageKey: string;
  imageUrl?: string;
  isFeaturedPopular: boolean;
  isGroupDealEligible: boolean;
  groupTargetQuantity?: number;
  groupDiscountPercent?: number;
  isActive: boolean;
  deletedAt?: Date;
}

const productSchema = new Schema<ProductDocument>(
  {
    sku: { type: String, required: true, unique: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    categoryId: { type: Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
    subcategoryName: { type: String },
    name: { type: String, required: true },
    brand: { type: String, required: true },
    description: { type: String, required: true },
    unitLabel: { type: String, required: true },
    packSizeLabel: { type: String, required: true },
    mrp: { type: Number, required: true },
    sellingPrice: { type: Number, required: true },
    discountPercent: { type: Number, default: 0 },
    imageKey: { type: String, default: 'basmatiRice' },
    imageUrl: { type: String },
    isFeaturedPopular: { type: Boolean, default: false },
    isGroupDealEligible: { type: Boolean, default: true },
    groupTargetQuantity: { type: Number, min: 1, max: 500 },
    groupDiscountPercent: { type: Number, min: 0, max: 100 },
    isActive: { type: Boolean, default: true },
    deletedAt: { type: Date },
  },
  { timestamps: true }
);
productSchema.index({ name: 'text', brand: 'text', description: 'text' });

export interface ProductPackOptionDocument extends Document {
  _id: Types.ObjectId;
  productId: Types.ObjectId;
  label: string;
  weightText: string;
  regularPrice: number;
}

const productPackOptionSchema = new Schema<ProductPackOptionDocument>({
  productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
  label: { type: String, required: true },
  weightText: { type: String, required: true },
  regularPrice: { type: Number, required: true },
});

export interface ProductImageDocument extends Document {
  _id: Types.ObjectId;
  productId: Types.ObjectId;
  imageUrl: string;
  cloudinaryPublicId?: string;
  isPrimary: boolean;
  sortOrder: number;
}

const productImageSchema = new Schema<ProductImageDocument>({
  productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
  imageUrl: { type: String, required: true },
  cloudinaryPublicId: { type: String },
  isPrimary: { type: Boolean, default: false },
  sortOrder: { type: Number, default: 0 },
});

export interface InventoryDocument extends Document {
  _id: Types.ObjectId;
  productId: Types.ObjectId;
  shopId: Types.ObjectId;
  stockCount: number;
  reservedCount: number;
  lowStockThreshold: number;
  stockUnit: string;
  isLowStock: boolean;
}

const inventorySchema = new Schema<InventoryDocument>(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true, unique: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    stockCount: { type: Number, default: 0 },
    reservedCount: { type: Number, default: 0 },
    lowStockThreshold: { type: Number, default: 10 },
    stockUnit: { type: String, default: 'units' },
    isLowStock: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export interface InventoryMovementDocument extends Document {
  _id: Types.ObjectId;
  inventoryId: Types.ObjectId;
  delta: number;
  balanceAfter: number;
  reason: string;
  referenceId?: string;
  actorUserId?: Types.ObjectId;
  createdAt: Date;
}

const inventoryMovementSchema = new Schema<InventoryMovementDocument>(
  {
    inventoryId: { type: Schema.Types.ObjectId, ref: 'Inventory', required: true, index: true },
    delta: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    reason: { type: String, required: true },
    referenceId: { type: String },
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export interface WishlistItemDocument extends Document {
  _id: Types.ObjectId;
  customerId: Types.ObjectId;
  productId: Types.ObjectId;
}

const wishlistItemSchema = new Schema<WishlistItemDocument>(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  },
  { timestamps: true }
);
wishlistItemSchema.index({ customerId: 1, productId: 1 }, { unique: true });

export interface RecentlyViewedDocument extends Document {
  _id: Types.ObjectId;
  customerId: Types.ObjectId;
  productId: Types.ObjectId;
  viewedAt: Date;
}

const recentlyViewedSchema = new Schema<RecentlyViewedDocument>({
  customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
  productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  viewedAt: { type: Date, default: Date.now },
});
recentlyViewedSchema.index({ customerId: 1, productId: 1 }, { unique: true });

export const ShopModel = model<ShopDocumentEntity>('Shop', shopSchema);
export const ShopOperatingHourModel = model<ShopOperatingHourDocument>(
  'ShopOperatingHour',
  shopOperatingHourSchema
);
export const ShopDocumentModel = model<ShopVerificationDocDocument>(
  'ShopDocument',
  shopVerificationDocSchema
);
export const CategoryModel = model<CategoryDocument>('Category', categorySchema);
export const ProductModel = model<ProductDocument>('Product', productSchema);
export const ProductPackOptionModel = model<ProductPackOptionDocument>(
  'ProductPackOption',
  productPackOptionSchema
);
export const ProductImageModel = model<ProductImageDocument>(
  'ProductImage',
  productImageSchema
);
export const InventoryModel = model<InventoryDocument>('Inventory', inventorySchema);
export const InventoryMovementModel = model<InventoryMovementDocument>(
  'InventoryMovement',
  inventoryMovementSchema
);
export const WishlistItemModel = model<WishlistItemDocument>(
  'WishlistItem',
  wishlistItemSchema
);
export const RecentlyViewedProductModel = model<RecentlyViewedDocument>(
  'RecentlyViewedProduct',
  recentlyViewedSchema
);
