import request from 'supertest';
import { createApp } from '@/app';
import { TEST_PASSWORD } from './fixtures';

export const app = createApp();
export const api = () => request(app);

export function auth(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` };
}

export async function loginAs(
  identifier: string,
  role: 'customer' | 'vendor' | 'delivery' | 'super-admin' | 'building-admin',
  password: string = TEST_PASSWORD
): Promise<string> {
  const res = await api()
    .post('/api/v1/auth/login')
    .send({ identifier, password, role });
  if (res.status !== 200 || !res.body?.data?.token) {
    throw new Error(
      `Login failed for ${identifier} (${role}): ${res.status} ${JSON.stringify(res.body)}`
    );
  }
  return res.body.data.token as string;
}
