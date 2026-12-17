import bcrypt from 'bcryptjs';
import {
  AddressModel,
  AdminModel,
  BuildingAdminModel,
  BuildingDeliverySlotModel,
  BuildingFloorModel,
  BuildingModel,
  CategoryModel,
  CouponModel,
  CustomerModel,
  DeliveryPartnerModel,
  FlatModel,
  InventoryModel,
  ProductModel,
  ShopModel,
  UserModel,
  UserProfileModel,
  UserRoleAssignmentModel,
  VendorModel,
} from '@/models';

export const TEST_PASSWORD = 'ApnaBazaar@2026';
export const TEST_PHONE = {
  customer: '9845012345',
  customer2: '9880188912',
  blockedCustomer: '9741255508',
  vendor: '9845122334',
  vendorPending: '9900188421',
  vendor2: '9845133445',
  delivery: '9880477610',
  deliveryPending: '9880477611',
  superAdmin: '8041200100',
  buildingAdmin: '9845511102',
};
export const TEST_EMAIL = {
  customer: 'sahil@apnabazaar.local',
  customer2: 'priya@apnabazaar.local',
  vendor: 'sharma.vendor@apnabazaar.local',
  vendorPending: 'anand.vendor@apnabazaar.local',
  vendor2: 'freshmart.vendor@apnabazaar.local',
  delivery: 'vikram.delivery@apnabazaar.local',
  deliveryPending: 'newrider.delivery@apnabazaar.local',
  superAdmin: 'superadmin@apnabazaar.local',
  buildingAdmin: 'buildingadmin@apnabazaar.local',
};

export interface Fixtures {
  users: Record<string, any>;
  customers: Record<string, any>;
  shops: Record<string, any>;
  vendors: Record<string, any>;
  partners: Record<string, any>;
  buildings: Record<string, any>;
  categories: Record<string, any>;
  products: Record<string, any>;
  inventories: Record<string, any>;
  coupons: Record<string, any>;
  slots: Record<string, any>;
  floors: Record<string, any>;
  flats: Record<string, any>;
  addresses: Record<string, any>;
}

let storedFixtures: Fixtures | null = null;

export function setFixtures(f: Fixtures): void {
  storedFixtures = f;
}

export function getFixtures(): Fixtures {
  if (!storedFixtures) {
    throw new Error('Test fixtures have not been seeded yet');
  }
  return storedFixtures;
}

let passwordHashPromise: Promise<string> | null = null;
function getPasswordHash(): Promise<string> {
  if (!passwordHashPromise) {
    passwordHashPromise = bcrypt.hash(TEST_PASSWORD, 4);
  }
  return passwordHashPromise;
}

async function createAccount(params: {
  phone: string;
  email: string;
  fullName: string;
  role: 'CUSTOMER' | 'VENDOR' | 'DELIVERY_PARTNER' | 'BUILDING_ADMIN' | 'SUPER_ADMIN';
  accountStatus?: 'ACTIVE' | 'BLOCKED' | 'SUSPENDED';
}) {
  const passwordHash = await getPasswordHash();
  const normalizedPhone = params.phone.startsWith('+')
    ? params.phone
    : `+91${params.phone}`;
  const user = await UserModel.create({
    phone: normalizedPhone,
    email: params.email,
    passwordHash,
    primaryRole: params.role,
    accountStatus: params.accountStatus ?? 'ACTIVE',
    phoneVerified: true,
    emailVerified: true,
  });
  await UserRoleAssignmentModel.create({
    userId: user._id,
    role: params.role,
    isActive: true,
  });
  const tokens = params.fullName.split(/\s+/);
  const profile = await UserProfileModel.create({
    userId: user._id,
    firstName: tokens[0],
    lastName: tokens.slice(1).join(' ') || undefined,
    fullName: params.fullName,
    initials: `${tokens[0]?.[0] ?? 'A'}${tokens[tokens.length - 1]?.[0] ?? 'B'}`.toUpperCase(),
  });
  return { user, profile };
}

