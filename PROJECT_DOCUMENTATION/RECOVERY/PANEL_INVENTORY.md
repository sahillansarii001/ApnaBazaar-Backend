# Phase 0 Recovery Audit – Operational Panel Inventory

## 1. Role Panel Summary

ApnaBazar features 5 operational role panels operating off a unified database and real-time backend:

| Panel Name | Target Audience | Primary Route | Guard Hook | Core Functionalities |
|---|---|---|---|---|
| **Super Admin** | Platform Operators | `/(super-admin)` | `useRoleWorkspaceGuard('super-admin')` | Merchant/Rider approvals, customer account block/reactivate, platform GMV analytics, support tickets, bulk actions. |
| **Building Admin** | Society Committee | `/(building-admin)` | `useRoleWorkspaceGuard('building-admin')` | Society profile, floor/flat hierarchy, resident onboarding approvals, delivery gate slot toggles, society notices, group deal creation & consolidation. |
| **Vendor** | Kirana Shop Owners | `/(vendor)` | `useRoleWorkspaceGuard('vendor')` | Shop status (`Open`/`Closed`), SKU catalog, order fulfillment, package pickup QR generation, standardized rejection codes, settlement ledgers. |
| **Delivery Partner** | Delivery Riders | `/(delivery)` | `useRoleWorkspaceGuard('delivery')` | Duty availability (`Online`/`Offline`), offline duty lock, atomic single-delivery claim, pickup QR scan, customer handover QR scan, active map navigation, wallet payouts. |
| **Customer** | Shoppers / Residents | `/(customer)` | Guest / `useRoleWorkspaceGuard('customer')` | Grocery search, multi-shop shared cart, group buying participation, UPI/Card/COD checkout, date-filtered order history, delivery address management, dynamic 5th bottom tab. |

---

## 2. Screen Route Mapping per Panel

### A. Super Admin Panel (`app/(super-admin)`)
- `index.tsx` -> [`SuperAdminHomeScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/super-admin/SuperAdminHomeScreen.tsx): GMV stats, pending vendor card, analytics overview.
- `vendor-verification.tsx` -> [`SuperAdminVendorVerificationScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/super-admin/SuperAdminVendorVerificationScreen.tsx): Merchant KYC document verification & decision buttons.
- `customers.tsx` -> [`SuperAdminCustomersScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/super-admin/SuperAdminCustomersScreen.tsx): Customer accounts, status filtering, block/reactivate, profile edit modal.
- `orders.tsx` -> [`SuperAdminOrdersScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/super-admin/SuperAdminOrdersScreen.tsx): Marketplace orders timeline.
- `analytics.tsx` -> [`SuperAdminAnalyticsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/super-admin/SuperAdminAnalyticsScreen.tsx): Revenue & commission breakdown.
- `more.tsx` -> [`SuperAdminMoreScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/super-admin/SuperAdminMoreScreen.tsx): Rider eKYC approvals, system controls, bulk actions.

### B. Building Admin Panel (`app/(building-admin)`)
- `index.tsx` -> [`BuildingHomeScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/building-admin/BuildingHomeScreen.tsx): Dashboard metrics, pending approvals.
- `residents.tsx` -> [`BuildingResidentsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/building-admin/BuildingResidentsScreen.tsx): Resident onboarding requests (`All`, `Verified`, `Pending`, `Rejected`).
- `floors-flats.tsx` -> [`BuildingFlatsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/building-admin/BuildingFlatsScreen.tsx): Floor creation & flat registry with occupant details.
- `deliveries.tsx` -> [`BuildingDeliveriesScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/building-admin/BuildingDeliveriesScreen.tsx): Delivery slot toggles & gate delivery tracking.
- `announcements.tsx` -> [`BuildingAnnouncementsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/building-admin/BuildingAnnouncementsScreen.tsx): Society notice publication & management.
- `profile.tsx` -> [`BuildingProfileScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/building-admin/BuildingProfileScreen.tsx): Building profile & address settings.

### C. Vendor Panel (`app/(vendor)`)
- `index.tsx` -> [`VendorHomeScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/vendor/VendorHomeScreen.tsx): Shop duty switch, metrics, order cards.
- `products.tsx` -> [`VendorProductsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/vendor/VendorProductsScreen.tsx): SKU catalog management (Add/Edit/Delete).
- `orders.tsx` -> [`VendorOrdersScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/vendor/VendorOrdersScreen.tsx): Order fulfillment (`Accept`, `Prepare`, `Packed`, `Hand Over / Ready`).
- `group-deals.tsx` -> [`VendorGroupDealsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/vendor/VendorGroupDealsScreen.tsx): Group buying campaign feed.
- `earnings.tsx` -> [`VendorEarningsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/vendor/VendorEarningsScreen.tsx): Settlement ledger & withdrawal requests.

### D. Delivery Partner Panel (`app/(delivery)`)
- `index.tsx` -> [`DeliveryHomeScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/delivery/DeliveryHomeScreen.tsx): Shift duty status, metrics, active route card.
- `requests.tsx` -> [`DeliveryRequestsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/delivery/DeliveryRequestsScreen.tsx): Delivery request queue (`New`, `Active`, `Completed`).
- `active-map.tsx` -> [`DeliveryActiveMapScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/delivery/DeliveryActiveMapScreen.tsx): Real-time route map with dynamic destination switching.
- `shop-pickup.tsx` -> [`DeliveryShopPickupScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/delivery/DeliveryShopPickupScreen.tsx): Camera & manual package QR pickup scanner.
- `customer-delivery.tsx` -> [`DeliveryCustomerHandoverScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/delivery/DeliveryCustomerHandoverScreen.tsx): Customer doorstep handover QR scanner.
- `earnings.tsx` -> [`DeliveryEarningsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/delivery/DeliveryEarningsScreen.tsx): Wallet balance, earnings ledgers, payout withdrawals.
- `profile.tsx` -> [`DeliveryProfileScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/delivery/DeliveryProfileScreen.tsx): Rider profile & DigiLocker eKYC details.

### E. Customer Panel (`app/(customer)`)
- `index.tsx` -> [`CustomerHomeScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/customer/CustomerHomeScreen.tsx): Search, categories, shops, discounts, group deal banners.
- `categories.tsx` -> [`CategoriesScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/customer/CategoriesScreen.tsx): Category shortcut grid & filtering.
- `group-deals/index.tsx` -> [`GroupDealsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/customer/GroupDealsScreen.tsx): Equal-width grid group deal tabs.
- `group-deals/[dealId].tsx` -> [`GroupDealDetailsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/customer/GroupDealDetailsScreen.tsx): Campaign progress, tier price drops, join modal.
- `product/[productId].tsx` -> [`ProductDetailsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/customer/ProductDetailsScreen.tsx): SKU details, pack size options, cart steppers.
- `cart.tsx` -> [`MultiShopCartScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/customer/MultiShopCartScreen.tsx): Shared multi-shop cart, bill breakdown, payment sheet.
- `orders.tsx` -> [`CustomerOrdersScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/customer/CustomerOrdersScreen.tsx): Order search bar, date sorting, live timeline, reorder button.
- `profile.tsx` -> [`CustomerProfileScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/customer/CustomerProfileScreen.tsx): Account profile & delivery address management.
