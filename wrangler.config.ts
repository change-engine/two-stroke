import { defineWranglerConfig } from "wrangler/experimental-config";

export default defineWranglerConfig({ sendMetrics: false, uploadSourceMaps: true });
