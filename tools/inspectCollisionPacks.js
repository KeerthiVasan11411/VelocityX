import { readFile, stat } from "node:fs/promises";
import { deserialize } from "node:v8";
import { CACHE_DIR, verifyPreparedManifest, restoreMap } from "../server/simulation/preparedAssets.js";
import { join } from "node:path";
const mib=n=>(n/1048576).toFixed(2);
const mem=()=>Object.fromEntries(Object.entries(process.memoryUsage()).map(([k,v])=>[k,mib(v)]));
const verified=await verifyPreparedManifest();
for (const map of ["chamonix","pacific-rush"]) {
 const file=join(CACHE_DIR,map+".v8");
 const bytes=await readFile(file);
 const d=deserialize(bytes).data;
 console.log("PACK",map,"file MiB",mib((await stat(file)).size),"snapshot MiB",mib(d.snapshot.byteLength),"track triangles",d.track.triangles.length/9,"samples",d.track.samples.length/9,"memory after pack",mem());
}
for(const map of ["pacific-rush","chamonix"]) {
 const t=performance.now();const {physics}=await restoreMap(map,verified);
 const shapes=[];physics.world.colliders.forEach(c=>{const shape=c.shape;shapes.push({vertices:shape.vertices?.length/3||0,triangles:shape.indices?.length/3||0});});
 console.log("RESTORE",map,"ms",performance.now()-t,"mem",mem(),"triangles",shapes.reduce((a,b)=>a+b.triangles,0),"largest",JSON.stringify(shapes.sort((a,b)=>b.triangles-a.triangles).slice(0,15)));
 physics.world.free();
}
