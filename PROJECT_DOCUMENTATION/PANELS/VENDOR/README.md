# Vendor Panel – Documentation Overview

## Role Summary
The **Vendor Panel** (`/(vendor)`) is the Kirana shop owner operational workspace in ApnaBazar. It handles shop duty status (`Open`/`Closed`), product/SKU catalog management, inventory stock levels, order fulfillment (Preparing -> Ready for Pickup), package pickup QR generation, group deal publishing, and settlement ledgers.

## Authorized Access
- **Required Role**: `VENDOR` (Must have `approvalStatus === 'APPROVED'`)
- **Entry Route**: `/(vendor)`
- **Zustand Store**: `useVendorStore` (`src/store/vendorStore.ts`)
- **Backend Service**: `vendorsService` & `productsService` (`src/modules/vendors`, `src/modules/products`)

## Panel Sub-Documents
1. [`DASHBOARD.md`](./DASHBOARD.md): Vendor dashboard layout, metrics, and shop status toggle.
2. [`FEATURES.md`](./FEATURES.md): Products, orders, inventory alerts, group buying publishing, settlements.
3. [`BUTTON_ACTIONS.md`](./BUTTON_ACTIONS.md): Comprehensive button action matrix.
4. [`DATA_FLOW.md`](./DATA_FLOW.md): Multi-shop order splitting and vendor data flow.
