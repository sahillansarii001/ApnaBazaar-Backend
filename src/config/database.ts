import mongoose, { type ClientSession } from 'mongoose';
import { env } from '@/config/env';
import { logger } from '@/config/logger';

let replicaSetSupported: boolean | null = null;
let activeDatabaseMode: 'primary' | 'fallback' = 'primary';
let connectionListenersAttached = false;

function extractServerErrorDetails(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const baseMessage = error.message || error.name;
  const reason = (error as Error & {
    reason?: { servers?: Map<string, { error?: { message?: string } }> };
  }).reason;
  if (!reason?.servers || typeof reason.servers.values !== 'function') {
    return baseMessage;
  }
  const shardErrors: string[] = [];
  for (const desc of reason.servers.values()) {
    if (desc?.error?.message) {
      shardErrors.push(desc.error.message);
    }
  }
  return shardErrors.length > 0 ? `${baseMessage} (${shardErrors[0]})` : baseMessage;
}

function describeConnectionFailure(error: unknown): string {
  const details = extractServerErrorDetails(error);
  if (
    details.includes('tlsv1 alert internal error') ||
    details.includes('SSL alert number 80') ||
    details.includes('whitelist')
  ) {
    return 'MongoDB Atlas rejected TLS handshake. Ensure your current public IP or 0.0.0.0/0 is active in Atlas Network Access and the cluster is unpaused.';
  }
  if (details.includes('ECONNREFUSED') || details.includes('ENOTFOUND')) {
    return 'Database host (127.0.0.1:27017) is unreachable. Please start MongoDB locally (run "mongod" or "net start MongoDB") or configure DATABASE_URL in Server/.env to a valid MongoDB Atlas connection string.';
  }
  if (details.toLowerCase().includes('authentication failed')) {
    return 'MongoDB authentication failed. Verify database username and password in DATABASE_URL.';
  }
  return details;
}

function attachConnectionListeners(): void {
  if (connectionListenersAttached) return;
  connectionListenersAttached = true;

  mongoose.connection.on('error', (error) => {
    logger.error({ reason: describeConnectionFailure(error) }, 'MongoDB runtime connection error');
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn({ mode: activeDatabaseMode }, 'MongoDB connection closed');
  });
}

async function openMongooseConnection(
  mongoUri: string,
  mode: 'primary' | 'fallback'
): Promise<void> {
  attachConnectionListeners();

  await mongoose.connect(mongoUri, {
    autoIndex: true,
    family: 4,
    serverSelectionTimeoutMS: mode === 'primary' ? 6000 : 8000,
  });

  activeDatabaseMode = mode;

  try {
    const adminApi = mongoose.connection.db?.admin();
    const helloResult = (await adminApi?.command({ hello: 1 })) as
      | { setName?: string }
      | undefined;
    replicaSetSupported = Boolean(helloResult?.setName);
    logger.info(
      { replicaSetSupported, dbName: mongoose.connection.name, mode },
      'Connected to MongoDB via Mongoose'
    );
  } catch (error) {
    replicaSetSupported = false;
    logger.warn({ err: error, mode }, 'Connected to MongoDB without replica set metadata');
  }
}

export async function connectDatabase(mongoUri = env.DATABASE_URL): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    return;
  }

  const primaryTarget = mongoUri.includes('localhost')
    ? mongoUri.replace('localhost', '127.0.0.1')
    : mongoUri;

  try {
    await openMongooseConnection(primaryTarget, 'primary');
  } catch (primaryError) {
    const reason = describeConnectionFailure(primaryError);

    if (mongoUri !== primaryTarget) {
      try {
        await disconnectDatabase();
        await openMongooseConnection(mongoUri, 'primary');
        return;
      } catch {
        // Retry with unmodified hostname failed; continue to primary/fallback handling
      }
    }

    const canUseDevFallback =
      env.NODE_ENV === 'development' &&
      Boolean(env.DATABASE_FALLBACK_URL);

    if (!canUseDevFallback) {
      logger.error({ reason }, 'Primary MongoDB connection failed');
      throw new Error(reason, { cause: primaryError });
    }

    logger.warn(
      { reason, fallbackMode: 'development-local' },
      'Primary MongoDB unreachable; falling back cleanly to DATABASE_FALLBACK_URL'
    );

    await disconnectDatabase();

    try {
      await openMongooseConnection(env.DATABASE_FALLBACK_URL, 'fallback');
    } catch (fallbackError) {
      const fallbackReason = describeConnectionFailure(fallbackError);
      logger.error(
        { primaryReason: reason, fallbackReason },
        'Both primary and fallback MongoDB connections failed'
      );
      throw new Error(
        `Primary DB failed (${reason}); Fallback DB failed (${fallbackReason})`,
        { cause: fallbackError }
      );
    }
  }
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

export function getDatabaseConnectionMode(): 'primary' | 'fallback' {
  return activeDatabaseMode;
}

export function isReplicaTransactionSupported(): boolean {
  return Boolean(replicaSetSupported);
}

/**
 * Executes work inside a MongoDB session transaction on replica sets/Atlas,
 * and falls back cleanly on standalone local mongod where multi-doc transactions are unavailable.
 */
export async function runAtomicSession<T>(
  operation: (session: ClientSession | null) => Promise<T>
): Promise<T> {
  if (!replicaSetSupported) {
    return operation(null);
  }

  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await operation(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export function sessionOptions(
  session: ClientSession | null
): { session: ClientSession } | undefined {
  return session ? { session } : undefined;
}
