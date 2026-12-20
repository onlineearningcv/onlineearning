import { defineConfig } from "vite";

export default defineConfig({
  build: {
    outDir: "dist",
    minify: "esbuild",
    rollupOptions: {
      input: {
        main: "index.html",
        about: "about.html",
        services: "services.html",
        notices: "notices.html",
        faq: "faq.html",
        contact: "contact.html",
        privacy: "privacy-policy.html",
        terms: "terms.html"
      }
    }
  }
});
