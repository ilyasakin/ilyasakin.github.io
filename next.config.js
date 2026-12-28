/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Next 16.3 expects typescript/bin/tsc, but the API bridge exposes tsc6.
  // Use the TS6 API here; the separate typecheck script gates on native TS7.
  experimental: { useTypeScriptCli: false },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'cdn-images-1.medium.com',
        pathname: '/**',
      },
    ],
  },
  async rewrites() {
    return [
      { source: '/blooddoom', destination: '/blooddoom/index.html' },
      { source: '/blooddoom/', destination: '/blooddoom/index.html' },
      { source: '/bloodkit', destination: '/bloodkit/index.html' },
      { source: '/bloodkit/', destination: '/bloodkit/index.html' },
      { source: '/bloodywasm', destination: '/bloodywasm/index.html' },
      { source: '/bloodywasm/', destination: '/bloodywasm/index.html' },
      { source: '/bloodquake', destination: '/bloodquake/index.html' },
      { source: '/bloodquake/', destination: '/bloodquake/index.html' },
      { source: '/bloodpdf', destination: '/bloodpdf/index.html' },
      { source: '/bloodpdf/', destination: '/bloodpdf/index.html' },
      { source: '/bloodywasm-optimizer', destination: '/bloodywasm-optimizer/index.html' },
      { source: '/bloodywasm-optimizer/', destination: '/bloodywasm-optimizer/index.html' },
      { source: '/bloodpsx', destination: '/bloodpsx/index.html' },
      { source: '/bloodpsx/', destination: '/bloodpsx/index.html' },
      { source: '/veinpack', destination: '/veinpack/index.html' },
      { source: '/veinpack/', destination: '/veinpack/index.html' },
    ]
  },
  async headers() {
    return [
      {
        source: '/:path*.wasm',
        headers: [
          {
            key: 'Content-Type',
            value: 'application/wasm',
          },
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
    ]
  },
}

module.exports = nextConfig
