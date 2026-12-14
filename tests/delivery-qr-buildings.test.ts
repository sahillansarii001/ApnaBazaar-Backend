import request from 'supertest';
import { createApp } from '@/app';
import {
  DeliveryAssignmentModel,
  DeliveryPackageModel,
  DeliveryPartnerModel,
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
});
