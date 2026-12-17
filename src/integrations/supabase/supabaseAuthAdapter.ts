import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import jwt from 'jsonwebtoken';
import { env, integrationFlags } from '@/config/env';

let supabaseAdminClient: SupabaseClient | null = null;
let supabasePublicClient: SupabaseClient | null = null;

function getSupabasePublicClient(): SupabaseClient | null {
  if (!integrationFlags.supabaseConfigured || env.NODE_ENV === 'test') {
    return null;
  }
  if (!supabasePublicClient) {
    supabasePublicClient = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return supabasePublicClient;
}

function getSupabaseAdmin(): SupabaseClient | null {
  if (
    !integrationFlags.supabaseConfigured ||
    !env.SUPABASE_SERVICE_ROLE_KEY ||
    env.NODE_ENV === 'test'
  ) {
    return null;
  }
  if (!supabaseAdminClient) {
    supabaseAdminClient = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return supabaseAdminClient;
}

export interface VerifiedTokenClaims {
  subject: string;
  phone?: string;
  email?: string;
  provider: 'app' | 'supabase';
  activeRoleClaim?: string;
}

export function issueAppAccessToken(payload: {
  userId: string;
  phone: string;
  activeRole: string;
}): string {
  return jwt.sign(
    {
      sub: payload.userId,
      phone: payload.phone,
      activeRole: payload.activeRole,
      provider: 'app',
    },
    env.JWT_SECRET,
    {
      expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
      issuer: 'apnabazaar-api',
    }
  );
}

export async function verifySupabaseOrAppToken(
  token: string
): Promise<VerifiedTokenClaims> {
  try {
    const decodedApp = jwt.verify(token, env.JWT_SECRET, {
      issuer: 'apnabazaar-api',
    }) as jwt.JwtPayload;

    if (decodedApp && typeof decodedApp.sub === 'string') {
      return {
        subject: decodedApp.sub,
        phone: typeof decodedApp.phone === 'string' ? decodedApp.phone : undefined,
        activeRoleClaim:
          typeof decodedApp.activeRole === 'string' ? decodedApp.activeRole : undefined,
        provider: 'app',
      };
    }
  } catch {
    // Fall through to Supabase verification if enabled
  }

  if (env.SUPABASE_JWT_SECRET) {
    try {
      const decodedSupabase = jwt.verify(
        token,
        env.SUPABASE_JWT_SECRET
      ) as jwt.JwtPayload;
      return {
        subject: String(decodedSupabase.sub ?? ''),
        phone:
          typeof decodedSupabase.phone === 'string' ? decodedSupabase.phone : undefined,
        email:
          typeof decodedSupabase.email === 'string' ? decodedSupabase.email : undefined,
        provider: 'supabase',
      };
    } catch {
      // Fall through to remote verification when tokens use ECC (P-256) or rotated keys
    }
  }

  const supabasePublic = getSupabasePublicClient();
  if (supabasePublic) {
    const { data, error } = await supabasePublic.auth.getUser(token);
    if (!error && data.user) {
      return {
        subject: data.user.id,
        phone: data.user.phone || undefined,
        email: data.user.email || undefined,
        provider: 'supabase',
      };
    }
  }

  throw new Error('Invalid or expired authentication token');
}

export async function syncUserWithSupabaseAuth(params: {
  phone: string;
  email?: string;
  password?: string;
  fullName: string;
}): Promise<string | null> {
  const adminClient = getSupabaseAdmin();
  if (!adminClient) {
    return null;
  }

  const normalizedEmail =
    params.email || `${params.phone.replace(/\D/g, '')}@users.apnabazaar.local`;

  try {
    const { data, error } = await adminClient.auth.admin.createUser({
      phone: params.phone,
      email: normalizedEmail,
      password: params.password ?? 'ApnaBazaar@2026',
      email_confirm: true,
      phone_confirm: true,
      user_metadata: { fullName: params.fullName },
    });

    if (error || !data.user) {
      return null;
    }

    return data.user.id;
  } catch {
    return null;
  }
}

export async function updateSupabaseUserPassword(
  supabaseAuthId: string,
  newPassword: string
): Promise<void> {
  const adminClient = getSupabaseAdmin();
  if (!adminClient || !supabaseAuthId) {
    return;
  }

  try {
    await adminClient.auth.admin.updateUserById(supabaseAuthId, {
      password: newPassword,
    });
  } catch {
    // Allow local MongoDB credential update even if Supabase network call is unreachable
  }
}
