# Customer Panel – Documentation Overview

## Role Summary
The **Customer Panel** (`/(customer)`) is the shopper storefront workspace in ApnaBazar. It allows guest and signed-in shoppers to search groceries, browse categories, view nearby Kirana stores, build a multi-shop shared cart, participate in neighbourhood group deals, checkout with online/COD payment, track live delivery progression, and manage profile/addresses.

## Authorized Access
- **Guest Access**: Guest shoppers browse products, categories, shops, and group deals freely without signing in.
- **Sign In Trigger**: Prompted when tapping Profile, joining/creating group deals, or proceeding to checkout.
- **Entry Route**: `/(customer)`
- **Zustand Store**: `useCustomerStore` & `useSessionStore`
- **Backend Service**: `customersService`, `cartService`, `ordersService`, `groupsService`

## Panel Sub-Documents
1. [`DASHBOARD.md`](./DASHBOARD.md): Customer home layout, categories, shop carousels, group deal banners.
2. [`FEATURES.md`](./FEATURES.md): Catalog search, multi-shop cart, group buying, checkout, order history.
3. [`BUTTON_ACTIONS.md`](./BUTTON_ACTIONS.md): Exhaustive interactive element action table.
4. [`DATA_FLOW.md`](./DATA_FLOW.md): Cart & checkout data flow mapping.
