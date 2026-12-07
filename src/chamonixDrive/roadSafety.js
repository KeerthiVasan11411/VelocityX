import * as T from 'three';
export function installRoadSafety(scene) {
 const pairs = [[[31.9680,34.0116,919.1539],[53.7520,33.8677,979.9970]],[[264.0180,33.8880,1130.8640],[292.4,33.8810,1152.8]]];
 const materials=[0xc62828,0xf5f5f5].map(color=>new T.MeshStandardMaterial({color,roughness:.85}));
 for (const [i,[a,b]] of pairs.entries()) {
  const start=new T.Vector3(...a),end=new T.Vector3(...b),delta=end.clone().sub(start);
  const length=Math.hypot(delta.x,delta.z);
  const group=new T.Group();group.name='VX_BRANCH_CLOSURE_'+(i+1);
  group.position.copy(start).add(end).multiplyScalar(.5);
  group.rotation.y=-Math.atan2(delta.z,delta.x);
  const count=Math.ceil(length/2),width=length/count;
  for(let j=0;j<count;j++){
   const block=new T.Mesh(new T.BoxGeometry(width,1.5,.6),materials[j%2]);
   block.position.set(-length/2+width*(j+.5),.65,0);
   block.userData.chamonixCollider=true;group.add(block);
  }
  scene.add(group);group.updateMatrixWorld(true);
 }
}
