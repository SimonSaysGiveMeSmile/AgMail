import { get, put } from '@vercel/blob';
import { handleDemo } from '@/server/demo.mjs';

export const maxDuration = 60;

export function POST(request: Request) {
  return handleDemo(request, {
    key: process.env.AGMAIL_DEMO_KEY,
    store: { get, put },
  });
}
