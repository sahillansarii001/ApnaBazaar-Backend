import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '@/config/database';
import { env } from '@/config/env';
import {
  AddressModel,
  AdminModel,
  AnnouncementModel,
  BuildingAdminModel,
  BuildingDeliverySlotModel,
  BuildingFloorModel,
  BuildingModel,
  CartItemModel,
  CartModel,
  CategoryModel,
  CouponModel,
  CustomerModel,
  DeliveryAssignmentModel,
  DeliveryPackageModel,
  DeliveryPartnerModel,
  DeliveryPayoutModel,
  DeliveryStopModel,
  FlatModel,
  GroupCampaignModel,
  GroupDiscountTierModel,
  GroupParticipantModel,
  InventoryModel,
  NotificationModel,
  OrderItemModel,
  OrderModel,
  OrderStatusHistoryModel,
  ProductModel,
  ProductPackOptionModel,
  QRTokenModel,
  ResidentMembershipModel,
  ServiceAreaModel,
  ShopDocumentModel,
  ShopModel,
  ShopOrderModel,
  SupportTicketModel,
  UserModel,
  UserProfileModel,
  UserRoleAssignmentModel,
  VendorModel,
  VendorSettlementModel,
} from '@/models';

function buildDeterministicSeedQrToken(label: string): {
  rawToken: string;
  tokenHash: string;
  tokenPrefix: string;
} {
  const nonce = crypto
    .createHmac('sha256', env.QR_SIGNING_SECRET)
    .update(`seed-${label}`)
    .digest('base64url')
    .slice(0, 24);
  const sig = crypto
    .createHmac('sha256', env.QR_SIGNING_SECRET)
    .update(nonce)
    .digest('base64url')
    .slice(0, 16);
  const rawToken = `ABQR1.${nonce}.${sig}`;
  const tokenHash = crypto
    .createHmac('sha256', env.QR_SIGNING_SECRET)
    .update(rawToken)
    .digest('hex');

  return { rawToken, tokenHash, tokenPrefix: rawToken.slice(0, 14) };
}

