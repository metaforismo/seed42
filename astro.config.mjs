// @ts-check
import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
  // Change to the custom domain once one is connected in Vercel.
  site: 'https://seed42.vercel.app',
  trailingSlash: 'ignore',
});
