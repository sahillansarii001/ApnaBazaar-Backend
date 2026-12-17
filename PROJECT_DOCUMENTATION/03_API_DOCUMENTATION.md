# 03 Comprehensive API Documentation

> **Base URL**: `http://127.0.0.1:5000/api/v1`  
> **Headers**: `Content-Type: application/json`, `Authorization: Bearer <JWT_TOKEN>`  
> **Response Envelope**: `{ "success": boolean, "message": string, "data": T, "errorCode"?: string, "timestamp": string }`

---

## 1. Authentication & Identity API (`/auth`, `/users`)

| Method | Endpoint | Auth | Roles | Description | Request Body / Params | Response Data |
|---|---|---|---|---|---|---|
| `POST` | `/auth/login` | None | Public | Sign in with email or mobile + password | `{ identifier, password }` | `{ token, session: UserSession }` |
| `POST` | `/auth/register` | None | Public | Step 1 registration | `{ role, fullName, phone, email, ...roleFields }` | `{ userId, requiresOtp: true, maskedEmail }` |
| `POST` | `/auth/otp/verify` | None | Public | Step 2 OTP verification | `{ userId, otpCode: "123456" }` | `{ success: true, verified: true }` |
| `POST` | `/auth/set-password` | None | Public | Step 3 Set password | `{ userId, password }` | `{ token, session: UserSession }` |
| `GET` | `/auth/me` | Bearer | Any | Fetch current authenticated session | None | `{ session: UserSession }` |
| `POST` | `/auth/refresh` | Bearer | Any | Rehydrate JWT token | None | `{ token, session: UserSession }` |
| `GET` | `/users/me/profile` | Bearer | Any | Fetch user profile & default address | None | `{ profile, addresses }` |
| `PATCH` | `/users/me/profile` | Bearer | Any | Update profile details (Name, Phone, Email, Avatar) | `{ fullName, phone, email, avatarUrl }` | `{ profile: UserProfile }` |
| `POST` | `/users/me/addresses` | Bearer | Customer | Save new delivery address | `{ tag, buildingName, flatDetail, area, city, pinCode, lat, lng }` | `{ address: CustomerAddress }` |
| `DELETE` | `/users/me/addresses/:id` | Bearer | Customer | Delete saved address | None | `{ success: true }` |

---

## 2. Vendor & Shop Management API (`/vendors`, `/shops`, `/products`, `/categories`)

| Method | Endpoint | Auth | Roles | Description | Request Body / Params | Response Data |
|---|---|---|---|---|---|---|
| `GET` | `/shops` | None | Public | List open Kirana shops | Query: `?lat=&lng=&buildingId=` | `Array<Shop>` |
| `GET` | `/shops/:id` | None | Public | Get shop profile & listed products | `params.id` | `{ shop: Shop, products: Array<Product> }` |
| `GET` | `/categories` | None | Public | Fetch product categories | None | `Array<Category>` |
| `GET` | `/products` | None | Public | Search/filter product catalog | Query: `?search=&categoryId=&shopId=` | `Array<Product>` |
| `GET` | `/vendors/me/dashboard` | Bearer | Vendor | Fetch vendor shop dashboard & orders | None | `{ shop, metrics, products, orders, groupDeals }` |
| `PATCH` | `/shops/me/status` | Bearer | Vendor | Toggle shop Open/Closed duty | `{ isOpen: boolean }` | `{ isOpen: boolean }` |
| `POST` | `/products` | Bearer | Vendor | Add new SKU to shop catalog | `{ categoryId, name, description, unitLabel, basePrice, discountedPrice, stockQuantity, isEligibleForGroupDeals, imageUrl }` | `{ product: Product }` |
| `PATCH` | `/products/:id` | Bearer | Vendor | Edit SKU details or stock | `{ basePrice, discountedPrice, stockQuantity, imageUrl }` | `{ product: Product }` |
| `DELETE` | `/products/:id` | Bearer | Vendor | Delete SKU from shop | `params.id` | `{ success: true }` |
| `PATCH` | `/vendors/orders/:id/status` | Bearer | Vendor | Update order fulfillment status | `{ status: 'preparing' \| 'ready' \| 'done' }` | `{ shopOrder: ShopOrder }` |
| `POST` | `/vendors/orders/:id/reject` | Bearer | Vendor | Reject incoming order | `{ reason }` | `{ shopOrder: ShopOrder }` |

