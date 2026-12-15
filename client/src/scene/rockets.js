// Raketen der Panzerfaust im Bild. Die Flugbahn rechnet der Client mit shared/rocket.js selbst nach
// (Start und Richtung kommen vom Server, eigene Raketen sofort beim Abdrücken); die Explosion meldet der Server.
import * as THREE from 'three';
import { createRocket, rocketStep, rocketWorldHit, rocketAdvance, impactPoint } from '../../../shared/rocket.js';

const UP = new THREE.Vector3(0, 0, -1);
const BLEND = 0.18; // Sekunden: so lange gleitet das Bild von der Mündung auf die berechnete Bahn

function rocketMesh(flashMat) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 10).rotateX(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#3b4152', metalness: 0.3, roughness: 0.5 }));
  g.add(body);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.26, 12).rotateX(-Math.PI / 2).translate(0, 0, -0.37),
    new THREE.MeshStandardMaterial({ color: '#d94a2b', metalness: 0.2, roughness: 0.4 }));
  g.add(tip);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.05, 10).rotateX(Math.PI / 2).translate(0, 0, -0.18),
    new THREE.MeshBasicMaterial({ color: '#ffc94d', toneMapped: false }));
  g.add(band);
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.12, 0.14), body.material);
    fin.position.set(0, 0, 0.2);
    fin.rotation.z = (i * Math.PI) / 2;
    fin.geometry.translate(0, 0.08, 0);
    g.add(fin);
  }
  const flame = new THREE.Sprite(flashMat);
  flame.position.set(0, 0, 0.36);
  flame.scale.setScalar(0.7);
  g.add(flame);
  g.userData.flame = flame;
  g.scale.setScalar(1.4); // etwas größer als echt, damit man sie im Flug erkennt
  return g;
}

export class RocketView {
  constructor(scene, effects) {
    this.scene = scene;
    this.effects = effects;
    this.list = []; // { id, owner, sim, mesh, offset, smokeT, stopped }
    this.pool = [];
    this.dir = new THREE.Vector3();
  }

  // id = null für eine eigene, vorhergesagte Rakete (bekommt ihre ID mit der Bestätigung des Servers)
  launch(id, owner, origin, dir, range, muzzle = null) {
    const sim = createRocket(id, owner, 0, origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, range);
    const mesh = this.pool.pop() || rocketMesh(this.effects.flashMat);
    const offset = muzzle ? new THREE.Vector3(muzzle.x - origin.x, muzzle.y - origin.y, muzzle.z - origin.z) : new THREE.Vector3();
    const r = { id, owner, sim, mesh, offset, smokeT: 0, stopped: false, ttl: Infinity };
    this.place(r);
    this.scene.add(mesh);
    this.list.push(r);
    this.effects.smoke(muzzle || origin, '#e9e2d6', 0.9, 0.8, 0.6, 0.5);
    return r;
  }

  // Eigene Raketen: die älteste noch unbestätigte bekommt die ID des Servers
  confirm(owner, id) {
    if (this.list.some((r) => r.id === id)) return true;
    const r = this.list.find((x) => x.owner === owner && x.id === null);
    if (!r) return false;
    r.id = id;
    return true;
  }

  // Explosion: Rakete entfernen. Liefert true, wenn sie bekannt war.
  remove(id) {
    const i = this.list.findIndex((r) => r.id === id);
    if (i < 0) return false;
    this.release(this.list[i]);
    this.list.splice(i, 1);
    return true;
  }

  release(r) {
    r.mesh.removeFromParent();
    if (this.pool.length < 16) this.pool.push(r.mesh);
  }

  place(r) {
    const k = Math.max(0, 1 - r.sim.age / BLEND);
    r.mesh.position.set(r.sim.x + r.offset.x * k, r.sim.y + r.offset.y * k, r.sim.z + r.offset.z * k);
    this.dir.set(r.sim.vx, r.sim.vy, r.sim.vz).normalize();
    r.mesh.quaternion.setFromUnitVectors(UP, this.dir);
  }

  update(dt, world) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const r = this.list[i];
      if (!r.stopped) {
        const seg = rocketStep(r.sim, dt);
        const t = world ? rocketWorldHit(world, r.sim, seg) : Infinity;
        if (t <= seg.len) {
          // An der Wand anhalten und auf die Explosion vom Server warten (höchstens kurz)
          const at = impactPoint(r.sim, seg, t);
          Object.assign(r.sim, at);
          r.stopped = true;
          r.ttl = 0.6;
        } else {
          rocketAdvance(r.sim, seg, dt);
          if (r.sim.age > r.sim.life + 0.6) r.ttl = 0;
        }
      } else {
        r.ttl -= dt;
      }
      if (r.ttl <= 0) {
        this.release(r);
        this.list.splice(i, 1);
        continue;
      }
      this.place(r);
      const flame = r.mesh.userData.flame;
      flame.scale.setScalar(0.55 + Math.random() * 0.35);
      r.smokeT -= dt;
      if (r.smokeT <= 0 && !r.stopped) {
        r.smokeT = 0.03;
        this.effects.smoke(r.mesh.position, '#ece6dc', 0.55, 0.9, 0.25, 0.08);
      }
    }
  }

  clear() {
    for (const r of this.list) this.release(r);
    this.list.length = 0;
  }
}
