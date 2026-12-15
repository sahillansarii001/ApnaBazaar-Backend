import crypto from 'node:crypto';
import request from 'supertest';
import { createApp } from '@/app';
import { env } from '@/config/env';
import { InventoryModel, ProductModel, ShopModel } from '@/models';
import { groupsService } from '@/modules/groups/groups.service';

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

describe('Vendor Approval, Inventory, Group Buying, Multi-Shop Checkout & Payments', () => {
  it('blocks unapproved vendors from listing products until Super Admin approves KYC', async () => {
    const pendingVendorToken = await signInAs('9900188421', 'vendor');
    const adminToken = await signInAs('8041200100', 'super-admin');

    const blockedVendorDash = await request(app)
      .get('/api/v1/vendors/dashboard')
      .set('Authorization', `Bearer ${pendingVendorToken}`);
    expect(blockedVendorDash.status).toBe(403);

    const blockedCreate = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${pendingVendorToken}`)
      .send({
        name: 'Toor Dal Unapproved',
        category: 'Rice & Grains',
        packSize: '1 kg',
        price: 150,
        stockCount: 25,
        stockUnit: 'kg',
      });
    expect(blockedCreate.status).toBe(403);

    const pendingShop = await ShopModel.findOne({ code: 'APP-VND-0942' }).lean();
    expect(pendingShop).toBeTruthy();

    const approveRes = await request(app)
      .patch(`/api/v1/admin/vendors/applications/${String(pendingShop!._id)}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'approved' });
    expect(approveRes.status).toBe(200);

    const allowedVendorDash = await request(app)
      .get('/api/v1/vendors/dashboard')
      .set('Authorization', `Bearer ${pendingVendorToken}`);
    expect(allowedVendorDash.status).toBe(200);

    const allowedCreate = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${pendingVendorToken}`)
      .send({
        name: 'Tata Sampann Toor Dal',
        category: 'Rice & Grains',
        packSize: '1 kg',
        price: 148,
        stockCount: 25,
        stockUnit: 'kg',
      });
    expect(allowedCreate.status).toBe(201);
  });

  it('calculates group discount tiers server-side and releases stock on deadline shortfall', async () => {
    const sahilToken = await signInAs('9845012345', 'customer');
    const priyaToken = await signInAs('9880188912', 'customer');

    const rice = await ProductModel.findOne({ sku: 'prod-basmati-rice' }).lean();
    expect(rice).toBeTruthy();

    const createDealRes = await request(app)
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${sahilToken}`)
      .send({
        productId: String(rice!._id),
        targetQuantity: 50,
        initialQuantity: 5,
        buildingName: 'Green Park Residency',
        shortfallPolicy: 'CANCEL_AND_REFUND',
        tiers: [
          { rangeLabel: '1-19 kg', minQuantity: 1, maxQuantity: 19, pricePerUnit: 60 },
          { rangeLabel: '20-49 kg', minQuantity: 20, maxQuantity: 49, pricePerUnit: 55 },
          { rangeLabel: '50+ kg', minQuantity: 50, pricePerUnit: 48 },
        ],
      });

    expect(createDealRes.status).toBe(201);
    const dealId = createDealRes.body.data.id as string;
    expect(createDealRes.body.data.currentPrice).toBe(60);

    // Priya joins 20 kg -> total becomes 25 kg -> unlocks ₹55 tier
    const joinRes1 = await request(app)
      .post(`/api/v1/groups/${dealId}/join`)
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ quantity: 20 });
    expect(joinRes1.status).toBe(200);
    expect(joinRes1.body.data.currentQuantity).toBe(25);
    expect(joinRes1.body.data.currentPrice).toBe(55);

    // Cancel campaign & verify reserved stock drops cleanly
    const invBeforeCancel = await InventoryModel.findOne({ productId: rice!._id }).lean();
    const cancelRes = await request(app)
      .post(`/api/v1/groups/${dealId}/cancel`)
      .set('Authorization', `Bearer ${sahilToken}`);
    expect(cancelRes.status).toBe(200);

    const invAfterCancel = await InventoryModel.findOne({ productId: rice!._id }).lean();
    expect(invAfterCancel!.reservedCount).toBe(invBeforeCancel!.reservedCount - 25);

    // Deadline expiration check using service handler
    const expiringDealRes = await request(app)
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${sahilToken}`)
      .send({
        productId: String(rice!._id),
        targetQuantity: 40,
        initialQuantity: 4,
        buildingName: 'Green Park Residency',
        deadlineHours: 0.2,
      });
    const expiringId = expiringDealRes.body.data.id as string;
    const { GroupCampaignModel } = await import('@/models');
    await GroupCampaignModel.findByIdAndUpdate(expiringId, {
      $set: { deadlineAt: new Date(Date.now() - 1000) },
    });
    await groupsService.sweepExpiredCampaigns();
    const afterSweep = await GroupCampaignModel.findById(expiringId).lean();
    expect(afterSweep!.status).toBe('EXPIRED_SHORTFALL');
  });

  it('splits multi-shop checkout into isolated ShopOrders, verifies Razorpay HMAC, handles duplicate webhooks, and processes refund', async () => {
    const customerToken = await signInAs('9845012345', 'customer');
    const sharmaVendorToken = await signInAs('9845122334', 'vendor');
    const freshMartVendorToken = await signInAs('9845133445', 'vendor');
    const adminToken = await signInAs('8041200100', 'super-admin');

    const cartRes = await request(app)
      .get('/api/v1/cart')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(cartRes.status).toBe(200);
    expect(cartRes.body.data.shopGroups.length).toBeGreaterThanOrEqual(2);

    const applyCouponRes = await request(app)
      .post('/api/v1/cart/coupon')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ code: 'GROUP10' });
    expect(applyCouponRes.status).toBe(200);
    expect(applyCouponRes.body.data.summary.couponDiscount).toBeGreaterThan(0);

    const checkoutRes = await request(app)
      .post('/api/v1/orders/checkout')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', 'idem-multishop-001')
      .send({
        buildingName: 'Green Park Residency',
        flatLabel: 'Flat 402',
        paymentMethod: 'UPI',
      });

    expect(checkoutRes.status).toBe(201);
    const createdOrder = checkoutRes.body.data.order;
    const shopOrders = checkoutRes.body.data.shopOrders as Array<{
      _id: string;
      shopId: string;
    }>;
    const gatewayOrder = checkoutRes.body.data.gatewayOrder;
    expect(shopOrders.length).toBeGreaterThanOrEqual(2);
    expect(createdOrder.overallStatus).toBe('PENDING_PAYMENT');

    // Replay checkout with same idempotency key does not duplicate order
    const replayRes = await request(app)
      .post('/api/v1/orders/checkout')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', 'idem-multishop-001')
      .send({
        buildingName: 'Green Park Residency',
        flatLabel: 'Flat 402',
        paymentMethod: 'UPI',
      });
    expect(replayRes.status).toBe(201);
    expect(replayRes.body.data.idempotentReplay).toBe(true);
    expect(String(replayRes.body.data.order._id)).toBe(String(createdOrder._id));

    // Reject forged payment signature
    const badVerify = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        orderId: String(createdOrder._id),
        razorpayOrderId: gatewayOrder.gatewayOrderId,
        razorpayPaymentId: 'pay_tampered_123',
        razorpaySignature: '0000deadbeef0000',
      });
    expect(badVerify.status).toBe(401);

    // Valid server-verified HMAC capture
    const sbxProofRes = await request(app)
      .post('/api/v1/payments/sandbox-authorize')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ orderId: String(createdOrder._id) });
    expect(sbxProofRes.status).toBe(200);

    const verifyRes = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        orderId: String(createdOrder._id),
        ...sbxProofRes.body.data,
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.order.overallStatus).toBe('CONFIRMED');

    // Duplicate webhook callback deduplication
    const webhookBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: sbxProofRes.body.data.razorpayPaymentId,
            order_id: gatewayOrder.gatewayOrderId,
          },
        },
      },
    });
    const webhookSig = crypto
      .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET || env.RAZORPAY_KEY_SECRET || env.JWT_SECRET)
      .update(webhookBody)
      .digest('hex');

    const hook1 = await request(app)
      .post('/api/v1/payments/webhook')
      .set('x-razorpay-signature', webhookSig)
      .set('x-razorpay-event-id', 'evt_unique_9001')
      .set('Content-Type', 'application/json')
      .send(webhookBody);
    expect(hook1.status).toBe(200);
    expect(hook1.body.data.duplicateCallback).toBe(false);

    const hook2 = await request(app)
      .post('/api/v1/payments/webhook')
      .set('x-razorpay-signature', webhookSig)
      .set('x-razorpay-event-id', 'evt_unique_9001')
      .set('Content-Type', 'application/json')
      .send(webhookBody);
    expect(hook2.status).toBe(200);
    expect(hook2.body.data.duplicateCallback).toBe(true);

    // Vendor isolation: Fresh Mart vendor cannot update Sharma Grocery's ShopOrder
    const sharmaShop = await ShopModel.findOne({ code: 'shop-sharma' }).lean();
    const sharmaChildOrder = shopOrders.find(
      (so) => String(so.shopId) === String(sharmaShop!._id)
    );
    expect(sharmaChildOrder).toBeDefined();

    const crossVendorPatch = await request(app)
      .patch(`/api/v1/vendors/orders/${sharmaChildOrder!._id}/status`)
      .set('Authorization', `Bearer ${freshMartVendorToken}`)
      .send({ status: 'preparing' });
    expect(crossVendorPatch.status).toBe(403);

    const ownerPatch = await request(app)
      .patch(`/api/v1/vendors/orders/${sharmaChildOrder!._id}/status`)
      .set('Authorization', `Bearer ${sharmaVendorToken}`)
      .send({ status: 'preparing' });
    expect(ownerPatch.status).toBe(200);

    // Refund request & Super Admin approval
    const refundReqRes = await request(app)
      .post('/api/v1/refunds')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ orderId: String(createdOrder._id), reason: 'Damaged seal', amount: 100 });
    expect(refundReqRes.status).toBe(201);

    const refundDecisionRes = await request(app)
      .patch(`/api/v1/refunds/${refundReqRes.body.data._id}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVED' });
    expect(refundDecisionRes.status).toBe(200);
    expect(refundDecisionRes.body.data.status).toBe('PROCESSED');

    // Super Admin overview exposes full multi-shop order audit breakdown
    const adminOverviewRes = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminOverviewRes.status).toBe(200);
    const inspectedOrder = (adminOverviewRes.body.data.orders as Array<{
      orderNumber: string;
      customerPhone?: string;
      deliveryAddress?: string;
      shopOrders?: Array<{ items: unknown[]; subtotal: number; netShopAmount: number }>;
      timeline?: unknown[];
      platformCommission?: number;
    }>).find((o) => o.orderNumber === createdOrder.orderNumber);
    expect(inspectedOrder).toBeDefined();
    expect(inspectedOrder!.shopOrders?.length).toBe(shopOrders.length);
    expect(inspectedOrder!.shopOrders?.length).toBeGreaterThanOrEqual(2);
    expect(inspectedOrder!.shopOrders?.[0].items.length).toBeGreaterThan(0);
    expect(inspectedOrder!.deliveryAddress).toBeTruthy();
    expect(inspectedOrder!.timeline?.length).toBeGreaterThan(0);
    expect(typeof inspectedOrder!.platformCommission).toBe('number');

    // Support & Complaints: Customer submits ticket, Super Admin hydrates, replies, and resolves
    const createTicketRes = await request(app)
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        orderId: String(createdOrder._id),
        subject: 'Missing pack in delivery bag',
        description: 'Received 2 bags instead of 3 bags at society gate.',
        priority: 'HIGH',
      });
    expect(createTicketRes.status).toBe(201);
    const ticketId = String(createTicketRes.body.data._id);

    const adminReplyRes = await request(app)
      .post(`/api/v1/support/tickets/${ticketId}/replies`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ message: 'Checked with store and initiated replacement dispatch.' });
    expect(adminReplyRes.status).toBe(201);

    const resolveTicketRes = await request(app)
      .patch(`/api/v1/support/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: 'RESOLVED',
        resolutionNote: 'Replacement pack delivered and verified.',
      });
    expect(resolveTicketRes.status).toBe(200);

    const supportListRes = await request(app)
      .get('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(supportListRes.status).toBe(200);
    const hydratedTicket = (supportListRes.body.data as Array<{
      _id: string;
      status: string;
      orderNumber?: string;
      customerName?: string;
      resolutionNote?: string;
      replies?: Array<{ message: string }>;
    }>).find((t) => t._id === ticketId);
    expect(hydratedTicket).toBeDefined();
    expect(hydratedTicket!.status).toBe('RESOLVED');
    expect(hydratedTicket!.orderNumber).toBe(createdOrder.orderNumber);
    expect(hydratedTicket!.customerName).toBeTruthy();
    expect(hydratedTicket!.resolutionNote).toBe('Replacement pack delivered and verified.');
    expect(hydratedTicket!.replies?.[0].message).toContain('replacement dispatch');
  });
});