---

## 3. Customer Cart & Checkout API (`/cart`, `/orders`, `/groups`, `/coupons`)

| Method | Endpoint | Auth | Roles | Description | Request Body / Params | Response Data |
|---|---|---|---|---|---|---|
| `GET` | `/cart` | Bearer | Customer | Fetch current customer multi-shop cart | None | `{ items, billSummary }` |
| `POST` | `/cart/items` | Bearer | Customer | Add/update item in cart | `{ productId, shopId, quantity }` | `{ items, billSummary }` |
| `DELETE` | `/cart/items/:productId` | Bearer | Customer | Remove item from cart | `params.productId` | `{ items, billSummary }` |
| `POST` | `/orders/checkout` | Bearer | Customer | Execute checkout & create split orders | `{ buildingName, flatLabel, paymentMethod, couponCode, deliveryInstructions }` | `{ order: Order, shopOrders: Array<ShopOrder> }` |
| `GET` | `/orders/me` | Bearer | Customer | List customer order history & timelines | None | `Array<Order>` |
| `GET` | `/orders/:orderId` | Bearer | Customer/Admin | Get detailed order breakdown & status history | `params.orderId` | `{ order: Order, shopOrders, packages, statusHistory }` |
| `POST` | `/orders/:orderId/cancel` | Bearer | Customer | Cancel unpicked order | `{ reason }` | `{ order: Order }` |
| `GET` | `/groups` | None | Public | List active group deal campaigns | Query: `?buildingId=&productId=` | `Array<GroupDealCampaign>` |
| `POST` | `/groups` | Bearer | Customer/Vendor | Launch new group deal campaign | `{ productId, targetQuantity, initialQuantity, buildingName }` | `{ campaign: GroupDealCampaign }` |
| `POST` | `/groups/:id/join` | Bearer | Customer | Join active group deal campaign | `{ quantity }` | `{ campaign: GroupDealCampaign, participant }` |
| `POST` | `/coupons/apply` | Bearer | Customer | Validate promo coupon code | `{ code, cartTotal }` | `{ discountAmount, finalTotal }` |

---

## 4. Delivery Partner & QR Verification API (`/delivery`, `/qr`)

| Method | Endpoint | Auth | Roles | Description | Request Body / Params | Response Data |
|---|---|---|---|---|---|---|
| `GET` | `/delivery/workspace` | Bearer | Delivery | Fetch rider workspace & assignments | None | `{ partner, assignments, payouts }` |
| `PATCH` | `/delivery/duty-status` | Bearer | Delivery | Toggle rider duty Online/Offline | `{ isOnline: boolean }` | `{ isOnline: boolean }` |
| `POST` | `/delivery/location` | Bearer | Delivery | Broadcast current GPS location | `{ latitude, longitude }` | `{ success: true }` |
| `POST` | `/delivery/assignments/:id/accept` | Bearer | Delivery | Atomically claim open delivery task | `params.id` | `{ assignment: DeliveryAssignment }` |
| `POST` | `/delivery/assignments/:id/reject` | Bearer | Delivery | Reject/return assignment to pool | `params.id` | `{ success: true }` |
| `POST` | `/qr/package/:packageId/issue` | Bearer | Vendor/Customer | Issue signed `ABQR1` QR token | `{ purpose: 'PICKUP' \| 'HANDOVER' }` | `{ token, qrDataUrl, packageCode }` |
| `POST` | `/qr/verify` | Bearer | Delivery/Admin | Verify package QR token, package code or order # | `{ token, purpose: 'PICKUP' \| 'HANDOVER' }` | `{ verified: true, packageCode }` |
| `POST` | `/delivery/assignments/:id/out-for-delivery` | Bearer | Delivery | Mark order Out for Delivery | `params.id` | `{ assignment: DeliveryAssignment }` |
| `POST` | `/delivery/assignments/:id/complete` | Bearer | Delivery | Complete customer handover delivery | `{ handoverQrToken }` | `{ assignment: DeliveryAssignment }` |
| `POST` | `/delivery/payouts/withdraw` | Bearer | Delivery | Withdraw available wallet earnings | None | `{ payout: DeliveryPayout }` |

---

## 5. Building Admin API (`/buildings`, `/residents`, `/announcements`)

