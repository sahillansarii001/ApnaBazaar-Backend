# Super Admin Panel – Documentation Overview

## Role Summary
The **Super Admin Panel** (`/(super-admin)`) is the central platform operator workspace in ApnaBazar. It provides overall oversight of marketplace revenue (GMV), merchant applications, rider eKYC verifications, customer account controls, global order management, platform analytics, and customer support tickets.

## Authorized Access
- **Required Role**: `SUPER_ADMIN`
- **Entry Route**: `/(super-admin)`
- **Zustand Store**: `useSuperAdminStore` (`src/store/superAdminStore.ts`)
- **Backend Service**: `adminService` (`src/modules/admin/admin.service.ts`)

## Panel Sub-Documents
1. [`DASHBOARD.md`](./DASHBOARD.md): Dashboard layout, metrics, chart cards, and navigation structure.
2. [`FEATURES.md`](./FEATURES.md): Detailed breakdown of all platform management features.
3. [`BUTTON_ACTIONS.md`](./BUTTON_ACTIONS.md): Complete interactive element action table mapping buttons to APIs, DB operations, and responses.
4. [`DATA_FLOW.md`](./DATA_FLOW.md): Data flow mapping for Super Admin actions propagating across the platform.
