# Delivery Partner Panel – Dashboard Architecture

## 1. Route Map
- **Home Dashboard**: `/(delivery)/index` ([`DeliveryHomeScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/delivery/DeliveryHomeScreen.tsx))
- **Delivery Requests**: `/(delivery)/requests` ([`DeliveryRequestsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/delivery/DeliveryRequestsScreen.tsx))
- **Active Navigation Map**: `/(delivery)/active-map` ([`DeliveryActiveMapScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/delivery/DeliveryActiveMapScreen.tsx))
- **Shop Pickup Scan**: `/(delivery)/shop-pickup` ([`DeliveryShopPickupScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/delivery/DeliveryShopPickupScreen.tsx))
- **Customer Delivery Handover**: `/(delivery)/customer-delivery` ([`DeliveryCustomerHandoverScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/delivery/DeliveryCustomerHandoverScreen.tsx))
- **Earnings & Wallet**: `/(delivery)/earnings` ([`DeliveryEarningsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/delivery/DeliveryEarningsScreen.tsx))
- **Profile & DigiLocker**: `/(delivery)/profile` ([`DeliveryProfileScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/delivery/DeliveryProfileScreen.tsx))

---

## 2. Key Metric Cards & Controls
- **Shift Duty Status Card**: `Go Online` / `Go Offline` toggle (`PATCH /api/v1/delivery/duty-status`).
- **TODAY'S DELIVERIES**: Real count of completed deliveries.
- **TODAY'S EARNINGS**: Sum of delivery payouts from completed orders.
- **COMPLETED ORDERS**: Lifetime completed order count.
- **PENDING ASSIGNMENTS**: Count of nearby available requests.
- **Active Delivery Card**: Displays active route steps (`Heading to Shop`, `Out for Delivery`), customer name, drop flat/building, and action buttons (`Navigate`, `Scan Pickup`).

---

## 3. Navigation Bar
Tabs: `Home`, `Deliveries` (`/requests`), `Earnings`, `Profile`.
