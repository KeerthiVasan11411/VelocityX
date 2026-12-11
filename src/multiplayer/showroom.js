import * as T from "three";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {RoomEnvironment} from "three/addons/environments/RoomEnvironment.js";
import {VEHICLES,loadVehicle,disposeVehicle} from "../vehicles/vehicleLoader.js";
import {VEHICLE_SPECS} from "../vehicles/vehicleConfig.js";
export function installShowroom(host,onSelect){
 host.innerHTML = `<div data-view></div>
   <div class="vx-night-title"><h1>STREET <em>RACING</em></h1></div>
   <div data-info><div data-spec></div><div data-status role="status"></div></div>
   <button data-prev aria-label="Previous vehicle"><span aria-hidden="true"></span></button>
   <button data-next aria-label="Next vehicle"><span aria-hidden="true"></span></button>
   <strong data-name aria-live="polite"></strong>`;
 const $ = key => host.querySelector(`[data-${key}]`);
 const view = $("view");
 let lastFrame=0, orbitResume=0, pending=false, index=7, car=null;
 let renderer, scene, camera, controls, frame=0, token=0, loaded=false, visible=false, locked=false, selected=null;
 const name = id => VEHICLES.find(v => v.id === id)?.name ?? "No vehicle";
 function buttons() {
  $("prev").disabled = $("next").disabled = locked || pending;
 }
 function frameCar() {
  const {size} = car;
  const distance = Math.max(size.x,size.y,size.z) * Math.max(1,1.12/camera.aspect);
  controls.target.set(0,size.y*.52,0);
  const offset = new T.Vector3(distance*1.06,distance*.27,distance*1.01);
  controls.minPolarAngle = Math.acos(Math.min(1,(5.15-controls.target.y)/offset.length()));
  camera.position.copy(controls.target).add(offset);
  controls.update();
 }
 function init(){
  renderer=new T.WebGLRenderer({antialias:true,alpha:true,powerPreference:"high-performance"});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.toneMapping=T.ACESFilmicToneMapping;
/* VX_VIVID_GARAGE */
renderer.toneMappingExposure=0.85;
renderer.shadowMap.enabled=false;renderer.shadowMap.type=T.PCFSoftShadowMap;view.append(renderer.domElement);
/* VX_GARAGE_GRADE */
renderer.domElement.style.setProperty(
    "filter",
    "contrast(1.14) saturate(1.16)",
    "important"
);
renderer.domElement.style.cssText="position:static;width:100%;height:100%;display:block;touch-action:none;filter:contrast(1.14) saturate(1.16)";
  scene=new T.Scene();scene.background=new T.Color(0x120d19);camera=new T.PerspectiveCamera(36,1,.05,100);
  const pm=new T.PMREMGenerator(renderer),env=new RoomEnvironment();scene.environment=pm.fromScene(env).texture;env.dispose();pm.dispose();
  scene.add(new T.HemisphereLight(0xffffff,0x667788,1.25));const sun=new T.DirectionalLight(0xffffff,2.1);sun.position.set(5,8,4);sun.castShadow=false;sun.shadow.mapSize.set(1024,1024);sun.shadow.camera.left=-8;sun.shadow.camera.right=8;sun.shadow.camera.top=8;sun.shadow.camera.bottom=-8;sun.shadow.normalBias=.025;scene.add(sun);
  const shadowCanvas=document.createElement("canvas");shadowCanvas.width=shadowCanvas.height=64;
  const ctx=shadowCanvas.getContext("2d"),g=ctx.createRadialGradient(32,32,2,32,32,32);g.addColorStop(0,"rgba(0,0,0,.65)");g.addColorStop(1,"rgba(0,0,0,0)");ctx.fillStyle=g;ctx.fillRect(0,0,64,64);
  const shadow=new T.Mesh(new T.PlaneGeometry(7,7),new T.MeshBasicMaterial({map:new T.CanvasTexture(shadowCanvas),transparent:true,depthWrite:false}));shadow.rotation.x=-Math.PI/2;shadow.position.y=-.02;scene.add(shadow);
  const rim=new T.DirectionalLight(0xff1744,1.35);rim.position.set(-4,3,-5);scene.add(rim);
  const floor = new T.MeshStandardMaterial({color:0x1c1922,roughness:.58,metalness:.24});
  const concrete = new T.MeshStandardMaterial({color:0x191b24,roughness:.83});
  const steel = new T.MeshStandardMaterial({color:0x1b1823,roughness:.62});
  const door = new T.MeshStandardMaterial({color:0x181b29,roughness:.5,metalness:.37});
  const pink = new T.MeshBasicMaterial({color:0xff426c,toneMapped:false});
  const blue = new T.MeshBasicMaterial({color:0x8e8bff,toneMapped:false});
  const white = new T.MeshBasicMaterial({color:0xe1dfff,toneMapped:false});
  function box(w,h,d,x,y,z,material) {
    const mesh = new T.Mesh(new T.BoxGeometry(w,h,d),material);
    mesh.position.set(x,y,z);
    scene.add(mesh);
  }
  box(42,.1,52,0,-.09,0,floor);
  box(35,.4,40,0,6.1,0,concrete);
  for (const side of [-1,1]) {
    box(.48,6,38,side*15,3,0,concrete);
    box(30,6,.48,0,3,side*19,concrete);
    for (let z=-14; z<=14; z+=7) {
      box(.75,6,.9,side*13.4,3,z,steel);
      box(.08,3,.16,side*12.97,2.2,z,side<0?pink:blue);
    }
    for (const x of [-8,0,8]) {
      box(6.4,4.3,.19,x,2.15,side*18.62,door);
      box(6.5,.09,.18,x,4.45,side*18.48,side<0?blue:pink);
      for (let y=.45; y<4.2; y+=.5) box(6.23,.037,.08,x,y,side*18.45,steel);
    }
  }
  for (let z=-14; z<=14; z+=7) {
    box(28,.24,.32,0,5.65,z,steel);
    box(10,.045,.085,0,5.48,z,white);
  }
  controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.enablePan=false;controls.enableZoom=false;controls.autoRotate=true;controls.autoRotateSpeed=1.2;controls.maxPolarAngle=Math.PI*.49;controls.minPolarAngle=.65;
  controls.addEventListener("start",()=>{controls.autoRotate=false;orbitResume=Infinity;});
  controls.addEventListener("end",()=>{orbitResume=performance.now()+3500;});
 }
 const renderSize=new T.Vector2();
 function tick(now=performance.now()){
  frame=0;if(!visible||!renderer)return;
  frame=requestAnimationFrame(tick);
  if(document.hidden)return;
  const w=view.clientWidth,h=view.clientHeight;if(!w||!h)return;
  const ratio=Math.min(devicePixelRatio,2,Math.sqrt(2600000/(w*h)));if(Math.abs(renderer.getPixelRatio()-ratio)>.02)renderer.setPixelRatio(ratio);
  const size=renderer.getSize(renderSize);
  if(size.x!==w||size.y!==h){renderer.setSize(w,h,false);camera.aspect=w/h;camera.filmOffset=w>850?-3.8:0;camera.updateProjectionMatrix();if(car)frameCar();}
  const dt=Math.min(.1,(now-(lastFrame||now))/1000);lastFrame=now;
  if(now>orbitResume)controls.autoRotate=true;
  controls.update(dt);renderer.render(scene,camera);
 }
 async function load(){
  const id=VEHICLES[index].id,t=++token;loaded=false;pending=true;view.classList.add("vx-switching");buttons();const spec=VEHICLE_SPECS[id];$("spec").replaceChildren();for(const [label,value,max,unit] of [["TOP SPEED",spec.speed,320,"km/h"],["DRIVE FORCE",spec.force,15000,"N"],["WEIGHT",spec.mass,2450,"kg"]]){const el=document.createElement("div");el.dataset.stat="";el.innerHTML=`<span>${label}<strong>${value} ${unit}</strong></span><i><b style="width:${Math.min(100,value/max*100)}%"></b></i>`;$("spec").append(el);}$("status").textContent="Loading vehicle...";
  try{if(!renderer)init();if(visible&&!frame)tick();const next=await loadVehicle(id);if(t!==token){disposeVehicle(next);return;}if(car)disposeVehicle(car);car=next;scene.add(car.root);frameCar();loaded=true;$("name").textContent=name(id);$("status").textContent="";if(!locked&&selected!==id)onSelect(id);window.dispatchEvent(new Event("vx:preview-ready"));}catch(e){if(t===token){$("status").textContent="Vehicle preview failed: "+e.message+" — retrying...";if(!selected){onSelect(id);window.dispatchEvent(new Event("vx:preview-ready"));}setTimeout(()=>{if(t===token&&!loaded&&visible)load();},2500);}}finally{if(t===token){pending=false;view.classList.remove("vx-switching");}buttons();}
 }
 function move(n){if(locked||pending)return;index=(index+n+VEHICLES.length)%VEHICLES.length;load();}
 $("prev").onclick=()=>move(-1);$("next").onclick=()=>move(1);
 return {name,setState(s){selected=s.selected;locked=s.locked;const was=visible;visible=s.visible;if(selected){const idx=VEHICLES.findIndex(v=>v.id===selected);if(idx>=0&&idx!==index&&!pending){index=idx;if(loaded&&car?.config.id!==selected)load();}}if(visible&&!was){if((!renderer||!loaded)&&!pending)load();if(!frame)tick();}if(!visible&&frame){cancelAnimationFrame(frame);frame=0;}lastFrame=0;buttons();}};
}
