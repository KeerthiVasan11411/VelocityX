import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const REQUEST_TIMEOUT = 90000;

const activeDownloads = new Map();

function reportProgress(loaded, total, started) {
    if (!Number.isFinite(total) || total <= 0) return;

    const elapsed = Math.max(0.001, (performance.now() - started) / 1000);
    const speed = loaded / elapsed;
    const percent = Math.min(100, (loaded / total) * 100);
    const remaining = Math.ceil((total - loaded) / Math.max(1, speed));

    const status = document.getElementById("vass-status");
    const fill = document.querySelector(".vass-fill");

    if (status) {
        status.textContent =
            `DOWNLOADING ASSETS ${percent.toFixed(1)}% | ` +
            `${(speed / 1024).toFixed(0)} KB/s | ` +
            `ETA ${remaining}s`;
    }

    if (fill) fill.style.width = `${percent}%`;

    window.dispatchEvent(
        new CustomEvent("vx:asset-progress", {
            detail: { loaded, total, percent, speed, remaining },
        })
    );
}

// Production GLBs are immutable deployment assets. Let the browser/CDN cache
// them normally instead of forcing HEAD + multiple no-store Range requests.
// This removes request round trips from showroom switching while preserving
// in-flight de-duplication and download progress.
async function downloadAsset(url) {
    const started = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);

    try {
        const response = await fetch(url, {
            signal: controller.signal,
            cache: "default",
        });

        if (!response.ok) {
            throw new Error(`Asset unavailable: ${url} (HTTP ${response.status})`);
        }

        const total = Number(response.headers.get("Content-Length"));
        const contentEncoding = response.headers.get("Content-Encoding");

        if (
            !response.body ||
            !Number.isSafeInteger(total) ||
            total <= 0 ||
            (contentEncoding && contentEncoding.toLowerCase() !== "identity")
        ) {
            return response.arrayBuffer();
        }

        const reader = response.body.getReader();
        const output = new Uint8Array(total);
        let loaded = 0;

        while (true) {
            const { done, value } = await reader.read();

            if (done) break;

            if (loaded + value.byteLength > output.byteLength) {
                throw new Error(`Asset exceeded declared size: ${url}`);
            }

            output.set(value, loaded);
            loaded += value.byteLength;
            reportProgress(loaded, total, started);
        }

        if (loaded !== total) {
            throw new Error(`Incomplete asset download: ${loaded}/${total}`);
        }

        return output.buffer;
    } finally {
        clearTimeout(timer);
    }
}

export async function loadSmartGLB(loader, url) {
    // Enable lossless Meshopt-compressed GLBs for both direct and buffered loads.
    loader.setMeshoptDecoder(MeshoptDecoder);

    if (
        import.meta.env.DEV ||
        ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)
    ) {
        return loader.loadAsync(url);
    }

    if (!activeDownloads.has(url)) {
        const task = downloadAsset(url).finally(() => {
            activeDownloads.delete(url);
        });

        activeDownloads.set(url, task);
    }

    const buffer = await activeDownloads.get(url);
    const header = new DataView(buffer);

    if (
        buffer.byteLength < 12 ||
        header.getUint32(0, true) !== 0x46546c67 ||
        header.getUint32(4, true) !== 2 ||
        header.getUint32(8, true) !== buffer.byteLength
    ) {
        throw new Error("Invalid GLB asset");
    }

    const base = new URL(".", new URL(url, location.href)).href;

    return loader.parseAsync(buffer, base);
}
