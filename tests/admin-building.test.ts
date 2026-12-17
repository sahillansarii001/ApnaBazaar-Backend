import {
  CouponModel,
  CustomerModel,
  DeliveryPartnerModel,
  ShopModel,
  UserModel,
  VendorModel,
} from '@/models';
import { api, auth, loginAs } from './helpers/http';
import { getFixtures, TEST_PASSWORD, TEST_PHONE } from './helpers/fixtures';

describe('Super Admin moderation and Building Admin workflows', () => {
  let fx: ReturnType<typeof getFixtures>;
  let adminToken: string;
  let buildingAdminToken: string;
  let customerToken: string;
  let customer2Token: string;

  beforeAll(async () => {
    fx = getFixtures();
    adminToken = await loginAs(TEST_PHONE.superAdmin, 'super-admin');
    buildingAdminToken = await loginAs(TEST_PHONE.buildingAdmin, 'building-admin');
    customerToken = await loginAs(TEST_PHONE.customer, 'customer');
    customer2Token = await loginAs(TEST_PHONE.customer2, 'customer');
  });

  describe('Super Admin platform overview and analytics', () => {
    it('returns platform overview with users, shops, orders and stats', async () => {
      const res = await api().get('/api/v1/admin/overview').set(auth(adminToken));
      expect(res.status).toBe(200);
      const data = res.body.data;
      expect(data.platformStats.customersCount).toBe(3);
      expect(data.platformStats.vendorsCount).toBe(3);
      expect(data.platformStats.pendingVendorsCount).toBe(1);
      expect(data.users.some((u: any) => u.role === 'customer')).toBe(true);
      expect(data.users.every((u: any) => u.role !== 'super-admin')).toBe(true);
      expect(data.vendorApplications.length).toBeGreaterThan(0);
      expect(data.deliveryPartners.length).toBe(2);
    });

    it('returns analytics overview', async () => {
      const res = await api().get('/api/v1/analytics/overview').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.data.stats).toBeDefined();
      expect(Array.isArray(res.body.data.gmvBars)).toBe(true);
    });

    it('records audit logs for admin actions', async () => {
      const res = await api().get('/api/v1/admin/audit-logs').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });

  describe('Vendor KYC verification', () => {
    it('allows docs-requested then approved decisions and unlocks the vendor portal', async () => {
      const shopId = String(fx.shops.shopPending._id);
      const pendingToken = await loginAs(TEST_PHONE.vendorPending, 'vendor');

      const before = await api()
        .get('/api/v1/vendors/dashboard')
        .set(auth(pendingToken));
      expect(before.status).toBe(403);

      const docsRequested = await api()
        .patch(`/api/v1/admin/vendors/applications/${shopId}`)
        .set(auth(adminToken))
        .send({ decision: 'docs-requested', reviewNote: 'Upload FSSAI certificate' });
      expect(docsRequested.status).toBe(200);
      expect(docsRequested.body.data.approvalStatus).toBe('DOCS_REQUESTED');

      const stillBlocked = await api()
        .get('/api/v1/vendors/dashboard')
        .set(auth(pendingToken));
      expect(stillBlocked.status).toBe(403);
      expect(stillBlocked.body.message).toContain('documents');

      const approved = await api()
        .patch(`/api/v1/admin/vendors/applications/${shopId}`)
        .set(auth(adminToken))
        .send({ decision: 'approved', reviewNote: 'KYC verified' });
      expect(approved.status).toBe(200);
      expect(approved.body.data.approvalStatus).toBe('APPROVED');
      expect(approved.body.data.isOpen).toBe(true);

      const shop = await ShopModel.findById(shopId).lean();
      expect(shop?.approvalStatus).toBe('APPROVED');
      const vendor = await VendorModel.findById(fx.vendors.vendorPending._id).lean();
      expect(vendor?.approvalStatus).toBe('APPROVED');

      const unlocked = await api()
        .get('/api/v1/vendors/dashboard')
        .set(auth(pendingToken));
      expect(unlocked.status).toBe(200);

      const missing = await api()
        .patch(`/api/v1/admin/vendors/applications/${'64b000000000000000000000'}`)
        .set(auth(adminToken))
        .send({ decision: 'approved' });
      expect(missing.status).toBe(404);
    });

    it('supports bulk vendor application processing', async () => {
      const res = await api()
        .patch('/api/v1/admin/vendors/applications/bulk')
        .set(auth(adminToken))
        .send({
          vendorIds: [String(fx.shops.shopPending._id), '64b000000000000000000000'],
          decision: 'approved',
        });
      expect(res.status).toBe(200);
      expect(res.body.data.successful).toContain(String(fx.shops.shopPending._id));
      expect(res.body.data.failed).toHaveLength(1);
      expect(res.body.data.totalProcessed).toBe(2);
    });

    it('suspends and reactivates a shop', async () => {
      const suspend = await api()
        .patch(`/api/v1/admin/shops/${fx.shops.shop2._id}/suspension`)
        .set(auth(adminToken))
        .send({ isSuspended: true });
      expect(suspend.status).toBe(200);
      expect(suspend.body.data.isSuspended).toBe(true);

      const shops = await api().get('/api/v1/shops');
      expect(shops.body.data.map((s: any) => s.name)).not.toContain('Fresh Mart');

      const reactivate = await api()
        .patch(`/api/v1/admin/shops/${fx.shops.shop2._id}/suspension`)
        .set(auth(adminToken))
        .send({ isSuspended: false });
      expect(reactivate.status).toBe(200);
      const shopsAfter = await api().get('/api/v1/shops');
      expect(shopsAfter.body.data.map((s: any) => s.name)).toContain('Fresh Mart');
    });
  });

  describe('Delivery partner verification', () => {
    it('rejects unapproved partners then approves them', async () => {
      const pendingToken = await loginAs(TEST_PHONE.deliveryPending, 'delivery');
      const before = await api().get('/api/v1/delivery/workspace').set(auth(pendingToken));
      expect(before.status).toBe(403);

      const approve = await api()
        .patch(
          `/api/v1/admin/delivery-partners/${fx.partners.deliveryPending._id}/verification`
        )
        .set(auth(adminToken))
        .send({ decision: 'APPROVED' });
      expect(approve.status).toBe(200);
      expect(approve.body.data.verificationStatus).toBe('APPROVED');

      const partner = await DeliveryPartnerModel.findById(
        fx.partners.deliveryPending._id
      ).lean();
      expect(partner?.verificationStatus).toBe('APPROVED');

      const after = await api().get('/api/v1/delivery/workspace').set(auth(pendingToken));
      expect(after.status).toBe(200);

      const missing = await api()
        .patch('/api/v1/admin/delivery-partners/64b000000000000000000000/verification')
        .set(auth(adminToken))
        .send({ decision: 'APPROVED' });
      expect(missing.status).toBe(404);
    });

    it('validates verification decision values', async () => {
      const bad = await api()
        .patch(
          `/api/v1/admin/delivery-partners/${fx.partners.deliveryPending._id}/verification`
        )
        .set(auth(adminToken))
        .send({ decision: 'MAYBE' });
      expect(bad.status).toBe(400);
    });
  });

  describe('User management', () => {
    it('blocks a customer, rejects login, and reactivates the account', async () => {
      const userId = String(fx.users.customer2._id);
      const block = await api()
        .patch(`/api/v1/admin/users/${userId}/status`)
        .set(auth(adminToken))
        .send({ status: 'blocked' });
      expect(block.status).toBe(200);
      expect(block.body.data.status).toBe('blocked');

      const blockedLogin = await api()
        .post('/api/v1/auth/login')
        .send({ identifier: TEST_PHONE.customer2, password: TEST_PASSWORD, role: 'customer' });
      expect(blockedLogin.status).toBe(403);

      const existingTokenCall = await api()
        .get('/api/v1/customers/profile')
        .set(auth(customer2Token));
      expect(existingTokenCall.status).toBe(403);

      const activate = await api()
        .patch(`/api/v1/admin/users/${userId}/status`)
        .set(auth(adminToken))
        .send({ status: 'active' });
      expect(activate.status).toBe(200);

      const loginAgain = await api()
        .post('/api/v1/auth/login')
        .send({ identifier: TEST_PHONE.customer2, password: TEST_PASSWORD, role: 'customer' });
      expect(loginAgain.status).toBe(200);
    });

    it('prevents blocking or deleting a Super Admin account', async () => {
      const block = await api()
        .patch(`/api/v1/admin/users/${fx.users.superAdmin._id}/status`)
        .set(auth(adminToken))
        .send({ status: 'blocked' });
      expect(block.status).toBe(403);

      const remove = await api()
        .delete(`/api/v1/admin/users/${fx.users.superAdmin._id}`)
        .set(auth(adminToken));
      expect(remove.status).toBe(403);
    });

    it('updates a user profile and resets their password', async () => {
      const userId = String(fx.users.customer2._id);
      const update = await api()
        .patch(`/api/v1/admin/users/${userId}`)
        .set(auth(adminToken))
        .send({ firstName: 'Priya', lastName: 'Nair', zone: 'Koramangala' });
      expect(update.status).toBe(200);

      const reset = await api()
        .patch(`/api/v1/admin/users/${userId}/password`)
        .set(auth(adminToken))
        .send({ newPassword: 'NewPass@2026' });
      expect(reset.status).toBe(200);
      expect(reset.body.data.passwordUpdated).toBe(true);

      const oldLogin = await api()
        .post('/api/v1/auth/login')
        .send({ identifier: TEST_PHONE.customer2, password: TEST_PASSWORD, role: 'customer' });
      expect(oldLogin.status).toBe(401);

      const newLogin = await api()
        .post('/api/v1/auth/login')
        .send({ identifier: TEST_PHONE.customer2, password: 'NewPass@2026', role: 'customer' });
      expect(newLogin.status).toBe(200);

      // restore original password for subsequent tests
      await api()
        .patch(`/api/v1/admin/users/${userId}/password`)
        .set(auth(adminToken))
        .send({ newPassword: TEST_PASSWORD });
    });

    it('blocks a customer through the legacy customer status endpoint', async () => {
      const res = await api()
        .patch(`/api/v1/admin/customers/${fx.customers.customer2._id}/status`)
        .set(auth(adminToken))
        .send({ status: 'blocked' });
      expect(res.status).toBe(200);
      await api()
        .patch(`/api/v1/admin/customers/${fx.customers.customer2._id}/status`)
        .set(auth(adminToken))
        .send({ status: 'active' });
    });

    it('deletes a registered user account and revokes access', async () => {
      const register = await api().post('/api/v1/auth/register').send({
        firstName: 'Temp',
        lastName: 'User',
        phone: '9000099999',
        email: 'temp.user@test.local',
        password: 'Password@123',
        role: 'customer',
      });
      expect(register.status).toBe(201);
      const token = register.body.data.token;
      const userId = register.body.data.id;

      const del = await api()
        .delete(`/api/v1/admin/users/${userId}`)
        .set(auth(adminToken));
      expect(del.status).toBe(200);
      expect(del.body.data.deleted).toBe(true);

      const revoked = await api().get('/api/v1/auth/me').set(auth(token));
      expect(revoked.status).toBe(401);

      const deletedUser = await UserModel.findById(userId).lean();
      expect(deletedUser).toBeNull();
      const deletedCustomer = await CustomerModel.findOne({ userId }).lean();
      expect(deletedCustomer).toBeNull();
    });
  });

  describe('Coupons, settings and service areas', () => {
    let couponId: string;

    it('creates, updates, toggles and deletes a coupon', async () => {
      const created = await api()
        .post('/api/v1/coupons')
        .set(auth(adminToken))
        .send({
          code: 'save20',
          title: '20% off festive sale',
          discountType: 'PERCENTAGE',
          discountValue: 20,
          minOrderValue: 400,
          maxDiscountAmount: 120,
          perUserLimit: 2,
          usageLimit: 50,
        });
      expect(created.status).toBe(201);
      expect(created.body.data.code).toBe('SAVE20');
      couponId = String(created.body.data._id);

      const duplicate = await api()
        .post('/api/v1/coupons')
        .set(auth(adminToken))
        .send({
          code: 'SAVE20',
          title: 'Duplicate',
          discountType: 'FIXED',
          discountValue: 10,
        });
      expect(duplicate.status).toBe(409);

      const tooHigh = await api()
        .post('/api/v1/coupons')
        .set(auth(adminToken))
        .send({
          code: 'BAD1000',
          title: 'Impossible discount',
          discountType: 'PERCENTAGE',
          discountValue: 150,
        });
      expect(tooHigh.status).toBe(400);

      const update = await api()
        .patch(`/api/v1/coupons/${couponId}`)
        .set(auth(adminToken))
        .send({ title: '20% off mega sale', maxDiscountAmount: 150 });
      expect(update.status).toBe(200);
      expect(update.body.data.title).toBe('20% off mega sale');

      const toggle = await api()
        .patch(`/api/v1/coupons/${couponId}/toggle`)
        .set(auth(adminToken))
        .send({ isActive: false });
      expect(toggle.status).toBe(200);
      expect(toggle.body.data.isActive).toBe(false);

      const validatePaused = await api()
        .post('/api/v1/coupons/validate')
        .set(auth(customerToken))
        .send({ code: 'SAVE20', orderSubtotal: 1000, isGroupOrder: false });
      expect(validatePaused.status).toBe(404);

      const list = await api().get('/api/v1/coupons').set(auth(adminToken));
      expect(list.status).toBe(200);
      expect(list.body.data.some((c: any) => c.code === 'SAVE20')).toBe(true);

      const remove = await api()
        .delete(`/api/v1/coupons/${couponId}`)
        .set(auth(adminToken));
      expect(remove.status).toBe(200);
      expect((await CouponModel.findById(couponId).lean())).toBeNull();
    });

    it('upserts platform settings', async () => {
      const save = await api()
        .put('/api/v1/admin/settings')
        .set(auth(adminToken))
        .send({ key: 'delivery_fee', valueJson: { amount: 15 } });
      expect(save.status).toBe(200);
      expect(save.body.data.key).toBe('delivery_fee');

      const list = await api().get('/api/v1/admin/settings').set(auth(adminToken));
      expect(list.status).toBe(200);
      expect(list.body.data.some((s: any) => s.key === 'delivery_fee')).toBe(true);
    });

    it('creates and lists service areas', async () => {
      const created = await api()
        .post('/api/v1/admin/service-areas')
        .set(auth(adminToken))
        .send({
          name: 'Indiranagar',
          city: 'Bengaluru',
          pinCodes: ['560038', '560008'],
          centerLat: 12.9784,
          centerLng: 77.6408,
          radiusKm: 6,
        });
      expect(created.status).toBe(201);

      const list = await api()
        .get('/api/v1/admin/service-areas')
        .set(auth(adminToken));
      expect(list.status).toBe(200);
      expect(list.body.data.some((a: any) => a.name === 'Indiranagar')).toBe(true);

      const serviceable = await api().get(
        '/api/v1/customers/maps/serviceability?pinCode=560038'
      );
      expect(serviceable.status).toBe(200);
      expect(serviceable.body.data.serviceable).toBe(true);
      expect(serviceable.body.data.zone).toBe('Indiranagar');
    });
  });

  describe('Building Admin dashboard, floors/flats, residents and announcements', () => {
    let newFloorId: string;
    let newAnnouncementId: string;
    let membershipId: string;

    it('returns the building dashboard snapshot', async () => {
      const res = await api()
        .get('/api/v1/buildings/me/dashboard')
        .set(auth(buildingAdminToken));
      expect(res.status).toBe(200);
      const data = res.body.data;
      expect(data.buildingName).toBe('Green Heights');
      expect(data.adminName).toBe('Ramesh Kulkarni');
      expect(data.floors.length).toBe(2);
      expect(data.windows.length).toBe(3);
      expect(data.totalFlatsCount).toBe(2);
    });

    it('updates the building profile and lists public approved buildings', async () => {
      const updated = await api()
        .patch('/api/v1/buildings/me/profile')
        .set(auth(buildingAdminToken))
        .send({
          buildingName: 'Green Heights',
          address: '100 Feet Road, Indiranagar, Bengaluru',
          gateInstructions: 'Gate 2 for all deliveries',
        });
      expect(updated.status).toBe(200);
      expect(updated.body.data.gateInstructions).toBe('Gate 2 for all deliveries');

      const publicList = await api().get('/api/v1/buildings');
      expect(publicList.status).toBe(200);
      const codes = publicList.body.data.map((b: any) => b.name);
      expect(codes).toContain('Green Heights');
      expect(codes).not.toContain('New Society');
    });

    it('adds a new floor and flats and lists them on the dashboard', async () => {
      const floor = await api()
        .post('/api/v1/buildings/me/floors')
        .set(auth(buildingAdminToken))
        .send({ name: 'Floor 3' });
      expect(floor.status).toBe(201);
      newFloorId = String(floor.body.data._id);
      expect(floor.body.data.floorOrder).toBe(2);

      const flat = await api()
        .post(`/api/v1/buildings/me/floors/${newFloorId}/flats`)
        .set(auth(buildingAdminToken))
        .send({
          flatNumber: 'Flat 301',
          residentName: 'Neha Gupta',
          occupancyType: 'Owner',
        });
      expect(flat.status).toBe(201);
      expect(flat.body.data.occupancyStatus).toBe('VERIFIED');

      const vacantFlat = await api()
        .post(`/api/v1/buildings/me/floors/${newFloorId}/flats`)
        .set(auth(buildingAdminToken))
        .send({ flatNumber: 'Flat 302' });
      expect(vacantFlat.status).toBe(201);
      expect(vacantFlat.body.data.occupancyStatus).toBe('VACANT');

      const dashboard = await api()
        .get('/api/v1/buildings/me/dashboard')
        .set(auth(buildingAdminToken));
      expect(dashboard.body.data.floors.length).toBe(3);
      expect(dashboard.body.data.totalFlatsCount).toBe(4);

      const missingFloor = await api()
        .post(`/api/v1/buildings/me/floors/64b000000000000000000000/flats`)
        .set(auth(buildingAdminToken))
        .send({ flatNumber: 'Flat 999' });
      expect(missingFloor.status).toBe(404);
    });

    it('accepts, lists and approves a resident membership request', async () => {
      const request = await api()
        .post('/api/v1/residents/requests')
        .set(auth(customerToken))
        .send({
          buildingId: String(fx.buildings.building1._id),
          flatInfo: 'Flat 101',
          documentNote: 'Ownership deed verified',
        });
      expect(request.status).toBe(201);
      membershipId = String(request.body.data._id);
      expect(request.body.data.status).toBe('PENDING');
      expect(request.body.data.maskedPhone).toBe('+91 98450 ••345');

      const mine = await api()
        .get('/api/v1/residents/my-memberships')
        .set(auth(customerToken));
      expect(mine.status).toBe(200);
      expect(mine.body.data.some((m: any) => String(m._id) === membershipId)).toBe(true);

      const pendingList = await api()
        .get('/api/v1/residents')
        .set(auth(buildingAdminToken));
      expect(pendingList.status).toBe(200);
      expect(pendingList.body.data.some((m: any) => String(m._id) === membershipId)).toBe(true);

      const approve = await api()
        .patch(`/api/v1/residents/${membershipId}/review`)
        .set(auth(buildingAdminToken))
        .send({ decision: 'APPROVED' });
      expect(approve.status).toBe(200);
      expect(approve.body.data.status).toBe('APPROVED');

      const { FlatModel } = await import('@/models');
      const flat = await FlatModel.findById(fx.flats.flat101._id).lean();
      expect(flat?.occupancyStatus).toBe('VERIFIED');
      expect(flat?.residentName).toBe('Sahil Verma');
    });

    it('rejects a resident membership request for another customer', async () => {
      const request = await api()
        .post('/api/v1/residents/requests')
        .set(auth(customer2Token))
        .send({
          buildingId: String(fx.buildings.building1._id),
          flatInfo: 'Flat 201',
        });
      expect(request.status).toBe(201);
      const reject = await api()
        .patch(`/api/v1/residents/${request.body.data._id}/review`)
        .set(auth(buildingAdminToken))
        .send({ decision: 'REJECTED' });
      expect(reject.status).toBe(200);
      expect(reject.body.data.status).toBe('REJECTED');
    });

    it('validates building existence on residency requests', async () => {
      const res = await api()
        .post('/api/v1/residents/requests')
        .set(auth(customerToken))
        .send({
          buildingId: '64b000000000000000000000',
          flatInfo: 'Flat 999',
        });
      expect(res.status).toBe(404);
    });

    it('toggles delivery windows and detects conflicting active windows', async () => {
      const toggleFree = await api()
        .patch(`/api/v1/buildings/me/slots/${fx.slots.slotFree._id}/toggle`)
        .set(auth(buildingAdminToken));
      expect(toggleFree.status).toBe(200);
      expect(toggleFree.body.data.isActive).toBe(true);

      const conflict = await api()
        .patch(`/api/v1/buildings/me/slots/${fx.slots.slotConflicting._id}/toggle`)
        .set(auth(buildingAdminToken));
      expect(conflict.status).toBe(409);
      expect(conflict.body.message).toContain('conflict');

      // restore
      await api()
        .patch(`/api/v1/buildings/me/slots/${fx.slots.slotFree._id}/toggle`)
        .set(auth(buildingAdminToken));
    });

    it('creates, updates, lists and deletes announcements with resident visibility', async () => {
      const created = await api()
        .post('/api/v1/announcements')
        .set(auth(buildingAdminToken))
        .send({
          category: 'Maintenance',
          title: 'Water tank cleaning',
          body: 'Water supply will be off from 10 AM to 12 PM tomorrow.',
        });
      expect(created.status).toBe(201);
      newAnnouncementId = String(created.body.data.id);
      expect(created.body.data.recipientCount).toBeGreaterThanOrEqual(1);

      const buildingList = await api()
        .get('/api/v1/announcements')
        .set(auth(buildingAdminToken));
      expect(buildingList.status).toBe(200);
      expect(buildingList.body.data.some((a: any) => String(a._id) === newAnnouncementId)).toBe(
        true
      );

      // Approved resident customer sees the notice; non-resident customer2 does not
      const residentList = await api()
        .get('/api/v1/announcements')
        .set(auth(customerToken));
      expect(residentList.body.data.some((a: any) => String(a._id) === newAnnouncementId)).toBe(
        true
      );
      const nonResidentList = await api()
        .get('/api/v1/announcements')
        .set(auth(customer2Token));
      expect(
        nonResidentList.body.data.some((a: any) => String(a._id) === newAnnouncementId)
      ).toBe(false);

      const updated = await api()
        .patch(`/api/v1/announcements/${newAnnouncementId}`)
        .set(auth(buildingAdminToken))
        .send({ title: 'Water tank cleaning rescheduled' });
      expect(updated.status).toBe(200);
      expect(updated.body.data.title).toBe('Water tank cleaning rescheduled');

      const deleted = await api()
        .delete(`/api/v1/announcements/${newAnnouncementId}`)
        .set(auth(buildingAdminToken));
      expect(deleted.status).toBe(200);
      expect(deleted.body.data.deletedAt).toBeTruthy();

      const afterDelete = await api()
        .get('/api/v1/announcements')
        .set(auth(buildingAdminToken));
      expect(
        afterDelete.body.data.some((a: any) => String(a._id) === newAnnouncementId)
      ).toBe(false);
    });

    it('rejects unsupported announcement categories and missing announcements', async () => {
      const badCategory = await api()
        .post('/api/v1/announcements')
        .set(auth(buildingAdminToken))
        .send({
          category: 'Random Category',
          title: 'Test notice',
          body: 'This should not be published.',
        });
      expect(badCategory.status).toBe(400);

      const missingUpdate = await api()
        .patch('/api/v1/announcements/64b000000000000000000000')
        .set(auth(buildingAdminToken))
        .send({ title: 'Missing notice' });
      expect(missingUpdate.status).toBe(404);
    });

    it('moves an approved resident into the building dashboard', async () => {
      const dashboard = await api()
        .get('/api/v1/buildings/me/dashboard')
        .set(auth(buildingAdminToken));
      expect(dashboard.body.data.verifiedResidentsCount).toBe(1);
      expect(
        dashboard.body.data.residents.some((r: any) => r.status === 'verified')
      ).toBe(true);
    });
  });

  describe('Super Admin building verification', () => {
    it('approves a pending building and makes it publicly listed', async () => {
      const approve = await api()
        .patch(`/api/v1/admin/buildings/${fx.buildings.buildingPending._id}/verification`)
        .set(auth(adminToken))
        .send({ decision: 'APPROVED' });
      expect(approve.status).toBe(200);
      expect(approve.body.data.approvalStatus).toBe('APPROVED');

      const publicList = await api().get('/api/v1/buildings');
      expect(publicList.body.data.map((b: any) => b.name)).toContain('New Society');

      const missing = await api()
        .patch('/api/v1/admin/buildings/64b000000000000000000000/verification')
        .set(auth(adminToken))
        .send({ decision: 'APPROVED' });
      expect(missing.status).toBe(404);
    });
  });
});
