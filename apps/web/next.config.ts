import type { NextConfig } from 'next';

const AUTH_LINK_HEADERS = [
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Cache-Control', value: 'no-store' },
];

/**
 * `page.dev.tsx` files (the UI kit gallery) are pages only outside production builds: in a production
 * build the extension is not in the list, so the route does not exist and its code is never bundled.
 */
const PAGE_EXTENSIONS =
  process.env.NODE_ENV === 'production'
    ? ['tsx', 'ts', 'jsx', 'js']
    : ['dev.tsx', 'tsx', 'ts', 'jsx', 'js'];

const nextConfig: NextConfig = {
  pageExtensions: PAGE_EXTENSIONS,
  // The browser-test stack (e2e/test-stack.cjs) builds into its own folder so it never touches the
  // .next folder of a dev server that is already running.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // Next 16 writes AGENTS.md when the dev server starts. This repo does not use that file.
  agentRules: false,
  // The rest of the repo uses 127.0.0.1. Next blocks that host unless it is listed.
  allowedDevOrigins: ['127.0.0.1'],
  devIndicators: {
    position: 'bottom-right',
  },
  /** The money screens moved to Billing. The old addresses still work and keep the whole query string. */
  async redirects() {
    return [
      { source: '/app/opd/reports', destination: '/app/billing/collection', permanent: false },
      { source: '/app/opd/refunds', destination: '/app/billing/refunds', permanent: false },
    ];
  },
  async headers() {
    return [
      { source: '/forgot-password', headers: AUTH_LINK_HEADERS },
      { source: '/reset-password', headers: AUTH_LINK_HEADERS },
      { source: '/activate', headers: AUTH_LINK_HEADERS },
    ];
  },
};

export default nextConfig;
