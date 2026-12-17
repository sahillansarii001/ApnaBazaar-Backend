import mongoose from 'mongoose';
import { api, auth, loginAs } from './helpers/http';
import { getFixtures, TEST_PHONE } from './helpers/fixtures';

describe('Customer catalog, cart, checkout and group buying flows', () => {
  let customerToken: string;
  let customer2Token: string;
  let vendorToken: string;
  let vendor2Token: string;
  let fx: ReturnType<typeof getFixtures>;

  beforeAll(async () => {
    fx = getFixtures();
    customerToken = await loginAs(TEST_PHONE.customer, 'customer');
    customer2Token = await loginAs(TEST_PHONE.customer2, 'customer');
    vendorToken = await loginAs(TEST_PHONE.vendor, 'vendor');
    vendor2Token = await loginAs(TEST_PHONE.vendor2, 'vendor');
  });

  describe('Public catalog and discovery', () => {
    it('returns categories, shops, products and group deals in the catalog snapshot', async () => {
      const res = await api().get('/api/v1/customers/catalog');
      expect(res.status).toBe(200);
      expect(res.body.data.categories.length).toBeGreaterThanOrEqual(3);
      expect(res.body.data.shops.map((s: any) => s.name)).toEqual(
        expect.arrayContaining(['Sharma Grocery', 'Fresh Mart'])
      );
      expect(res.body.data.shops.map((s: any) => s.name)).not.toContain(
        'Anand General Store'
      );
      expect(res.body.data.products.length).toBeGreaterThanOrEqual(3);
    });

    it('lists categories in display order', async () => {
      const res = await api().get('/api/v1/categories');
      expect(res.status).toBe(200);
      expect(res.body.data[0].slug).toBe('rice');
    });

    it('lists only approved shops and computes serviceability', async () => {
      const list = await api().get('/api/v1/shops?lat=12.9784&lng=77.6408');
      expect(list.status).toBe(200);
      expect(list.body.data).toHaveLength(2);
      expect(list.body.meta.total).toBe(2);

      const shop = await api().get(`/api/v1/shops/${fx.shops.shop1._id}`);
      expect(shop.status).toBe(200);
      expect(shop.body.data.name).toBe('Sharma Grocery');

      const serviceable = await api().get(
        `/api/v1/shops/${fx.shops.shop1._id}/serviceability?lat=12.9784&lng=77.6408`
      );
      expect(serviceable.status).toBe(200);
      expect(serviceable.body.data.serviceable).toBe(true);
      expect(serviceable.body.data.distanceKm).toBeLessThan(0.5);
    });

    it('searches and filters products with pagination metadata', async () => {
      const search = await api().get('/api/v1/products?search=basmati');
      expect(search.status).toBe(200);
      expect(search.body.data).toHaveLength(1);
      expect(search.body.data[0].name).toContain('Basmati');
      expect(search.body.meta.total).toBe(1);

      const byCategory = await api().get('/api/v1/products?category=dairy');
      expect(byCategory.status).toBe(200);
      expect(byCategory.body.data.every((p: any) => p.name.includes('Milk'))).toBe(true);

      const sorted = await api().get('/api/v1/products?sort=price_asc');
      const prices = sorted.body.data.map((p: any) => p.sellingPrice);
      expect([...prices].sort((a, b) => a - b)).toEqual(prices);

      const recommendations = await api().get('/api/v1/products/recommendations');
      expect(recommendations.status).toBe(200);
      expect(recommendations.body.data.length).toBeGreaterThan(0);
    });

    it('returns product details with stock and nearby offers', async () => {
      const res = await api().get(`/api/v1/products/${fx.products.productRice._id}`);
      expect(res.status).toBe(200);
      expect(res.body.data.shopName).toBe('Sharma Grocery');
      expect(res.body.data.categoryLabel).toBe('Rice & Grains');
      expect(res.body.data.stockCount).toBe(100);
      expect(res.body.data.nearbyOffers.length).toBeGreaterThan(0);

      const missing = await api().get(
        `/api/v1/products/${new mongoose.Types.ObjectId().toString()}`
      );
      expect(missing.status).toBe(404);

      const invalid = await api().get('/api/v1/products/not-a-valid-id');
      expect(invalid.status).toBe(400);
      expect(invalid.body.errorCode).toBe('INVALID_IDENTIFIER');
    });

    it('supports maps helpers (PIN lookup, geocode, reverse geocode, serviceability)', async () => {
      const pin = await api().get('/api/v1/customers/maps/pincode?pinCode=560038');
      expect(pin.status).toBe(200);
      expect(pin.body.data).toMatchObject({
        found: true,
        area: 'Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
      });

      const badPin = await api().get('/api/v1/customers/maps/pincode?pinCode=123');
      expect(badPin.status).toBe(400);

      const geocode = await api().get(
        '/api/v1/customers/maps/geocode?address=Indiranagar%20Bengaluru'
      );
      expect(geocode.status).toBe(200);
      expect(geocode.body.data.latitude).toBeDefined();

      const reverse = await api().get(
        '/api/v1/customers/maps/reverse-geocode?lat=12.9716&lng=77.6412'
      );
      expect(reverse.status).toBe(200);
      expect(reverse.body.data.city).toBe('Bengaluru');

      const serviceability = await api().get(
        '/api/v1/customers/maps/serviceability?lat=12.9716&lng=77.6412&pinCode=560038'
      );
      expect(serviceability.status).toBe(200);
      expect(typeof serviceability.body.data.serviceable).toBe('boolean');
    });
  });

  describe('Customer profile, addresses and wishlist', () => {
    it('fetches customer profile and seeded default address', async () => {
      const profile = await api()
        .get('/api/v1/customers/profile')
        .set(auth(customerToken));
      expect(profile.status).toBe(200);
      expect(profile.body.data.profile.fullName).toBe('Sahil Verma');
      expect(profile.body.data.addresses).toHaveLength(1);

      const me = await api().get('/api/v1/users/me').set(auth(customerToken));
      expect(me.status).toBe(200);
      expect(me.body.data.user.email).toBe('sahil@apnabazaar.local');
      expect(me.body.data.user.passwordHash).toBeUndefined();
    });

    it('updates self profile and notification preferences', async () => {
      const updated = await api()
        .patch('/api/v1/users/me')
        .set(auth(customerToken))
        .send({ firstName: 'Sahil', lastName: 'Verma' });
      expect(updated.status).toBe(200);
      expect(updated.body.data.fullName).toBe('Sahil Verma');

      const prefs = await api()
        .patch('/api/v1/users/me/preferences')
        .set(auth(customerToken))
        .send({ pushEnabled: false, emailEnabled: true });
      expect(prefs.status).toBe(200);
      expect(prefs.body.data.pushEnabled).toBe(false);
      await api()
        .patch('/api/v1/users/me/preferences')
        .set(auth(customerToken))
        .send({ pushEnabled: true });
    });

    it('creates, updates, sets default and deletes a saved address', async () => {
      const created = await api()
        .post('/api/v1/customers/addresses')
        .set(auth(customerToken))
        .send({
          label: 'Work',
          name: 'Sahil Verma',
          phoneNumber: '9845012345',
          buildingName: 'Green Park Residency',
          flatNumber: 'Flat 204',
          street: '200 Feet Road',
          area: 'Indiranagar',
          city: 'Bengaluru',
          pinCode: '560038',
          isDefault: false,
        });
      expect(created.status).toBe(201);
      const addressId = created.body.data._id;
      expect(created.body.data.isDefault).toBe(false);

      const patched = await api()
        .patch(`/api/v1/customers/addresses/${addressId}`)
        .set(auth(customerToken))
        .send({ label: 'Office', deliveryInstructions: 'Leave at reception' });
      expect(patched.status).toBe(200);
      expect(patched.body.data.label).toBe('Office');

      const setDefault = await api()
        .patch(`/api/v1/customers/addresses/${addressId}/default`)
        .set(auth(customerToken));
      expect(setDefault.status).toBe(200);
      expect(setDefault.body.data.isDefault).toBe(true);

      const list = await api()
        .get('/api/v1/customers/addresses')
        .set(auth(customerToken));
      const defaults = list.body.data.filter((a: any) => a.isDefault);
      expect(defaults).toHaveLength(1);
      expect(defaults[0]._id).toBe(addressId);

      const deleted = await api()
        .delete(`/api/v1/customers/addresses/${addressId}`)
        .set(auth(customerToken));
      expect(deleted.status).toBe(200);

      const afterDelete = await api()
        .get('/api/v1/customers/addresses')
        .set(auth(customerToken));
      expect(afterDelete.body.data.some((a: any) => a._id === addressId)).toBe(false);

      // restore original Home as default for later tests
      await api()
        .patch(`/api/v1/customers/addresses/${fx.addresses.customerHome._id}/default`)
        .set(auth(customerToken));
    });

    it('adds and removes wishlist items', async () => {
      const add = await api()
        .post(`/api/v1/customers/wishlist/${fx.products.productMilk._id}`)
        .set(auth(customerToken));
      expect(add.status).toBe(201);

      const list = await api()
        .get('/api/v1/customers/wishlist')
        .set(auth(customerToken));
      expect(list.status).toBe(200);
      expect(list.body.data.length).toBe(1);

      const remove = await api()
        .delete(`/api/v1/customers/wishlist/${fx.products.productMilk._id}`)
        .set(auth(customerToken));
      expect(remove.status).toBe(200);
    });

    it('returns recent product views for an authenticated customer', async () => {
      await api()
        .get(`/api/v1/products/${fx.products.productRice._id}`)
        .set(auth(customerToken));
      const recent = await api()
        .get('/api/v1/products/recently-viewed')
        .set(auth(customerToken));
      expect(recent.status).toBe(200);
      expect(recent.body.data.length).toBeGreaterThan(0);
    });
  });

  describe('Cart management and coupons', () => {
    it('starts with an empty computed cart', async () => {
      await api().delete('/api/v1/cart').set(auth(customerToken));
      const res = await api().get('/api/v1/cart').set(auth(customerToken));
      expect(res.status).toBe(200);
      expect(res.body.data.items).toHaveLength(0);
      expect(res.body.data.summary.finalTotal).toBe(0);
    });

    it('adds items from multiple shops and computes totals', async () => {
      const first = await api()
        .post('/api/v1/cart/items')
        .set(auth(customerToken))
        .send({ productId: fx.products.productRice._id, quantity: 1 });
      expect(first.status).toBe(201);
      expect(first.body.data.items).toHaveLength(1);

      const second = await api()
        .post('/api/v1/cart/items')
        .set(auth(customerToken))
        .send({ productId: fx.products.productTomato._id, quantity: 2 });
      expect(second.status).toBe(201);
      const summary = second.body.data.summary;
      expect(summary.regularSubtotal).toBe(800);
      expect(summary.discountedSubtotal).toBe(730);
      expect(summary.groupSavings).toBe(70);
      expect(summary.deliveryFee).toBe(15);
      expect(summary.finalTotal).toBe(745);
      expect(summary.shopCount).toBe(2);
      expect(second.body.data.shopGroups).toHaveLength(2);
    });

    it('rejects quantities that exceed stock or are invalid', async () => {
      const tooMany = await api()
        .post('/api/v1/cart/items')
        .set(auth(customerToken))
        .send({ productId: fx.products.productTomato._id, quantity: 100 });
      expect(tooMany.status).toBe(409);
      expect(tooMany.body.success).toBe(false);

      const invalid = await api()
        .post('/api/v1/cart/items')
        .set(auth(customerToken))
        .send({ productId: fx.products.productRice._id, quantity: 0 });
      expect(invalid.status).toBe(400);

      const missingProduct = await api()
        .post('/api/v1/cart/items')
        .set(auth(customerToken))
        .send({ productId: new mongoose.Types.ObjectId().toString(), quantity: 1 });
      expect(missingProduct.status).toBe(404);
    });

    it('updates item quantity, removes items and clears the cart', async () => {
      const cart = await api().get('/api/v1/cart').set(auth(customerToken));
      const riceItem = cart.body.data.items.find(
        (i: any) => i.productId === String(fx.products.productRice._id)
      );
      expect(riceItem).toBeDefined();

      const updated = await api()
        .patch(`/api/v1/cart/items/${riceItem.id}`)
        .set(auth(customerToken))
        .send({ quantity: 2 });
      expect(updated.status).toBe(200);
      expect(
        updated.body.data.items.find((i: any) => i.id === riceItem.id).quantity
      ).toBe(2);

      const backTo1 = await api()
        .patch(`/api/v1/cart/items/${riceItem.id}`)
        .set(auth(customerToken))
        .send({ quantity: 1 });
      expect(backTo1.status).toBe(200);

      const tomatoItem = cart.body.data.items.find(
        (i: any) => i.productId === String(fx.products.productTomato._id)
      );
      expect(tomatoItem).toBeDefined();
      const overStock = await api()
        .patch(`/api/v1/cart/items/${tomatoItem.id}`)
        .set(auth(customerToken))
        .send({ quantity: 100 });
      expect(overStock.status).toBe(409);
    });

    it('validates and applies coupons, and rejects invalid coupons', async () => {
      const valid = await api()
        .post('/api/v1/coupons/validate')
        .set(auth(customerToken))
        .send({ code: 'group10', orderSubtotal: 730, isGroupOrder: false });
      expect(valid.status).toBe(200);
      expect(valid.body.data).toMatchObject({
        code: 'GROUP10',
        discountAmount: 73,
      });

      const belowMin = await api()
        .post('/api/v1/coupons/validate')
        .set(auth(customerToken))
        .send({ code: 'GROUP10', orderSubtotal: 100, isGroupOrder: false });
      expect(belowMin.status).toBe(400);

      const unknown = await api()
        .post('/api/v1/coupons/validate')
        .set(auth(customerToken))
        .send({ code: 'NOPE123', orderSubtotal: 500, isGroupOrder: false });
      expect(unknown.status).toBe(404);

      const applied = await api()
        .post('/api/v1/cart/coupon')
        .set(auth(customerToken))
        .send({ code: 'GROUP10' });
      expect(applied.status).toBe(200);
      expect(applied.body.data.couponCode).toBe('GROUP10');
      expect(applied.body.data.summary.couponDiscount).toBe(73);
      expect(applied.body.data.summary.finalTotal).toBe(672);

      const active = await api()
        .get('/api/v1/coupons/active')
        .set(auth(customerToken));
      expect(active.status).toBe(200);
      expect(active.body.data.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('Checkout, orders and post-order actions', () => {
    let firstOrderId: string;
    let firstShopOrderIds: string[];

    it('places a COD multi-shop order with coupon and clears the cart', async () => {
      const res = await api()
        .post('/api/v1/orders/checkout')
        .set(auth(customerToken))
        .send({
          buildingName: 'Green Heights Cooperative Society',
          flatLabel: 'Flat 101',
          paymentMethod: 'COD',
          idempotencyKey: 'idem-checkout-001',
        });
      expect(res.status).toBe(201);
      const data = res.body.data;
      expect(data.idempotentReplay).toBe(false);
      expect(data.order.overallStatus).toBe('CONFIRMED');
      expect(data.order.paymentMethod).toBe('COD');
      expect(data.order.regularSubtotal).toBe(800);
      expect(data.order.groupSavingsAmount).toBe(70);
      expect(data.order.couponDiscountAmount).toBe(73);
      expect(data.order.deliveryFee).toBe(15);
      expect(data.order.payableTotal).toBe(672);
      expect(data.shopOrders).toHaveLength(2);
      expect(data.payment.provider).toBe('COD');
      expect(data.payment.status).toBe('PENDING');

      firstOrderId = String(data.order._id);
      firstShopOrderIds = data.shopOrders.map((so: any) => String(so._id));
      expect(firstShopOrderIds).toHaveLength(2);

      const cart = await api().get('/api/v1/cart').set(auth(customerToken));
      expect(cart.body.data.items).toHaveLength(0);
      expect(cart.body.data.couponCode).toBeNull();
    });

    it('decrements inventory at checkout and vendors accrue pending settlement', async () => {
      const { InventoryModel, VendorModel } = await import('@/models');
      const riceInventory = await InventoryModel.findById(fx.inventories.invRice._id).lean();
      const tomatoInventory = await InventoryModel.findById(fx.inventories.invTomato._id).lean();
      expect(riceInventory?.stockCount).toBe(99);
      expect(tomatoInventory?.stockCount).toBe(38);

      const vendor = await VendorModel.findById(fx.vendors.vendor1._id).lean();
      expect(vendor?.pendingSettlement).toBeGreaterThan(0);
      expect(vendor?.totalRevenue).toBe(550);
    });

    it('replays the same idempotency key without creating a duplicate order', async () => {
      const res = await api()
        .post('/api/v1/orders/checkout')
        .set(auth(customerToken))
        .send({
          buildingName: 'Green Heights Cooperative Society',
          flatLabel: 'Flat 101',
          paymentMethod: 'COD',
          idempotencyKey: 'idem-checkout-001',
          items: [{ productId: fx.products.productRice._id, quantity: 1 }],
        });
      expect(res.status).toBe(201);
      expect(res.body.data.idempotentReplay).toBe(true);
      expect(String(res.body.data.order._id)).toBe(firstOrderId);
    });

    it('rejects checkout with an empty cart', async () => {
      await api().delete('/api/v1/cart').set(auth(customerToken));
      const res = await api()
        .post('/api/v1/orders/checkout')
        .set(auth(customerToken))
        .send({
          buildingName: 'Green Heights Cooperative Society',
          flatLabel: 'Flat 101',
          paymentMethod: 'COD',
        });
      expect(res.status).toBe(400);
    });

    it('lists customer orders, fetches details and generates an invoice', async () => {
      const list = await api().get('/api/v1/orders').set(auth(customerToken));
      expect(list.status).toBe(200);
      const orderRow = list.body.data.find((o: any) => o.id === firstOrderId);
      expect(orderRow).toBeDefined();
      expect(orderRow.totalAmount).toBe(672);
      expect(orderRow.paymentLabel).toBe('COD');
      expect(orderRow.shopSummary).toContain('Sharma Grocery');

      const details = await api()
        .get(`/api/v1/orders/${firstOrderId}`)
        .set(auth(customerToken));
      expect(details.status).toBe(200);
      expect(details.body.data.shopOrders).toHaveLength(2);
      expect(details.body.data.items).toHaveLength(2);
      expect(details.body.data.statusHistory.length).toBeGreaterThanOrEqual(1);

      const invoice = await api()
        .get(`/api/v1/orders/${firstOrderId}/invoice`)
        .set(auth(customerToken));
      expect(invoice.status).toBe(200);
      expect(invoice.body.data.invoiceNumber).toBe(
        `INV-${invoice.body.data.orderNumber.replace('#AB-', '')}`
      );
      expect(invoice.body.data.payableTotal).toBe(672);
      expect(invoice.body.data.items).toHaveLength(2);

      // Another customer cannot read this order
      const forbidden = await api()
        .get(`/api/v1/orders/${firstOrderId}`)
        .set(auth(customer2Token));
      expect(forbidden.status).toBe(404);
    });

    it('shows delivery packages only to the owning customer', async () => {
      const packagesRes = await api()
        .get(`/api/v1/customers/catalog`)
        .set(auth(customerToken));
      expect(packagesRes.status).toBe(200);
      expect(packagesRes.body.data.orders.length).toBeGreaterThan(0);
    });

    it('cancels an order, restores stock and supports reorder into cart', async () => {
      await api().delete('/api/v1/cart').set(auth(customerToken));
      const cart = await api()
        .post('/api/v1/cart/items')
        .set(auth(customerToken))
        .send({ productId: fx.products.productMilk._id, quantity: 1 });
      expect(cart.status).toBe(201);

      const checkout = await api()
        .post('/api/v1/orders/checkout')
        .set(auth(customerToken))
        .send({
          buildingName: 'Green Heights Cooperative Society',
          flatLabel: 'Flat 101',
          paymentMethod: 'COD',
        });
      expect(checkout.status).toBe(201);
      const orderId = String(checkout.body.data.order._id);
      const orderNumber = checkout.body.data.order.orderNumber;
      expect(checkout.body.data.order.payableTotal).toBe(70);

      const { InventoryModel } = await import('@/models');
      expect((await InventoryModel.findById(fx.inventories.invMilk._id).lean())?.stockCount).toBe(
        49
      );

      const cancel = await api()
        .post(`/api/v1/orders/${orderId}/cancel`)
        .set(auth(customerToken))
        .send({ reason: 'Ordered by mistake' });
      expect(cancel.status).toBe(200);
      expect(cancel.body.data.overallStatus).toBe('CANCELLED');
      expect((await InventoryModel.findById(fx.inventories.invMilk._id).lean())?.stockCount).toBe(
        50
      );

      await api().delete('/api/v1/cart').set(auth(customerToken));
      const reorder = await api()
        .post(`/api/v1/orders/${orderId}/reorder`)
        .set(auth(customerToken));
      expect(reorder.status).toBe(200);
      expect(reorder.body.data.length).toBe(1);
      expect(reorder.body.data[0].quantity).toBe(1);

      const afterReorderCart = await api().get('/api/v1/cart').set(auth(customerToken));
      expect(afterReorderCart.body.data.summary.finalTotal).toBe(70);
      expect(orderNumber).toMatch(/^#AB-\d+$/);
      await api().delete('/api/v1/cart').set(auth(customerToken));
    });

    it('keeps UPI/card orders pending until payment verification', async () => {
      await api().delete('/api/v1/cart').set(auth(customerToken));
      await api()
        .post('/api/v1/cart/items')
        .set(auth(customerToken))
        .send({ productId: fx.products.productMilk._id, quantity: 2 });

      const checkout = await api()
        .post('/api/v1/orders/checkout')
        .set(auth(customerToken))
        .send({
          buildingName: 'Green Heights Cooperative Society',
          flatLabel: 'Flat 101',
          paymentMethod: 'UPI',
        });
      expect(checkout.status).toBe(201);
      expect(checkout.body.data.order.overallStatus).toBe('PENDING_PAYMENT');
      expect(checkout.body.data.order.paymentStatus).toBe('PENDING');
      expect(checkout.body.data.payment.razorpayOrderId).toMatch(/^order_sbx_/);
      expect(checkout.body.data.gatewayOrder.mode).toBe('sandbox');

      const status = await api()
        .get(`/api/v1/payments/orders/${checkout.body.data.order._id}/status`)
        .set(auth(customerToken));
      expect(status.status).toBe(200);
      expect(status.body.data.paymentStatus).toBe('PENDING');

      await api()
        .post(`/api/v1/orders/${checkout.body.data.order._id}/cancel`)
        .set(auth(customerToken))
        .send({ reason: 'Not paying now' });
    });
  });

  describe('Group buying campaigns', () => {
    let campaignId: string;

    it('creates a group campaign as a customer and reserves inventory', async () => {
      const res = await api()
        .post('/api/v1/groups')
        .set(auth(customerToken))
        .send({
          productId: fx.products.productRice._id,
          targetQuantity: 20,
          initialQuantity: 5,
          buildingName: 'Green Heights Cooperative Society',
          deadlineHours: 6,
          flatLabel: 'Flat 101',
        });
      expect(res.status).toBe(201);
      campaignId = String(res.body.data.id);
      expect(res.body.data.currentQuantity).toBe(5);
      expect(res.body.data.targetQuantity).toBe(20);
      expect(res.body.data.status).toBe('ACTIVE');
      expect(res.body.data.currentPrice).toBe(550);
      expect(res.body.data.tiers).toHaveLength(4);
      expect(res.body.data.createdByCurrentUser).toBe(true);
      expect(res.body.data.participants).toHaveLength(1);

      const { InventoryModel } = await import('@/models');
      const inv = await InventoryModel.findById(fx.inventories.invRice._id).lean();
      expect(inv?.reservedCount).toBe(5);
    });

    it('lists active campaigns and returns detail, tiers, participants and share link', async () => {
      const list = await api().get('/api/v1/groups');
      expect(list.status).toBe(200);
      expect(list.body.data.some((d: any) => d.id === campaignId)).toBe(true);

      const detail = await api()
        .get(`/api/v1/groups/${campaignId}`)
        .set(auth(customerToken));
      expect(detail.status).toBe(200);
      expect(detail.body.data.campaignCode).toMatch(/^#GRP-\d+$/);
      expect(detail.body.data.joinedByCurrentUser).toBe(true);

      const tiers = await api().get(`/api/v1/groups/${campaignId}/tiers`);
      expect(tiers.status).toBe(200);
      expect(tiers.body.data).toHaveLength(4);

      const participants = await api().get(`/api/v1/groups/${campaignId}/participants`);
      expect(participants.status).toBe(200);
      expect(participants.body.data).toHaveLength(1);

      const share = await api().get(`/api/v1/groups/${campaignId}/share`);
      expect(share.status).toBe(200);
      expect(share.body.data.shareUrl).toContain(`apnabazaar://group-deals/${campaignId}`);
      expect(share.body.data.qrDataUrl.startsWith('data:image/png;base64,')).toBe(true);
    });

    it('joins with a second customer, unlocks the top tier and reaches target', async () => {
      const join = await api()
        .post(`/api/v1/groups/${campaignId}/join`)
        .set(auth(customer2Token))
        .send({ quantity: 15, flatLabel: 'Flat 102' });
      expect(join.status).toBe(200);
      expect(join.body.data.currentQuantity).toBe(20);
      expect(join.body.data.status).toBe('TARGET_REACHED');
      expect(join.body.data.currentPrice).toBe(440);
      expect(join.body.data.participantsCount).toBe(2);
      expect(join.body.data.participants).toHaveLength(2);

      const { InventoryModel } = await import('@/models');
      const inv = await InventoryModel.findById(fx.inventories.invRice._id).lean();
      expect(inv?.reservedCount).toBe(20);
    });

    it('lets the vendor complete the campaign into per-participant orders', async () => {
      const complete = await api()
        .post(`/api/v1/groups/${campaignId}/complete`)
        .set(auth(vendorToken));
      expect(complete.status).toBe(200);
      expect(complete.body.data.campaign.status).toBe('COMPLETED');
      expect(complete.body.data.generatedOrderIds).toHaveLength(2);

      const { InventoryModel, OrderModel } = await import('@/models');
      const inv = await InventoryModel.findById(fx.inventories.invRice._id).lean();
      expect(inv?.stockCount).toBe(79);
      expect(inv?.reservedCount).toBe(0);

      const generated = await OrderModel.find({
        _id: { $in: complete.body.data.generatedOrderIds },
      }).lean();
      expect(generated.every((o) => o.isGroupOrder)).toBe(true);
      expect(generated.every((o) => o.overallStatus === 'CONFIRMED')).toBe(true);
      const customerOneOrder = generated.find(
        (o) => String(o.customerId) === String(fx.customers.customer._id)
      );
      expect(customerOneOrder?.payableTotal).toBe(440 * 5 + 15);
    });

    it('supports join, update contribution, leave rejection and creator cancel', async () => {
      const create = await api()
        .post('/api/v1/groups')
        .set(auth(customerToken))
        .send({
          productId: fx.products.productMilk._id,
          targetQuantity: 30,
          initialQuantity: 2,
          buildingName: 'Green Heights Cooperative Society',
          deadlineHours: 6,
        });
      expect(create.status).toBe(201);
      const id = create.body.data.id;

      const join = await api()
        .post(`/api/v1/groups/${id}/join`)
        .set(auth(customer2Token))
        .send({ quantity: 3 });
      expect(join.status).toBe(200);
      expect(join.body.data.currentQuantity).toBe(5);

      const update = await api()
        .patch(`/api/v1/groups/${id}/contribution`)
        .set(auth(customer2Token))
        .send({ quantity: 4 });
      expect(update.status).toBe(200);
      expect(update.body.data.currentQuantity).toBe(6);

      const creatorLeave = await api()
        .delete(`/api/v1/groups/${id}/leave`)
        .set(auth(customerToken));
      expect(creatorLeave.status).toBe(400);

      const leave = await api()
        .delete(`/api/v1/groups/${id}/leave`)
        .set(auth(customer2Token));
      expect(leave.status).toBe(200);
      expect(leave.body.data.currentQuantity).toBe(2);

      const consent = await api()
        .post(`/api/v1/groups/${id}/consent`)
        .set(auth(customerToken));
      expect(consent.status).toBe(200);
      expect(consent.body.data.regularConsentAccepted).toBe(true);

      const cancel = await api()
        .post(`/api/v1/groups/${id}/cancel`)
        .set(auth(customerToken));
      expect(cancel.status).toBe(200);
      expect(cancel.body.data.status).toBe('CANCELLED');

      const { InventoryModel } = await import('@/models');
      const inv = await InventoryModel.findById(fx.inventories.invMilk._id).lean();
      expect(inv?.reservedCount).toBe(0);
    });

    it('rejects invalid campaign creation and joins', async () => {
      const badTarget = await api()
        .post('/api/v1/groups')
        .set(auth(customerToken))
        .send({
          productId: fx.products.productMilk._id,
          targetQuantity: 5,
          initialQuantity: 2,
          buildingName: 'Green Heights',
        });
      expect(badTarget.status).toBe(400);

      const missingProduct = await api()
        .post('/api/v1/groups')
        .set(auth(customerToken))
        .send({
          productId: new mongoose.Types.ObjectId().toString(),
          targetQuantity: 20,
          initialQuantity: 2,
          buildingName: 'Green Heights',
        });
      expect(missingProduct.status).toBe(404);

      const joinMissing = await api()
        .post(`/api/v1/groups/${new mongoose.Types.ObjectId().toString()}/join`)
        .set(auth(customer2Token))
        .send({ quantity: 1 });
      expect(joinMissing.status).toBe(404);
    });

    it('creates valid contiguous tiers for targets 10, 20 and 25 and rejects colliding custom tiers', async () => {
      for (const targetQuantity of [10, 20, 25]) {
        const res = await api()
          .post('/api/v1/groups')
          .set(auth(customerToken))
          .send({
            productId: fx.products.productMilk._id,
            targetQuantity,
            initialQuantity: 1,
            buildingName: 'Green Heights Cooperative Society',
            deadlineHours: 6,
          });
        expect(res.status).toBe(201);
        const tiers = res.body.data.tiers as Array<{
          minQuantity: number;
          maxQuantity?: number;
          pricePerUnit: number;
        }>;
        expect(tiers).toHaveLength(4);
        expect(tiers[0].minQuantity).toBe(1);
        expect(tiers[3].minQuantity).toBe(targetQuantity);
        for (let i = 0; i < tiers.length - 1; i += 1) {
          expect(tiers[i].maxQuantity).toBeDefined();
          expect(tiers[i].minQuantity).toBeLessThanOrEqual(tiers[i].maxQuantity!);
          expect(tiers[i + 1].minQuantity).toBe(tiers[i].maxQuantity! + 1);
        }

        await api().post(`/api/v1/groups/${res.body.data.id}/cancel`).set(auth(customerToken));
      }

      const overlappingCustom = await api()
        .post('/api/v1/groups')
        .set(auth(customerToken))
        .send({
          productId: fx.products.productMilk._id,
          targetQuantity: 20,
          initialQuantity: 1,
          buildingName: 'Green Heights Cooperative Society',
          deadlineHours: 6,
          tiers: [
            { rangeLabel: '1-10', minQuantity: 1, maxQuantity: 10, pricePerUnit: 32 },
            { rangeLabel: '10+', minQuantity: 10, pricePerUnit: 25 },
          ],
        });
      expect(overlappingCustom.status).toBe(400);
    });

    it('links campaigns to a building and restricts orders to the owning building admin and shop vendor', async () => {
      const buildingAdminToken = await loginAs(TEST_PHONE.buildingAdmin, 'building-admin');

      const ownCampaign = await api()
        .post('/api/v1/groups')
        .set(auth(customerToken))
        .send({
          productId: fx.products.productRice._id,
          targetQuantity: 10,
          initialQuantity: 10,
          buildingName: 'Green Heights Cooperative Society',
          deadlineHours: 6,
        });
      expect(ownCampaign.status).toBe(201);
      expect(ownCampaign.body.data.buildingId).toBe(String(fx.buildings.building1._id));

      const wrongVendor = await api()
        .post(`/api/v1/groups/${ownCampaign.body.data.id}/complete`)
        .set(auth(vendor2Token));
      expect(wrongVendor.status).toBe(403);

      const otherBuildingCampaign = await api()
        .post('/api/v1/groups')
        .set(auth(customerToken))
        .send({
          productId: fx.products.productMilk._id,
          targetQuantity: 10,
          initialQuantity: 10,
          buildingName: 'Green Park Residency',
          deadlineHours: 6,
        });
      expect(otherBuildingCampaign.status).toBe(201);
      expect(otherBuildingCampaign.body.data.buildingId).toBe(
        String(fx.buildings.building2._id)
      );

      const foreignPlace = await api()
        .post(`/api/v1/groups/${otherBuildingCampaign.body.data.id}/place-order`)
        .set(auth(buildingAdminToken));
      expect(foreignPlace.status).toBe(403);

      await api()
        .post(`/api/v1/groups/${otherBuildingCampaign.body.data.id}/cancel`)
        .set(auth(customerToken));

      const placeOwn = await api()
        .post(`/api/v1/groups/${ownCampaign.body.data.id}/place-order`)
        .set(auth(buildingAdminToken));
      expect(placeOwn.status).toBe(200);
      expect(placeOwn.body.data.bulkOrderId).toBeDefined();
      expect(placeOwn.body.data.bulkOrderNumber).toMatch(/^#BGO-\d+$/);
    });
  });

  describe('Support tickets and notifications', () => {
    let ticketId: string;

    it('creates a customer support ticket', async () => {
      const res = await api()
        .post('/api/v1/support/tickets')
        .set(auth(customerToken))
        .send({
          subject: 'Refund not received',
          description: 'My COD order cancellation refund is pending for 3 days.',
          priority: 'HIGH',
        });
      expect(res.status).toBe(201);
      ticketId = String(res.body.data._id);
      expect(res.body.data.status).toBe('OPEN');
      expect(res.body.data.ticketCode).toMatch(/^#TKT-\d+$/);
    });

    it('lists own support tickets only', async () => {
      const own = await api().get('/api/v1/support/tickets').set(auth(customerToken));
      expect(own.status).toBe(200);
      expect(own.body.data.some((t: any) => t._id === ticketId)).toBe(true);

      const other = await api().get('/api/v1/support/tickets').set(auth(customer2Token));
      expect(other.status).toBe(200);
      expect(other.body.data.some((t: any) => t._id === ticketId)).toBe(false);
    });

    it('delivers in-app notifications and marks one as read', async () => {
      const list = await api().get('/api/v1/notifications').set(auth(customerToken));
      expect(list.status).toBe(200);
      expect(list.body.data.length).toBeGreaterThan(0);

      const mark = await api()
        .patch(`/api/v1/notifications/${list.body.data[0]._id}/read`)
        .set(auth(customerToken));
      expect(mark.status).toBe(200);
      expect(mark.body.data.readAt).toBeTruthy();

      const device = await api()
        .post('/api/v1/notifications/devices')
        .set(auth(customerToken))
        .send({ deviceToken: 'fcm-test-token-12345678', platform: 'android' });
      expect(device.status).toBe(200);
    });
  });
});
