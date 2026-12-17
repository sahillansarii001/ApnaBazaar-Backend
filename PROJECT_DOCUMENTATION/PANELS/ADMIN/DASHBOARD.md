# Building Admin Panel – Dashboard Architecture

## 1. Route Map
- **Home Dashboard**: `/(building-admin)/index` ([`BuildingHomeScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/building-admin/BuildingHomeScreen.tsx))
- **Resident Approvals**: `/(building-admin)/residents` ([`BuildingResidentsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/building-admin/BuildingResidentsScreen.tsx))
- **Floors & Flats**: `/(building-admin)/floors-flats` ([`BuildingFlatsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/building-admin/BuildingFlatsScreen.tsx))
- **Gate Deliveries Overview**: `/(building-admin)/deliveries` ([`BuildingDeliveriesScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/building-admin/BuildingDeliveriesScreen.tsx))
- **Announcements**: `/(building-admin)/announcements` ([`BuildingAnnouncementsScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/building-admin/BuildingAnnouncementsScreen.tsx))
- **Building Profile**: `/(building-admin)/profile` ([`BuildingProfileScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/building-admin/BuildingProfileScreen.tsx))

---

## 2. Key Metric Cards
- **VERIFIED RESIDENTS**: Total verified flat occupant count (`verifiedResidentsCount`).
- **TOTAL FLATS**: Declared flats count across all floors (`totalFlatsCount`).
- **DECLARED FLOORS**: Total floor count (`declaredFloorsCount`).
- **PENDING APPROVALS**: Count of pending resident verification requests.

---

## 3. Navigation Bar
Tabs: `Home`, `Residents`, `Deliveries`, `Notices` (`/announcements`), `Profile`.
