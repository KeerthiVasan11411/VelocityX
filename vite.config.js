import { defineConfig } from "vite";

function cacheHeavyAssets() {
  return {
    name: "cache-heavy-assets",
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (/\.(glb|wasm|jpg|jpeg|png|webp|mp3|wav)(\?|$)/i.test(req.url || "")) {
          const setHeader = res.setHeader.bind(res);
          res.setHeader = (name, value) => setHeader(
            name,
            String(name).toLowerCase() === "cache-control" ? "public, max-age=604800" : value
          );
          setHeader("Cache-Control", "public, max-age=604800");
        }
        next();
      });
    },
  };
}

export default defineConfig({
  preview: {
    allowedHosts: ["velocityx-0s3h.onrender.com"],
  },
  plugins: [cacheHeavyAssets()],
});
