import { defineConfig } from 'astro/config';

// grimoire's help site, served by Cloudflare Workers static assets at its own address.
// No integrations: no analytics, no font service. Every page loads only its own files.
export default defineConfig({
  site: 'https://grimoire.aymandiab.com',
  base: '/',
  output: 'static',
  outDir: 'dist',
  trailingSlash: 'always',
  // Astro writes the policy into each page, with a hash for each script and style it inlines.
  security: {
    csp: {
      directives: [
        "default-src 'none'",
        "img-src 'self'",
        "media-src 'self'",
        "font-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
      ],
      // The one inline style Astro does not hash itself: Page.astro's opt-in to view transitions, which has to
      // be in the page, not its stylesheet. This hash lets in that exact text and nothing else.
      styleDirective: { hashes: ['sha256-SREix9zPMZHrSuo8zRSjb672r1gsHIh96MJuaZq6iJo='] },
    },
  },
});
