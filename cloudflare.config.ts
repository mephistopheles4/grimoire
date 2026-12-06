// How Cloudflare serves the site: the built files, with no code of ours running on a request.
// Without this file `cf` would set the project up itself, inside the build.
// Copied from the pact's site/cloudflare.config.ts, with grimoire's names (GRIM-189, spec S3.3).
import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'grimoire-site',
    compatibilityDate: '2026-12-06',
    assets: { notFoundHandling: '404-page' },
    // The first deploy creates this address and later deploys keep it. It serves production only.
    domains: ['grimoire.aymandiab.com'],
    // A preview build gets its own link on workers.dev; the site itself stays off workers.dev.
    workersDev: false,
    previewUrls: true,
  },
});