| Method | Endpoint | Auth | Roles | Description | Request Body / Params | Response Data |
|---|---|---|---|---|---|---|
| `GET` | `/buildings` | None | Public | List verified residential buildings | None | `Array<Building>` |
| `GET` | `/buildings/me/dashboard` | Bearer | Building Admin | Fetch building dashboard & registry | None | `{ buildingName, floors, residents, windows, announcements }` |
| `PATCH` | `/buildings/me/profile` | Bearer | Building Admin | Update society profile & address | `{ buildingName, address, gateInstructions }` | `{ building: Building }` |
| `POST` | `/buildings/me/floors` | Bearer | Building Admin | Add new floor to building | `{ name }` | `{ floor: BuildingFloor }` |
| `POST` | `/buildings/me/floors/:floorId/flats` | Bearer | Building Admin | Add new flat with resident details | `{ flatNumber, residentName, occupancyType, phone }` | `{ flat: Flat }` |
| `PATCH` | `/residents/:id/review` | Bearer | Building Admin | Approve or reject resident request | `{ decision: 'APPROVED' \| 'REJECTED' }` | `{ membership: ResidentMembership }` |
| `PATCH` | `/buildings/me/slots/:id/toggle` | Bearer | Building Admin | Toggle delivery gate slot active | `params.id` | `{ slot: BuildingDeliverySlot }` |
| `POST` | `/announcements` | Bearer | Building Admin | Publish society announcement | `{ category, title, body }` | `{ announcement: Announcement }` |
| `PATCH` | `/announcements/:id` | Bearer | Building Admin | Edit published announcement | `{ title, body }` | `{ announcement: Announcement }` |
| `DELETE` | `/announcements/:id` | Bearer | Building Admin | Delete published announcement | `params.id` | `{ success: true }` |

---

## 6. Super Admin API (`/admin`)

| Method | Endpoint | Auth | Roles | Description | Request Body / Params | Response Data |
|---|---|---|---|---|---|---|
| `GET` | `/admin/dashboard/stats` | Bearer | Super Admin | Fetch global GMV & platform stats | None | `{ totalRevenue, totalOrders, customersCount, vendorsCount, pendingVendorsCount, deliveryPartnersCount }` |
| `GET` | `/admin/vendors/applications` | Bearer | Super Admin | List vendor verification applications | None | `Array<VendorApplication>` |
| `PATCH` | `/admin/vendors/applications/:id` | Bearer | Super Admin | Approve/reject vendor application | `{ decision: 'approved' \| 'rejected' \| 'docs-requested' }` | `{ application }` |
| `GET` | `/admin/delivery-partners` | Bearer | Super Admin | List delivery partners & eKYC | None | `Array<DeliveryPartner>` |
| `PATCH` | `/admin/delivery-partners/:id/verification` | Bearer | Super Admin | Approve/reject rider eKYC | `{ decision: 'approved' \| 'rejected' }` | `{ partner }` |
| `GET` | `/admin/customers` | Bearer | Super Admin | List platform customer accounts | Query: `?status=&search=` | `Array<PlatformCustomer>` |
| `PATCH` | `/admin/customers/:id/status` | Bearer | Super Admin | Block or reactivate customer account | `{ status: 'active' \| 'blocked' }` | `{ customer }` |
| `PATCH` | `/admin/customers/:id/profile` | Bearer | Super Admin | Edit customer profile details | `{ fullName, phone, email, zone }` | `{ customer }` |
| `GET` | `/admin/orders` | Bearer | Super Admin | List all marketplace orders | Query: `?status=&search=` | `Array<Order>` |
| `PATCH` | `/admin/vendors/applications/bulk` | Bearer | Super Admin | Bulk review vendor applications | `{ vendorIds, decision }` | `{ successful, failed, totalProcessed }` |
| `POST` | `/admin/payouts/bulk-process` | Bearer | Super Admin | Bulk process partner payouts | `{ payoutIds }` | `{ successful, failed, totalProcessed }` |
| `GET` | `/admin/support/tickets` | Bearer | Super Admin | Fetch open support tickets | None | `Array<SupportTicket>` |
| `GET` | `/chat/orders/:orderId/messages` | Bearer | Customer/Vendor/Delivery/Admin | List order chat messages | `params.orderId` | `Array<OrderMessage>` |
| `POST` | `/chat/orders/:orderId/messages` | Bearer | Customer/Vendor/Delivery/Admin | Post message to order chat | `{ message }` | `{ message: OrderMessage }` |
