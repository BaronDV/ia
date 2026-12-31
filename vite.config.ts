import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Builds the app into dist/. Wrangler bundles the server in src/worker itself.
export default defineConfig({ plugins: [react()] });
