import { defineConfig } from 'astro/config';

// grimoire's help site, served by GitHub Pages under the repository's path.
// No integrations: no analytics, no font service. Every page loads only its own files.
export default defineConfig({
  site: 'https://mephistopheles4.github.io',
  base: '/grimoire',
  output: 'static',
  outDir: 'dist',
  trailingSlash: 'always',
  // Astro writes the policy into each page, with a hash for each script and style it inlines.
  security: {
    csp: {
      directives: [
        "default-src 'none'",
        "img-src 'self'",
        "font-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
      ],
    },
  },
});
