import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { spawn, spawnSync } from "node:child_process";

const chromium = [process.env.CHROME_BIN, "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"]
    .find((path) => path && existsSync(path));
const probe = chromium && spawnSync(chromium, ["--version"], { encoding: "utf8", timeout: 5000 });
if (!probe || probe.status !== 0) {
    if (process.env.CI) throw Error("Map bootstrap regression requires a working Chromium installation");
    console.log("Map bootstrap browser test skipped: Chromium executable unavailable.");
} else {
    const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    // Exercise the actual inline loader bootstrap in Chromium. Only the
    // gameplay module is stubbed; this test is about document navigation,
    // not WebGL or physics. Seed exactly the session state lobby writes.
    const server = createServer((req, res) => {
        if (req.url.startsWith("/src/game/main.js")) {
            res.setHeader("Content-Type", "application/javascript");
            return res.end("export {};");
        }
        if (!req.url.startsWith("/test")) {
            res.statusCode = 404;
            return res.end("");
        }
        const url = new URL(req.url, "http://localhost");
        const map = url.searchParams.get("vxMap") ?? "chamonix";
        const transition = { mode: "multiplayer", map,
            request: { event: "room:create", data: { map, car: "sport-sedan", callSign: "VX Test" } } };
        const seed = "<script>sessionStorage.setItem('vx-gameplay-transition-v4'," +
            JSON.stringify(JSON.stringify(transition)) + ");</script>";
        res.setHeader("Content-Type", "text/html");
        res.end(index.replace(/<head[^>]*>/i, (head) => head + seed));
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    try {
        for (const [map, name] of [["pacific-rush", "PACIFIC RUSH"], ["chamonix", "CHAMONIX ALPS"]]) {
            const profile = mkdtempSync(join(tmpdir(), "vx-browser-"));
            try {
                const child = spawn(chromium, ["--headless", "--no-sandbox", "--disable-dev-shm-usage",
                    "--disable-gpu", "--disable-background-networking", "--no-first-run",
                    "--user-data-dir=" + profile, "--dump-dom", "--virtual-time-budget=4000",
                    "http://127.0.0.1:" + port + "/test?vxMap=" + map], { stdio: ["ignore", "pipe", "pipe"] });
                const output = [], errors = [];
                child.stdout.on("data", (data) => output.push(data));
                child.stderr.on("data", (data) => errors.push(data));
                const code = await new Promise((resolve, reject) => {
                    const timer = setTimeout(() => { child.kill(); reject(Error("Chromium bootstrap test timed out")); }, 30000);
                    child.on("error", (error) => { clearTimeout(timer); reject(error); });
                    child.on("exit", (value) => { clearTimeout(timer); resolve(value); });
                });
                assert.equal(code, 0, Buffer.concat(errors).toString().slice(-1000));
                const dom = Buffer.concat(output).toString();
                assert.ok(!/<section id="vass-startup"/.test(dom), "VASS screen removed");
                assert.ok(/<html[^>]*class="[^"]*vx-internal-game-load/.test(dom), "internal loading class applied");
                const loading = dom.match(/<section id="vx-loading"[^>]*>/)?.[0];
                assert.ok(loading && !/\bhidden\b/.test(loading), "match loader is visible");
                assert.ok(dom.includes("<h1>" + name + "</h1>"), "correct map name");
            } finally { rmSync(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }); }
        }
        console.log("Chromium bootstrap passed: both internal map switches bypass VASS and display the correct match loader.");
    } finally { server.close(); }
}
