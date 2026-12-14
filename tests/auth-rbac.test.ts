import request from 'supertest';
import { createApp } from '@/app';

const app = createApp();

describe('Authentication, RBAC & Account Controls', () => {
  it('registers a customer, rejects duplicate phone, and enforces role login checks', async () => {
    const regResponse = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Meera Nair',
      phone: '9880112233',
      password: 'Password123!',
      role: 'customer',
      buildingName: 'Green Heights',
      flatNumber: 'Flat 302',
    });

    expect(regResponse.status).toBe(201);
    expect(regResponse.body.success).toBe(true);
    expect(regResponse.body.data.role).toBe('customer');
    expect(typeof regResponse.body.data.token).toBe('string');

    const duplicateResponse = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Meera Duplicate',
      phone: '9880112233',
      password: 'Password123!',
      role: 'customer',
    });
    expect(duplicateResponse.status).toBe(409);

    // Prevent customer escalating into super-admin or vendor workspace via login role flag
    const forgedRoleLogin = await request(app).post('/api/v1/auth/login').send({
      phone: '9880112233',
      password: 'Password123!',
      role: 'super-admin',
    });
    expect(forgedRoleLogin.status).toBe(403);

    const validLogin = await request(app).post('/api/v1/auth/login').send({
      phone: '9880112233',
      password: 'Password123!',
      role: 'customer',
    });
    expect(validLogin.status).toBe(200);
    const customerToken = validLogin.body.data.token as string;

    // Customer cannot call vendor, delivery, or admin endpoints
    const [vendorTry, deliveryTry, adminTry] = await Promise.all([
      request(app)
        .get('/api/v1/vendors/dashboard')
        .set('Authorization', `Bearer ${customerToken}`),
      request(app)
        .get('/api/v1/delivery/workspace')
        .set('Authorization', `Bearer ${customerToken}`),
      request(app)
        .get('/api/v1/admin/overview')
        .set('Authorization', `Bearer ${customerToken}`),
    ]);

    expect(vendorTry.status).toBe(403);
    expect(deliveryTry.status).toBe(403);
    expect(adminTry.status).toBe(403);
  });

  it('blocks suspended/blocked accounts and allows Super Admin to reactivate', async () => {
    const blockedLogin = await request(app).post('/api/v1/auth/login').send({
      phone: '9741255508',
      password: 'ApnaBazaar@2026',
      role: 'customer',
    });
    expect(blockedLogin.status).toBe(403);

    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      phone: '8041200100',
      password: 'ApnaBazaar@2026',
      role: 'super-admin',
    });
    expect(adminLogin.status).toBe(200);
    const adminToken = adminLogin.body.data.token as string;

    const overview = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(overview.status).toBe(200);

    const blockedCustomer = (
      overview.body.data.customers as Array<{ id: string; fullName: string }>
    ).find((c) => c.fullName.includes('Arjun'));
    expect(blockedCustomer).toBeDefined();

    const reactivate = await request(app)
      .patch(`/api/v1/admin/customers/${blockedCustomer!.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'active' });
    expect(reactivate.status).toBe(200);

    const retryLogin = await request(app).post('/api/v1/auth/login').send({
      phone: '9741255508',
      password: 'ApnaBazaar@2026',
      role: 'customer',
    });
    expect(retryLogin.status).toBe(200);
  });

  it('infers role automatically from email or phone credentials when role is omitted', async () => {
    const vendorByEmail = await request(app).post('/api/v1/auth/login').send({
      identifier: 'sharma.vendor@apnabazaar.local',
      password: 'ApnaBazaar@2026',
    });
    expect(vendorByEmail.status).toBe(200);
    expect(vendorByEmail.body.data.role).toBe('vendor');

    const buildingByPhone = await request(app).post('/api/v1/auth/login').send({
      identifier: '9845511102',
      password: 'ApnaBazaar@2026',
    });
    expect(buildingByPhone.status).toBe(200);
    expect(buildingByPhone.body.data.role).toBe('building-admin');
  });
});
