import {readFileSync} from "node:fs";
import * as T from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {prepareTrack} from "../src/maps/trackGeometry.js";
import {optimizeStaticMap} from "../src/maps/staticBatching.js";
const bytes=readFileSync("public/assets/maps/pacific-rush/tahiti_maze.glb");
const json=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
console.log("GLB",JSON.stringify({nodes:json.nodes.length, meshes:json.meshes.length,materials:json.materials.length,textures:json.textures?.length,extensions:json.extensionsUsed,alphaModes:json.materials.reduce((a,m)=>(a[m.alphaMode??"OPAQUE"]=(a[m.alphaMode??"OPAQUE"]??0)+1,a),{})}));
globalThis.self=globalThis;
const loader=new GLTFLoader();
loader.register(()=>({name:"NO_TEXTURE_DECODE",loadTexture:()=>Promise.resolve(new T.Texture())}));
const root=(await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),"")).scene;
const scene=new T.Scene();scene.add(root);const {track}=await prepareTrack(root,"pacific-rush");
let counts={}, mats=new Map(), samples=[], meshCount=0;
function inspect(root) {
 const result={visible:0,opaque:0,blend:0,interleaved:0,multi:0,triangles:0,materials:0,byMaterial:{}};
 const materials=new Set(), visible=m=>{for(let o=m;o;o=o.parent)if(!o.visible)return false;return true;};
 root.traverse(m=>{if(!m.isMesh||!visible(m))return;
 result.visible++;const g=m.geometry;const p=g.attributes.position;result.triangles+=(g.index?.count??p.count)/3;
 if(Object.values(g.attributes).some(a=>a.isInterleavedBufferAttribute))result.interleaved++;
 if(Array.isArray(m.material))result.multi++;
 for(const mat of Array.isArray(m.material)?m.material:[m.material]){materials.add(mat.uuid);const k=mat.name+" "+mat.type+" "+(mat.transparent?"BLEND":"OPAQUE")+" "+(mat.alphaTest||0)+" depthWrite="+mat.depthWrite;result.byMaterial[k]=(result.byMaterial[k]??0)+1;}
 if(m.material.transparent)result.blend++;else result.opaque++;
 });result.materials=materials.size;return result;
}
root.traverse(m=>{if(!m.isMesh)return;meshCount++;const mat=m.material;if(Array.isArray(mat))return;const size=new T.Box3().setFromObject(m).getSize(new T.Vector3());const g=m.geometry,tri=(g.index?.count??g.attributes.position.count)/3;let k=mat.name+" "+mat.type+" "+(mat.transparent?"BLEND":"OPAQUE")+" "+(mat.alphaTest||0)+" depthWrite="+mat.depthWrite;let d=mats.get(k)??{count:0,triangles:0,maxSpan:0,maxTri:0};d.count++;d.triangles+=tri;d.maxSpan=Math.max(d.maxSpan,size.x,size.z);d.maxTri=Math.max(d.maxTri,tri);mats.set(k,d);
});
console.log("BEFORE",JSON.stringify(inspect(root)));
console.log("MATERIAL DETAIL",JSON.stringify([...mats.entries()].sort((a,b)=>b[1].count-a[1].count).slice(0,30)));
const batches=optimizeStaticMap(root,scene,track);
console.log("AFTER",JSON.stringify({root:inspect(root),batches:inspect(batches),culling:batches.userData.spatialCulling}));
