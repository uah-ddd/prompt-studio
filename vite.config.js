import { defineConfig } from 'vite';
import { localApiPlugin } from './server/local-api.js';

export default defineConfig({ plugins: [localApiPlugin()] });
