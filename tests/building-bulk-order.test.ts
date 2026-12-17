import { api, auth, loginAs } from './helpers/http';
import { getFixtures, TEST_PHONE } from './helpers/fixtures';

describe('Building bulk group order flow', () => {
  let fx: ReturnType<typeof getFixtures>;
  let customerToken: string;
  let buildingAdminToken: string;
  let vendorToken: string;
  let vendor2Token: string;

  beforeAll(async () => {
    fx = getFixtures();
    customerToken = await loginAs(TEST_PHONE.customer, 'customer');
    buildingAdminToken = await loginAs(TEST_PHONE.buildingAdmin, 'building-admin');
    vendorToken = await loginAs(TEST_PHONE.vendor, 'vendor');
    vendor2Token = await loginAs(TEST_PHONE.vendor2, 'vendor');
  });

  it('places one bulk order, lets one vendor accept it, and that vendor delivers it himself', async () => {
    const campaignRes = await api()
      .post('/api/v1/groups')
      .set(auth(customerToken))
      .send({
        productId: fx.products.productRice._id,
        targetQuantity: 10,
        initialQuantity: 10,
        buildingName: 'Green Heights Cooperative Society',
        deadlineHours: 6,
      });
    expect(campaignRes.status).toBe(201);
    const campaignId = String(campaignRes.body.data.id);

    const placeRes = await api()
      .post(`/api/v1/groups/${campaignId}/place-order`)
      .set(auth(buildingAdminToken));
    expect(placeRes.status).toBe(200);
    const bulkOrderId = String(placeRes.body.data.bulkOrderId);
    expect(placeRes.body.data.bulkOrderNumber).toMatch(/^#BGO-\d+$/);

    const vendorList = await api()
      .get('/api/v1/bulk-orders')
      .set(auth(vendorToken));
    expect(vendorList.status).toBe(200);
    expect(
      vendorList.body.data.available.some((o: any) => o.id === bulkOrderId)
    ).toBe(true);

    const acceptRes = await api()
      .post(`/api/v1/bulk-orders/${bulkOrderId}/accept`)
      .set(auth(vendorToken));
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.status).toBe('ACCEPTED');

    // Second vendor can no longer accept the same bulk order.
    const secondAccept = await api()
      .post(`/api/v1/bulk-orders/${bulkOrderId}/accept`)
      .set(auth(vendor2Token));
    expect(secondAccept.status).toBe(409);

    const outRes = await api()
      .patch(`/api/v1/bulk-orders/${bulkOrderId}/status`)
      .set(auth(vendorToken))
      .send({ status: 'OUT_FOR_DELIVERY' });
    expect(outRes.status).toBe(200);
    expect(outRes.body.data.status).toBe('OUT_FOR_DELIVERY');

    const deliveredRes = await api()
      .patch(`/api/v1/bulk-orders/${bulkOrderId}/status`)
      .set(auth(vendorToken))
      .send({ status: 'DELIVERED' });
    expect(deliveredRes.status).toBe(200);
    expect(deliveredRes.body.data.status).toBe('DELIVERED');
    expect(deliveredRes.body.data.paymentStatus).toBe('CAPTURED');

    const buildingOrders = await api()
      .get('/api/v1/bulk-orders')
      .set(auth(buildingAdminToken));
    expect(buildingOrders.status).toBe(200);
    expect(
      buildingOrders.body.data.orders.some(
        (o: any) => o.id === bulkOrderId && o.status === 'DELIVERED'
      )
    ).toBe(true);

    // Non-accepting vendor cannot move the order.
    const forbiddenUpdate = await api()
      .patch(`/api/v1/bulk-orders/${bulkOrderId}/status`)
      .set(auth(vendor2Token))
      .send({ status: 'OUT_FOR_DELIVERY' });
    expect(forbiddenUpdate.status).toBe(403);
  });
});