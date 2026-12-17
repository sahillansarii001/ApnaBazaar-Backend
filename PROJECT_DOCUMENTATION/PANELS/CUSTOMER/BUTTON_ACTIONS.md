# Customer Panel – Interactive Element & Button Action Table

| Page | Element / Button | Trigger Action | Frontend Handler | API Endpoint | Backend Operation | Database Effect | Next Action / Response |
|---|---|---|---|---|---|---|---|
| `Home` | `Search Bar` | Search catalog/shops | `setSearchQuery(text)` | `GET /products?search=` | `productsService.searchProducts` | Reads `ProductModel` | Catalog results update |
| `Home` | `+ Add` | Add item to cart | `addToCart(product, 1)` | `POST /cart/items` | `cartService.addItem` | Updates `Cart.items` in DB | Cart badge count increments |
| `Group Deals` | `+ Create Group` | Open campaign sheet | `handleOpenCreateGroup()` | None | Auth check / Local UI | None | Opens `CreateGroupDealSheet` |
| `Group Deals` | `Create Group Deal` | Launch group campaign | `createGroupDeal(values)` | `POST /groups` | `groupsService.createGroupDeal` | Creates `GroupDealCampaign` in DB | Routes to group deal details |
| `Group Details` | `Join Group Deal` | Commit quantity to deal | `joinGroupDeal(id, qty)` | `POST /groups/:id/join` | `groupsService.joinGroupDeal` | Updates `currentCommittedQuantity`, creates `GroupDealParticipant` | Progress bar updates in real time |
| `Cart` | `Apply Coupon` | Apply promo code | `applyCouponCode(code)` | `POST /coupons/apply` | `couponsService.validateCoupon` | Validates coupon rules | Bill summary updates with discount |
| `Cart` | `Proceed to Checkout` | Open payment sheet | `handleCheckout()` | None | Checks address & auth | None | Opens `CheckoutPaymentSheet` |
| `Cart` | `Pay & Place Order` | Execute checkout | `submitOrderCheckout(method)` | `POST /orders/checkout` | `ordersService.createCheckoutOrder` | Creates parent `Order`, `ShopOrder`s, `DeliveryAssignment` | Cart cleared, routes to `/(customer)/orders` |
| `Orders` | `Reorder` | Rebuild cart from past order | `reorderLastOrder(orderId)` | `POST /cart/items` | `cartService.addItem` | Re-populates `Cart` in DB | Routes to `/(customer)/cart` |
| `Profile` | `Manage Addresses` | Open address sheet | `setIsAddressSheetOpen(true)` | None | Local UI state | None | Opens `DeliveryAddressSheet` |
| `Profile` | `Sign Out` | Log out session | `handleLogout()` | None | Clears Zustand `sessionStore` & `localStorage` | None | Redirects to `/(customer)` |
