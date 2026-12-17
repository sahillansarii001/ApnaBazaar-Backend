# Workflow Documentation – Product Catalog & SKU Management

## 1. Overview
Products are listed by Kirana vendors under specific shops and assigned to product categories (Fruits, Veggies, Dairy, Rice, Atta, Oil & Ghee, Household, etc.).

---

## 2. End-to-End Product Lifecycle
```text
1. VENDOR CATALOG CREATION
   Vendor opens /(vendor)/products -> Taps "+ Add Product"
   Fills SKU details: Name, Description, Unit Label, Base Price, Discounted Price, Stock Quantity, Group Deal Eligibility, Photo.
   POST /api/v1/products -> Product saved in MongoDB under `Shop.shopId`.

2. INVENTORY STOCK UPDATES
   Vendor edits stock levels anytime -> PATCH /api/v1/products/:id ({ stockQuantity: 25 })
   If stock reaches 0 -> Product badge updates to "Out of Stock" across Customer storefront.

3. CUSTOMER CATALOG DISCOVERY
   Customers search products on /(customer) -> GET /api/v1/products?search=&categoryId=
   Filtered catalog cards display product photos, discount badges, unit prices, and +Add quantity steppers.
```
