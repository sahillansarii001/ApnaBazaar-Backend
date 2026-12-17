# Super Admin Panel – Dashboard Architecture

## 1. Route Map
- **Home Dashboard**: `/(super-admin)/index` ([`SuperAdminHomeScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/super-admin/SuperAdminHomeScreen.tsx))
- **Vendor Verification Queue**: `/(super-admin)/vendor-verification` ([`SuperAdminVendorVerificationScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/super-admin/SuperAdminVendorVerificationScreen.tsx))
- **All Orders Timeline**: `/(super-admin)/orders` ([`SuperAdminOrdersScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/super-admin/SuperAdminOrdersScreen.tsx))
- **Customer Accounts**: `/(super-admin)/customers` ([`SuperAdminCustomersScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/super-admin/SuperAdminCustomersScreen.tsx))
- **Platform Analytics**: `/(super-admin)/analytics` ([`SuperAdminAnalyticsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/super-admin/SuperAdminAnalyticsScreen.tsx))
- **More & System Controls**: `/(super-admin)/more` ([`SuperAdminMoreScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/super-admin/SuperAdminMoreScreen.tsx))

---

## 2. Key Dashboard Metric Cards
- **TODAY'S REVENUE**: Real-time sum of platform GMV and 4% commission earnings (`formatRupees(totalRevenue)`).
- **TOTAL ORDERS**: Today's marketplace order volume.
- **CUSTOMERS**: Total customer count with active status pill.
- **VENDORS**: Total Kirana shop count with `PendingVendorsCount` badge.
- **DELIVERY PARTNERS**: Total delivery partners count with `OnlinePartnersCount` indicator.
- **ACTIVE GROUP DEALS**: Total live group deal campaigns across all societies.
- **Daily Platform GMV Bar Chart**: Hourly breakdown of individual vs. group deal sales volume.
- **Pending Vendor Approvals Card**: Strictly displays the next pending vendor application (`v.status === 'pending'`).

---

## 3. Navigation Bar
Tabs: `Home`, `Users` (`/customers`), `Orders`, `Analytics`, `More`.
