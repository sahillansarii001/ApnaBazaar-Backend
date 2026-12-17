# Vendor Panel – Dashboard Architecture

## 1. Route Map
- **Home Dashboard**: `/(vendor)/index` ([`VendorHomeScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/vendor/VendorHomeScreen.tsx))
- **Products & Stock**: `/(vendor)/products` ([`VendorProductsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/vendor/VendorProductsScreen.tsx))
- **Shop Orders**: `/(vendor)/orders` ([`VendorOrdersScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/vendor/VendorOrdersScreen.tsx))
- **Group Deals Publishing**: `/(vendor)/group-deals` ([`VendorGroupDealsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/vendor/VendorGroupDealsScreen.tsx))
- **Earnings & Settlements**: `/(vendor)/earnings` ([`VendorEarningsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/vendor/VendorEarningsScreen.tsx))

---

## 2. Key Metric Cards & Controls
- **Shop Duty Toggle**: `Open` / `Closed` switch (`PATCH /api/v1/shops/me/status`).
- **TODAY'S SALES**: Net sales revenue from fulfilled shop orders.
- **PENDING ORDERS**: Incoming orders needing vendor preparation.
- **ACTIVE SKUs**: Listed product catalog count.
- **LOW STOCK ALERTS**: Products with stock quantity below threshold.
- **Pending Orders Section**: Cards with "Accept & Start Preparing" and "Ready for Pickup".

---

## 3. Navigation Bar
Tabs: `Home`, `Products`, `Orders`, `Group Deals`, `Earnings`.
