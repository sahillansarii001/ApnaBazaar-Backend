import mongoose, { type ClientSession } from 'mongoose';
import { env } from '@/config/env';
import { logger } from '@/config/logger';

let replicaSetSupported: boolean | null = null;

export async function connectDatabase(mongoUri = env.DATABASE_URL): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    return;
  }

  await mongoose.connect(mongoUri, {
    autoIndex: true,
    serverSelectionTimeoutMS: 5000,
  });

  try {
    const adminApi = mongoose.connection.db?.admin();
    const helloResult = (await adminApi?.command({ hello: 1 })) as
      | { setName?: string }
      | undefined;
    replicaSetSupported = Boolean(helloResult?.setName);
    logger.info(
      { replicaSetSupported, dbName: mongoose.connection.name },
      'Connected to MongoDB via Mongoose'
    );
  } catch (error) {
    replicaSetSupported = false;
    logger.warn({ err: error }, 'Connected to MongoDB without replica set metadata');
  }
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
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
