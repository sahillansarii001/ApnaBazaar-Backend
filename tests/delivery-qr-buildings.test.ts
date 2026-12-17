import crypto from 'node:crypto';
import request from 'supertest';
import { createApp } from '@/app';
import { env } from '@/config/env';
import {
  BuildingModel,
  CartItemModel,
  CartModel,
  DeliveryAssignmentModel,
  DeliveryPackageModel,
  DeliveryPartnerModel,
  InventoryModel,
  ProductModel,
  ShopModel,
} from '@/models';

const app = createApp();

async function signInAs(phone: string, role: string): Promise<string> {
  const res = await request(app).post('/api/v1/auth/login').send({
    phone,
    password: 'ApnaBazaar@2026',
    role,
  });
  expect(res.status).toBe(200);
  return res.body.data.token as string;
}

describe('Delivery Assignment Lock, Cryptographic QR Verification, Buildings & Reviews', () => {
  it('enforces cryptographic QR pickup and handover scans and blocks invalid or duplicate scans', async () => {
    const vikramToken = await signInAs('9880477610', 'delivery');
    const vendorToken = await signInAs('9845122334', 'vendor');
    const customerToken = await signInAs('9845012345', 'customer');

    // Second delivery partner registered — blocked before Super Admin approval
    const rajuRegRes = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Raju Rider',
      phone: '9880477699',
      password: 'ApnaBazaar@2026',
      role: 'delivery',
    });
    expect(rajuRegRes.status).toBe(201);
    expect(rajuRegRes.body.data.approvalStatus).toBe('PENDING');
    const rajuToken = await signInAs('9880477699', 'delivery');

    const blockedRajuWorkspace = await request(app)
      .get('/api/v1/delivery/workspace')
      .set('Authorization', `Bearer ${rajuToken}`);
    expect(blockedRajuWorkspace.status).toBe(403);

    const adminToken = await signInAs('8041200100', 'super-admin');
    const rajuPartner = await DeliveryPartnerModel.findOne({
      userId: rajuRegRes.body.data.id,
    }).lean();
    expect(rajuPartner).toBeTruthy();

    const approveRajuRes = await request(app)
      .patch(`/api/v1/admin/delivery-partners/${String(rajuPartner!._id)}/verification`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVED' });
    expect(approveRajuRes.status).toBe(200);

    const allowedRajuWorkspace = await request(app)
      .get('/api/v1/delivery/workspace')
      .set('Authorization', `Bearer ${rajuToken}`);
    expect(allowedRajuWorkspace.status).toBe(200);

    const pkg2 = await DeliveryPackageModel.findOne({ packageCode: 'PKG-8492-02' }).lean();
    expect(pkg2).toBeTruthy();

    // Vendor issues fresh pickup QR token for PKG-8492-02
    const issuePickupQr = await request(app)
      .post(`/api/v1/qr/package/${String(pkg2!._id)}/issue`)
      .set('Authorization', `Bearer ${vendorToken}`)
      .send({ purpose: 'PICKUP' });
    expect(issuePickupQr.status).toBe(200);
    const pickupToken = issuePickupQr.body.data.token as string;

    // Tampered QR rejected
    const forgedScan = await request(app)
      .post('/api/v1/qr/verify')
      .set('Authorization', `Bearer ${vikramToken}`)
      .send({ token: 'ABQR1.forged.payload', purpose: 'PICKUP' });
    expect(forgedScan.status).toBe(400);

    // Unassigned rider cannot scan Vikram's package
    const unauthorizedScan = await request(app)
      .post('/api/v1/qr/verify')
      .set('Authorization', `Bearer ${rajuToken}`)
      .send({ token: pickupToken, purpose: 'PICKUP' });
    expect(unauthorizedScan.status).toBe(403);

    // Valid scan succeeds once and rejects replay
    const validScan = await request(app)
      .post('/api/v1/qr/verify')
      .set('Authorization', `Bearer ${vikramToken}`)
      .send({ token: pickupToken, purpose: 'PICKUP' });
    expect(validScan.status).toBe(200);
    expect(validScan.body.data.verified).toBe(true);

    const replayScan = await request(app)
      .post('/api/v1/qr/verify')
      .set('Authorization', `Bearer ${vikramToken}`)
      .send({ token: pickupToken, purpose: 'PICKUP' });
    expect(replayScan.status).toBe(409);

    // Delivery completion blocked until ALL packages pass customer handover QR
    const assignment = await DeliveryAssignmentModel.findOne({ orderNumber: '#AB-8492' }).lean();
    const prematureComplete = await request(app)
      .post(`/api/v1/delivery/assignments/${String(assignment!._id)}/complete`)
      .set('Authorization', `Bearer ${vikramToken}`)
      .send({});
    expect(prematureComplete.status).toBe(400);

    // Customer displays handover QR for both packages & delivery partner verifies handover
    const packages = await DeliveryPackageModel.find({
      assignmentId: assignment!._id,
    }).lean();
    for (const pkg of packages) {
      const handoverIssue = await request(app)
        .post(`/api/v1/qr/package/${String(pkg._id)}/issue`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ purpose: 'HANDOVER' });
      expect(handoverIssue.status).toBe(200);

      const verifyHandover = await request(app)
        .post('/api/v1/qr/verify')
        .set('Authorization', `Bearer ${vikramToken}`)
        .send({ token: handoverIssue.body.data.token, purpose: 'HANDOVER' });
      expect(verifyHandover.status).toBe(200);
    }

    const finalComplete = await request(app)
      .post(`/api/v1/delivery/assignments/${String(assignment!._id)}/complete`)
      .set('Authorization', `Bearer ${vikramToken}`)
      .send({});
    expect(finalComplete.status).toBe(200);
    expect(finalComplete.body.data.status).toBe('DELIVERED');
  });

  it('handles building admin approvals, privacy-safe floor deliveries, and verified-purchase reviews', async () => {
    const buildingAdminToken = await signInAs('9845511102', 'building-admin');
    const customerToken = await signInAs('9845012345', 'customer');

    const dashboardRes = await request(app)
      .get('/api/v1/buildings/me/dashboard')
      .set('Authorization', `Bearer ${buildingAdminToken}`);
    expect(dashboardRes.status).toBe(200);

    // Building admin floor deliveries hide itemized cart lines & customer phones
    for (const row of dashboardRes.body.data.floorDeliveries as Array<Record<string, unknown>>) {
      expect(row).not.toHaveProperty('itemsSummary');
      expect(row).not.toHaveProperty('dropCustomerPhone');
    }

    const addFloor = await request(app)
      .post('/api/v1/buildings/me/floors')
      .set('Authorization', `Bearer ${buildingAdminToken}`)
      .send({ name: 'Third Floor' });
    expect(addFloor.status).toBe(201);

    const addFlat = await request(app)
      .post(`/api/v1/buildings/me/floors/${addFloor.body.data._id}/flats`)
      .set('Authorization', `Bearer ${buildingAdminToken}`)
      .send({ flatNumber: 'Flat 301' });
    expect(addFlat.status).toBe(201);

    const residentList = await request(app)
      .get('/api/v1/residents')
      .set('Authorization', `Bearer ${buildingAdminToken}`);
    const pendingResident = (
      residentList.body.data as Array<{ _id: string; status: string }>
    ).find((r) => r.status === 'PENDING');
    expect(pendingResident).toBeDefined();

    const approveResident = await request(app)
      .patch(`/api/v1/residents/${pendingResident!._id}/review`)
      .set('Authorization', `Bearer ${buildingAdminToken}`)
      .send({ decision: 'APPROVED' });
    expect(approveResident.status).toBe(200);

    // Customer can review a shop they have a DELIVERED order with (Sharma Grocery now delivered above)
    const sharmaShop = await ShopModel.findOne({ code: 'shop-sharma' }).lean();
    const ordersRes = await request(app)
      .get('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`);
    const deliveredSharmaOrder = (
      ordersRes.body.data as Array<{ id: string; orderNumber: string }>
    ).find((o) => o.orderNumber === '#AB-8492');
    expect(deliveredSharmaOrder).toBeDefined();

    const reviewRes = await request(app)
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        orderId: deliveredSharmaOrder!.id,
        shopId: String(sharmaShop!._id),
        rating: 5,
        comment: 'Fresh Basmati rice and timely delivery.',
      });
    expect(reviewRes.status).toBe(201);

    // Non-customer cannot review a shop they haven't ordered from
    const dailyNeedsShop = await ShopModel.findOne({ code: 'shop-daily-needs' }).lean();
    const unverifiedReview = await request(app)
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        orderId: deliveredSharmaOrder!.id,
        shopId: String(dailyNeedsShop!._id),
        rating: 1,
        comment: 'Never bought here',
      });
    expect(unverifiedReview.status).toBe(403);
  });

  it('enforces full 5-portal E2E flow, vendor pickup guard, reject restock, building verify, and coupons CRUD', async () => {
    const customerToken = await signInAs('9845012345', 'customer');
    const vendorToken = await signInAs('9845122334', 'vendor');
    const deliveryToken = await signInAs('9880477610', 'delivery');
    const buildingAdminToken = await signInAs('9845511102', 'building-admin');
    const adminToken = await signInAs('8041200100', 'super-admin');

    const sharmaShop = await ShopModel.findOne({ code: 'shop-sharma' }).lean();
    expect(sharmaShop).toBeTruthy();
    const riceProduct = await ProductModel.findOne({ shopId: sharmaShop!._id }).lean();
    expect(riceProduct).toBeTruthy();
    const initialInventory = await InventoryModel.findOne({
      productId: riceProduct!._id,
      shopId: sharmaShop!._id,
    }).lean();
    expect(initialInventory).toBeTruthy();

    // Ensure seeded cart items do not get merged into isolated E2E checkout items
    const customerOrderUserCart = await CartModel.findOne({}).lean();
    if (customerOrderUserCart) {
      await CartItemModel.deleteMany({ cartId: customerOrderUserCart._id });
    }

    // 1. Place unpaid UPI checkout -> stays PENDING_PAYMENT & hidden from vendor dashboard
    const checkoutRes = await request(app)
      .post('/api/v1/orders/checkout')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', `idem-e2e-${Date.now()}`)
      .send({
        buildingName: 'Green Heights',
        flatLabel: 'Flat 301',
        paymentMethod: 'UPI',
        items: [
          {
            productId: String(riceProduct!._id),
            shopId: String(sharmaShop!._id),
            quantity: 2,
          },
        ],
      });
    expect(checkoutRes.status).toBe(201);
    const createdOrderId = String(checkoutRes.body.data.order._id);
    const shopOrderId = String(checkoutRes.body.data.shopOrders[0]._id);
    const gatewayOrderId = String(checkoutRes.body.data.gatewayOrder.gatewayOrderId);
    expect(checkoutRes.body.data.order.overallStatus).toBe('PENDING_PAYMENT');

    const customerOrdersPending = await request(app)
      .get('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`);
    const pendingCustomerRow = (
      customerOrdersPending.body.data as Array<{ id: string; status: string }>
    ).find((o) => o.id === createdOrderId);
    expect(pendingCustomerRow?.status).toBe('Pending Payment');

    const vendorDashBeforePay = await request(app)
      .get('/api/v1/vendors/dashboard')
      .set('Authorization', `Bearer ${vendorToken}`);
    const hiddenUnpaidOrder = (
      vendorDashBeforePay.body.data.orders as Array<{ id: string }>
    ).find((o) => o.id === shopOrderId);
    expect(hiddenUnpaidOrder).toBeUndefined();

    const blockedUnpaidAccept = await request(app)
      .patch(`/api/v1/vendors/orders/${shopOrderId}/status`)
      .set('Authorization', `Bearer ${vendorToken}`)
      .send({ status: 'preparing' });
    expect(blockedUnpaidAccept.status).toBe(400);

    // 2. Capture Razorpay checkout session -> becomes CONFIRMED & visible to vendor
    const sessionRes = await request(app)
      .post('/api/v1/payments/checkout-session')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ orderId: createdOrderId });
    expect(sessionRes.status).toBe(200);
    const checkoutToken = sessionRes.body.data.checkoutToken as string;
    const payId = `pay_e2e_${Date.now()}`;
    const signature = crypto
      .createHmac('sha256', env.RAZORPAY_KEY_SECRET || env.JWT_SECRET)
      .update(`${gatewayOrderId}|${payId}`)
      .digest('hex');

    const verifyPageRes = await request(app)
      .post('/api/v1/payments/checkout-page/verify')
      .send({
        checkoutToken,
        razorpayOrderId: gatewayOrderId,
        razorpayPaymentId: payId,
        razorpaySignature: signature,
      });
    expect(verifyPageRes.status).toBe(200);
    expect(verifyPageRes.body.data.order.overallStatus).toBe('CONFIRMED');

    const vendorDashAfterPay = await request(app)
      .get('/api/v1/vendors/dashboard')
      .set('Authorization', `Bearer ${vendorToken}`);
    const liveVendorOrder = (
      vendorDashAfterPay.body.data.orders as Array<{ id: string; status: string }>
    ).find((o) => o.id === shopOrderId);
    expect(liveVendorOrder?.status).toBe('new');

    // 3. Vendor marks preparing -> ready; skipping pickup scan ('done') is rejected
    const prepRes = await request(app)
      .patch(`/api/v1/vendors/orders/${shopOrderId}/status`)
      .set('Authorization', `Bearer ${vendorToken}`)
      .send({ status: 'preparing' });
    expect(prepRes.status).toBe(200);

    const readyRes = await request(app)
      .patch(`/api/v1/vendors/orders/${shopOrderId}/status`)
      .set('Authorization', `Bearer ${vendorToken}`)
      .send({ status: 'ready' });
    expect(readyRes.status).toBe(200);

    const prematureDoneRes = await request(app)
      .patch(`/api/v1/vendors/orders/${shopOrderId}/status`)
      .set('Authorization', `Bearer ${vendorToken}`)
      .send({ status: 'done' });
    expect(prematureDoneRes.status).toBe(400);

    // 4. Vendor issues Pickup QR -> Delivery Partner accepts, verifies Pickup QR, Out for Delivery
    const pickupQrRes = await request(app)
      .get(`/api/v1/vendors/orders/${shopOrderId}/pickup-qr`)
      .set('Authorization', `Bearer ${vendorToken}`);
    expect(pickupQrRes.status).toBe(200);
    const pickupQrToken = pickupQrRes.body.data.token as string;
    const packageId = String(pickupQrRes.body.data.packageId);

    const deliveryWorkspace = await request(app)
      .get('/api/v1/delivery/workspace')
      .set('Authorization', `Bearer ${deliveryToken}`);
    const assignmentRow = (
      deliveryWorkspace.body.data.assignments as Array<{
        id: string;
        orderId: string;
        status: string;
      }>
    ).find((a) => a.orderId === createdOrderId);
    expect(assignmentRow?.status).toBe('new');

    const acceptRes = await request(app)
      .post(`/api/v1/delivery/assignments/${assignmentRow!.id}/accept`)
      .set('Authorization', `Bearer ${deliveryToken}`)
      .send({});
    expect(acceptRes.status).toBe(200);

    const verifyPickupRes = await request(app)
      .post('/api/v1/qr/verify')
      .set('Authorization', `Bearer ${deliveryToken}`)
      .send({ token: pickupQrToken, purpose: 'PICKUP' });
    expect(verifyPickupRes.status).toBe(200);

    const outRes = await request(app)
      .post(`/api/v1/delivery/assignments/${assignmentRow!.id}/out-for-delivery`)
      .set('Authorization', `Bearer ${deliveryToken}`)
      .send({});
    expect(outRes.status).toBe(200);

    // 5. Customer generates Handover QR -> Delivery Partner completes delivery
    const handoverQrRes = await request(app)
      .post(`/api/v1/qr/package/${packageId}/issue`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ purpose: 'HANDOVER' });
    expect(handoverQrRes.status).toBe(200);

    const completeRes = await request(app)
      .post(`/api/v1/delivery/assignments/${assignmentRow!.id}/complete`)
      .set('Authorization', `Bearer ${deliveryToken}`)
      .send({ handoverQrToken: handoverQrRes.body.data.token });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.status).toBe('DELIVERED');

    // Building Admin & Super Admin see updated state
    const buildingDash = await request(app)
      .get('/api/v1/buildings/me/dashboard')
      .set('Authorization', `Bearer ${buildingAdminToken}`);
    expect(buildingDash.status).toBe(200);
    expect(buildingDash.body.data.approvalStatus).toBe('APPROVED');

    // 6. Rejecting an order restores reserved inventory
    const rejectCheckoutRes = await request(app)
      .post('/api/v1/orders/checkout')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', `idem-reject-${Date.now()}`)
      .send({
        buildingName: 'Green Heights',
        flatLabel: 'Flat 301',
        paymentMethod: 'COD',
        items: [
          {
            productId: String(riceProduct!._id),
            shopId: String(sharmaShop!._id),
            quantity: 3,
          },
        ],
      });
    expect(rejectCheckoutRes.status).toBe(201);
    const rejectShopOrderId = String(rejectCheckoutRes.body.data.shopOrders[0]._id);

    const rejectOrderRes = await request(app)
      .post(`/api/v1/vendors/orders/${rejectShopOrderId}/reject`)
      .set('Authorization', `Bearer ${vendorToken}`)
      .send({ reason: 'Out of stock' });
    expect(rejectOrderRes.status).toBe(200);

    const inventoryAfterReject = await InventoryModel.findOne({
      productId: riceProduct!._id,
      shopId: sharmaShop!._id,
    }).lean();
    expect(inventoryAfterReject!.stockCount).toBe(initialInventory!.stockCount - 2);

    // 7. Super Admin Building verification & Coupons CRUD
    const pendingBuilding = await BuildingModel.create({
      code: `BLD-TEST-${Date.now()}`,
      name: 'Skyline Residency Test',
      societyFullName: 'Skyline Residency Cooperative',
      addressLine: '27th Main Rd, HSR Layout Sector 1, Bengaluru 560102',
      area: 'HSR Layout',
      city: 'Bengaluru',
      pinCode: '560102',
      approvalStatus: 'PENDING',
    });

    const verifyBuildingRes = await request(app)
      .patch(`/api/v1/admin/buildings/${String(pendingBuilding._id)}/verification`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVED' });
    expect(verifyBuildingRes.status).toBe(200);
    expect(verifyBuildingRes.body.data.approvalStatus).toBe('APPROVED');

    const createCouponRes = await request(app)
      .post('/api/v1/coupons')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'TESTBAZAAR25',
        title: 'Test Flat 25 Off',
        discountType: 'FIXED',
        discountValue: 25,
        minOrderValue: 150,
      });
    expect(createCouponRes.status).toBe(201);
    const createdCouponId = String(createCouponRes.body.data._id);

    const toggleCouponRes = await request(app)
      .patch(`/api/v1/coupons/${createdCouponId}/toggle`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(toggleCouponRes.status).toBe(200);
    expect(toggleCouponRes.body.data.isActive).toBe(false);

    const deleteCouponRes = await request(app)
      .delete(`/api/v1/coupons/${createdCouponId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleteCouponRes.status).toBe(200);
  });
});
