# Customer Panel – Dashboard Architecture

## 1. Route Map
- **Home Storefront**: `/(customer)/index` ([`CustomerHomeScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/customer/CustomerHomeScreen.tsx))
- **Category Shortuts**: `/(customer)/categories` ([`CategoriesScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/customer/CategoriesScreen.tsx))
- **Group Deals Feed**: `/(customer)/group-deals/index` ([`GroupDealsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/customer/GroupDealsScreen.tsx))
- **Group Deal Details**: `/(customer)/group-deals/[dealId]` ([`GroupDealDetailsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/customer/GroupDealDetailsScreen.tsx))
- **Product Details**: `/(customer)/product/[productId]` ([`ProductDetailsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/customer/ProductDetailsScreen.tsx))
- **Multi-Shop Cart**: `/(customer)/cart` ([`MultiShopCartScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/customer/MultiShopCartScreen.tsx))
- **My Orders**: `/(customer)/orders` ([`CustomerOrdersScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/customer/CustomerOrdersScreen.tsx))
- **Profile & Addresses**: `/(customer)/profile` ([`CustomerProfileScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/customer/CustomerProfileScreen.tsx))

---

## 2. Key Dashboard Sections
- **Location Selector**: Building & flat header selector (opens `DeliveryAddressSheet`).
- **Global Search Bar**: Instant search across groceries, products, and nearby shops (`SearchField`).
- **Group Buying Banner**: Promotes up to 25% savings with neighbours.
- **Category Shortcut Grid**: Quick filter icons (Fruits, Veggies, Dairy, Rice, Atta, Oil & Ghee, etc.).
- **Nearby Kirana Shops Carousel**: Displays nearby open shops, distance, rating, and live deal counts.
- **Popular & Best Discounts**: Catalog cards with `+ Add` quantity steppers.

---

## 3. Navigation Bar
Dynamic 5th Tab:
- **Signed Out (`!session`)**: `Home`, `Categories`, `Group Deals`, `Orders`, **`Sign In`** (icon: `account_circle`).
- **Signed In (`session`)**: `Home`, `Categories`, `Group Deals`, `Orders`, **`Profile`** (icon: `person`).
