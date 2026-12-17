# Building Admin Panel – Documentation Overview

## Role Summary
The **Building Admin Panel** (`/(building-admin)`) is the residential society committee workspace in ApnaBazar. It manages residential society details, floor & flat registries, resident onboarding verification requests, gate delivery coordination slots, and society announcements.

## Authorized Access
- **Required Role**: `BUILDING_ADMIN`
- **Entry Route**: `/(building-admin)`
- **Zustand Store**: `useBuildingAdminStore` (`src/store/buildingAdminStore.ts`)
- **Backend Service**: `buildingAdminService` (`src/services/buildingAdminService.ts`)

## Panel Sub-Documents
1. [`DASHBOARD.md`](./DASHBOARD.md): Building Admin dashboard layout, metrics, and navigation.
2. [`FEATURES.md`](./FEATURES.md): Features breakdown (Flats, Residents, Delivery Slots, Announcements).
3. [`BUTTON_ACTIONS.md`](./BUTTON_ACTIONS.md): Interactive element action matrix.
4. [`DATA_FLOW.md`](./DATA_FLOW.md): Cross-panel data flow mapping.
