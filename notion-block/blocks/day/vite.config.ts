import { defineConfig } from 'vite';

// Relative paths, because Notion serves the files from the block's own address.
export default defineConfig({ base: './', build: { target: 'es2022' } });
