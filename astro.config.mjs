// @ts-check
import { defineConfig } from "astro/config";

import tailwindcss from "@tailwindcss/vite";

// https://astro.build/config
export default defineConfig({
  site: "https://marcellobellocchi.github.io",

  vite: {
    plugins: [tailwindcss()],
  },

  image: {
    // Here go the domains of the sites you download the photos from
    domains: [],
  },
});
