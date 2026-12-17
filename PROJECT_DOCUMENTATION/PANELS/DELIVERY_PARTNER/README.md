# Delivery Partner Panel – Documentation Overview

## Role Summary
The **Delivery Partner Panel** (`/(delivery)`) is the rider operational workspace in ApnaBazar. It manages duty availability (`Online`/`Offline`), atomic single-delivery order acceptance, route navigation, package QR pickup scanning, customer handover QR scanning, and wallet earnings withdrawals.

## Authorized Access
- **Required Role**: `DELIVERY_PARTNER` (Must have `approvalStatus === 'APPROVED'`)
- **Entry Route**: `/(delivery)`
- **Zustand Store**: `useDeliveryStore` (`src/store/deliveryStore.ts`)
- **Backend Service**: `deliveryService` & `qrService` (`src/modules/delivery`, `src/modules/qr`)

## Panel Sub-Documents
1. [`DASHBOARD.md`](./DASHBOARD.md): Shift status card, KPI metrics, active delivery summary card.
2. [`FEATURES.md`](./FEATURES.md): Duty management, single active order lock, QR pickup/handover, wallet payouts.
3. [`BUTTON_ACTIONS.md`](./BUTTON_ACTIONS.md): Full interactive element action table.
4. [`DATA_FLOW.md`](./DATA_FLOW.md): Atomic claim & QR verification data flow map.
