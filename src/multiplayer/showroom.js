import * as T from "three";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {RoomEnvironment} from "three/addons/environments/RoomEnvironment.js";
import {VEHICLES,loadVehicle,disposeVehicle} from "../vehicles/vehicleLoader.js";
import {VEHICLE_SPECS} from "../vehicles/vehicleConfig.js";
export function installShowroom(host,onSelect){
 host.innerHTML=`<div data-view></div><div data-ui><div data-info><small>VEHICLE / SPECIFICATIONS</small><strong data-name></strong><div data-spec></div><div data-status></div></div><div data-bottom><small>MY COLLECTION / 09 VEHICLES</small><div data-strip></div><div data-actions><button data-prev> &lt; </button><button data-next> &gt; </button><small>DRAG TO ROTATE / SCROLL TO ZOOM</small><button data-confirm>SELECT VEHICLE</button></div></div></div>`;
 const $=s=>host.querySelector("[data-"+s+"]"),view=$("view");
 let lastFrame=0,orbitResume=0;let pending=false;let index=0,car=null,renderer,scene,camera,controls,frame=0,token=0,loaded=false,visible=false,locked=false,selected=null;
 const name=id=>VEHICLES.find(v=>v.id===id)?.name??"No vehicle";
 const strip=$("strip");VEHICLES.forEach((v,i)=>{const b=document.createElement("button");const img=document.createElement("img");img.hidden=true;img.alt="";b.append(img,document.createTextNode(String(i+1).padStart(2,"0")+" / "+v.name));b.title=v.name;b.setAttribute("aria-label",v.name);b.onclick=()=>{if(!locked&&index!==i){index=i;load();}};strip.append(b);});
 function buttons(){Array.from(strip.children).forEach((b,i)=>{b.disabled=locked||pending;b.classList.toggle("active",i===index);}); $("prev").disabled=$("next").disabled=locked||pending; $("confirm").disabled=locked||!loaded||selected===VEHICLES[index].id; $("confirm").textContent=selected===VEHICLES[index].id?"SELECTED":"SELECT VEHICLE"; }
 function init(){
  renderer=new T.WebGLRenderer({antialias:false,alpha:true,powerPreference:"high-performance"});renderer.setPixelRatio(Math.min(devicePixelRatio,1));renderer.toneMapping=T.NeutralToneMapping;renderer.shadowMap.enabled=false;renderer.shadowMap.type=T.PCFSoftShadowMap;view.append(renderer.domElement);renderer.domElement.style.cssText="position:static;width:100%;height:100%;display:block;touch-action:none";
  scene=new T.Scene();scene.background=null;camera=new T.PerspectiveCamera(40,1,.05,100);
  const pm=new T.PMREMGenerator(renderer),env=new RoomEnvironment();scene.environment=pm.fromScene(env).texture;env.dispose();pm.dispose();
  scene.add(new T.HemisphereLight(0xffffff,0x8899aa,2));const sun=new T.DirectionalLight(0xffffff,3);sun.position.set(5,8,4);sun.castShadow=false;sun.shadow.mapSize.set(1024,1024);sun.shadow.camera.left=-8;sun.shadow.camera.right=8;sun.shadow.camera.top=8;sun.shadow.camera.bottom=-8;sun.shadow.normalBias=.025;scene.add(sun);
  const shadowCanvas=document.createElement("canvas");shadowCanvas.width=shadowCanvas.height=64;
  const ctx=shadowCanvas.getContext("2d"),g=ctx.createRadialGradient(32,32,2,32,32,32);g.addColorStop(0,"rgba(0,0,0,.65)");g.addColorStop(1,"rgba(0,0,0,0)");ctx.fillStyle=g;ctx.fillRect(0,0,64,64);
  const shadow=new T.Mesh(new T.PlaneGeometry(7,7),new T.MeshBasicMaterial({map:new T.CanvasTexture(shadowCanvas),transparent:true,depthWrite:false}));shadow.rotation.x=-Math.PI/2;shadow.position.y=-.02;scene.add(shadow);
  const rim=new T.DirectionalLight(0xb8dfff,1.2);rim.position.set(-4,3,-5);scene.add(rim);
  controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.enablePan=false;controls.autoRotate=true;controls.autoRotateSpeed=1.2;controls.maxPolarAngle=Math.PI*.49;controls.minPolarAngle=.65;
  controls.addEventListener("start",()=>{controls.autoRotate=false;orbitResume=Infinity;});
  controls.addEventListener("end",()=>{orbitResume=performance.now()+3500;});
 }
 const renderSize=new T.Vector2();
 function tick(now=performance.now()){
  frame=0;if(!visible||!renderer)return;
  frame=requestAnimationFrame(tick);
  if(document.hidden)return;
  const w=view.clientWidth,h=view.clientHeight;if(!w||!h)return;
  const ratio=Math.min(1,Math.sqrt(350000/(w*h)));if(Math.abs(renderer.getPixelRatio()-ratio)>.02)renderer.setPixelRatio(ratio);
  const size=renderer.getSize(renderSize);
  if(size.x!==w||size.y!==h){renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}
  const dt=Math.min(.1,(now-(lastFrame||now))/1000);lastFrame=now;
  if(now>orbitResume)controls.autoRotate=true;
  controls.update(dt);renderer.render(scene,camera);
 }
 async function load(){
  const id=VEHICLES[index].id,t=++token;loaded=false;pending=true;view.classList.add("vx-switching");buttons();$("name").textContent=name(id)+" · "+(index+1)+"/"+VEHICLES.length;const spec=VEHICLE_SPECS[id];$("spec").replaceChildren();for(const [label,value,max,unit] of [["TOP SPEED",spec.speed,320,"km/h"],["DRIVE FORCE",spec.force,15000,"N"],["WEIGHT",spec.mass,2450,"kg"]]){const el=document.createElement("div");el.dataset.stat="";el.innerHTML=`<span>${label}<strong>${value} ${unit}</strong></span><i><b style="width:${Math.min(100,value/max*100)}%"></b></i>`;$("spec").append(el);}$("status").textContent="Loading vehicle...";
  try{if(!renderer)init();if(visible&&!frame)tick();const next=await loadVehicle(id);if(t!==token){disposeVehicle(next);return;}if(car)disposeVehicle(car);car=next;scene.add(car.root);const d=Math.max(car.size.x,car.size.y,car.size.z);controls.target.set(0,car.size.y*.5,0);camera.position.copy(controls.target).add(new T.Vector3(d*.72,d*.24,d*.88));controls.minDistance=d*.85;controls.maxDistance=d*3;controls.update();loaded=true;$("status").textContent="";window.dispatchEvent(new Event("vx:preview-ready"));}catch(e){if(t===token)$("status").textContent="Vehicle preview failed: "+e.message;}finally{if(t===token){pending=false;view.classList.remove("vx-switching");}buttons();}
 }
 function move(n){if(locked||pending)return;index=(index+n+VEHICLES.length)%VEHICLES.length;load();}
 $("prev").onclick=()=>move(-1);$("next").onclick=()=>move(1);$("confirm").onclick=()=>{if(loaded&&!locked)onSelect(VEHICLES[index].id);};
 return {name,setState(s){selected=s.selected;locked=s.locked;const was=visible;visible=s.visible;if(visible&&!was){if((!renderer||!loaded)&&!pending)load();if(!frame)tick();}if(!visible&&frame){cancelAnimationFrame(frame);frame=0;}buttons();}};
}
