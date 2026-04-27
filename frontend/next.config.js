/** @type {import('next').NextConfig} */
const BACKEND = process.env.BACKEND_URL || 'http://localhost:4242';

const nextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return [
      { source: '/api/backend/:path*', destination: `${BACKEND}/api/:path*` },
      { source: '/api/platforms/:path*', destination: `${BACKEND}/platforms/:path*` },
      { source: '/api/platforms', destination: `${BACKEND}/platforms` },
      { source: '/api/stream', destination: `${BACKEND}/api/stream` },
    ];
  },
};

module.exports = nextConfig;
