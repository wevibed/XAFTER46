import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Three pages from one project: index.html is the customer site, admin.html is the operations app, shop.html is the shop owner's dashboard.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        admin: resolve(import.meta.dirname, 'admin.html'),
        shop: resolve(import.meta.dirname, 'shop.html'),
      },
    },
  },
});
