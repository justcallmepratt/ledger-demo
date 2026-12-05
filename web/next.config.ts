import type { NextConfig } from 'next';

/**
 * The dashboard calls the API on its own origin (`/api/v1/...`) and Next.js proxies it to
 * the backend, the same way `ng serve` did. LEDGER_API_ORIGIN points it elsewhere (the perf
 * mock server, for example). Responses are not compressed here so the SSE stream is never
 * buffered; a real host compresses at the edge.
 */
const apiOrigin = process.env.LEDGER_API_ORIGIN ?? 'http://127.0.0.1:8080';

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  compress: false,
  reactStrictMode: true,
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiOrigin}/api/:path*` }];
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
