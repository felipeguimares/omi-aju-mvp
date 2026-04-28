import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Workspaces: transpila pacotes internos
  transpilePackages: ['@omi-aju/shared', '@omi-aju/db'],
  experimental: {
    typedRoutes: true,
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '**.olx.com.br' },
      { protocol: 'https', hostname: '**.olxstatic.com.br' },
      { protocol: 'https', hostname: '**.zapimoveis.com.br' },
    ],
  },
};

export default nextConfig;