export async function seedDatabase(): Promise<void> {
  const existingCustomer = await UserModel.findOne({ phone: '+919845012345' }).lean();
  if (existingCustomer) {
    return;
  }

  for (const modelName of mongoose.modelNames()) {
    await mongoose.model(modelName).createIndexes();
  }

  const passwordHash = await bcrypt.hash('ApnaBazaar@2026', 10);

  const [greenPark, greenHeights] = await BuildingModel.create([
    {
      code: 'BLD-GREEN-PARK',
      name: 'Green Park Residency',
      societyFullName: 'Green Park Residency Welfare Association',
      addressLine: '4th Floor, Tower B, 100 Feet Road, Indiranagar, Bengaluru 560038',
      area: 'Indiranagar',
      city: 'Bengaluru',
      pinCode: '560038',
      latitude: 12.9748,
      longitude: 77.6416,
      gateInstructions: 'Enter via Main Security Gate • Tower B Service Lift',
      imageKey: 'greenHeightsBuilding',
      approvalStatus: 'APPROVED',
    },
    {
      code: 'BLD-GREEN-HEIGHTS',
      name: 'Green Heights',
      societyFullName: 'Green Heights Cooperative Society',
      addressLine: '100 Feet Road, Indiranagar, Bengaluru 560038',
      area: 'Indiranagar',
      city: 'Bengaluru',
      pinCode: '560038',
      latitude: 12.9716,
      longitude: 77.6412,
      gateInstructions: 'Gate 1 Entry • Call intercom on arrival',
      imageKey: 'greenHeightsBuilding',
      approvalStatus: 'APPROVED',
    },
  ]);

  await ServiceAreaModel.create({
    name: 'Indiranagar Zone',
    city: 'Bengaluru',
    pinCodes: ['560038', '560008', '560075', '560034'],
    centerLat: 12.9716,
    centerLng: 77.6412,
    radiusKm: 8,
    isActive: true,
  });

  await CouponModel.insertMany([
    {
      code: 'GROUP10',
      title: '10% Extra Off on Combined Group Carts',
      discountType: 'PERCENTAGE',
      discountValue: 10,
      minOrderValue: 300,
      maxDiscountAmount: 75,
      startsAt: new Date(Date.now() - 86400000),
      expiresAt: new Date(Date.now() + 90 * 86400000),
      usageLimit: 1000,
      perUserLimit: 3,
      firstGroupOrderOnly: false,
      isActive: true,
    },
    {
      code: 'FIRSTBAZAAR',
      title: 'Flat ₹40 Off First Neighbourhood Order',
      discountType: 'FIXED',
      discountValue: 40,
      minOrderValue: 250,
      maxDiscountAmount: 40,
      startsAt: new Date(Date.now() - 86400000),
      expiresAt: new Date(Date.now() + 90 * 86400000),
      usageLimit: 500,
      perUserLimit: 1,
      firstGroupOrderOnly: false,
      isActive: true,
    },
  ]);

  async function createAccount(params: {
    phone: string;
    email: string;
    fullName: string;
    initials: string;
    role: 'CUSTOMER' | 'VENDOR' | 'DELIVERY_PARTNER' | 'BUILDING_ADMIN' | 'SUPER_ADMIN';
    status?: 'ACTIVE' | 'BLOCKED';
  }) {
    const user = await UserModel.create({
      phone: params.phone,
      email: params.email,
      passwordHash,
      primaryRole: params.role,
      accountStatus: params.status ?? 'ACTIVE',
    });
    await UserRoleAssignmentModel.create({ userId: user._id, role: params.role });
    await UserProfileModel.create({
      userId: user._id,
      fullName: params.fullName,
      initials: params.initials,
    });
    return user;
  }

  const sahilUser = await createAccount({
    phone: '+919845012345',
    email: 'sahil@apnabazaar.local',
    fullName: 'Sahil Verma',
    initials: 'SV',
    role: 'CUSTOMER',
  });
  const sahilCustomer = await CustomerModel.create({
    userId: sahilUser._id,
    zone: 'Indiranagar',
    ordersCount: 42,
    totalSpent: 28450,
  });

  const priyaUser = await createAccount({
    phone: '+919880188912',
    email: 'priya@apnabazaar.local',
    fullName: 'Priya Nair',
    initials: 'PN',
    role: 'CUSTOMER',
  });
  await CustomerModel.create({
    userId: priyaUser._id,
    zone: 'Green Park',
    ordersCount: 19,
    totalSpent: 11280,
  });

  const ananyaUser = await createAccount({
    phone: '+919845011223',
    email: 'ananya@apnabazaar.local',
    fullName: 'Ananya Verma',
    initials: 'AV',
    role: 'CUSTOMER',
  });
  await CustomerModel.create({
    userId: ananyaUser._id,
    zone: 'Green Park',
    ordersCount: 14,
    totalSpent: 8400,
  });

  const rajeshUser = await createAccount({
    phone: '+919845099881',
    email: 'rajesh@apnabazaar.local',
    fullName: 'Rajesh Kulkarni',
    initials: 'RK',
    role: 'CUSTOMER',
  });
  await CustomerModel.create({
    userId: rajeshUser._id,
    zone: 'Indiranagar',
    ordersCount: 9,
    totalSpent: 5120,
  });

  const kavitaUser = await createAccount({
    phone: '+919845277710',
    email: 'kavita@apnabazaar.local',
    fullName: 'Kavita Joshi',
    initials: 'KJ',
    role: 'CUSTOMER',
  });
  await CustomerModel.create({
    userId: kavitaUser._id,
    zone: 'Indiranagar',
    ordersCount: 2,
    totalSpent: 640,
  });

  const arjunUser = await createAccount({
    phone: '+919741255508',
    email: 'arjun@apnabazaar.local',
    fullName: 'Arjun Kulkarni',
    initials: 'AK',
    role: 'CUSTOMER',
    status: 'BLOCKED',
  });
  await CustomerModel.create({
    userId: arjunUser._id,
    zone: 'Domlur',
    ordersCount: 6,
    totalSpent: 1920,
    status: 'BLOCKED',
  });

  await AddressModel.insertMany([
    {
      customerId: sahilCustomer._id,
      buildingId: greenPark._id,
      label: 'Home',
      name: 'Sahil Verma',
      phoneNumber: '+919845012345',
      buildingName: 'Green Park Residency',
      flatNumber: 'Flat 402',
      street: '4th Floor, Tower B, 100 Feet Road',
      area: 'Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      pinCode: '560038',
      latitude: 12.9748,
      longitude: 77.6416,
      deliveryInstructions: 'Ring doorbell once and hand over to security if no answer.',
      isDefault: true,
    },
    {
      customerId: sahilCustomer._id,
      buildingId: greenHeights._id,
      label: 'Parents Home',
      name: 'Sahil Verma',
      phoneNumber: '+919845012345',
      buildingName: 'Green Heights Society',
      flatNumber: 'Flat 101',
      street: '100 Feet Road',
      area: 'Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      pinCode: '560038',
      latitude: 12.9716,
      longitude: 77.6412,
      isDefault: false,
    },
  ]);

  const superAdminUser = await createAccount({
    phone: '+918041200100',
    email: 'superadmin@apnabazaar.local',
    fullName: 'Admin',
    initials: 'SA',
    role: 'SUPER_ADMIN',
  });
  await AdminModel.create({
    userId: superAdminUser._id,
    department: 'Central Operations Control',
  });

  const buildingAdminUser = await createAccount({
    phone: '+919845511102',
    email: 'buildingadmin@apnabazaar.local',
    fullName: 'Ramesh Kulkarni',
    initials: 'RK',
    role: 'BUILDING_ADMIN',
  });
  await BuildingAdminModel.create({
    userId: buildingAdminUser._id,
    buildingId: greenHeights._id,
    isPrimary: true,
  });

  const vikramUser = await createAccount({
    phone: '+919880477610',
    email: 'vikram.delivery@apnabazaar.local',
    fullName: 'Vikram Singh',
    initials: 'VS',
    role: 'DELIVERY_PARTNER',
  });
  const vikramPartner = await DeliveryPartnerModel.create({
    userId: vikramUser._id,
    partnerCode: 'DEL-409',
    vehicleType: 'Two-Wheeler',
    vehicleNumber: 'KA-03-JU-4091',
    zone: 'Indiranagar Zone',
    isOnline: true,
    isAvailable: true,
    currentLat: 12.9756,
    currentLng: 77.6388,
    rating: 4.9,
    completedTrips: 318,
    todayDeliveries: 12,
    todayEarnings: 685,
    availableBalance: 4820,
    verificationStatus: 'APPROVED',
    approvedAt: new Date(),
  });

  const sharmaVendorUser = await createAccount({
    phone: '+919845122334',
    email: 'sharma.vendor@apnabazaar.local',
    fullName: 'Sharma Grocery',
    initials: 'SG',
    role: 'VENDOR',
  });
  const sharmaVendor = await VendorModel.create({
    userId: sharmaVendorUser._id,
    ownerName: 'Mahesh Sharma',
    panNumber: 'ABCPS1234K',
    bankAccountMasked: 'HDFC ••4821',
    availableBalance: 42680,
    pendingSettlement: 14210,
    totalRevenue: 148900,
    approvalStatus: 'APPROVED',
    approvedAt: new Date(),
    approvedById: superAdminUser._id,
  });

  const freshMartUser = await createAccount({
    phone: '+919845133445',
    email: 'freshmart.vendor@apnabazaar.local',
    fullName: 'Fresh Mart',
    initials: 'FM',
    role: 'VENDOR',
  });
  const freshMartVendor = await VendorModel.create({
    userId: freshMartUser._id,
    ownerName: 'Suresh Menon',
    approvalStatus: 'APPROVED',
    approvedAt: new Date(),
    approvedById: superAdminUser._id,
  });

  const dailyNeedsUser = await createAccount({
    phone: '+919845144556',
    email: 'dailyneeds.vendor@apnabazaar.local',
    fullName: 'Daily Needs Store',
    initials: 'DN',
    role: 'VENDOR',
  });
  const dailyNeedsVendor = await VendorModel.create({
    userId: dailyNeedsUser._id,
    ownerName: 'Karthik Reddy',
    approvalStatus: 'APPROVED',
    approvedAt: new Date(),
    approvedById: superAdminUser._id,
  });

  const pendingVendorUser = await createAccount({
    phone: '+919900188421',
    email: 'anand.vendor@apnabazaar.local',
    fullName: 'Rakesh Anand',
    initials: 'RA',
    role: 'VENDOR',
  });
  const pendingVendor = await VendorModel.create({
    userId: pendingVendorUser._id,
    ownerName: 'Rakesh Anand',
    approvalStatus: 'PENDING',
  });

  const [sharmaShop, freshMartShop, dailyNeedsShop, anandPendingShop] =
    await ShopModel.create([
      {
        vendorId: sharmaVendor._id,
        code: 'shop-sharma',
        name: 'Sharma Grocery',
        description: 'Trusted Indiranagar kirana for grains, flours, staples, and produce.',
        categoriesSummary: 'Rice & Grains, Atta, Veggies',
        addressLine: 'Shop 4, 12th Main Rd, HAL 2nd Stage, Indiranagar',
        area: 'Indiranagar',
        latitude: 12.9739,
        longitude: 77.6401,
        rating: 4.8,
        reviewsCount: 142,
        deliveryEtaMins: 20,
        isOpen: true,
        approvalStatus: 'APPROVED',
        imageKey: 'sharmaGrocery',
      },
      {
        vendorId: freshMartVendor._id,
        code: 'shop-fresh-mart',
        name: 'Fresh Mart',
        description: 'Chilled dairy, farm fresh eggs, and morning produce.',
        categoriesSummary: 'Dairy & Fresh Produce',
        addressLine: '18th Cross, CMH Road, Indiranagar',
        area: 'Indiranagar',
        latitude: 12.9781,
        longitude: 77.6382,
        rating: 4.6,
        reviewsCount: 84,
        deliveryEtaMins: 25,
        isOpen: true,
        approvalStatus: 'APPROVED',
        imageKey: 'sharmaGrocery',
      },
      {
        vendorId: dailyNeedsVendor._id,
        code: 'shop-daily-needs',
        name: 'Daily Needs Store',
        description: 'Cooking oils, household care, snacks, and pantry items.',
        categoriesSummary: 'Oils, Snacks & Care',
        addressLine: 'Domlur 2nd Stage Main Road, Bengaluru',
        area: 'Domlur',
        latitude: 12.9612,
        longitude: 77.6389,
        rating: 4.7,
        reviewsCount: 63,
        deliveryEtaMins: 28,
        isOpen: true,
        approvalStatus: 'APPROVED',
        imageKey: 'sharmaGrocery',
      },
      {
        vendorId: pendingVendor._id,
        code: 'APP-VND-0942',
        name: 'Anand Super Mart',
        categoriesSummary: 'Grains, Dairy, Household',
        addressLine: '80 Feet Rd, Koramangala 4th Block',
        area: 'Koramangala',
        latitude: 12.9352,
        longitude: 77.6245,
        approvalStatus: 'PENDING',
        isOpen: false,
        imageKey: 'sharmaGrocery',
      },
    ]);

  await ShopDocumentModel.insertMany([
    {
      shopId: anandPendingShop._id,
      title: 'FSSAI Food Licence',
      documentType: 'FSSAI',
      referenceNumber: '1122633••00418',
      privateAssetKey: 'kyc/anand-fssai.pdf',
      iconName: 'description',
    },
    {
      shopId: anandPendingShop._id,
      title: 'GST Registration Certificate',
      documentType: 'GST',
      referenceNumber: '29AABCA••92F1Z5',
      privateAssetKey: 'kyc/anand-gst.pdf',
      iconName: 'receipt',
    },
    {
      shopId: anandPendingShop._id,
      title: 'Owner Identity (PAN Card)',
      documentType: 'PAN',
      referenceNumber: 'ABCPS••12K',
      privateAssetKey: 'kyc/anand-pan.pdf',
      iconName: 'badge',
    },
  ]);

  const categoryDefs = [
    { slug: 'fruits', name: 'Fruits', iconName: 'nutrition', displayOrder: 1 },
    { slug: 'veggies', name: 'Veggies', iconName: 'eco', displayOrder: 2 },
    { slug: 'dairy', name: 'Dairy', iconName: 'water_drop', displayOrder: 3 },
    { slug: 'rice', name: 'Rice', iconName: 'rice_bowl', displayOrder: 4 },
    { slug: 'atta', name: 'Atta', iconName: 'bakery_dining', displayOrder: 5 },
    { slug: 'oil-ghee', name: 'Oil & Ghee', iconName: 'oil_barrel', displayOrder: 6 },
    { slug: 'snacks', name: 'Snacks', iconName: 'cookie', displayOrder: 7 },
    { slug: 'beverages', name: 'Beverages', iconName: 'local_cafe', displayOrder: 8 },
    { slug: 'household', name: 'Household', iconName: 'cleaning_services', displayOrder: 9 },
    { slug: 'care', name: 'Care', iconName: 'spa', displayOrder: 10 },
  ];
  const createdCategories = await CategoryModel.insertMany(categoryDefs);
  const categoryBySlug = new Map(createdCategories.map((cat) => [cat.slug, cat._id]));

  async function createCatalogProduct(params: {
    sku: string;
    shopId: typeof sharmaShop._id;
    categorySlug: string;
    name: string;
    brand: string;
    description: string;
    unitLabel: string;
    packSizeLabel: string;
    mrp: number;
    sellingPrice: number;
    discountPercent: number;
    imageKey: string;
    stockCount: number;
    stockUnit: string;
    isFeaturedPopular?: boolean;
    isGroupDealEligible?: boolean;
    packOptions?: Array<{ label: string; weightText: string; regularPrice: number }>;
  }) {
    const product = await ProductModel.create({
      sku: params.sku,
      shopId: params.shopId,
      categoryId: categoryBySlug.get(params.categorySlug),
      name: params.name,
      brand: params.brand,
      description: params.description,
      unitLabel: params.unitLabel,
      packSizeLabel: params.packSizeLabel,
      mrp: params.mrp,
      sellingPrice: params.sellingPrice,
      discountPercent: params.discountPercent,
      imageKey: params.imageKey,
      isFeaturedPopular: Boolean(params.isFeaturedPopular),
      isGroupDealEligible: params.isGroupDealEligible ?? true,
    });

    await InventoryModel.create({
      productId: product._id,
      shopId: params.shopId,
      stockCount: params.stockCount,
      stockUnit: params.stockUnit,
      lowStockThreshold: 10,
      isLowStock: params.stockCount <= 10,
    });

    if (params.packOptions?.length) {
      await ProductPackOptionModel.insertMany(
        params.packOptions.map((option) => ({ ...option, productId: product._id }))
      );
    }

    return product;
  }

  const basmatiRice = await createCatalogProduct({
    sku: 'prod-basmati-rice',
    shopId: sharmaShop._id,
    categorySlug: 'rice',
    name: 'India Gate Basmati Rice',
    brand: 'India Gate',
    description: 'Aged long-grain aromatic basmati rice, ideal for daily biryani, pulao, and steamed meals.',
    unitLabel: 'kg',
    packSizeLabel: '1 kg',
    mrp: 60,
    sellingPrice: 60,
    discountPercent: 13,
    imageKey: 'basmatiRice',
    stockCount: 140,
    stockUnit: 'kg',
    packOptions: [
      { label: '1 kg • ₹60', weightText: '1 kg', regularPrice: 60 },
      { label: '5 kg • ₹290', weightText: '5 kg', regularPrice: 290 },
      { label: '10 kg • ₹570', weightText: '10 kg', regularPrice: 570 },
    ],
  });

  const attaFlour = await createCatalogProduct({
    sku: 'prod-aashirvaad-atta',
    shopId: sharmaShop._id,
    categorySlug: 'atta',
    name: 'Aashirvaad Atta',
    brand: 'Aashirvaad',
    description: 'Whole wheat chakki atta milled from selected golden wheat grains for soft rotis.',
    unitLabel: 'packs',
    packSizeLabel: '5 kg',
    mrp: 285,
    sellingPrice: 245,
    discountPercent: 14,
    imageKey: 'attaFlour',
    stockCount: 62,
    stockUnit: 'packs',
    isFeaturedPopular: true,
    packOptions: [
      { label: '5 kg • ₹245', weightText: '5 kg', regularPrice: 245 },
      { label: '10 kg • ₹480', weightText: '10 kg', regularPrice: 480 },
    ],
  });

  const fortuneOil = await createCatalogProduct({
    sku: 'prod-fortune-oil',
    shopId: dailyNeedsShop._id,
    categorySlug: 'oil-ghee',
    name: 'Fortune Oil',
    brand: 'Fortune',
    description: 'Light refined sunflower cooking oil fortified with vitamins A and D.',
    unitLabel: 'L',
    packSizeLabel: '1 L',
    mrp: 165,
    sellingPrice: 135,
    discountPercent: 18,
    imageKey: 'cookingOil',
    stockCount: 28,
    stockUnit: 'bottles',
    isFeaturedPopular: true,
    packOptions: [
      { label: '1 L • ₹135', weightText: '1 L', regularPrice: 135 },
      { label: '5 L • ₹660', weightText: '5 L', regularPrice: 660 },
    ],
  });

  await createCatalogProduct({
    sku: 'vp-oil',
    shopId: sharmaShop._id,
    categorySlug: 'oil-ghee',
    name: 'Fortune Sunflower Oil',
    brand: 'Fortune',
    description: 'Refined sunflower oil pouch from Sharma Grocery.',
    unitLabel: 'bottles',
    packSizeLabel: '1 L',
    mrp: 165,
    sellingPrice: 135,
    discountPercent: 18,
    imageKey: 'cookingOil',
    stockCount: 6,
    stockUnit: 'bottles',
  });

  const amulMilk = await createCatalogProduct({
    sku: 'prod-amul-milk',
    shopId: freshMartShop._id,
    categorySlug: 'dairy',
    name: 'Amul Taaza Milk',
    brand: 'Amul',
    description: 'Fresh pasteurised toned milk delivered chilled every morning.',
    unitLabel: 'packet',
    packSizeLabel: '500 ml',
    mrp: 29,
    sellingPrice: 27,
    discountPercent: 7,
    imageKey: 'amulMilk',
    stockCount: 80,
    stockUnit: 'packets',
    isGroupDealEligible: false,
    packOptions: [
      { label: '500 ml • ₹27', weightText: '500 ml', regularPrice: 27 },
      { label: '1 L • ₹54', weightText: '1 L', regularPrice: 54 },
    ],
  });

  await createCatalogProduct({
    sku: 'prod-fresh-tomatoes',
    shopId: sharmaShop._id,
    categorySlug: 'veggies',
    name: 'Fresh Hybrid Tomatoes',
    brand: 'Farm Direct',
    description: 'Firm, ripe local hybrid tomatoes picked daily from nearby farms.',
    unitLabel: 'kg',
    packSizeLabel: '1 kg',
    mrp: 45,
    sellingPrice: 38,
    discountPercent: 16,
    imageKey: 'freshTomatoes',
    stockCount: 35,
    stockUnit: 'kg',
  });

  const brownEggs = await createCatalogProduct({
    sku: 'prod-brown-eggs',
    shopId: freshMartShop._id,
    categorySlug: 'dairy',
    name: 'Farm Fresh Eggs',
    brand: 'Farm Fresh',
    description: 'Protein-rich brown eggs packed hygienically in a 12-piece tray.',
    unitLabel: 'tray',
    packSizeLabel: '12 pcs',
    mrp: 96,
    sellingPrice: 84,
    discountPercent: 12,
    imageKey: 'brownEggs',
    stockCount: 44,
    stockUnit: 'trays',
  });

  const sugarProduct = await createCatalogProduct({
    sku: 'prod-sugar',
    shopId: sharmaShop._id,
    categorySlug: 'rice',
    name: 'Sulphur-Free Sugar',
    brand: 'Madhur',
    description: 'Double-refined hygienic crystal sugar.',
    unitLabel: 'kg',
    packSizeLabel: '1 kg',
    mrp: 52,
    sellingPrice: 46,
    discountPercent: 11,
    imageKey: 'basmatiRice',
    stockCount: 95,
    stockUnit: 'kg',
  });

  // Group Campaigns
  const riceCampaign = await GroupCampaignModel.create({
    campaignCode: '#GRP-4092',
    inviteToken: 'grp-rice-greenpark-4092',
    title: 'Rice Group Deal (1 kg)',
    productId: basmatiRice._id,
    shopId: sharmaShop._id,
    buildingId: greenPark._id,
    buildingName: 'Green Park Residency • Tower B',
    creatorUserId: ananyaUser._id,
    creatorName: 'Ananya Verma',
    creatorInitials: 'AV',
    targetQuantity: 100,
    currentQuantity: 65,
    unitLabel: 'kg',
    regularPrice: 60,
    currentPrice: 52,
    fundingSource: 'VENDOR',
    shortfallPolicy: 'CANCEL_AND_REFUND',
    deadlineAt: new Date(Date.now() + 4 * 3600 * 1000),
    status: 'ACTIVE',
  });

  await GroupDiscountTierModel.insertMany([
    { campaignId: riceCampaign._id, rangeLabel: '1–19 kg', minQuantity: 1, maxQuantity: 19, pricePerUnit: 60, sortOrder: 1 },
    { campaignId: riceCampaign._id, rangeLabel: '20–49 kg', minQuantity: 20, maxQuantity: 49, pricePerUnit: 55, sortOrder: 2 },
    { campaignId: riceCampaign._id, rangeLabel: '50–99 kg', minQuantity: 50, maxQuantity: 99, pricePerUnit: 52, sortOrder: 3 },
    { campaignId: riceCampaign._id, rangeLabel: '100+ kg', minQuantity: 100, pricePerUnit: 48, sortOrder: 4 },
  ]);

  await GroupParticipantModel.insertMany([
    {
      campaignId: riceCampaign._id,
      userId: ananyaUser._id,
      participantName: 'Ananya Verma',
      initials: 'AV',
      flatLabel: 'Flat 304',
      quantity: 32,
      unitPriceAtLock: 52,
      isCreator: true,
    },
    {
      campaignId: riceCampaign._id,
      userId: rajeshUser._id,
      participantName: 'Rajesh Kulkarni',
      initials: 'RK',
      flatLabel: 'Flat 102',
      quantity: 18,
      unitPriceAtLock: 52,
    },
    {
      campaignId: riceCampaign._id,
      userId: priyaUser._id,
      participantName: 'Priya Nair',
      initials: 'PN',
      flatLabel: 'Flat 501',
      quantity: 10,
      unitPriceAtLock: 52,
    },
    {
      campaignId: riceCampaign._id,
      userId: sahilUser._id,
      participantName: 'Sahil Verma',
      initials: 'SV',
      flatLabel: 'Flat 402',
      quantity: 5,
      unitPriceAtLock: 52,
    },
  ]);

  const attaCampaign = await GroupCampaignModel.create({
    campaignCode: '#GRP-4098',
    inviteToken: 'grp-atta-greenpark-4098',
    title: 'Aashirvaad Chakki Atta (5 kg)',
    productId: attaFlour._id,
    shopId: sharmaShop._id,
    buildingId: greenPark._id,
    buildingName: 'Green Park Residency • Tower A',
    creatorUserId: priyaUser._id,
    creatorName: 'Priya Nair',
    creatorInitials: 'PN',
    targetQuantity: 50,
    currentQuantity: 38,
    unitLabel: 'packs',
    regularPrice: 285,
    currentPrice: 228,
    deadlineAt: new Date(Date.now() + 5 * 3600 * 1000),
    status: 'ACTIVE',
  });
  await GroupDiscountTierModel.insertMany([
    { campaignId: attaCampaign._id, rangeLabel: '1–9', minQuantity: 1, maxQuantity: 9, pricePerUnit: 285, sortOrder: 1 },
    { campaignId: attaCampaign._id, rangeLabel: '10–24', minQuantity: 10, maxQuantity: 24, pricePerUnit: 245, sortOrder: 2 },
    { campaignId: attaCampaign._id, rangeLabel: '25–49', minQuantity: 25, maxQuantity: 49, pricePerUnit: 228, sortOrder: 3 },
    { campaignId: attaCampaign._id, rangeLabel: '50+', minQuantity: 50, pricePerUnit: 215, sortOrder: 4 },
  ]);
  await GroupParticipantModel.create({
    campaignId: attaCampaign._id,
    userId: priyaUser._id,
    participantName: 'Priya Nair',
    initials: 'PN',
    flatLabel: 'Flat 501',
    quantity: 38,
    unitPriceAtLock: 228,
    isCreator: true,
  });

  const oilCampaign = await GroupCampaignModel.create({
    campaignCode: '#GRP-4103',
    inviteToken: 'grp-oil-dailyneeds-4103',
    title: 'Fortune Sunflower Oil (1 L)',
    productId: fortuneOil._id,
    shopId: dailyNeedsShop._id,
    buildingId: greenPark._id,
    buildingName: 'Green Park Residency • Tower B',
    creatorUserId: rajeshUser._id,
    creatorName: 'Rajesh Kulkarni',
    creatorInitials: 'RK',
    targetQuantity: 30,
    currentQuantity: 22,
    unitLabel: 'L',
    regularPrice: 165,
    currentPrice: 124,
    deadlineAt: new Date(Date.now() + 2 * 3600 * 1000),
    status: 'ACTIVE',
  });
  await GroupDiscountTierModel.insertMany([
    { campaignId: oilCampaign._id, rangeLabel: '1–9 L', minQuantity: 1, maxQuantity: 9, pricePerUnit: 165, sortOrder: 1 },
    { campaignId: oilCampaign._id, rangeLabel: '10–19 L', minQuantity: 10, maxQuantity: 19, pricePerUnit: 135, sortOrder: 2 },
    { campaignId: oilCampaign._id, rangeLabel: '20–29 L', minQuantity: 20, maxQuantity: 29, pricePerUnit: 124, sortOrder: 3 },
    { campaignId: oilCampaign._id, rangeLabel: '30+ L', minQuantity: 30, pricePerUnit: 118, sortOrder: 4 },
  ]);
  await GroupParticipantModel.create({
    campaignId: oilCampaign._id,
    userId: rajeshUser._id,
    participantName: 'Rajesh Kulkarni',
    initials: 'RK',
    flatLabel: 'Flat 102',
    quantity: 22,
    unitPriceAtLock: 124,
    isCreator: true,
  });

  // Cart for Sahil
  const sahilCart = await CartModel.create({ customerId: sahilCustomer._id });
  await CartItemModel.insertMany([
    { cartId: sahilCart._id, productId: basmatiRice._id, shopId: sharmaShop._id, quantity: 5, isGroupDeal: true, groupCampaignId: riceCampaign._id },
    { cartId: sahilCart._id, productId: sugarProduct._id, shopId: sharmaShop._id, quantity: 2, isGroupDeal: false },
    { cartId: sahilCart._id, productId: amulMilk._id, shopId: freshMartShop._id, quantity: 2, isGroupDeal: false },
    { cartId: sahilCart._id, productId: brownEggs._id, shopId: freshMartShop._id, quantity: 1, isGroupDeal: false },
    { cartId: sahilCart._id, productId: fortuneOil._id, shopId: dailyNeedsShop._id, quantity: 1, isGroupDeal: false },
  ]);

  // Orders & Delivery & QR
  const activeOrder = await OrderModel.create({
    orderNumber: '#AB-8492',
    customerId: sahilCustomer._id,
    buildingName: 'Green Park Residency',
    flatLabel: 'Flat 402',
    deliveryAddressSnapshot: 'Flat 402, Tower B, Green Park Residency, Indiranagar',
    regularSubtotal: 392,
    groupSavingsAmount: 40,
    deliveryFee: 15,
    payableTotal: 352,
    paymentMethod: 'UPI',
    paymentStatus: 'CAPTURED',
    overallStatus: 'OUT_FOR_DELIVERY',
    isGroupOrder: true,
  });

  await OrderStatusHistoryModel.insertMany([
    { orderId: activeOrder._id, toStatus: 'CONFIRMED', changedByUserId: sahilUser._id },
    {
      orderId: activeOrder._id,
      fromStatus: 'CONFIRMED',
      toStatus: 'OUT_FOR_DELIVERY',
      changedByUserId: vikramUser._id,
    },
  ]);

  const shopOrder8492 = await ShopOrderModel.create({
    orderId: activeOrder._id,
    shopId: sharmaShop._id,
    vendorOrderNumber: '#AB-8492-S1',
    subtotal: 352,
    discountAmount: 40,
    platformCommission: 14.08,
    netShopAmount: 337.92,
    status: 'OUT_FOR_DELIVERY',
    isGroupDeal: true,
  });

  await OrderItemModel.insertMany([
    {
      shopOrderId: shopOrder8492._id,
      productId: basmatiRice._id,
      productName: 'India Gate Basmati Rice',
      packLabel: '5 kg × ₹52',
      quantity: 5,
      unitPrice: 52,
      mrpUnitPrice: 60,
      lineTotal: 260,
      isGroupDeal: true,
      groupCampaignId: riceCampaign._id,
    },
    {
      shopOrderId: shopOrder8492._id,
      productId: sugarProduct._id,
      productName: 'Sulphur-Free Sugar',
      packLabel: '2 kg × ₹46',
      quantity: 2,
      unitPrice: 46,
      mrpUnitPrice: 46,
      lineTotal: 92,
      isGroupDeal: false,
    },
  ]);

  const assignment8492 = await DeliveryAssignmentModel.create({
    orderId: activeOrder._id,
    partnerId: vikramPartner._id,
    buildingId: greenPark._id,
    orderNumber: '#AB-8492',
    tagLabel: 'Heading to Shop',
    packageSummary: '2 pkgs • 2.8 km',
    estMinutes: 14,
    payoutAmount: 64,
    totalDistanceKm: 2.8,
    dropTitle: 'Flat 402, Green Park Residency',
    dropAddressLine: '4th Floor, Tower B • 100 Feet Road, Indiranagar, Bengaluru 560038',
    dropCustomerName: 'Sahil Verma',
    dropCustomerPhone: '+91 98450 12345',
    dropNote: 'Instruction: Ring doorbell once and hand over to security if no answer.',
    dropLat: 12.9748,
    dropLng: 77.6416,
    paymentLabel: 'Paid (UPI)',
    status: 'ACCEPTED',
    acceptedAt: new Date(),
  });

  await DeliveryStopModel.insertMany([
    {
      assignmentId: assignment8492._id,
      shopOrderId: shopOrder8492._id,
      shopId: sharmaShop._id,
      stopOrder: 1,
      stopType: 'PICKUP',
      title: 'Sharma Grocery',
      addressLine: '12th Main Rd, HAL 2nd Stage, Indiranagar',
      latitude: 12.9739,
      longitude: 77.6401,
      distanceKm: 0.8,
    },
    {
      assignmentId: assignment8492._id,
      stopOrder: 2,
      stopType: 'DROP',
      title: 'Flat 402, Green Park Residency',
      addressLine: '4th Floor, Tower B, Indiranagar',
      latitude: 12.9748,
      longitude: 77.6416,
      distanceKm: 2.0,
    },
  ]);

  const [pkg1, pkg2] = await DeliveryPackageModel.create([
    {
      assignmentId: assignment8492._id,
      shopOrderId: shopOrder8492._id,
      shopId: sharmaShop._id,
      customerId: sahilCustomer._id,
      packageCode: 'PKG-8492-01',
      description: 'India Gate Basmati Rice (5 kg)',
      pickupVerified: true,
      handoverVerified: false,
    },
    {
      assignmentId: assignment8492._id,
      shopOrderId: shopOrder8492._id,
      shopId: sharmaShop._id,
      customerId: sahilCustomer._id,
      packageCode: 'PKG-8492-02',
      description: 'Madhur Pure Sugar (2 kg)',
      pickupVerified: false,
      handoverVerified: false,
    },
  ]);

  const qr1 = buildDeterministicSeedQrToken('PKG-8492-01-HANDOVER');
  const qr2 = buildDeterministicSeedQrToken('PKG-8492-02-PICKUP');
  await QRTokenModel.insertMany([
    {
      packageId: pkg1._id,
      orderId: activeOrder._id,
      shopOrderId: shopOrder8492._id,
      purpose: 'HANDOVER',
      tokenHash: qr1.tokenHash,
      tokenPrefix: qr1.tokenPrefix,
      issuedToUserId: vikramUser._id,
      expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
    },
    {
      packageId: pkg2._id,
      orderId: activeOrder._id,
      shopOrderId: shopOrder8492._id,
      purpose: 'PICKUP',
      tokenHash: qr2.tokenHash,
      tokenPrefix: qr2.tokenPrefix,
      issuedToUserId: vikramUser._id,
      expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
    },
  ]);

  const pastOrder = await OrderModel.create({
    orderNumber: '#AB-8430',
    customerId: sahilCustomer._id,
    buildingName: 'Green Park Residency',
    flatLabel: 'Flat 402',
    deliveryAddressSnapshot: 'Flat 402, Green Park Residency, Indiranagar',
    regularSubtotal: 232,
    groupSavingsAmount: 18,
    deliveryFee: 15,
    payableTotal: 214,
    paymentMethod: 'UPI',
    paymentStatus: 'CAPTURED',
    overallStatus: 'DELIVERED',
    isGroupOrder: false,
    placedAt: new Date(Date.now() - 4 * 86400000),
  });

  const pastShopOrder = await ShopOrderModel.create({
    orderId: pastOrder._id,
    shopId: freshMartShop._id,
    vendorOrderNumber: '#AB-8430-S1',
    subtotal: 199,
    platformCommission: 7.96,
    netShopAmount: 191.04,
    status: 'DELIVERED',
  });
  await OrderItemModel.create({
    shopOrderId: pastShopOrder._id,
    productId: amulMilk._id,
    productName: 'Amul Taaza Milk',
    packLabel: '500 ml × 2',
    quantity: 2,
    unitPrice: 27,
    mrpUnitPrice: 29,
    lineTotal: 54,
  });

  await VendorSettlementModel.insertMany([
    {
      vendorId: sharmaVendor._id,
      shopId: sharmaShop._id,
      orderId: activeOrder._id,
      shopOrderId: shopOrder8492._id,
      entryType: 'CREDIT',
      title: 'Order #AB-8492 (Sahil Verma)',
      subtitle: 'Customer ₹352 • Fee ₹14 • Settling',
      grossAmount: 352,
      platformFee: 14,
      netAmount: 338,
      status: 'PENDING',
    },
    {
      vendorId: sharmaVendor._id,
      shopId: sharmaShop._id,
      entryType: 'PAYOUT',
      title: 'Bank Payout • HDFC ••4821',
      subtitle: 'Yesterday • Completed',
      grossAmount: 28500,
      platformFee: 0,
      netAmount: -28500,
      status: 'SETTLED',
      settledAt: new Date(Date.now() - 86400000),
    },
  ]);

  await DeliveryPayoutModel.insertMany([
    {
      partnerId: vikramPartner._id,
      assignmentId: assignment8492._id,
      entryType: 'CREDIT',
      title: 'Order #AB-8492 • Sharma Grocery',
      subtitle: '2.8 km • Base ₹54 + Tip ₹10',
      amount: 64,
      status: 'PENDING',
    },
    {
      partnerId: vikramPartner._id,
      entryType: 'PAYOUT',
      title: 'Bank Payout • SBI ••7104',
      subtitle: 'Mon, 9:00 AM • Settled',
      amount: -3940,
      status: 'SETTLED',
      settledAt: new Date(Date.now() - 86400000),
    },
  ]);

  const [floor0, floor1, floor2] = await BuildingFloorModel.create([
    { buildingId: greenHeights._id, name: 'Ground Floor', floorOrder: 0 },
    { buildingId: greenHeights._id, name: 'First Floor', floorOrder: 1 },
    { buildingId: greenHeights._id, name: 'Second Floor', floorOrder: 2 },
  ]);

  await FlatModel.insertMany([
    { buildingId: greenHeights._id, floorId: floor0._id, flatNumber: 'Flat 001', residentName: 'Suresh Menon', occupancyStatus: 'VERIFIED' },
    { buildingId: greenHeights._id, floorId: floor0._id, flatNumber: 'Flat 002', residentName: 'Unassigned', occupancyStatus: 'VACANT' },
    { buildingId: greenHeights._id, floorId: floor1._id, flatNumber: 'Flat 101', residentName: 'Sahil Verma', occupancyStatus: 'VERIFIED' },
    { buildingId: greenHeights._id, floorId: floor1._id, flatNumber: 'Flat 102', residentName: 'Priya Nair', occupancyStatus: 'VERIFIED' },
    { buildingId: greenHeights._id, floorId: floor2._id, flatNumber: 'Flat 201', residentName: 'Ananya Verma', occupancyStatus: 'VERIFIED' },
    { buildingId: greenHeights._id, floorId: floor2._id, flatNumber: 'Flat 203', residentName: 'Kavita Joshi', occupancyStatus: 'PENDING' },
  ]);

  await ResidentMembershipModel.insertMany([
    {
      buildingId: greenHeights._id,
      userId: kavitaUser._id,
      fullName: 'Kavita Joshi',
      maskedPhone: '+91 98452 ••710',
      flatInfo: `${floor2.name} • Flat 203`,
      documentNote: 'Rental Agreement Attached',
      privateDocumentKey: 'residents/kavita-rental.pdf',
      status: 'PENDING',
    },
    {
      buildingId: greenHeights._id,
      userId: sahilUser._id,
      fullName: 'Sahil Verma',
      maskedPhone: '+91 98450 ••345',
      flatInfo: `${floor1.name} • Flat 101`,
      documentNote: 'Owner Verified',
      status: 'APPROVED',
      reviewedAt: new Date(),
    },
  ]);

  await BuildingDeliverySlotModel.insertMany([
    { buildingId: greenHeights._id, title: 'Morning: 9 AM – 11 AM', windowStart: '09:00', windowEnd: '11:00', capacityCount: 15, bookedCount: 8, isActive: true },
    { buildingId: greenHeights._id, title: 'Evening: 6 PM – 8 PM', windowStart: '18:00', windowEnd: '20:00', capacityCount: 15, bookedCount: 6, isActive: false },
  ]);

  await AnnouncementModel.insertMany([
    {
      buildingId: greenHeights._id,
      authorUserId: buildingAdminUser._id,
      category: 'DELIVERY_SCHEDULE',
      title: 'Morning Grocery Window Active (9 AM – 11 AM)',
      body: 'All Apna बाजार delivery partners will enter via Gate 1 during the morning slot.',
      recipientCount: 41,
    },
    {
      buildingId: greenHeights._id,
      authorUserId: buildingAdminUser._id,
      category: 'MAINTENANCE',
      title: 'Service Lift Maintenance (2 PM – 4 PM)',
      body: 'Bulk grocery crates will be held at the lobby desk during lift maintenance.',
      recipientCount: 41,
    },
  ]);

  await SupportTicketModel.create({
    ticketCode: '#TKT-204',
    customerId: sahilCustomer._id,
    orderId: pastOrder._id,
    subject: 'Missing item in morning crate',
    description: 'One packet of toned milk was missing from crate delivery.',
    priority: 'HIGH',
    status: 'OPEN',
  });

  await NotificationModel.insertMany([
    {
      userId: sahilUser._id,
      title: 'Rice Group Deal reached 65 kg!',
      body: '35 kg more needed to unlock ₹48/kg tier before deadline.',
      category: 'GROUP_DEAL',
      channel: 'IN_APP',
      deliveryStatus: 'DELIVERED',
    },
    {
      userId: sahilUser._id,
      title: 'Order #AB-8492 Out for Delivery',
      body: 'Vikram Singh has picked up your Sharma Grocery order.',
      category: 'ORDER_UPDATE',
      channel: 'IN_APP',
      deliveryStatus: 'DELIVERED',
    },
  ]);
}

if (require.main === module) {
  connectDatabase()
    .then(() => seedDatabase())
    .then(async () => {
      await disconnectDatabase();
      process.stdout.write('Apna Bazaar MongoDB seed completed.\n');
    })
    .catch(async (error) => {
      console.error('Seed failed:', error);
      await disconnectDatabase();
      process.exit(1);
    });
}
