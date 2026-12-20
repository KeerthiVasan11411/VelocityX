import { readdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const roots = ["src", "server", "tools"];
const files = [];

function collect(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) {
            collect(path);
        } else if (/\.(?:js|mjs)$/.test(entry.name)) {
            files.push(path);
        }
    }
}

for (const root of roots) collect(root);

let failed = false;

for (const file of files.sort()) {
    const result = spawnSync(process.execPath, ["--check", file], {
        encoding: "utf8",
    });

    if (result.status !== 0) {
        failed = true;
        process.stderr.write("\n" + file + "\n");
        process.stderr.write(result.stderr || result.stdout || "Syntax check failed.\n");
    }
}

if (failed) process.exit(1);

console.log(`Syntax OK: ${files.length} JavaScript modules checked.`);
