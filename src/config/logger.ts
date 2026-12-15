import pino, { type DestinationStream } from 'pino';
import { env } from '@/config/env';

interface ParsedLogPayload {
  level?: number;
  time?: number;
  msg?: string;
  reason?: string;
  err?: { message?: string };
  req?: { method?: string; url?: string };
  res?: { statusCode?: number };
  responseTime?: number;
}

function formatClock(timestampMs?: number): string {
  const date = timestampMs ? new Date(timestampMs) : new Date();
  return date.toLocaleTimeString('en-IN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function resolveLevelBadge(level?: number): string {
  if (!level || level >= 50) return '[ERROR]';
  if (level >= 40) return '[WARN] ';
  if (level >= 30) return '[INFO] ';
  return '[DEBUG]';
}

function formatHumanReadableLine(rawChunk: string): string {
  const trimmed = rawChunk.trim();
  if (!trimmed) return '';

  try {
    const entry = JSON.parse(trimmed) as ParsedLogPayload;
    const timestamp = `[${formatClock(entry.time)}]`;

    if (entry.req?.method && entry.req?.url) {
      const status = entry.res?.statusCode ?? 200;
      const duration =
        typeof entry.responseTime === 'number'
          ? ` (${Math.round(entry.responseTime)}ms)`
          : '';
      return `${timestamp} [HTTP]  ${entry.req.method} ${entry.req.url} -> ${status}${duration}\n`;
    }

    const levelBadge = resolveLevelBadge(entry.level);
    const message = entry.msg ?? '';
    const extraDetail = entry.reason || entry.err?.message;
    const suffix = extraDetail ? ` — ${extraDetail}` : '';
    return `${timestamp} ${levelBadge} ${message}${suffix}\n`;
  } catch {
    return `${trimmed}\n`;
  }
}

const devConsoleStream: DestinationStream = {
  write(chunk: string): void {
    const formatted = formatHumanReadableLine(chunk);
    if (formatted) {
      process.stdout.write(formatted);
    }
  },
};

const loggerOptions: pino.LoggerOptions = {
  level: env.NODE_ENV === 'test' ? 'silent' : 'info',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers["x-razorpay-signature"]',
      '*.password',
      '*.passwordHash',
      '*.token',
      '*.secret',
    ],
    censor: '[REDACTED]',
  },
};

export const logger =
  env.NODE_ENV === 'development'
    ? pino(loggerOptions, devConsoleStream)
    : pino(loggerOptions);
