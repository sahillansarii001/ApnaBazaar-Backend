# Phase 0 Recovery Audit – Frontend UI & Component Audit

## 1. Expo Router & Layout Audit
- **Framework**: Expo SDK 58 / React Native (React 19)
- **Navigation Provider**: `expo-router` using file-based routing (`src/app/`).
- **Layout Stacks**:
  - `(auth)` Layout: Authentication stack.
  - `(customer)` Layout: 5-tab customer navigation (`Home`, `Categories`, `Group Deals`, `Orders`, `Sign In` / `Profile`).
  - `(vendor)` Layout: 5-tab vendor navigation (`Home`, `Products`, `Orders`, `Group Deals`, `Earnings`).
  - `(delivery)` Layout: 4-tab delivery partner navigation (`Home`, `Deliveries`, `Earnings`, `Profile`).
  - `(building-admin)` Layout: 5-tab building admin navigation (`Home`, `Residents`, `Deliveries`, `Notices`, `Profile`).
  - `(super-admin)` Layout: 5-tab super admin navigation (`Home`, `Users`, `Orders`, `Analytics`, `More`).

---

## 2. Shared Components Audit (`src/components/`)
- **Buttons** (`components/buttons/`): `ActionButton` (primary, secondary, soft, neutral, danger, compact, loading, disabled), `IconCircleButton`, `QuantityStepper`.
- **Cards** (`components/cards/`): `MetricCard`, `BarChartCard`.
- **Common** (`components/common/`): `AppIcon`, `BrandLockup`, `EmptyState`, `MobileViewportFrame`, `ProgressBar`, `SectionHeader`, `StatusBadge`, `ProfileAvatarBadge`.
- **Forms** (`components/forms/`): `DeliveryAddressFields`, `FilterChipRow` (with `equalWidthGrid` mode), `OptionalImageField`, `SearchField`.
- **Modals** (`components/modals/`): `BottomSheetModal`, `EditProfileSheet`.
- **Navigation** (`components/navigation/`): `ContextualHeader`, `RoleBottomBar` (equal width spacing `justifyContent: 'space-around'`), `StickyFooterBar`, `UnifiedHeader`.

---

## 3. Screen Feature Audit (`src/features/`)
- All 32 feature screens compiled with `npx tsc --noEmit` returning **0 errors**.
- All empty states, loading indicators, error banners, and modal sheets are implemented.
- Dynamic 5th bottom tab in customer layout displays **"Sign In"** (icon: `account_circle`) when signed out and **"Profile"** (icon: `person`) when signed in.
