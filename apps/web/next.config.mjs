/** @type {import('next').NextConfig} */
export default {
  // Los paquetes del monorepo se publican como TypeScript sin compilar: no hay
  // paso de build entre editar y ver el cambio.
  transpilePackages: ['@canchaos/core', '@canchaos/ledger', '@canchaos/db', '@canchaos/services'],
  experimental: { externalDir: true },
  serverExternalPackages: ['@prisma/client', '.prisma/client'],
};