export async function seedTestDatabase(): Promise<Fixtures> {
  // ---------------------------------------------------------------------------
  // Accounts
  // ---------------------------------------------------------------------------
  const customerAccount = await createAccount({
    phone: TEST_PHONE.customer,
    email: TEST_EMAIL.customer,
    fullName: 'Sahil Verma',
    role: 'CUSTOMER',
  });
  const customer2Account = await createAccount({
    phone: TEST_PHONE.customer2,
    email: TEST_EMAIL.customer2,
    fullName: 'Priya Nair',
    role: 'CUSTOMER',
  });
  const blockedAccount = await createAccount({
    phone: TEST_PHONE.blockedCustomer,
    email: 'arjun@apnabazaar.local',
    fullName: 'Arjun Kulkarni',
    role: 'CUSTOMER',
    accountStatus: 'BLOCKED',
  });
  const vendorAccount = await createAccount({
    phone: TEST_PHONE.vendor,
    email: TEST_EMAIL.vendor,
    fullName: 'Sharma Grocery',
    role: 'VENDOR',
  });
  const vendor2Account = await createAccount({
    phone: TEST_PHONE.vendor2,
    email: TEST_EMAIL.vendor2,
    fullName: 'Fresh Mart',
    role: 'VENDOR',
  });
  const vendorPendingAccount = await createAccount({
    phone: TEST_PHONE.vendorPending,
    email: TEST_EMAIL.vendorPending,
    fullName: 'Rakesh Anand',
    role: 'VENDOR',
  });
  const deliveryAccount = await createAccount({
    phone: TEST_PHONE.delivery,
    email: TEST_EMAIL.delivery,
    fullName: 'Vikram Singh',
    role: 'DELIVERY_PARTNER',
  });
  const deliveryPendingAccount = await createAccount({
    phone: TEST_PHONE.deliveryPending,
    email: TEST_EMAIL.deliveryPending,
    fullName: 'New Rider',
    role: 'DELIVERY_PARTNER',
  });
  const superAdminAccount = await createAccount({
    phone: TEST_PHONE.superAdmin,
    email: TEST_EMAIL.superAdmin,
    fullName: 'Admin',
    role: 'SUPER_ADMIN',
  });
  const buildingAdminAccount = await createAccount({
    phone: TEST_PHONE.buildingAdmin,
    email: TEST_EMAIL.buildingAdmin,
    fullName: 'Ramesh Kulkarni',
    role: 'BUILDING_ADMIN',
  });

  const users = {
    customer: customerAccount.user,
    customer2: customer2Account.user,
    blockedCustomer: blockedAccount.user,
    vendor: vendorAccount.user,
    vendor2: vendor2Account.user,
    vendorPending: vendorPendingAccount.user,
    delivery: deliveryAccount.user,
    deliveryPending: deliveryPendingAccount.user,
    superAdmin: superAdminAccount.user,
    buildingAdmin: buildingAdminAccount.user,
  };

  // ---------------------------------------------------------------------------
  // Customers & Address
  // ---------------------------------------------------------------------------
  const customerDoc = await CustomerModel.create({
    userId: user('customer'),
    zone: 'Indiranagar',
    status: 'ACTIVE',
  });
  const customer2Doc = await CustomerModel.create({
    userId: user('customer2'),
    zone: 'Indiranagar',
    status: 'ACTIVE',
  });
  await CustomerModel.create({
    userId: user('blockedCustomer'),
    zone: 'Indiranagar',
    status: 'BLOCKED',
  });

  function user(key: string) {
    return users[key]._id;
  }

  const customers = { customer: customerDoc, customer2: customer2Doc };

  const address = await AddressModel.create({
    customerId: customerDoc._id,
    label: 'Home',
    name: 'Sahil Verma',
    phoneNumber: '+919845012345',
    buildingName: 'Green Heights Cooperative Society',
    flatNumber: 'Flat 101',
    street: '100 Feet Road',
    area: 'Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    pinCode: '560038',
    latitude: 12.9748,
    longitude: 77.6416,
    isDefault: true,
  });
  const addresses = { customerHome: address };

  // ---------------------------------------------------------------------------
  // Vendors & Shops
  // ---------------------------------------------------------------------------
  const vendor1 = await VendorModel.create({
    userId: user('vendor'),
    ownerName: 'Sharma Grocery',
    approvalStatus: 'APPROVED',
    approvedAt: new Date(),
    bankAccountMasked: 'HDFC ••4821',
  });
  const vendor2 = await VendorModel.create({
    userId: user('vendor2'),
    ownerName: 'Fresh Mart',
    approvalStatus: 'APPROVED',
    approvedAt: new Date(),
    bankAccountMasked: 'ICICI ••9931',
  });
  const vendorPending = await VendorModel.create({
    userId: user('vendorPending'),
    ownerName: 'Rakesh Anand',
    approvalStatus: 'PENDING',
  });

  const shop1 = await ShopModel.create({
    vendorId: vendor1._id,
    code: 'SHOP-SHARMA',
    name: 'Sharma Grocery',
    addressLine: '12, 100 Feet Road, Indiranagar',
    area: 'Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    pinCode: '560038',
    latitude: 12.9784,
    longitude: 77.6408,
    approvalStatus: 'APPROVED',
    isOpen: true,
  });
  const shop2 = await ShopModel.create({
    vendorId: vendor2._id,
    code: 'SHOP-FRESH',
    name: 'Fresh Mart',
    addressLine: '45, CMH Road, Indiranagar',
    area: 'Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    pinCode: '560038',
    latitude: 12.976,
    longitude: 77.6395,
    approvalStatus: 'APPROVED',
    isOpen: true,
  });
  const shopPending = await ShopModel.create({
    vendorId: vendorPending._id,
    code: 'APP-VND-0942',
    name: 'Anand General Store',
    addressLine: '88, 12th Main, Indiranagar',
    area: 'Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    pinCode: '560038',
    latitude: 12.975,
    longitude: 77.642,
    approvalStatus: 'PENDING',
    isOpen: false,
  });

  const shops = { shop1, shop2, shopPending };
  const vendors = { vendor1, vendor2, vendorPending };

  // ---------------------------------------------------------------------------
  // Delivery partners
  // ---------------------------------------------------------------------------
  const delivery1 = await DeliveryPartnerModel.create({
    userId: user('delivery'),
    partnerCode: 'DEL-409',
    vehicleType: 'Two-Wheeler',
    vehicleNumber: 'KA01AB4090',
    zone: 'Indiranagar',
    verificationStatus: 'APPROVED',
    approvedAt: new Date(),
    isOnline: false,
    isAvailable: true,
    maxActiveCapacity: 3,
  });
  const deliveryPending = await DeliveryPartnerModel.create({
    userId: user('deliveryPending'),
    partnerCode: 'DEL-510',
    vehicleType: 'Bicycle',
    zone: 'Indiranagar',
    verificationStatus: 'PENDING',
  });
  const partners = { delivery1, deliveryPending };

  // ---------------------------------------------------------------------------
  // Buildings
  // ---------------------------------------------------------------------------
  const building1 = await BuildingModel.create({
    code: 'BLD-GREEN-HEIGHTS',
    name: 'Green Heights',
    societyFullName: 'Green Heights Cooperative Society',
    addressLine: '100 Feet Road, Indiranagar',
    area: 'Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    pinCode: '560038',
    latitude: 12.9748,
    longitude: 77.6416,
    gateInstructions: 'Gate 2 for deliveries',
    approvalStatus: 'APPROVED',
  });
  const building2 = await BuildingModel.create({
    code: 'BLD-GREEN-PARK',
    name: 'Green Park',
    societyFullName: 'Green Park Residency',
    addressLine: '200 Feet Road, Indiranagar',
    area: 'Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    pinCode: '560038',
    latitude: 12.9716,
    longitude: 77.6412,
    approvalStatus: 'APPROVED',
  });
  const buildingPending = await BuildingModel.create({
    code: 'BLD-NEW-101',
    name: 'New Society',
    societyFullName: 'New Society Residency',
    addressLine: '50 Feet Road, Indiranagar',
    area: 'Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    pinCode: '560038',
    latitude: 12.975,
    longitude: 77.643,
    approvalStatus: 'PENDING',
  });

  await BuildingAdminModel.create({
    userId: user('buildingAdmin'),
    buildingId: building1._id,
    designation: 'Society Secretary',
    isPrimary: true,
  });
  await AdminModel.create({
    userId: user('superAdmin'),
    department: 'Central Operations Control',
  });

  const floor1 = await BuildingFloorModel.create({
    buildingId: building1._id,
    name: 'Floor 1',
    floorOrder: 0,
  });
  const floor2 = await BuildingFloorModel.create({
    buildingId: building1._id,
    name: 'Floor 2',
    floorOrder: 1,
  });
  const flat101 = await FlatModel.create({
    buildingId: building1._id,
    floorId: floor1._id,
    flatNumber: 'Flat 101',
    residentName: 'Unassigned',
    occupancyStatus: 'VACANT',
  });
  const flat201 = await FlatModel.create({
    buildingId: building1._id,
    floorId: floor2._id,
    flatNumber: 'Flat 201',
    residentName: 'Unassigned',
    occupancyStatus: 'VACANT',
  });
  const slotActive = await BuildingDeliverySlotModel.create({
    buildingId: building1._id,
    title: 'Evening 6-8 PM',
    windowStart: '18:00',
    windowEnd: '20:00',
    capacityCount: 20,
    bookedCount: 2,
    isActive: true,
  });
  const slotConflicting = await BuildingDeliverySlotModel.create({
    buildingId: building1._id,
    title: 'Evening 6-8 PM',
    windowStart: '18:30',
    windowEnd: '20:30',
    capacityCount: 15,
    bookedCount: 0,
    isActive: false,
  });
  const slotFree = await BuildingDeliverySlotModel.create({
    buildingId: building1._id,
    title: 'Morning 8-10 AM',
    windowStart: '08:00',
    windowEnd: '10:00',
    capacityCount: 15,
    bookedCount: 0,
    isActive: false,
  });

  const buildings = { building1, building2, buildingPending };
  const slots = { slotActive, slotConflicting, slotFree };
  const floors = { floor1, floor2 };
  const flats = { flat101, flat201 };

  // ---------------------------------------------------------------------------
  // Catalog
  // ---------------------------------------------------------------------------
  const catRice = await CategoryModel.create({
    slug: 'rice',
    name: 'Rice & Grains',
    iconName: 'rice_bowl',
    displayOrder: 1,
    isActive: true,
  });
  const catDairy = await CategoryModel.create({
    slug: 'dairy',
    name: 'Dairy & Bakery',
    iconName: 'local_drink',
    displayOrder: 2,
    isActive: true,
  });
  const catVeg = await CategoryModel.create({
    slug: 'vegetables',
    name: 'Fresh Vegetables',
    iconName: 'eco',
    displayOrder: 3,
    isActive: true,
  });

  const productRice = await ProductModel.create({
    sku: 'prod-rice',
    shopId: shop1._id,
    categoryId: catRice._id,
    name: 'India Gate Basmati Rice',
    brand: 'India Gate',
    description: 'Premium long grain basmati rice',
    unitLabel: 'kg',
    packSizeLabel: '5 kg',
    mrp: 600,
    sellingPrice: 550,
    discountPercent: 8,
    imageKey: 'basmatiRice',
    isFeaturedPopular: true,
    isGroupDealEligible: true,
    isActive: true,
  });
  const productMilk = await ProductModel.create({
    sku: 'prod-milk',
    shopId: shop1._id,
    categoryId: catDairy._id,
    name: 'Amul Taaza Toned Milk',
    brand: 'Amul',
    description: 'Fresh toned milk',
    unitLabel: 'pack',
    packSizeLabel: '500 ml',
    mrp: 60,
    sellingPrice: 55,
    discountPercent: 8,
    imageKey: 'amulMilk',
    isActive: true,
  });
  const productTomato = await ProductModel.create({
    sku: 'prod-tomato',
    shopId: shop2._id,
    categoryId: catVeg._id,
    name: 'Fresh Tomatoes',
    brand: 'Local Farm',
    description: 'Vine ripened tomatoes',
    unitLabel: 'kg',
    packSizeLabel: '1 kg',
    mrp: 100,
    sellingPrice: 90,
    discountPercent: 10,
    imageKey: 'freshTomatoes',
    isActive: true,
  });

  const invRice = await InventoryModel.create({
    productId: productRice._id,
    shopId: shop1._id,
    stockCount: 100,
    lowStockThreshold: 10,
    stockUnit: 'kg',
    isLowStock: false,
  });
  const invMilk = await InventoryModel.create({
    productId: productMilk._id,
    shopId: shop1._id,
    stockCount: 50,
    lowStockThreshold: 10,
    stockUnit: 'pack',
    isLowStock: false,
  });
  const invTomato = await InventoryModel.create({
    productId: productTomato._id,
    shopId: shop2._id,
    stockCount: 40,
    lowStockThreshold: 10,
    stockUnit: 'kg',
    isLowStock: false,
  });

  const categories = { catRice, catDairy, catVeg };
  const products = { productRice, productMilk, productTomato };
  const inventories = { invRice, invMilk, invTomato };

  // ---------------------------------------------------------------------------
  // Coupons
  // ---------------------------------------------------------------------------
  const now = Date.now();
  const group10 = await CouponModel.create({
    code: 'GROUP10',
    title: '10% off combined carts',
    discountType: 'PERCENTAGE',
    discountValue: 10,
    minOrderValue: 300,
    maxDiscountAmount: 75,
    startsAt: new Date(now - 24 * 3600 * 1000),
    expiresAt: new Date(now + 30 * 24 * 3600 * 1000),
    usageLimit: 100,
    usedCount: 0,
    perUserLimit: 10,
    isActive: true,
  });
  const firstBazaar = await CouponModel.create({
    code: 'FIRSTBAZAAR',
    title: 'Flat ₹40 off',
    discountType: 'FIXED',
    discountValue: 40,
    minOrderValue: 250,
    startsAt: new Date(now - 24 * 3600 * 1000),
    expiresAt: new Date(now + 30 * 24 * 3600 * 1000),
    usageLimit: 100,
    usedCount: 0,
    perUserLimit: 10,
    isActive: true,
  });
  const coupons = { group10, firstBazaar };

  return {
    users,
    customers,
    shops,
    vendors,
    partners,
    buildings,
    categories,
    products,
    inventories,
    coupons,
    slots,
    floors,
    flats,
    addresses,
  };
}
