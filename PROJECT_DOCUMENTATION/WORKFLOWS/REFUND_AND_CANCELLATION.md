# Workflow Documentation – Refund & Order Cancellation Architecture

## 1. Order Cancellation Rules
- **Customer Cancellation**: Customers can cancel orders prior to merchant pickup confirmation (`CONFIRMED` status).
- **Merchant Cancellation**: Vendors can reject an order if items are out of stock.

---

## 2. Refund Processing Flow
```text
Order Cancelled / Group Deal Expiry
       │
       ▼
POST /api/v1/refunds/process ({ orderId, reason })
       │
       ▼
Backend Refund Controller:
       ├─ Updates `Order.paymentStatus` = 'REFUNDED'
       ├─ Releases reserved stock in `ProductModel`
       ├─ Reverses vendor pending settlements
       └─ Triggers Razorpay / UPI refund credit back to customer source account
```
