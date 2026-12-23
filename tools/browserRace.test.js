import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { GREEN_TICK, ONLINE_HZ } from "../src/multiplayer/authoritativeProtocol.js";

const chrome = [process.env.CHROME_BIN, "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"]
    .find((path) => path && existsSync(path));
assert.ok(chrome, "Graphical race regression requires Chromium");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function wait(fn, label, ms = 120000) {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
        try { const found = await fn(); if (found) return found; }
        catch { /* Navigation and loading can replace the execution context. */ }
        await sleep(250);
    }
    throw Error("Browser timeout: " + label);
}
const res = createServer();
await new Promise((resolve) => res.listen(0, "127.0.0.1", resolve));
const port = res.address().port;
await new Promise((resolve) => res.close(resolve));
const url = process.env.VX_BROWSER_TEST_URL || "http://127.0.0.1:" + port;
const server = process.env.VX_BROWSER_TEST_URL ? null :
    spawn(process.execPath, ["server/index.js"], { env: { ...process.env, NODE_ENV: "production", PORT: String(port) }, stdio: "inherit" });
const browsers = new Set();

async function createPage() {
    // Two independent headless browsers, each with one foreground page.
    // A second tab in one headless window is hidden, suspending requestAnimationFrame
    // even with background timer throttling disabled.
    const profile = mkdtempSync(join(tmpdir(), "vx-race-browser-"));
    const browser = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
        "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
        "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
        "--window-size=480,320", "--remote-debugging-port=0", "--no-first-run",
        "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore" });
    const handle = { browser, profile };
    browsers.add(handle);
    const active = join(profile, "DevToolsActivePort");
    const browserPort = await wait(() => existsSync(active) && readFileSync(active, "utf8").split("\n")[0], "Chrome CDP");
    const cdp = "http://127.0.0.1:" + browserPort;
    const page = await wait(async () => (await (await fetch(cdp + "/json/list")).json()).find((p) => p.type === "page"), "foreground tab");
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.addEventListener("open", resolve, { once: true }); ws.addEventListener("error", reject, { once: true }); });
    const pending = new Map(), errors = [];
    let id = 0;
    ws.addEventListener("message", (event) => {
        const data = JSON.parse(event.data);
        if (data.id && pending.has(data.id)) {
            const { resolve, reject, timer } = pending.get(data.id);
            pending.delete(data.id); clearTimeout(timer);
            if (data.error) reject(Error(data.error.message)); else resolve(data.result);
        } else if (data.method === "Runtime.exceptionThrown")
            errors.push(data.params.exceptionDetails.exception?.description ?? data.params.exceptionDetails.text);
        else if (data.method === "Runtime.consoleAPICalled" && data.params.type === "error") {
            const message = data.params.args.map(a => a.value ?? a.description ?? "").join(" ");
            if (/WebGLProgram|Shader Error|shader compilation|GL_INVALID_OPERATION/.test(message)) errors.push(message);
        }
    });
    function cmd(method, params = {}) {
        return new Promise((resolve, reject) => {
            const key = ++id;
            const timer = setTimeout(() => { pending.delete(key); reject(Error("CDP timeout " + method)); }, 15000);
            pending.set(key, { resolve, reject, timer });
            ws.send(JSON.stringify({ id: key, method, params }));
        });
    }
    async function evaluate(expression) {
        const result = await cmd("Runtime.evaluate", { expression, returnByValue: true });
        if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
        return result.result.value;
    }
    await cmd("Page.enable");
    await cmd("Runtime.enable");
    await cmd("Page.bringToFront");
    await cmd("Emulation.setDeviceMetricsOverride", { width: 480, height: 320, deviceScaleFactor: 1, mobile: false });
    await cmd("Page.addScriptToEvaluateOnNewDocument", { source: `try {
      localStorage.setItem("vx-hud-settings", JSON.stringify({quality:"Low",motionBlurQuality:"Off",fpsLimit:30}));
    } catch {}` });
    await cmd("Page.navigate", { url: url + "/?vxMap=chamonix" });
    return {
        evaluate, errors, cmd,
        click: (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`),
        fill: (selector, value) => evaluate(`document.querySelector(${JSON.stringify(selector)}).value = ${JSON.stringify(value)}`),
        close: async () => { ws.close(); await closeBrowser(handle); },
    };
}
async function closeBrowser(handle) {
    if (!browsers.delete(handle)) return;
    handle.browser.kill();
    await sleep(300);
    rmSync(handle.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
const selected = (id) => `(() => {const e=document.querySelector(${JSON.stringify(id)});return !!e && !e.disabled && !e.hidden})()`;
async function play(map, forceLoss) {
    const [a, b] = await Promise.all([createPage(), createPage()]);
    const pages = [a, b];
    try {
        for (const [i, p] of pages.entries()) {
            await wait(() => p.evaluate(selected("#vx-multi-tab")), map + " garage");
            if (map === "pacific-rush") {
                await p.click("#vx-map-button");
                await p.click('[data-map="pacific-rush"]');
            }
            await p.click("#vx-multi-tab");
            await wait(() => p.evaluate(selected("#vx-create")), map + " server connection and selected car");
            await p.fill("#vx-callsign", "Browser " + (i + 1));
        }
        await a.click("#vx-create");
        const code = await wait(() => a.evaluate('document.querySelector("#vx-room-code")?.textContent?.trim()'), "room code");
        await b.fill("#vx-code", code); await b.click("#vx-join");
        if (map === "pacific-rush") {
            await wait(() => a.evaluate(selected("#vx-room-weather")), "room weather");
            await a.click("#vx-room-weather");
            await a.click('[data-weather="snow"]');
            await wait(() => a.evaluate('document.querySelector("#vx-room-weather")?.textContent.includes("SNOW")'), "snow weather");
        }
        for (const p of pages) {
            await wait(() => p.evaluate(selected("#vx-ready")), map + " real world loaded", 180000);
            await p.click("#vx-ready");
        }
        await wait(() => a.evaluate(selected("#vx-start")), "all ready");
        await a.click("#vx-start");
        const threshold = GREEN_TICK + ONLINE_HZ;
        for (const p of pages) await wait(() => p.evaluate(`(() => {
            const d=window.vxNetcodeDiagnostics?.();
            return !!d?.session && d.confirmedTick >= ${threshold} &&
                d.peers.length === 1 && document.visibilityState === "visible" &&
                (new URL(location.href).searchParams.get("vxMap") || "chamonix") === ${JSON.stringify(map)} &&
                document.body.classList.contains("vx-hud-active") &&
                !!document.querySelector("canvas") && document.querySelector("#vx-loading")?.hidden;
        })()`), map + " live graphical HUD and snapshots", 45000);
        // The real HUD must expose current RTT and keep it separate from FPS.
        for (const p of pages) await wait(() => p.evaluate(`(() => {
            const ping = document.querySelector("#vx-ping");
            return ping && !ping.hidden && /^PING [0-9]+ ms$/.test(ping.textContent) &&
                ["good","fair","poor"].includes(ping.dataset.quality) &&
                getComputedStyle(ping).display !== "none";
        })()`), map + " visible measured ping", 15000);
        console.log("PING INDICATOR PASS", map);
        for (const p of pages) {
            await wait(() => p.evaluate(`(() => {
                const d=window.vxPerformanceDiagnostics?.();
                return d && Number.isFinite(d.fps) && d.fps > 0 &&
                    Number.isFinite(d.low1) && d.low1 > 0 &&
                    d.worstFrameMs >= d.p95FrameMs &&
                    /FPS.*1% LOW/.test(document.querySelector("#vx-fps")?.textContent) &&
                    (${JSON.stringify(map)} !== "pacific-rush" || 
                    (d.environment?.mode === "snow" && d.environment?.snowGpuAnimated && d.mapCulling?.views > 0));
            })()`), map + " live frame timing and weather", 25000);
            const diagnostics = await p.evaluate('window.vxPerformanceDiagnostics()');
            console.log("BROWSER PERFORMANCE", map, JSON.stringify({...diagnostics, prediction:undefined}));
            assert.ok(!p.errors.some(error => /Shader Error|WebGLProgram|shader compilation|GL_INVALID_OPERATION/.test(error)), p.errors.join("\n"));
        }
        // Actual key handling and local presentation must show movement.
        for (const p of pages) await p.evaluate('window.dispatchEvent(new KeyboardEvent("keydown",{key:"w",code:"KeyW",bubbles:true}))');
        for (const p of pages) await wait(() => p.evaluate('Number(document.querySelector("#vx-speed")?.textContent) > 3'), map + " visible driving speed", 25000);
        // Independent steering: opposite commands must produce opposite
        // physical steering states, rather than a shared or remote input.
        const key = (action, k) => `window.dispatchEvent(new KeyboardEvent("${action}",{key:"${k}",code:"Key${k.toUpperCase()}",bubbles:true}))`;
        await Promise.all([a.evaluate(key("keydown","a")), b.evaluate(key("keydown","d"))]);
        await Promise.all([
            wait(() => a.evaluate('window.vxNetcodeDiagnostics()?.local?.steering > .005'), map + " left steering", 20000),
            wait(() => b.evaluate('window.vxNetcodeDiagnostics()?.local?.steering < -.005'), map + " right steering", 20000),
        ]);
        console.log("INDEPENDENT STEERING PASS", map);
        await Promise.all([a.evaluate(key("keyup","a")), b.evaluate(key("keyup","d"))]);
        for (const p of pages) {
            await p.evaluate('window.dispatchEvent(new KeyboardEvent("keyup",{key:"w",code:"KeyW",bubbles:true}))');
            console.log("BROWSER PASS", map, JSON.stringify(await p.evaluate('window.vxNetcodeDiagnostics()')));
        }
        if (forceLoss && server) {
            server.kill();
            for (const p of pages) await wait(() => p.evaluate(`(() => {
                const panel=document.querySelector("#vx-multiplayer");
                return panel && !panel.hidden && panel.dataset.screen === "multi" &&
                    !window.vxNetcodeDiagnostics?.().session && document.querySelector("#vx-loading")?.hidden;
            })()`), "transport loss returns to multiplayer lobby", 30000);
            console.log("BROWSER DISCONNECT RECOVERY PASS");
        }
    } catch (error) {
        for (const p of pages) {
            console.error("BROWSER FAILURE", map, JSON.stringify({
                errors: p.errors.slice(-12),
                state: await p.evaluate('({message:document.querySelector("#vx-message")?.textContent, loader:document.querySelector("[data-loading-text]")?.textContent, visibility:document.visibilityState, active:document.body.classList.contains("vx-hud-active"), hidden:document.querySelector("#vx-loading")?.hidden, map:location.href, diagnostics:window.vxNetcodeDiagnostics?.()})').catch(() => null),
            }));
        }
        throw error;
    } finally { await Promise.all(pages.map((p) => p.close())); }
}
try {
    await wait(async () => (await fetch(url + "/health")).ok, "server health", 30000);
    await play("chamonix", false);
    await wait(async () => (await (await fetch(url + "/health")).json()).simulation?.active === 0, "released first browser race");
    await play("pacific-rush", true);
} finally {
    server?.kill(); await Promise.all([...browsers].map(closeBrowser));
}
