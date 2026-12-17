# Vendor Panel – Interactive Element & Button Action Table

| Page | Element / Button | Trigger Action | Frontend Handler | API Endpoint | Backend Operation | Database Effect | Next Action / Response |
|---|---|---|---|---|---|---|---|
| `Home` | `Toggle Shop Duty` | Open / Close shop | `toggleShopOpen()` | `PATCH /shops/me/status` | `shopsService.updateStatus` | `Shop.isOpen` toggled | Shop status badge updates |
| `Products` | `+ Add Product` | Open SKU form | `setIsAddModalOpen(true)` | None | Local UI state | None | Opens Add Product modal |
| `Products` | `Save Product` | Save new SKU | `createProduct(values)` | `POST /products` | `productsService.createProduct` | Creates `Product` in DB | Product list refreshes |
| `Products` | `Update Stock` | Edit price/stock | `updateProduct(id, patch)` | `PATCH /products/:id` | `productsService.updateProduct` | Updates `Product` stock & prices | Product card updates |
| `Orders` | `Accept & Prepare` | Start preparing order | `updateOrderStatus(id, 'PREPARING')` | `PATCH /orders/vendor/orders/:id/status` | `ordersService.updateShopOrderStatus` | `ShopOrder.status = 'PREPARING'` | Order badge changes to Preparing |
| `Orders` | `Ready for Pickup` | Mark ready & create QR | `updateOrderStatus(id, 'READY_FOR_PICKUP')` | `PATCH /orders/vendor/orders/:id/status` | `ordersService.updateShopOrderStatus` | `ShopOrder.status = 'READY_FOR_PICKUP'`, generates `QRToken` | Order ready for rider pickup |
| `Group Deals` | `Launch Group Deal` | Publish bulk campaign | `publishGroupDeal(data)` | `POST /groups` | `groupsService.createGroupDeal` | Creates `GroupDealCampaign` in DB | Campaign appears in Customer feed |
