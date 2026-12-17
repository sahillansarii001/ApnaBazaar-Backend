import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { api, auth, loginAs } from './helpers/http';
import { getFixtures, TEST_PHONE } from './helpers/fixtures';

describe('End-to-end order fulfillment, QR verification, payments and refunds', () => {
  let fx: ReturnType<typeof getFixtures>;
  let customerToken: string;
  let customer2Token: string;
  let vendorToken: string;
  let vendor2Token: string;
  let deliveryToken: string;
  let adminToken: string;

  beforeAll(async () => {
    fx = getFixtures();
    customerToken = await loginAs(TEST_PHONE.customer, 'customer');
    customer2Token = await loginAs(TEST_PHONE.customer2, 'customer');
    vendorToken = await loginAs(TEST_PHONE.vendor, 'vendor');
    vendor2Token = await loginAs(TEST_PHONE.vendor2, 'vendor');
    deliveryToken = await loginAs(TEST_PHONE.delivery, 'delivery');
    adminToken = await loginAs(TEST_PHONE.superAdmin, 'super-admin');
  });

  describe('COD order fulfillment with QR gates', () => {
    let orderId: string;
    let shopOrderId: string;
    let assignmentId: string;
    let packageId: string;
    let pickupQrToken: string;
    let handoverQrToken: string;
    let payoutAmount = 0;

    it('places a COD order that starts as CONFIRMED', async () => {
      await api().delete('/api/v1/cart').set(auth(customerToken));
      await api()
        .post('/api/v1/cart/items')
        .set(auth(customerToken))
        .send({ productId: fx.products.productRice._id, quantity: 2 });

      const checkout = await api()
        .post('/api/v1/orders/checkout')
        .set(auth(customerToken))
        .send({
          buildingName: 'Green Heights Cooperative Society',
          flatLabel: 'Flat 101',
          paymentMethod: 'COD',
        });
      expect(checkout.status).toBe(201);
      orderId = String(checkout.body.data.order._id);
      shopOrderId = String(checkout.body.data.shopOrders[0]._id);
      expect(checkout.body.data.order.payableTotal).toBe(1115);
      expect(checkout.body.data.order.overallStatus).toBe('CONFIRMED');
    });

    it('shows the new order on the vendor dashboard', async () => {
      const dashboard = await api()
        .get('/api/v1/vendors/dashboard')
        .set(auth(vendorToken));
      expect(dashboard.status).toBe(200);
      const order = dashboard.body.data.orders.find((o: any) => o.id === shopOrderId);
      expect(order).toBeDefined();
      expect(order.status).toBe('new');
      expect(order.amount).toBe(1100);
    });

    it('blocks closing the shop while an order is processing, then moves the order to preparing then ready', async () => {
      const closed = await api()
        .patch('/api/v1/vendors/shop/toggle-open')
        .set(auth(vendorToken))
        .send({ isOpen: false });
      expect(closed.status).toBe(400);
      expect(closed.body.message).toContain('active processing orders');

      const preparing = await api()
        .patch(`/api/v1/vendors/orders/${shopOrderId}/status`)
        .set(auth(vendorToken))
        .send({ status: 'preparing' });
      expect(preparing.status).toBe(200);
      expect(preparing.body.data.status).toBe('PREPARING');

      const ready = await api()
        .patch(`/api/v1/vendors/orders/${shopOrderId}/status`)
        .set(auth(vendorToken))
        .send({ status: 'ready' });
      expect(ready.status).toBe(200);
      expect(ready.body.data.status).toBe('READY_FOR_PICKUP');

      const { DeliveryAssignmentModel, DeliveryPackageModel, OrderModel } = await import(
        '@/models'
      );
      const order = await OrderModel.findById(orderId).lean();
      expect(order?.overallStatus).toBe('READY_FOR_PICKUP');
      const assignment = await DeliveryAssignmentModel.findOne({ orderId }).lean();
      expect(assignment).toBeTruthy();
      expect(assignment?.status).toBe('PENDING_ACCEPTANCE');
      assignmentId = String(assignment?._id);

      const pkg = await DeliveryPackageModel.findOne({ assignmentId: assignment?._id }).lean();
      expect(pkg).toBeTruthy();
      expect(pkg?.pickupVerified).toBe(false);
      expect(pkg?.handoverVerified).toBe(false);
      packageId = String(pkg?._id);
      payoutAmount = assignment?.payoutAmount ?? 0;
    });

    it('blocks vendor marking order done before pickup QR verification', async () => {
      const done = await api()
        .patch(`/api/v1/vendors/orders/${shopOrderId}/status`)
        .set(auth(vendorToken))
        .send({ status: 'done' });
      expect(done.status).toBe(400);
      expect(done.body.message).toContain('pickup QR');
    });

    it('creates a pickup QR token for the vendor order and protects ownership', async () => {
      const qr = await api()
        .get(`/api/v1/vendors/orders/${shopOrderId}/pickup-qr`)
        .set(auth(vendorToken));
      expect(qr.status).toBe(200);
      pickupQrToken = qr.body.data.token;
      expect(pickupQrToken).toMatch(/^ABQR1\./);
      expect(qr.body.data.purpose).toBe('PICKUP');
      expect(qr.body.data.qrDataUrl.startsWith('data:image/png;base64,')).toBe(true);

      const otherVendor = await api()
        .get(`/api/v1/vendors/orders/${shopOrderId}/pickup-qr`)
        .set(auth(vendor2Token));
      expect(otherVendor.status).toBe(403);

      const vendorHandover = await api()
        .post(`/api/v1/qr/package/${packageId}/issue`)
        .set(auth(vendorToken))
        .send({ purpose: 'HANDOVER' });
      expect(vendorHandover.status).toBe(403);
    });

    it('requires the delivery partner to be online before accepting', async () => {
      await api()
        .patch('/api/v1/delivery/duty-status')
        .set(auth(deliveryToken))
        .send({ isOnline: false });
      const offlineAccept = await api()
        .post(`/api/v1/delivery/assignments/${assignmentId}/accept`)
        .set(auth(deliveryToken));
      expect(offlineAccept.status).toBe(400);
      expect(offlineAccept.body.message).toContain('offline');

      const online = await api()
        .patch('/api/v1/delivery/duty-status')
        .set(auth(deliveryToken))
        .send({ isOnline: true });
      expect(online.status).toBe(200);
      expect(online.body.data.isOnline).toBe(true);
    });

    it('shows the open assignment in the delivery workspace and accepts it atomically', async () => {
      const workspace = await api()
        .get('/api/v1/delivery/workspace')
        .set(auth(deliveryToken));
      expect(workspace.status).toBe(200);
      const open = workspace.body.data.assignments.find((a: any) => a.id === assignmentId);
      expect(open).toBeDefined();
      expect(open.status).toBe('new');

      const accept = await api()
        .post(`/api/v1/delivery/assignments/${assignmentId}/accept`)
        .set(auth(deliveryToken));
      expect(accept.status).toBe(200);
      expect(accept.body.data.status).toBe('ACCEPTED');

      const secondAccept = await api()
        .post(`/api/v1/delivery/assignments/${assignmentId}/accept`)
        .set(auth(deliveryToken));
      expect(secondAccept.status).toBe(409);

      const location = await api()
        .post('/api/v1/delivery/location')
        .set(auth(deliveryToken))
        .send({ latitude: 12.978, longitude: 77.641 });
      expect(location.status).toBe(200);
      expect(location.body.data.currentLat).toBe(12.978);
    });

    it('rejects out-for-delivery before all pickup QR scans are verified', async () => {
      const res = await api()
        .post(`/api/v1/delivery/assignments/${assignmentId}/out-for-delivery`)
        .set(auth(deliveryToken));
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('QR');
    });

    it('blocks invalid, wrong-purpose, wrong-role and premature handover QR scans', async () => {
      const forged = pickupQrToken.slice(0, -4) + 'AAAA';
      const forgedRes = await api()
        .post('/api/v1/qr/verify')
        .set(auth(deliveryToken))
        .send({ token: forged, purpose: 'PICKUP' });
      expect(forgedRes.status).toBe(400);
      expect(forgedRes.body.errorCode).toBe('QR_INVALID');

      const customerVerify = await api()
        .post('/api/v1/qr/verify')
        .set(auth(customerToken))
        .send({ token: pickupQrToken, purpose: 'PICKUP' });
      expect(customerVerify.status).toBe(403);

      const wrongPurpose = await api()
        .post('/api/v1/qr/verify')
        .set(auth(deliveryToken))
        .send({ token: pickupQrToken, purpose: 'HANDOVER' });
      expect(wrongPurpose.status).toBe(400);
      expect(wrongPurpose.body.errorCode).toBe('QR_INVALID');

      const prematureHandover = await api()
        .post(`/api/v1/qr/package/${packageId}/issue`)
        .set(auth(customerToken))
        .send({ purpose: 'HANDOVER' });
      expect(prematureHandover.status).toBe(200);

      const handoverBeforePickup = await api()
        .post('/api/v1/qr/verify')
        .set(auth(deliveryToken))
        .send({ token: prematureHandover.body.data.token, purpose: 'HANDOVER' });
      expect(handoverBeforePickup.status).toBe(400);
      expect(handoverBeforePickup.body.message).toContain('pickup verification');
    });

    it('verifies the pickup QR and rejects duplicate scans', async () => {
      const verify = await api()
        .post('/api/v1/qr/verify')
        .set(auth(deliveryToken))
        .send({ token: pickupQrToken, purpose: 'PICKUP', latitude: 12.978, longitude: 77.641 });
      expect(verify.status).toBe(200);
      expect(verify.body.data.verified).toBe(true);
      expect(verify.body.data.pickupVerified).toBe(true);

      const duplicate = await api()
        .post('/api/v1/qr/verify')
        .set(auth(deliveryToken))
        .send({ token: pickupQrToken, purpose: 'PICKUP' });
      expect(duplicate.status).toBe(409);
      expect(duplicate.body.errorCode).toBe('QR_ALREADY_SCANNED');

      const history = await api()
        .get(`/api/v1/qr/package/${packageId}/history`)
        .set(auth(deliveryToken));
      expect(history.status).toBe(200);
      expect(history.body.data.some((h: any) => h.result === 'VERIFIED')).toBe(true);
      expect(history.body.data.some((h: any) => h.result === 'ALREADY_SCANNED')).toBe(true);

      const { DeliveryAssignmentModel, OrderModel } = await import('@/models');
      expect(
        (await DeliveryAssignmentModel.findById(assignmentId).lean())?.status
      ).toBe('PICKED_UP');
      expect((await OrderModel.findById(orderId).lean())?.overallStatus).toBe('PICKED_UP');
    });

    it('marks the assignment out for delivery after pickup verification', async () => {
      const out = await api()
        .post(`/api/v1/delivery/assignments/${assignmentId}/out-for-delivery`)
        .set(auth(deliveryToken));
      expect(out.status).toBe(200);
      expect(out.body.data.status).toBe('OUT_FOR_DELIVERY');

      const { OrderModel } = await import('@/models');
      expect((await OrderModel.findById(orderId).lean())?.overallStatus).toBe(
        'OUT_FOR_DELIVERY'
      );
    });

    it('issues the customer handover QR and completes delivery', async () => {
      const issued = await api()
        .post(`/api/v1/qr/package/${packageId}/issue`)
        .set(auth(customerToken))
        .send({ purpose: 'HANDOVER' });
      expect(issued.status).toBe(200);
      handoverQrToken = issued.body.data.token;

      const otherCustomer = await api()
        .post(`/api/v1/qr/package/${packageId}/issue`)
        .set(auth(customer2Token))
        .send({ purpose: 'HANDOVER' });
      expect(otherCustomer.status).toBe(403);

      const completed = await api()
        .post(`/api/v1/delivery/assignments/${assignmentId}/complete`)
        .set(auth(deliveryToken))
        .send({ handoverQrToken, latitude: 12.9748, longitude: 77.6416 });
      expect(completed.status).toBe(200);
      expect(completed.body.data.status).toBe('DELIVERED');

      const { DeliveryPackageModel, OrderModel, VendorModel, PaymentModel } = await import(
        '@/models'
      );
      const pkg = await DeliveryPackageModel.findById(packageId).lean();
      expect(pkg?.handoverVerified).toBe(true);

      const order = await OrderModel.findById(orderId).lean();
      expect(order?.overallStatus).toBe('DELIVERED');
      expect(order?.paymentStatus).toBe('CAPTURED');

      const vendor = await VendorModel.findById(fx.vendors.vendor1._id).lean();
      // shop subtotal 1100, 4% platform commission = 44, net = 1056
      expect(vendor?.availableBalance).toBe(1056);
      expect(vendor?.pendingSettlement).toBe(0);
      expect(vendor?.totalRevenue).toBe(1100);

      const payment = await PaymentModel.findOne({ orderId }).lean();
      expect(payment?.status).toBe('CAPTURED');
      expect(payment?.capturedAt).toBeTruthy();
    });

    it('credits delivery partner earnings and supports withdrawal', async () => {
      const workspace = await api()
        .get('/api/v1/delivery/workspace')
        .set(auth(deliveryToken));
      expect(workspace.status).toBe(200);
      expect(workspace.body.data.partner.availableBalance).toBe(payoutAmount);
      expect(workspace.body.data.partner.todayDeliveries).toBe(1);
      const assignment = workspace.body.data.assignments.find((a: any) => a.id === assignmentId);
      expect(assignment.status).toBe('completed');

      const withdraw = await api()
        .post('/api/v1/delivery/payouts/withdraw')
        .set(auth(deliveryToken));
      expect(withdraw.status).toBe(200);
      expect(withdraw.body.data.entryType).toBe('PAYOUT');

      const secondWithdraw = await api()
        .post('/api/v1/delivery/payouts/withdraw')
        .set(auth(deliveryToken));
      expect(secondWithdraw.status).toBe(400);

      const { DeliveryPartnerModel } = await import('@/models');
      expect(
        (await DeliveryPartnerModel.findById(fx.partners.delivery1._id).lean())
          ?.availableBalance
      ).toBe(0);

      const workspaceAfterWithdraw = await api()
        .get('/api/v1/delivery/workspace')
        .set(auth(deliveryToken));
      expect(workspaceAfterWithdraw.status).toBe(200);
      expect(workspaceAfterWithdraw.body.data.partner.availableBalance).toBe(0);
    });

    it('keeps delivery completion idempotent and does not double-credit earnings', async () => {
      const { DeliveryPartnerModel, DeliveryPayoutModel } = await import('@/models');
      const before = await DeliveryPartnerModel.findById(fx.partners.delivery1._id).lean();
      const payoutsBefore = await DeliveryPayoutModel.countDocuments({
        partnerId: fx.partners.delivery1._id,
      });

      const repeat = await api()
        .post(`/api/v1/delivery/assignments/${assignmentId}/complete`)
        .set(auth(deliveryToken))
        .send({});
      expect(repeat.status).toBe(200);
      expect(repeat.body.data.status).toBe('DELIVERED');

      const after = await DeliveryPartnerModel.findById(fx.partners.delivery1._id).lean();
      expect(after?.availableBalance).toBe(before?.availableBalance);
      expect(after?.completedTrips).toBe(before?.completedTrips);
      expect(
        await DeliveryPayoutModel.countDocuments({ partnerId: fx.partners.delivery1._id })
      ).toBe(payoutsBefore);
    });

    it('lets the customer review the delivered order and blocks reviews for undelivered orders', async () => {
      const review = await api()
        .post('/api/v1/reviews')
        .set(auth(customerToken))
        .send({
          orderId,
          shopId: String(fx.shops.shop1._id),
          productId: String(fx.products.productRice._id),
          rating: 5,
          comment: 'Fresh rice delivered quickly',
        });
      expect(review.status).toBe(201);
      expect(review.body.data.isVerifiedPurchase).toBe(true);

      const shopReviews = await api().get(`/api/v1/reviews/shop/${fx.shops.shop1._id}`);
      expect(shopReviews.status).toBe(200);
      expect(shopReviews.body.data).toHaveLength(1);

      const moderate = await api()
        .patch(`/api/v1/reviews/${review.body.data._id}/moderate`)
        .set(auth(adminToken))
        .send({ isHidden: true });
      expect(moderate.status).toBe(200);
      expect(moderate.body.data.isHidden).toBe(true);
      const hiddenList = await api().get(`/api/v1/reviews/shop/${fx.shops.shop1._id}`);
      expect(hiddenList.body.data).toHaveLength(0);

      // Fresh undelivered order cannot be reviewed
      await api().delete('/api/v1/cart').set(auth(customerToken));
      await api()
        .post('/api/v1/cart/items')
        .set(auth(customerToken))
        .send({ productId: fx.products.productMilk._id, quantity: 1 });
      const undelivered = await api()
        .post('/api/v1/orders/checkout')
        .set(auth(customerToken))
        .send({
          buildingName: 'Green Heights Cooperative Society',
          flatLabel: 'Flat 101',
          paymentMethod: 'COD',
        });
      const blockedReview = await api()
        .post('/api/v1/reviews')
        .set(auth(customerToken))
        .send({
          orderId: String(undelivered.body.data.order._id),
          shopId: String(fx.shops.shop1._id),
          rating: 1,
        });
      expect(blockedReview.status).toBe(403);
      await api()
        .post(`/api/v1/orders/${undelivered.body.data.order._id}/cancel`)
        .set(auth(customerToken))
        .send({ reason: 'Test cleanup' });
    });

    it('lets the vendor withdraw settled balance, toggle shop closure and update bank details', async () => {
      const closed = await api()
        .patch('/api/v1/vendors/shop/toggle-open')
        .set(auth(vendorToken))
        .send({ isOpen: false });
      expect(closed.status).toBe(200);
      expect(closed.body.data.isOpen).toBe(false);
      const reopened = await api()
        .patch('/api/v1/vendors/shop/toggle-open')
        .set(auth(vendorToken))
        .send({ isOpen: true });
      expect(reopened.status).toBe(200);
      expect(reopened.body.data.isOpen).toBe(true);

      const withdraw = await api()
        .post('/api/v1/vendors/settlements/withdraw')
        .set(auth(vendorToken));
      expect(withdraw.status).toBe(200);
      expect(withdraw.body.data.netAmount).toBeLessThanOrEqual(1056);

      const emptyWithdraw = await api()
        .post('/api/v1/vendors/settlements/withdraw')
        .set(auth(vendorToken));
      expect(emptyWithdraw.status).toBe(400);

      const badBank = await api()
        .put('/api/v1/vendors/bank-details')
        .set(auth(vendorToken))
        .send({
          accountHolderName: 'Sharma Grocery',
          bankName: 'HDFC Bank',
          accountNumber: '1234567890',
          ifscCode: 'BADIFSC',
        });
      expect(badBank.status).toBe(400);

      const goodBank = await api()
        .put('/api/v1/vendors/bank-details')
        .set(auth(vendorToken))
        .send({
          accountHolderName: 'Sharma Grocery',
          bankName: 'HDFC Bank',
          accountNumber: '1234567890',
          ifscCode: 'HDFC0001234',
          branchName: 'Indiranagar',
          accountType: 'CURRENT',
        });
      expect(goodBank.status).toBe(200);
    });
  });

  describe('Vendor catalog and inventory management', () => {
    let createdProductId: string;

    it('creates a custom category and a new product for the vendor shop', async () => {
      const category = await api()
        .post('/api/v1/categories')
        .set(auth(vendorToken))
        .send({ name: 'Spices & Masala' });
      expect(category.status).toBe(201);
      expect(category.body.data.slug).toBe('spices-masala');

      const duplicateCategory = await api()
        .post('/api/v1/categories')
        .set(auth(vendorToken))
        .send({ name: 'Spices & Masala' });
      expect(duplicateCategory.status).toBe(200);

      const product = await api()
        .post('/api/v1/products')
        .set(auth(vendorToken))
        .send({
          name: 'Turmeric Powder',
          category: 'Spices & Masala',
          brand: 'Sharma Kitchen',
          packSize: '200 g',
          price: 45,
          mrp: 55,
          stockCount: 8,
          stockUnit: 'pack',
        });
      expect(product.status).toBe(201);
      createdProductId = product.body.data.id;
      expect(product.body.data.isLowStock).toBe(true);
      expect(product.body.data.stockCount).toBe(8);
    });

    it('updates product price, stock and image, then archives it', async () => {
      const updated = await api()
        .patch(`/api/v1/products/${createdProductId}`)
        .set(auth(vendorToken))
        .send({
          price: 42,
          stockCount: 25,
          imageUrl: 'https://example.com/turmeric.jpg',
        });
      expect(updated.status).toBe(200);
      expect(updated.body.data.sellingPrice).toBe(42);
      expect(updated.body.data.imageUrl).toBe('https://example.com/turmeric.jpg');

      const { InventoryModel } = await import('@/models');
      const inv = await InventoryModel.findOne({ productId: createdProductId }).lean();
      expect(inv?.stockCount).toBe(25);
      expect(inv?.isLowStock).toBe(false);

      const archived = await api()
        .delete(`/api/v1/products/${createdProductId}`)
        .set(auth(vendorToken));
      expect(archived.status).toBe(200);
      expect(archived.body.data.isActive).toBe(false);

      const search = await api().get('/api/v1/products?search=Turmeric');
      expect(search.body.data).toHaveLength(0);
    });

    it('adjusts inventory, prevents negative stock and lists movements', async () => {
      const belowZero = await api()
        .patch(`/api/v1/inventory/${fx.products.productMilk._id}/adjust`)
        .set(auth(vendorToken))
        .send({ delta: -999, reason: 'DAMAGE' });
      expect(belowZero.status).toBe(400);

      const restock = await api()
        .patch(`/api/v1/inventory/${fx.products.productMilk._id}/adjust`)
        .set(auth(vendorToken))
        .send({ delta: 5, reason: 'RESTOCK' });
      expect(restock.status).toBe(200);
      expect(restock.body.data.stockCount).toBe(55);

      const movements = await api()
        .get('/api/v1/inventory/movements')
        .set(auth(vendorToken));
      expect(movements.status).toBe(200);
      expect(movements.body.data.length).toBeGreaterThan(0);
      expect(movements.body.data[0].reason).toBe('RESTOCK');

      const lowStock = await api()
        .get('/api/v1/inventory/low-stock')
        .set(auth(vendorToken));
      expect(lowStock.status).toBe(200);
      expect(Array.isArray(lowStock.body.data)).toBe(true);
    });

    it('updates shop profile, operating hours and submits KYC documents', async () => {
      const profile = await api()
        .patch('/api/v1/shops/me/profile')
        .set(auth(vendorToken))
        .send({ description: 'Neighbourhood grocery since 1998' });
      expect(profile.status).toBe(200);
      expect(profile.body.data.description).toBe('Neighbourhood grocery since 1998');

      const hours = await api()
        .put('/api/v1/shops/me/operating-hours')
        .set(auth(vendorToken))
        .send({
          hours: [
            { dayOfWeek: 1, openTime: '08:00', closeTime: '21:00', isClosed: false },
            { dayOfWeek: 2, openTime: '08:00', closeTime: '21:00', isClosed: false },
          ],
        });
      expect(hours.status).toBe(200);
      expect(hours.body.data).toHaveLength(2);

      const doc = await api()
        .post('/api/v1/shops/me/documents')
        .set(auth(vendorToken))
        .send({
          title: 'FSSAI License',
          documentType: 'FSSAI',
          referenceNumber: 'FSSAI123456',
          privateAssetKey: 'kyc/shops/fssai-123456.pdf',
        });
      expect(doc.status).toBe(201);
      expect(doc.body.data.status).toBe('PENDING');
    });

    it('denies vendors from updating products in another shop', async () => {
      const res = await api()
        .patch(`/api/v1/products/${fx.products.productTomato._id}`)
        .set(auth(vendorToken))
        .send({ price: 1 });
      expect(res.status).toBe(404);
    });
  });

  describe('Multi-vendor order routing and partial rejection', () => {
    it('routes each shop order only to its vendor and keeps a rejected shop order cancelled through delivery', async () => {
      const {
        DeliveryAssignmentModel,
        DeliveryPackageModel,
        OrderModel,
        ShopOrderModel,
        VendorModel,
      } = await import('@/models');
      const { roundRupees } = await import('@/utils/money');

      const vendor1Before = await VendorModel.findById(fx.vendors.vendor1._id).lean();
      const vendor2Before = await VendorModel.findById(fx.vendors.vendor2._id).lean();

      await api().delete('/api/v1/cart').set(auth(customerToken));
      await api()
        .post('/api/v1/cart/items')
        .set(auth(customerToken))
        .send({ productId: fx.products.productRice._id, quantity: 1 });
      await api()
        .post('/api/v1/cart/items')
        .set(auth(customerToken))
        .send({ productId: fx.products.productTomato._id, quantity: 1 });

      const checkout = await api()
        .post('/api/v1/orders/checkout')
        .set(auth(customerToken))
        .send({
          buildingName: 'Green Heights Cooperative Society',
          flatLabel: 'Flat 101',
          paymentMethod: 'COD',
        });
      expect(checkout.status).toBe(201);
      const multiOrderId = String(checkout.body.data.order._id);
      const shopOrders = checkout.body.data.shopOrders as any[];
      expect(shopOrders).toHaveLength(2);
      const shop1Order = shopOrders.find(
        (so) => String(so.shopId) === String(fx.shops.shop1._id)
      );
      const shop2Order = shopOrders.find(
        (so) => String(so.shopId) === String(fx.shops.shop2._id)
      );
      expect(shop1Order).toBeTruthy();
      expect(shop2Order).toBeTruthy();

      // Each vendor sees only its own shop order.
      const vendor1Dash = await api().get('/api/v1/vendors/dashboard').set(auth(vendorToken));
      const vendor2Dash = await api().get('/api/v1/vendors/dashboard').set(auth(vendor2Token));
      expect(
        vendor1Dash.body.data.orders.some((o: any) => o.id === String(shop1Order._id))
      ).toBe(true);
      expect(
        vendor1Dash.body.data.orders.some((o: any) => o.id === String(shop2Order._id))
      ).toBe(false);
      expect(
        vendor2Dash.body.data.orders.some((o: any) => o.id === String(shop2Order._id))
      ).toBe(true);
      expect(
        vendor2Dash.body.data.orders.some((o: any) => o.id === String(shop1Order._id))
      ).toBe(false);

      const reject2 = await api()
        .post(`/api/v1/vendors/orders/${shop2Order._id}/reject`)
        .set(auth(vendor2Token))
        .send({ reasonCode: 'OUT_OF_STOCK' });
      expect(reject2.status).toBe(200);
      expect(reject2.body.data.status).toBe('CANCELLED');

      const preparing = await api()
        .patch(`/api/v1/vendors/orders/${shop1Order._id}/status`)
        .set(auth(vendorToken))
        .send({ status: 'preparing' });
      expect(preparing.status).toBe(200);
      const ready = await api()
        .patch(`/api/v1/vendors/orders/${shop1Order._id}/status`)
        .set(auth(vendorToken))
        .send({ status: 'ready' });
      expect(ready.status).toBe(200);

      const assignment = await DeliveryAssignmentModel.findOne({ orderId: multiOrderId }).lean();
      expect(assignment).toBeTruthy();
      const packages = await DeliveryPackageModel.find({ assignmentId: assignment?._id }).lean();
      // Only the active shop's package is created; the cancelled shop order is skipped.
      expect(packages).toHaveLength(1);
      expect(String(packages[0].shopOrderId)).toBe(String(shop1Order._id));

      await api()
        .patch('/api/v1/delivery/duty-status')
        .set(auth(deliveryToken))
        .send({ isOnline: true });

      const accepted = await api()
        .post(`/api/v1/delivery/assignments/${assignment?._id}/accept`)
        .set(auth(deliveryToken));
      expect(accepted.status).toBe(200);

      const cancelledAfterAccept = await ShopOrderModel.findById(shop2Order._id).lean();
      expect(cancelledAfterAccept?.status).toBe('CANCELLED');

      const pickupQr = await api()
        .get(`/api/v1/vendors/orders/${shop1Order._id}/pickup-qr`)
        .set(auth(vendorToken));
      expect(pickupQr.status).toBe(200);
      const pickupVerified = await api()
        .post('/api/v1/qr/verify')
        .set(auth(deliveryToken))
        .send({
          token: pickupQr.body.data.token,
          purpose: 'PICKUP',
          latitude: 12.978,
          longitude: 77.641,
        });
      expect(pickupVerified.status).toBe(200);

      const out = await api()
        .post(`/api/v1/delivery/assignments/${assignment?._id}/out-for-delivery`)
        .set(auth(deliveryToken));
      expect(out.status).toBe(200);

      const handoverQr = await api()
        .post(`/api/v1/qr/package/${packages[0]._id}/issue`)
        .set(auth(customerToken))
        .send({ purpose: 'HANDOVER' });
      expect(handoverQr.status).toBe(200);

      const completed = await api()
        .post(`/api/v1/delivery/assignments/${assignment?._id}/complete`)
        .set(auth(deliveryToken))
        .send({
          handoverQrToken: handoverQr.body.data.token,
          latitude: 12.9748,
          longitude: 77.6416,
        });
      expect(completed.status).toBe(200);

      const shop1After = await ShopOrderModel.findById(shop1Order._id).lean();
      const shop2After = await ShopOrderModel.findById(shop2Order._id).lean();
      expect(shop1After?.status).toBe('DELIVERED');
      expect(shop2After?.status).toBe('CANCELLED');

      const parentOrder = await OrderModel.findById(multiOrderId).lean();
      expect(parentOrder?.overallStatus).toBe('DELIVERED');

      // Delivered vendor is credited; the rejected vendor is not credited.
      const vendor1After = await VendorModel.findById(fx.vendors.vendor1._id).lean();
      const vendor2After = await VendorModel.findById(fx.vendors.vendor2._id).lean();
      expect(vendor1After?.availableBalance).toBe(
        roundRupees((vendor1Before?.availableBalance ?? 0) + Number(shop1Order.netShopAmount))
      );
      expect(vendor2After?.availableBalance).toBe(vendor2Before?.availableBalance ?? 0);
    });
  });

  describe('Online payment verification, webhook and refund flow', () => {
    let failedOrderId: string;
    let paidOrderId: string;
    let paidRazorpayOrderId: string;

    async function placeUpiOrder(): Promise<{ orderId: string; razorpayOrderId: string }> {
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
      return {
        orderId: String(checkout.body.data.order._id),
        razorpayOrderId: String(checkout.body.data.payment.razorpayOrderId),
      };
    }

    it('rejects a tampered Razorpay payment signature and marks the payment failed', async () => {
      const placed = await placeUpiOrder();
      failedOrderId = placed.orderId;

      const sandbox = await api()
        .post('/api/v1/payments/sandbox-authorize')
        .set(auth(customerToken))
        .send({ orderId: failedOrderId });
      expect(sandbox.status).toBe(200);
      expect(sandbox.body.data.razorpayOrderId).toBe(placed.razorpayOrderId);

      const verify = await api()
        .post('/api/v1/payments/verify')
        .set(auth(customerToken))
        .send({
          orderId: failedOrderId,
          razorpayOrderId: placed.razorpayOrderId,
          razorpayPaymentId: sandbox.body.data.razorpayPaymentId,
          razorpaySignature: 'f'.repeat(64),
        });
      expect(verify.status).toBe(401);

      const { OrderModel, PaymentModel } = await import('@/models');
      expect((await OrderModel.findById(failedOrderId).lean())?.overallStatus).toBe(
        'PENDING_PAYMENT'
      );
      expect((await PaymentModel.findOne({ orderId: failedOrderId }).lean())?.status).toBe(
        'FAILED'
      );
    });

    it('creates a checkout page session and verifies a valid signature end-to-end', async () => {
      const placed = await placeUpiOrder();
      paidOrderId = placed.orderId;
      paidRazorpayOrderId = placed.razorpayOrderId;

      const session = await api()
        .post('/api/v1/payments/checkout-session')
        .set(auth(customerToken))
        .send({ orderId: paidOrderId });
      expect(session.status).toBe(200);
      expect(session.body.data.alreadyCaptured).toBe(false);
      expect(session.body.data.amountPaise).toBe(12500);
      expect(paidRazorpayOrderId).toMatch(/^order_sbx_/);
      expect(session.body.data.razorpayOrderId).toBe(paidRazorpayOrderId);
      expect(session.body.data.checkoutToken).toBeTruthy();

      const page = await api().get(
        `/api/v1/payments/checkout-page/${paidOrderId}?token=${encodeURIComponent(
          session.body.data.checkoutToken
        )}`
      );
      expect(page.status).toBe(200);
      expect(page.text).toContain('Apna बाजार Checkout');
      expect(page.text).toContain('order_sbx_');

      const badPage = await api().get(
        `/api/v1/payments/checkout-page/${paidOrderId}?token=bad-token`
      );
      expect(badPage.status).toBe(401);

      const sandbox = await api()
        .post('/api/v1/payments/sandbox-authorize')
        .set(auth(customerToken))
        .send({ orderId: paidOrderId });
      expect(sandbox.status).toBe(200);

      const verified = await api()
        .post('/api/v1/payments/verify')
        .set(auth(customerToken))
        .send({
          orderId: paidOrderId,
          razorpayOrderId: sandbox.body.data.razorpayOrderId,
          razorpayPaymentId: sandbox.body.data.razorpayPaymentId,
          razorpaySignature: sandbox.body.data.razorpaySignature,
        });
      expect(verified.status).toBe(200);
      expect(verified.body.data.idempotentReplay).toBe(false);
      expect(verified.body.data.order.overallStatus).toBe('CONFIRMED');
      expect(verified.body.data.payment.status).toBe('CAPTURED');

      const replay = await api()
        .post('/api/v1/payments/verify')
        .set(auth(customerToken))
        .send({
          orderId: paidOrderId,
          razorpayOrderId: sandbox.body.data.razorpayOrderId,
          razorpayPaymentId: sandbox.body.data.razorpayPaymentId,
          razorpaySignature: sandbox.body.data.razorpaySignature,
        });
      expect(replay.status).toBe(200);
      expect(replay.body.data.idempotentReplay).toBe(true);

      const status = await api()
        .get(`/api/v1/payments/orders/${paidOrderId}/status`)
        .set(auth(customerToken));
      expect(status.status).toBe(200);
      expect(status.body.data.paymentStatus).toBe('CAPTURED');
      expect(status.body.data.overallStatus).toBe('CONFIRMED');

      const history = await api()
        .get('/api/v1/payments/history')
        .set(auth(customerToken));
      expect(history.status).toBe(200);
      expect(history.body.data.some((p: any) => String(p.orderId) === paidOrderId)).toBe(true);
    });

    it('verifies checkout-page session tokens', async () => {
      const placed = await placeUpiOrder();
      const session = await api()
        .post('/api/v1/payments/checkout-session')
        .set(auth(customerToken))
        .send({ orderId: placed.orderId });
      const sandbox = await api()
        .post('/api/v1/payments/sandbox-authorize')
        .set(auth(customerToken))
        .send({ orderId: placed.orderId });

      const verified = await api().post('/api/v1/payments/checkout-page/verify').send({
        checkoutToken: session.body.data.checkoutToken,
        razorpayOrderId: sandbox.body.data.razorpayOrderId,
        razorpayPaymentId: sandbox.body.data.razorpayPaymentId,
        razorpaySignature: sandbox.body.data.razorpaySignature,
      });
      expect(verified.status).toBe(200);
      expect(verified.body.data.order.overallStatus).toBe('CONFIRMED');
    });

    it('handles signed Razorpay webhooks with idempotency and rejects bad signatures', async () => {
      const placed = await placeUpiOrder();
      const rawBody = JSON.stringify({
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_webhook_test_1',
              order_id: placed.razorpayOrderId,
            },
          },
        },
      });
      const secret =
        process.env.RAZORPAY_WEBHOOK_SECRET ||
        process.env.RAZORPAY_KEY_SECRET ||
        process.env.JWT_SECRET ||
        '';
      const signature = crypto
        .createHmac('sha256', secret)
        .update(rawBody)
        .digest('hex');

      const bad = await api()
        .post('/api/v1/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', '0'.repeat(64))
        .send(rawBody);
      expect(bad.status).toBe(401);

      const missingSig = await api()
        .post('/api/v1/payments/webhook')
        .set('Content-Type', 'application/json')
        .send(rawBody);
      expect(missingSig.status).toBe(401);

      const ok = await api()
        .post('/api/v1/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', signature)
        .set('x-razorpay-event-id', `evt_${Date.now()}`)
        .send(rawBody);
      expect(ok.status).toBe(200);
      expect(ok.body.data.processed).toBe(true);

      const { OrderModel, PaymentModel } = await import('@/models');
      expect((await OrderModel.findById(placed.orderId).lean())?.overallStatus).toBe(
        'CONFIRMED'
      );
      expect((await PaymentModel.findOne({ orderId: placed.orderId }).lean())?.status).toBe(
        'CAPTURED'
      );

      const duplicate = await api()
        .post('/api/v1/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', signature)
        .set('x-razorpay-event-id', `evt_${Date.now()}`)
        .send(rawBody);
      expect(duplicate.status).toBe(200);
    });

    it('runs the customer refund request and admin approval flow', async () => {
      const request = await api()
        .post('/api/v1/refunds')
        .set(auth(customerToken))
        .send({
          orderId: paidOrderId,
          reason: 'Packet was damaged on arrival',
        });
      expect(request.status).toBe(201);
      expect(request.body.data.status).toBe('REQUESTED');
      expect(request.body.data.amount).toBe(125);

      const ownList = await api().get('/api/v1/refunds').set(auth(customerToken));
      expect(ownList.body.data.some((r: any) => r._id === request.body.data._id)).toBe(true);

      const adminList = await api().get('/api/v1/refunds').set(auth(adminToken));
      expect(adminList.status).toBe(200);
      expect(adminList.body.data.length).toBeGreaterThan(0);

      const approve = await api()
        .patch(`/api/v1/refunds/${request.body.data._id}/decision`)
        .set(auth(adminToken))
        .send({ decision: 'APPROVED' });
      expect(approve.status).toBe(200);
      expect(approve.body.data.status).toBe('PROCESSED');

      const { OrderModel, PaymentModel, ShopOrderModel } = await import('@/models');
      const order = await OrderModel.findById(paidOrderId).lean();
      expect(order?.overallStatus).toBe('REFUNDED');
      expect(order?.paymentStatus).toBe('REFUNDED');
      expect(
        (await PaymentModel.findOne({ orderId: paidOrderId }).lean())?.status
      ).toBe('REFUNDED');
      const shopOrders = await ShopOrderModel.find({ orderId: paidOrderId }).lean();
      expect(shopOrders.every((so) => so.status === 'REFUNDED')).toBe(true);

      const secondDecision = await api()
        .patch(`/api/v1/refunds/${request.body.data._id}/decision`)
        .set(auth(adminToken))
        .send({ decision: 'APPROVED' });
      expect(secondDecision.status).toBe(400);
    });

    it('rejects refund requests for orders without captured payments', async () => {
      const request = await api()
        .post('/api/v1/refunds')
        .set(auth(customerToken))
        .send({ orderId: failedOrderId, reason: 'Never paid order' });
      expect(request.status).toBe(400);
    });

    it('rejects refund decisions from non-admin users', async () => {
      const res = await api()
        .patch(`/api/v1/refunds/${new mongoose.Types.ObjectId().toString()}/decision`)
        .set(auth(vendorToken))
        .send({ decision: 'APPROVED' });
      expect(res.status).toBe(403);
    });

    it('captures COD payments on delivery and processes COD refunds without Razorpay while reconciling vendor ledger', async () => {
      const {
        DeliveryAssignmentModel,
        DeliveryPackageModel,
        OrderModel,
        PaymentModel,
        ShopOrderModel,
        VendorModel,
        VendorSettlementModel,
      } = await import('@/models');
      const razorpayAdapter = await import('@/integrations/razorpay/razorpayAdapter');
      const { roundRupees } = await import('@/utils/money');

      const vendorBefore = await VendorModel.findById(fx.vendors.vendor1._id).lean();
      expect(vendorBefore).toBeTruthy();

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
          paymentMethod: 'COD',
        });
      expect(checkout.status).toBe(201);
      const codOrderId = String(checkout.body.data.order._id);
      const codShopOrderId = String(checkout.body.data.shopOrders[0]._id);
      const codGrossAmount = Number(checkout.body.data.shopOrders[0].subtotal);
      const codNetAmount = Number(checkout.body.data.shopOrders[0].netShopAmount);

      const initialPayment = await PaymentModel.findOne({ orderId: codOrderId }).lean();
      expect(initialPayment?.provider).toBe('COD');
      expect(initialPayment?.status).toBe('PENDING');

      await api()
        .patch(`/api/v1/vendors/orders/${codShopOrderId}/status`)
        .set(auth(vendorToken))
        .send({ status: 'preparing' });
      await api()
        .patch(`/api/v1/vendors/orders/${codShopOrderId}/status`)
        .set(auth(vendorToken))
        .send({ status: 'ready' });

      const assignment = await DeliveryAssignmentModel.findOne({ orderId: codOrderId }).lean();
      const pkg = await DeliveryPackageModel.findOne({ assignmentId: assignment?._id }).lean();
      expect(assignment).toBeTruthy();
      expect(pkg).toBeTruthy();

      const codAssignmentId = String(assignment?._id);
      const codPackageId = String(pkg?._id);

      const accepted = await api()
        .post(`/api/v1/delivery/assignments/${codAssignmentId}/accept`)
        .set(auth(deliveryToken));
      expect(accepted.status).toBe(200);

      const pickupQr = await api()
        .post(`/api/v1/qr/package/${codPackageId}/issue`)
        .set(auth(vendorToken))
        .send({ purpose: 'PICKUP' });
      expect(pickupQr.status).toBe(200);

      const pickupVerified = await api()
        .post('/api/v1/qr/verify')
        .set(auth(deliveryToken))
        .send({
          token: pickupQr.body.data.token,
          purpose: 'PICKUP',
          latitude: 12.978,
          longitude: 77.641,
        });
      expect(pickupVerified.status).toBe(200);

      const outForDelivery = await api()
        .post(`/api/v1/delivery/assignments/${codAssignmentId}/out-for-delivery`)
        .set(auth(deliveryToken));
      expect(outForDelivery.status).toBe(200);

      const handoverQr = await api()
        .post(`/api/v1/qr/package/${codPackageId}/issue`)
        .set(auth(customerToken))
        .send({ purpose: 'HANDOVER' });
      expect(handoverQr.status).toBe(200);

      const completed = await api()
        .post(`/api/v1/delivery/assignments/${codAssignmentId}/complete`)
        .set(auth(deliveryToken))
        .send({
          handoverQrToken: handoverQr.body.data.token,
          latitude: 12.9748,
          longitude: 77.6416,
        });
      expect(completed.status).toBe(200);

      const capturedPayment = await PaymentModel.findOne({ orderId: codOrderId }).lean();
      expect(capturedPayment?.status).toBe('CAPTURED');
      expect(capturedPayment?.capturedAt).toBeTruthy();

      const vendorDelivered = await VendorModel.findById(fx.vendors.vendor1._id).lean();
      expect(vendorDelivered?.availableBalance).toBe(
        roundRupees((vendorBefore?.availableBalance ?? 0) + codNetAmount)
      );
      expect(vendorDelivered?.pendingSettlement).toBe(vendorBefore?.pendingSettlement);
      expect(vendorDelivered?.totalRevenue).toBe(
        roundRupees((vendorBefore?.totalRevenue ?? 0) + codGrossAmount)
      );

      const settledCredit = await VendorSettlementModel.findOne({
        orderId: codOrderId,
        entryType: 'CREDIT',
      }).lean();
      expect(settledCredit?.status).toBe('SETTLED');

      const refundRequest = await api()
        .post('/api/v1/refunds')
        .set(auth(customerToken))
        .send({
          orderId: codOrderId,
          reason: 'Milk seal leaked on COD handover',
        });
      expect(refundRequest.status).toBe(201);
      expect(refundRequest.body.data.status).toBe('REQUESTED');

      const razorpaySpy = jest.spyOn(razorpayAdapter, 'issueRazorpayRefund');
      try {
        const approve = await api()
          .patch(`/api/v1/refunds/${refundRequest.body.data._id}/decision`)
          .set(auth(adminToken))
          .send({ decision: 'APPROVED' });
        expect(approve.status).toBe(200);
        expect(approve.body.data.status).toBe('PROCESSED');
        expect(approve.body.data.razorpayRefundId).toBeUndefined();
        expect(razorpaySpy).not.toHaveBeenCalled();
      } finally {
        razorpaySpy.mockRestore();
      }

      const refundedOrder = await OrderModel.findById(codOrderId).lean();
      expect(refundedOrder?.overallStatus).toBe('REFUNDED');
      expect(refundedOrder?.paymentStatus).toBe('REFUNDED');

      const refundedPayment = await PaymentModel.findOne({ orderId: codOrderId }).lean();
      expect(refundedPayment?.status).toBe('REFUNDED');

      const refundedShopOrder = await ShopOrderModel.findById(codShopOrderId).lean();
      expect(refundedShopOrder?.status).toBe('REFUNDED');

      const vendorAfterRefund = await VendorModel.findById(fx.vendors.vendor1._id).lean();
      expect(vendorAfterRefund?.availableBalance).toBe(vendorBefore?.availableBalance);
      expect(vendorAfterRefund?.pendingSettlement).toBe(vendorBefore?.pendingSettlement);
      expect(vendorAfterRefund?.totalRevenue).toBe(vendorBefore?.totalRevenue);

      const debitLedgerEntry = await VendorSettlementModel.findOne({
        orderId: codOrderId,
        entryType: 'DEBIT',
      }).lean();
      expect(debitLedgerEntry).toBeTruthy();
      expect(debitLedgerEntry?.status).toBe('SETTLED');
      expect(debitLedgerEntry?.netAmount).toBe(-codNetAmount);
      expect(debitLedgerEntry?.grossAmount).toBe(-codGrossAmount);
    });

    it('restores order and shop order status on rejected refunds and partial refunds', async () => {
      const placed = await placeUpiOrder();
      const sandbox = await api()
        .post('/api/v1/payments/sandbox-authorize')
        .set(auth(customerToken))
        .send({ orderId: placed.orderId });
      expect(sandbox.status).toBe(200);
      const verified = await api()
        .post('/api/v1/payments/verify')
        .set(auth(customerToken))
        .send({
          orderId: placed.orderId,
          razorpayOrderId: placed.razorpayOrderId,
          razorpayPaymentId: sandbox.body.data.razorpayPaymentId,
          razorpaySignature: sandbox.body.data.razorpaySignature,
        });
      expect(verified.status).toBe(200);

      const { OrderModel, PaymentModel, ShopOrderModel } = await import('@/models');
      expect((await OrderModel.findById(placed.orderId).lean())?.overallStatus).toBe(
        'CONFIRMED'
      );
      expect(
        (await ShopOrderModel.findOne({ orderId: placed.orderId }).lean())?.status
      ).toBe('CONFIRMED');

      // Rejected refund must put the order and shop order back to their prior statuses.
      const rejectedRequest = await api()
        .post('/api/v1/refunds')
        .set(auth(customerToken))
        .send({
          orderId: placed.orderId,
          reason: 'Rejected partial refund request',
          amount: 50,
        });
      expect(rejectedRequest.status).toBe(201);
      expect((await OrderModel.findById(placed.orderId).lean())?.overallStatus).toBe(
        'REFUND_PENDING'
      );
      expect(
        (await ShopOrderModel.findOne({ orderId: placed.orderId }).lean())?.status
      ).toBe('REFUND_PENDING');

      const rejected = await api()
        .patch(`/api/v1/refunds/${rejectedRequest.body.data._id}/decision`)
        .set(auth(adminToken))
        .send({ decision: 'REJECTED' });
      expect(rejected.status).toBe(200);
      expect((await OrderModel.findById(placed.orderId).lean())?.overallStatus).toBe(
        'CONFIRMED'
      );
      expect(
        (await ShopOrderModel.findOne({ orderId: placed.orderId }).lean())?.status
      ).toBe('CONFIRMED');
      expect(
        (await PaymentModel.findOne({ orderId: placed.orderId }).lean())?.status
      ).toBe('CAPTURED');

      // Partial refund must mark payment PARTIALLY_REFUNDED but keep the order status.
      const partialRequest = await api()
        .post('/api/v1/refunds')
        .set(auth(customerToken))
        .send({
          orderId: placed.orderId,
          reason: 'Partial refund for damaged packet',
          amount: 50,
        });
      expect(partialRequest.status).toBe(201);
      const approved = await api()
        .patch(`/api/v1/refunds/${partialRequest.body.data._id}/decision`)
        .set(auth(adminToken))
        .send({ decision: 'APPROVED' });
      expect(approved.status).toBe(200);

      const orderAfterPartial = await OrderModel.findById(placed.orderId).lean();
      expect(orderAfterPartial?.paymentStatus).toBe('PARTIALLY_REFUNDED');
      expect(orderAfterPartial?.overallStatus).toBe('CONFIRMED');
      expect(
        (await PaymentModel.findOne({ orderId: placed.orderId }).lean())?.status
      ).toBe('PARTIALLY_REFUNDED');
      expect(
        (await ShopOrderModel.findOne({ orderId: placed.orderId }).lean())?.status
      ).toBe('CONFIRMED');
    });

    it('tracks vendor refund shortfall as balanceDue instead of a negative balance', async () => {
      const {
        OrderModel,
        PaymentModel,
        ShopModel,
        ShopOrderModel,
        VendorModel,
        VendorSettlementModel,
      } = await import('@/models');
      const { roundRupees } = await import('@/utils/money');

      const placed = await placeUpiOrder();
      const sandbox = await api()
        .post('/api/v1/payments/sandbox-authorize')
        .set(auth(customerToken))
        .send({ orderId: placed.orderId });
      expect(sandbox.status).toBe(200);
      const verified = await api()
        .post('/api/v1/payments/verify')
        .set(auth(customerToken))
        .send({
          orderId: placed.orderId,
          razorpayOrderId: placed.razorpayOrderId,
          razorpayPaymentId: sandbox.body.data.razorpayPaymentId,
          razorpaySignature: sandbox.body.data.razorpaySignature,
        });
      expect(verified.status).toBe(200);

      const shopOrder = await ShopOrderModel.findOne({ orderId: placed.orderId }).lean();
      expect(shopOrder).toBeTruthy();
      const netAmount = shopOrder!.netShopAmount;
      expect(netAmount).toBeGreaterThan(10);
      const shop = await ShopModel.findById(shopOrder!.shopId).lean();
      expect(shop).toBeTruthy();
      const vendorId = shop!.vendorId;

      // Simulate a delivered, settled order where the vendor already withdrew almost everything.
      await VendorSettlementModel.updateMany(
        { shopOrderId: shopOrder!._id, entryType: 'CREDIT', status: 'PENDING' },
        { $set: { status: 'SETTLED', settledAt: new Date() } }
      );
      await VendorModel.findByIdAndUpdate(vendorId, {
        $set: { availableBalance: 10, pendingSettlement: 0 },
      });

      const refundRequest = await api()
        .post('/api/v1/refunds')
        .set(auth(customerToken))
        .send({
          orderId: placed.orderId,
          reason: 'Full refund after vendor withdrawal',
        });
      expect(refundRequest.status).toBe(201);
      const approved = await api()
        .patch(`/api/v1/refunds/${refundRequest.body.data._id}/decision`)
        .set(auth(adminToken))
        .send({ decision: 'APPROVED' });
      expect(approved.status).toBe(200);

      const vendorAfter = await VendorModel.findById(vendorId).lean();
      expect(vendorAfter?.availableBalance).toBe(0);
      expect(vendorAfter?.balanceDue).toBe(roundRupees(netAmount - 10));
      expect((await OrderModel.findById(placed.orderId).lean())?.overallStatus).toBe(
        'REFUNDED'
      );
      expect(
        (await PaymentModel.findOne({ orderId: placed.orderId }).lean())?.status
      ).toBe('REFUNDED');

      // Withdrawal stays blocked while a refund balance is due.
      const withdraw = await api()
        .post('/api/v1/vendors/settlements/withdraw')
        .set(auth(vendorToken));
      expect(withdraw.status).toBe(400);
    });
  });

  describe('Order chat and support workflow', () => {
    it('lets participants exchange order chat messages', async () => {
      const { OrderModel } = await import('@/models');
      const order = await OrderModel.findOne({ overallStatus: 'DELIVERED' }).lean();
      expect(order).toBeTruthy();
      const orderId = String(order?._id);

      const sent = await api()
        .post(`/api/v1/chat/orders/${orderId}/messages`)
        .set(auth(customerToken))
        .send({ message: 'Please leave at the door.' });
      expect(sent.status).toBe(201);
      expect(sent.body.data.senderName).toBe('Sahil Verma');

      const list = await api()
        .get(`/api/v1/chat/orders/${orderId}/messages`)
        .set(auth(vendorToken));
      expect(list.status).toBe(200);
      expect(list.body.data).toHaveLength(1);
      expect(list.body.data[0].message).toBe('Please leave at the door.');
    });

    it('runs the support ticket conversation and resolution lifecycle', async () => {
      const created = await api()
        .post('/api/v1/support/tickets')
        .set(auth(customerToken))
        .send({
          subject: 'Late delivery complaint',
          description: 'My delivery arrived 40 minutes late yesterday evening.',
          priority: 'MEDIUM',
        });
      expect(created.status).toBe(201);
      const ticketId = String(created.body.data._id);

      const adminList = await api().get('/api/v1/support/tickets').set(auth(adminToken));
      expect(adminList.status).toBe(200);
      const ticket = adminList.body.data.find((t: any) => t._id === ticketId);
      expect(ticket).toBeDefined();
      expect(ticket.customerName).toBe('Sahil Verma');

      const adminReply = await api()
        .post(`/api/v1/support/tickets/${ticketId}/replies`)
        .set(auth(adminToken))
        .send({ message: 'We are checking this with the delivery partner.' });
      expect(adminReply.status).toBe(201);

      const afterReply = await api().get('/api/v1/support/tickets').set(auth(customerToken));
      const updatedTicket = afterReply.body.data.find((t: any) => t._id === ticketId);
      expect(updatedTicket.status).toBe('IN_PROGRESS');
      expect(updatedTicket.replies).toHaveLength(1);

      const otherCustomerReply = await api()
        .post(`/api/v1/support/tickets/${ticketId}/replies`)
        .set(auth(customer2Token))
        .send({ message: 'Trying to hijack ticket' });
      expect(otherCustomerReply.status).toBe(403);

      const customerReply = await api()
        .post(`/api/v1/support/tickets/${ticketId}/replies`)
        .set(auth(customerToken))
        .send({ message: 'Thank you, waiting for update.' });
      expect(customerReply.status).toBe(201);

      const resolve = await api()
        .patch(`/api/v1/support/tickets/${ticketId}/status`)
        .set(auth(adminToken))
        .send({ status: 'RESOLVED', resolutionNote: 'Delivery credit issued' });
      expect(resolve.status).toBe(200);
      expect(resolve.body.data.status).toBe('RESOLVED');
      expect(resolve.body.data.resolutionNote).toBe('Delivery credit issued');

      const customerCannotResolve = await api()
        .patch(`/api/v1/support/tickets/${ticketId}/status`)
        .set(auth(customerToken))
        .send({ status: 'CLOSED' });
      expect(customerCannotResolve.status).toBe(403);
    });

    it('returns delivery packages for an order and enforces customer ownership', async () => {
      const { OrderModel } = await import('@/models');
      const order = await OrderModel.findOne({ overallStatus: 'DELIVERED' }).lean();
      const orderId = String(order?._id);

      const own = await api()
        .get(`/api/v1/packages/order/${orderId}`)
        .set(auth(customerToken));
      expect(own.status).toBe(200);
      expect(own.body.data.length).toBeGreaterThan(0);

      const other = await api()
        .get(`/api/v1/packages/order/${orderId}`)
        .set(auth(customer2Token));
      expect(other.status).toBe(403);
    });
  });
});
