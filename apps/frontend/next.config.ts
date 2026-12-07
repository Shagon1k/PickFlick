import { resolve } from 'node:path';

import { loadRepositoryEnvironmentFile } from '@pickflick/config/environment';
import type { NextConfig } from 'next';

import { NOINDEX_HEADER, NON_PUBLIC_INDEXING_BOUNDARIES } from './src/lib/indexing';
import { SECURITY_HEADERS } from './src/lib/security-headers';

loadRepositoryEnvironmentFile();

const sourceRevision = process.env.SOURCE_REVISION;
const backendInternalUrl = new URL(process.env.BACKEND_INTERNAL_URL ?? 'http://127.0.0.1:3001');

if (!['http:', 'https:'].includes(backendInternalUrl.protocol)) {
    throw new Error('BACKEND_INTERNAL_URL must use http or https.');
}

const nextConfig: NextConfig = {
    allowedDevOrigins: ['127.0.0.1'],
    ...(sourceRevision
        ? { deploymentId: sourceRevision, generateBuildId: async () => sourceRevision }
        : {}),
    output: 'standalone',
    outputFileTracingRoot: resolve(import.meta.dirname, '../..'),
    poweredByHeader: false,
    headers: async () => [
        { headers: [...SECURITY_HEADERS], source: '/:path*' },
        {
            source: '/sw.js',
            headers: [
                { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
                { key: 'Cache-Control', value: 'no-store' },
                {
                    key: 'Content-Security-Policy',
                    value: "default-src 'none'; script-src 'self'; connect-src 'self'",
                },
            ],
        },
        {
            source: '/pwa/offline-v1.html',
            headers: [
                { key: 'Cache-Control', value: 'no-cache' },
                { key: 'Referrer-Policy', value: 'no-referrer' },
                {
                    key: 'Content-Security-Policy',
                    value: "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
                },
            ],
        },
        ...NON_PUBLIC_INDEXING_BOUNDARIES.map(({ headerSource }) => ({
            headers: [NOINDEX_HEADER],
            source: headerSource,
        })),
    ],
    rewrites: async () => [
        {
            source: '/api/auth/:path*',
            destination: `${backendInternalUrl.origin}/api/auth/:path*`,
        },
        {
            source: '/api/:path*',
            destination: `${backendInternalUrl.origin}/:path*`,
        },
    ],
};

export default nextConfig;
