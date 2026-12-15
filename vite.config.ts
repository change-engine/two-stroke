import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

// The fixture Worker, which the test script builds as a Worker's deploy would.
export default defineConfig({ plugins: [cloudflare()] });
