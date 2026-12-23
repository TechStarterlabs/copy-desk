// Runs once when the Next.js server starts (before it accepts requests). The work is Node-only, so it lives in
// src/server/startup.js and is loaded only in the Node.js runtime.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') await import('@/server/startup.js');
}
