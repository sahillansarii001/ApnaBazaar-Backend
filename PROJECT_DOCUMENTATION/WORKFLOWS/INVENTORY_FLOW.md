# Workflow Documentation – Real-Time Inventory & Stock Reservation

## 1. Overview
Inventory levels are tracked per SKU in `ProductModel.stockQuantity`.

---

## 2. Stock Reservation Rules
- **Cart & Checkout**: Stock quantity is verified before checkout. Successful checkout decrements `stockQuantity`.
- **Group Deals**: When a customer joins an active group deal (`POST /api/v1/groups/:id/join`), stock is reserved atomically in MongoDB.
- **Group Expiry Release**: If a group deal fails to reach its target quantity by `expiresAt`, `/groups/sweep-expired` releases the reserved stock back into available inventory and cancels the campaign without charging participants.
