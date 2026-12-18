import { type Types } from 'mongoose';
import {
  CategoryModel,
  GroupCampaignModel,
  GroupDiscountTierModel,
  InventoryModel,
  InventoryMovementModel,
  ProductModel,
  ProductPackOptionModel,
  RecentlyViewedProductModel,
  ShopModel,
} from '@/models';
import { notificationsService } from '@/modules/notifications/notifications.service';
import { ForbiddenError, NotFoundError } from '@/utils/errors';

export const productsService = {
  async listProducts(params: {
    search?: string;
    category?: string;
    shopId?: string;
    brand?: string;
    popular?: boolean;
    sort?: string;
    skip: number;
    take: number;
  }) {
    const filter: Record<string, unknown> = {
      isActive: true,
      deletedAt: { $exists: false },
    };

    if (params.shopId) {
      filter.shopId = params.shopId;
    }

    if (params.brand) {
      filter.brand = { $regex: params.brand, $options: 'i' };
    }

    if (params.popular) {
      filter.isFeaturedPopular = true;
    }

    if (params.category && params.category !== 'all') {
      const cat = await CategoryModel.findOne({ slug: params.category }).lean();
      if (cat) {
        filter.categoryId = cat._id;
      }
    }

    if (params.search) {
      filter.$or = [
        { name: { $regex: params.search, $options: 'i' } },
        { brand: { $regex: params.search, $options: 'i' } },
        { description: { $regex: params.search, $options: 'i' } },
      ];
    }

    const approvedShops = await ShopModel.find({
      approvalStatus: 'APPROVED',
      isSuspended: false,
      deletedAt: { $exists: false },
    })
      .select('_id name rating')
      .lean();
    const approvedShopMap = new Map(approvedShops.map((s) => [String(s._id), s]));

    if (!params.shopId) {
      filter.shopId = { $in: approvedShops.map((s) => s._id) };
    }

    const sortStage: Record<string, 1 | -1> =
      params.sort === 'price_asc'
        ? { sellingPrice: 1 }
        : params.sort === 'price_desc'
          ? { sellingPrice: -1 }
          : { createdAt: -1 };

    const [products, total] = await Promise.all([
      ProductModel.find(filter).sort(sortStage).skip(params.skip).limit(params.take).lean(),
      ProductModel.countDocuments(filter),
    ]);

    const inventories = await InventoryModel.find({
      productId: { $in: products.map((p) => p._id) },
    }).lean();
    const invMap = new Map(inventories.map((i) => [String(i.productId), i]));

    const items = products.map((product) => {
      const shop = approvedShopMap.get(String(product.shopId));
      const inv = invMap.get(String(product._id));
      return {
        ...product,
        id: String(product._id),
        shopName: shop?.name ?? 'Local Kirana',
        stockCount: inv?.stockCount ?? 0,
        stockUnit: inv?.stockUnit ?? product.unitLabel,
        isLowStock: inv?.isLowStock ?? false,
      };
    });

    return { items, total };
  },

  async getProductDetails(productId: string, customerId?: string) {
    const product = await ProductModel.findOne({
      _id: productId,
      deletedAt: { $exists: false },
    }).lean();
    if (!product) {
      throw new NotFoundError('Product not found');
    }

    if (customerId) {
      await RecentlyViewedProductModel.findOneAndUpdate(
        { customerId, productId: product._id },
        { $set: { viewedAt: new Date() } },
        { upsert: true }
      );
    }

    const [shop, category, inventory, packOptions, activeCampaign, competingListings] =
      await Promise.all([
        ShopModel.findById(product.shopId).lean(),
        CategoryModel.findById(product.categoryId).lean(),
        InventoryModel.findOne({ productId: product._id }).lean(),
        ProductPackOptionModel.find({ productId: product._id }).lean(),
        GroupCampaignModel.findOne({
          productId: product._id,
          status: { $in: ['ACTIVE', 'TARGET_REACHED'] },
        }).lean(),
        ProductModel.find({
          name: product.name,
          isActive: true,
          deletedAt: { $exists: false },
        })
          .populate('shopId')
          .lean(),
      ]);

    const tiers = activeCampaign
      ? await GroupDiscountTierModel.find({ campaignId: activeCampaign._id })
          .sort({ minQuantity: 1 })
          .lean()
      : [];

    return {
      ...product,
      id: String(product._id),
      shopName: shop?.name ?? 'Local Kirana',
      categoryLabel: category?.name ?? 'Groceries',
      stockCount: inventory?.stockCount ?? 0,
      stockUnit: inventory?.stockUnit ?? product.unitLabel,
      packOptions,
      discountTiers: tiers,
      linkedDealId: activeCampaign ? String(activeCampaign._id) : undefined,
      nearbyOffers: competingListings.map((listing) => {
        const offerShop = listing.shopId as unknown as {
          _id: unknown;
          name: string;
        };
        return {
          shopId: String(offerShop._id),
          shopName: offerShop.name,
          distanceKm: 0.5,
          hasActiveGroupDeal:
            Boolean(activeCampaign) &&
            String(offerShop._id) === String(product.shopId),
          unitPrice: listing.sellingPrice,
        };
      }),
    };
  },

  async createVendorProduct(params: {
    vendorId: string;
    actorUserId: string;
    name: string;
    category: string;
    brand?: string;
    description?: string;
    packSize: string;
    price: number;
    mrp?: number;
    stockCount: number;
    stockUnit: string;
    imageUrl?: string;
    groupTargetQuantity?: number;
    groupDiscountPercent?: number;
  }) {
    const shop = await ShopModel.findOne({
      vendorId: params.vendorId,
      deletedAt: { $exists: false },
    }).lean();
    if (!shop) {
      throw new NotFoundError('Vendor shop not found');
    }

    if (shop.approvalStatus !== 'APPROVED' || shop.isSuspended) {
      throw new ForbiddenError(
        'Only approved, non-suspended vendors can publish products'
      );
    }

    const categoryQuery = params.category.toLowerCase().trim();
    let resolvedCategoryId: Types.ObjectId;
    let resolvedCategoryName = params.category;

    const existingDoc = await CategoryModel.findOne({
      $or: [
        { slug: categoryQuery },
        { name: { $regex: categoryQuery, $options: 'i' } },
      ],
    }).lean();

    if (existingDoc) {
      resolvedCategoryId = existingDoc._id;
      resolvedCategoryName = existingDoc.name;
    } else {
      const anyCat = await CategoryModel.findOne().lean();
      if (anyCat) {
        resolvedCategoryId = anyCat._id;
        resolvedCategoryName = anyCat.name;
      } else {
        const slug = categoryQuery.replace(/[^a-z0-9]+/g, '-') || 'rice';
        const created = await CategoryModel.create({
          slug,
          name: params.category || 'Rice & Grains',
          iconName: 'category',
          displayOrder: 1,
        });
        resolvedCategoryId = created._id;
        resolvedCategoryName = created.name;
      }
    }

    const product = await ProductModel.create({
      sku: `vp-${Date.now()}-${Math.floor(Math.random() * 999)}`,
      shopId: shop._id,
      categoryId: resolvedCategoryId,
      name: params.name,
      brand: params.brand ?? shop.name,
      description: params.description ?? `${params.name} (${params.packSize}) from ${shop.name}`,
      unitLabel: params.stockUnit,
      packSizeLabel: params.packSize,
      mrp: params.mrp ?? params.price,
      sellingPrice: params.price,
      discountPercent: 0,
      groupTargetQuantity: params.groupTargetQuantity,
      groupDiscountPercent: params.groupDiscountPercent,
      imageKey: 'basmatiRice',
      imageUrl: params.imageUrl,
      isActive: true,
    });

    const inventory = await InventoryModel.create({
      productId: product._id,
      shopId: shop._id,
      stockCount: params.stockCount,
      stockUnit: params.stockUnit,
      lowStockThreshold: 10,
      isLowStock: params.stockCount <= 10,
    });

    await InventoryMovementModel.create({
      inventoryId: inventory._id,
      delta: params.stockCount,
      balanceAfter: params.stockCount,
      reason: 'INITIAL_LISTING',
      actorUserId: params.actorUserId,
    });

    return {
      id: String(product._id),
      name: product.name,
      category: resolvedCategoryName,
      packSize: product.packSizeLabel,
      stockCount: inventory.stockCount,
      stockUnit: inventory.stockUnit,
      price: product.sellingPrice,
      isLowStock: inventory.isLowStock,
      isActive: product.isActive,
      imageKey: product.imageKey,
      imageUrl: product.imageUrl,
      groupTargetQuantity: product.groupTargetQuantity,
      groupDiscountPercent: product.groupDiscountPercent,
    };
  },

  async updateVendorProduct(params: {
    vendorId: string;
    actorUserId: string;
    productId: string;
    price?: number;
    stockCount?: number;
    isActive?: boolean;
    imageUrl?: string;
    groupTargetQuantity?: number;
    groupDiscountPercent?: number;
  }) {
    const shop = await ShopModel.findOne({ vendorId: params.vendorId }).lean();
    if (!shop) throw new NotFoundError('Vendor shop not found');

    const product = await ProductModel.findOne({
      _id: params.productId,
      shopId: shop._id,
      deletedAt: { $exists: false },
    });
    if (!product) throw new NotFoundError('Product not found in your shop');

    if (params.price !== undefined) product.sellingPrice = params.price;
    if (params.isActive !== undefined) product.isActive = params.isActive;
    if (params.groupTargetQuantity !== undefined) product.groupTargetQuantity = params.groupTargetQuantity;
    if (params.groupDiscountPercent !== undefined) product.groupDiscountPercent = params.groupDiscountPercent;
    if (params.imageUrl !== undefined) product.imageUrl = params.imageUrl;
    await product.save();

    if (params.stockCount !== undefined) {
      const existingInv = await InventoryModel.findOne({ productId: product._id });
      if (existingInv) {
        const delta = params.stockCount - existingInv.stockCount;
        existingInv.stockCount = params.stockCount;
        existingInv.isLowStock = params.stockCount <= existingInv.lowStockThreshold;
        await existingInv.save();

        await InventoryMovementModel.create({
          inventoryId: existingInv._id,
          delta,
          balanceAfter: params.stockCount,
          reason: 'VENDOR_EDIT',
          actorUserId: params.actorUserId,
        });

        if (existingInv.isLowStock) {
          await notificationsService.createAndQueue({
            userId: params.actorUserId,
            title: `Low stock alert: ${product.name}`,
            body: `Only ${params.stockCount} ${existingInv.stockUnit} left.`,
            category: 'LOW_STOCK',
          });
        }
      }
    }

    return product.toObject();
  },

  async archiveVendorProduct(vendorId: string, productId: string) {
    const shop = await ShopModel.findOne({ vendorId }).lean();
    if (!shop) throw new NotFoundError('Shop not found');

    const archived = await ProductModel.findOneAndUpdate(
      { _id: productId, shopId: shop._id },
      { $set: { deletedAt: new Date(), isActive: false } },
      { new: true }
    ).lean();
    if (!archived) throw new NotFoundError('Product not found');
    return archived;
  },
};
