const CHUNK_SIZE = 1024 * 1024;
const PARALLEL_DOWNLOADS = 3;
const MAX_RETRIES = 5;
const REQUEST_TIMEOUT = 90000;

const activeDownloads = new Map();

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function reportProgress(loaded, total, started) {
    const elapsed = Math.max(1, (performance.now() - started) / 1000);
    const speed = loaded / elapsed;
    const percent = Math.min(100, loaded / total * 100);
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
            detail: {
                loaded,
                total,
                percent,
                speed,
                remaining,
            },
        })
    );
}

async function downloadChunk(url, start, end, total, etag) {
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        const controller = new AbortController();

        const timer = setTimeout(
            () => controller.abort(),
            REQUEST_TIMEOUT
        );

        try {
            const response = await fetch(url, {
                headers: {
                    Range: `bytes=${start}-${end}`
                },
                signal: controller.signal,
                cache: "no-store"
            });

            if (response.status !== 206) {
                throw new Error(`Unexpected HTTP ${response.status}`);
            }

            const expected = `bytes ${start}-${end}/${total}`;

            if (response.headers.get("Content-Range") !== expected) {
                throw new Error("Invalid content range");
            }

            if (etag && response.headers.get("ETag") !== etag) {
                throw new Error("Asset version changed");
            }

            const buffer = await response.arrayBuffer();

            if (buffer.byteLength !== end - start + 1) {
                throw new Error("Incomplete asset chunk");
            }

            return buffer;

        } catch (error) {
            if (attempt === MAX_RETRIES - 1) throw error;
            await sleep(1000 * (attempt + 1));
        } finally {
            clearTimeout(timer);
        }
    }
}

async function downloadAsset(url) {
    const started = performance.now();

    const head = await fetch(url, {
        method: "HEAD",
        cache: "no-store"
    });

    if (!head.ok) {
        throw new Error(`Asset unavailable: ${url}`);
    }

    const total = Number(head.headers.get("Content-Length"));
    const etag = head.headers.get("ETag");

    if (
        !Number.isSafeInteger(total) ||
        total <= 0 ||
        head.headers.get("Accept-Ranges") !== "bytes"
    ) {
        const response = await fetch(url, {
            cache: "no-store"
        });

        if (!response.ok) {
            throw new Error("Asset download failed");
        }

        const fallbackTotal =
            Number(response.headers.get("Content-Length")) || total;

        if (
            !response.body ||
            !Number.isSafeInteger(fallbackTotal) ||
            fallbackTotal <= 0
        ) {
            return response.arrayBuffer();
        }

        const reader = response.body.getReader();
        const output = new Uint8Array(fallbackTotal);

        let loaded = 0;

        while (true) {
            const { done, value } = await reader.read();

            if (done) break;

            if (loaded + value.byteLength > output.byteLength) {
                throw new Error("Asset larger than expected");
            }

            output.set(value, loaded);
            loaded += value.byteLength;

            reportProgress(loaded, fallbackTotal, started);
        }

        if (loaded !== fallbackTotal) {
            throw new Error(
                `Incomplete asset download: ${loaded}/${fallbackTotal}`
            );
        }

        return output.buffer;
    }

    let cache = null;

    try {
        if ("caches" in window && etag) {
            cache = await caches.open("velocityx-assets-v1");
        }
    } catch {
        // Continue without persistent caching.
    }

    const output = new Uint8Array(total);
    const count = Math.ceil(total / CHUNK_SIZE);

    let next = 0;
    let loaded = 0;

    async function worker() {
        while (next < count) {
            const index = next++;
            const start = index * CHUNK_SIZE;
            const end = Math.min(total - 1, start + CHUNK_SIZE - 1);

            const key = new URL(url, location.href);
            key.searchParams.set("vx-version", etag || "");
            key.searchParams.set("vx-chunk", index);

            let buffer = null;

            try {
                const saved = await cache?.match(key.href);
                if (saved) buffer = await saved.arrayBuffer();
            } catch {
                // Download again if cache is unavailable.
            }

            if (!buffer || buffer.byteLength !== end - start + 1) {
                buffer = await downloadChunk(
                    url, start, end, total, etag
                );

                try {
                    await cache?.put(
                        key.href,
                        new Response(buffer.slice(0))
                    );
                } catch {
                    // Storage quota must not prevent gameplay.
                }
            }

            output.set(new Uint8Array(buffer), start);

            loaded += buffer.byteLength;

            reportProgress(loaded, total, started);
        }
    }

    await Promise.all(
        Array.from(
            { length: Math.min(PARALLEL_DOWNLOADS, count) },
            () => worker()
        )
    );

    return output.buffer;
}

export async function loadSmartGLB(loader, url) {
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
