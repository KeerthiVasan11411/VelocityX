import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
const root = "dist"; const limit = 1000; let files = 0; let bytes = 0; const extensions = new Map();
async function walk(dir) { for (const e of await readdir(dir,{withFileTypes:true})) { const path=join(dir,e.name); if(e.isDirectory()) await walk(path); else if(e.isFile()){ const s=await stat(path); files++; bytes+=s.size; const ext=e.name.includes(".")?e.name.slice(e.name.lastIndexOf(".")).toLowerCase():"[no extension]"; extensions.set(ext,(extensions.get(ext)??0)+1); } } }
try { await walk(root); } catch { console.error("Production build not found. Run npm run itchio:build first."); process.exit(1); }
console.log(`itch.io package: ${files} files, ${(bytes/1024/1024).toFixed(2)} MiB`); console.log("Files by type:"); for(const [ext,count] of [...extensions].sort((a,b)=>b[1]-a[1])) console.log(`  ${ext}: ${count}`);
if(files>limit){console.error(`FAIL: ${files} files exceeds ${limit}-file limit.`);process.exit(2);} console.log(`PASS: under the ${limit}-file upload limit.`);
