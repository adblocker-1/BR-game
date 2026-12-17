// Prozedurale Fahrzeugmodelle (Auto und Motorrad) im Toon-Stil der Stadtautos.
// Vorn ist −Z (wie bei den Figuren): root.rotation.y = Fahrtrichtung h.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mesh, canvasTexture, darken } from './toon.js';
import { groundHeight } from '../../../shared/world.js';
import { vehicleStats } from '../../../shared/vehicles.js';

const CAR_COLORS = ['#e94f4f', '#3a7ca5', '#f2c230', '#f4f1ea', '#5c946e', '#8a5cc2', '#f08a24', '#2f3a48'];
const MOTO_COLORS = ['#e94f4f', '#2f6fd6', '#2b2b31', '#f2c230', '#3fae6a', '#f08a24'];
const LINE = 0.012;

// Geometrien und Leuchtmaterialien werden von allen Fahrzeugen geteilt (nicht einzeln freigeben)
const cache = new Map();
function shared(key, make) {
  let g = cache.get(key);
  if (!g) {
    g = make();
    g.userData.shared = true; // disposeObject() lässt geteilte Geometrien und Materialien stehen
    cache.set(key, g);
  }
  return g;
}
const rbox = (w, h, d, r = 0.08) => shared(`rb${w},${h},${d},${r}`, () => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2)));
const box = (w, h, d) => shared(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
const cyl = (r1, r2, h, s = 14) => shared(`c${r1},${r2},${h},${s}`, () => new THREE.CylinderGeometry(r1, r2, h, s));
const glow = (color) => shared(`glow${color}`, () => new THREE.MeshBasicMaterial({ color }));
// Getönte Scheiben: man sieht die Insassen gedämpft (opacity = Deckkraft; verwüstet trüber)
export const GLASS_OPACITY = 0.55;
export const GLASS_OPACITY_DAMAGED = 0.62;
const glass = (damaged) => shared(`glass${damaged}`, () => new THREE.MeshPhongMaterial({
  color: damaged ? '#4a5560' : '#2f4a63', specular: '#d8ecff', shininess: 90,
  transparent: true, opacity: damaged ? GLASS_OPACITY_DAMAGED : GLASS_OPACITY, depthWrite: false,
}));
// Sitzhöhe der Figuren (Wurzel der Figur über dem Fahrzeugboden) je Typ, beim Hinauslehnen weiter außen und höher
const SEAT_Y = { car: 0.42, moto: 0.74 };
const MOTO_PILLION_Y = 0.8;
const LEAN_OUT = { side: 0.95, y: 0.74 };
const shadowMaterial = () => shared('shadow', () => {
  const map = canvasTexture(64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 32);
    g.addColorStop(0, '#25184b');
    g.addColorStop(1, '#25184b00');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });
  return new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity: 0.5 });
});

function add(parent, geometry, color, x, y, z, opts = {}) {
  const m = color && color.isMaterial
    ? Object.assign(new THREE.Mesh(geometry, color), { castShadow: false })
    : mesh(geometry, color, { outline: opts.outline ?? LINE, cast: opts.cast ?? true });
  m.position.set(x, y, z);
  if (opts.rx) m.rotation.x = opts.rx;
  if (opts.rz) m.rotation.z = opts.rz;
  if (opts.ry) m.rotation.y = opts.ry;
  parent.add(m);
  return m;
}

const speed = (s) => s.speed || 0;

// Rad: Reifen mit Felge, dreht sich um die x-Achse (Rollen)
function wheel(parent, r, w, x, y, z) {
  const pivot = new THREE.Group(); // Lenkung (y)
  pivot.position.set(x, y, z);
  parent.add(pivot);
  const roll = new THREE.Group(); // Rollen (x)
  pivot.add(roll);
  add(roll, cyl(r, r, w, 16), '#1d1e22', 0, 0, 0, { rz: Math.PI / 2 });
  add(roll, cyl(r * 0.55, r * 0.55, w + 0.02, 10), '#c9ced6', 0, 0, 0, { rz: Math.PI / 2, outline: 0 });
  // Speiche, damit man das Drehen sieht
  add(roll, box(w + 0.03, r * 1.5, 0.06), '#8d939c', 0, 0, 0, { outline: 0, cast: false });
  return { pivot, roll };
}

export class VehicleModel {
  // damaged: verwüstete Karte (Tokio) – Lack verrußt, Scheibe gesprungen, Beulen, fehlende Teile (fährt normal)
  constructor(type, id = 0, { damaged = false, world = null } = {}) {
    this.type = type;
    this.damaged = damaged;
    this.world = world; // für die Neigung mit dem Gelände (ohne Welt bleibt das Fahrzeug waagerecht)
    this.root = new THREE.Group();
    this.tilt = new THREE.Group(); // Neigung mit dem Gelände bzw. der Flugbahn (mit Rädern)
    this.body = new THREE.Group(); // Karosserie (wankt, nickt, federt)
    this.root.add(this.tilt);
    this.tilt.add(this.body);
    this.tiltX = 0;
    this.tiltZ = 0;
    this.squash = 0; // Einfedern nach der Landung (m)
    this.squashV = 0;
    this.wheels = [];
    this.steerers = [];
    this.spin = 0;
    this.lean = 0;
    this.pitch = 0;
    this.color = type === 'moto' ? MOTO_COLORS[id % MOTO_COLORS.length] : CAR_COLORS[(id * 3) % CAR_COLORS.length];
    if (damaged) this.color = darken(this.color, 0.5);
    if (type === 'moto') this.buildMoto();
    else this.buildCar();
    if (damaged) this.addDamage(id);
    this.shadow = new THREE.Mesh(shared('shadowGeo', () => new THREE.PlaneGeometry(1, 1)), shadowMaterial());
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.scale.set(type === 'moto' ? 1.1 : 2.5, type === 'moto' ? 2.4 : 5, 1);
    this.shadow.position.y = 0.03;
    this.root.add(this.shadow);
  }

  buildCar() {
    const b = this.body;
    const c = this.color;
    // Unterbau, Motorhaube, Kofferraum
    add(b, rbox(1.8, 0.62, 4.2, 0.16), c, 0, 0.62, 0);
    add(b, rbox(1.84, 0.16, 4.24, 0.06), darken(c, 0.35), 0, 0.36, 0, { outline: 0 });
    // Innenraum: dunkler Boden, Sitzlehnen je Platz, Armaturenbrett mit Lenkrad (sichtbar durch die Scheiben)
    add(b, box(1.56, 0.02, 2.0), '#26282d', 0, 0.94, 0.2, { outline: 0, cast: false });
    for (const S of vehicleStats('car').seats) add(b, rbox(0.5, 0.48, 0.12, 0.04), '#2b2e35', S.b, 1.15, -S.a + 0.36, { outline: 0, cast: false });
    add(b, rbox(1.5, 0.2, 0.3, 0.05), '#24262b', 0, 1.02, -0.68, { outline: 0, cast: false });
    add(b, shared('wheelRing', () => new THREE.TorusGeometry(0.17, 0.025, 6, 16)), '#1b1c20', vehicleStats('car').seats[0].b, 1.12, -0.42, { outline: 0, cast: false, rx: -0.5 });
    // Fahrgastzelle aus getöntem Glas, darüber das Dach
    add(b, rbox(1.62, 0.56, 2.1, 0.12), glass(this.damaged), 0, 1.16, 0.2);
    add(b, rbox(1.66, 0.1, 1.96, 0.05), c, 0, 1.48, 0.22);
    // Fenstersäulen in Wagenfarbe (nur an den Seiten, Front- und Heckscheibe bleiben frei)
    for (const z of [-0.8, 0.2, 1.18]) for (const sx of [-1, 1]) add(b, box(0.06, 0.5, 0.14), c, sx * 0.81, 1.17, z, { outline: 0 });
    // Scheibenrahmen vorn und hinten
    add(b, box(1.5, 0.07, 0.06), c, 0, 0.92, -0.86, { outline: 0 });
    add(b, box(1.5, 0.07, 0.06), c, 0, 0.92, 1.26, { outline: 0 });
    // Stoßstangen
    add(b, rbox(1.86, 0.22, 0.2, 0.06), '#3b3f46', 0, 0.42, -2.08);
    add(b, rbox(1.86, 0.22, 0.2, 0.06), '#3b3f46', 0, 0.42, 2.08);
    // Scheinwerfer vorn, Rücklichter hinten
    for (const s of [-1, 1]) {
      add(b, box(0.38, 0.14, 0.04), glow('#fff3c4'), s * 0.62, 0.72, -2.11);
      add(b, box(0.34, 0.12, 0.04), glow('#ff3b30'), s * 0.64, 0.74, 2.11);
    }
    // Nummernschild
    add(b, box(0.5, 0.14, 0.02), glow('#f6f1df'), 0, 0.52, 2.2);
    // Räder (vorn lenkbar)
    for (const [x, z] of [[-0.9, -1.32], [0.9, -1.32], [-0.9, 1.32], [0.9, 1.32]]) {
      const w = wheel(this.tilt, 0.36, 0.26, x, 0.36, z);
      this.wheels.push(w);
      if (z < 0) this.steerers.push(w.pivot);
    }
    this.wheelRadius = 0.36;
  }

  addDamage(id) {
    const b = this.body;
    const soot = '#2c2420', rust = '#7a4a2c';
    if (this.type === 'moto') {
      add(b, box(0.3, 0.02, 0.3), soot, 0, 0.98, -0.18, { outline: 0, cast: false, rz: 0.2 });
      add(b, box(0.2, 0.02, 0.2), rust, 0.1, 0.94, 0.72, { outline: 0, cast: false });
      return;
    }
    // Rußflecken und Rost auf Haube, Dach und Seiten
    add(b, box(1.2, 0.02, 1.1), soot, 0.15, 0.94, -1.35, { outline: 0, cast: false, ry: 0.3 });
    add(b, box(0.8, 0.02, 0.7), rust, -0.3, 1.54, 0.4, { outline: 0, cast: false, ry: -0.4 });
    for (const sx of [-1, 1]) {
      add(b, box(0.02, 0.35, 1.2), id % 2 ? soot : rust, sx * 0.91, 0.62, sx * 0.8, { outline: 0, cast: false });
    }
    // Beule: eingedrückte Haubenecke, gesprungene Frontscheibe
    add(b, rbox(0.8, 0.14, 0.9, 0.04), darken(this.color, 0.2), (id % 2 ? 1 : -1) * 0.48, 0.9, -1.55, { rz: (id % 2 ? 1 : -1) * 0.25, rx: 0.15 });
    add(b, box(1.3, 0.02, 0.5), '#cfd8de', 0, 1.2, -0.82, { outline: 0, cast: false, rx: -0.95, rz: 0.12 });
    add(b, box(0.02, 0.5, 0.4), '#cfd8de', 0.3, 1.18, -0.8, { outline: 0, cast: false, rz: 0.6, rx: -0.3 });
    // Heck: Kofferraumdeckel aufgesprungen, Rücklicht kaputt, Ruß am Heck und auf dem Dach
    add(b, rbox(1.6, 0.1, 0.8, 0.04), darken(this.color, 0.15), 0, 1.08, 1.75, { rx: -0.45 });
    add(b, box(0.36, 0.14, 0.05), '#15181c', (id % 2 ? 1 : -1) * 0.64, 0.74, 2.13, { outline: 0 });
    add(b, box(1.5, 0.3, 0.02), soot, 0, 0.62, 2.12, { outline: 0, cast: false });
    add(b, box(1.2, 0.02, 1.4), soot, -0.1, 1.55, 0.1, { outline: 0, cast: false, ry: 0.5 });
    // eine Tür fehlt (dunkle Öffnung)
    add(b, box(0.03, 0.55, 1.0), '#1b1714', (id % 2 ? -1 : 1) * 0.92, 0.78, -0.25, { outline: 0, cast: false });
    // vordere Stoßstange hängt schief, ein Scheinwerfer kaputt
    add(b, rbox(1.86, 0.22, 0.2, 0.06), '#2b2e33', 0.1, 0.3, -2.1, { rz: 0.22 });
    add(b, box(0.4, 0.16, 0.05), '#15181c', (id % 2 ? -1 : 1) * 0.62, 0.72, -2.13, { outline: 0 });
  }

  buildMoto() {
    const b = this.body;
    const c = this.color;
    // Rahmen, Tank, Sitz, Heck
    add(b, rbox(0.16, 0.3, 1.0, 0.05), '#3b3f46', 0, 0.55, 0.05);
    add(b, rbox(0.38, 0.26, 0.56, 0.1), c, 0, 0.84, -0.18);
    add(b, rbox(0.3, 0.1, 0.62, 0.05), '#26272c', 0, 0.9, 0.34);
    add(b, rbox(0.26, 0.14, 0.4, 0.06), c, 0, 0.88, 0.72);
    // Motorblock und Auspuff
    add(b, rbox(0.34, 0.3, 0.42, 0.07), '#7d838c', 0, 0.42, 0.02);
    add(b, cyl(0.055, 0.07, 0.7, 10), '#c9ced6', 0.2, 0.38, 0.45, { rx: Math.PI / 2 - 0.12 });
    add(b, box(0.14, 0.06, 0.03), glow('#ff3b30'), 0, 0.9, 0.93);
    // Gabel und Lenker lenken mit dem Vorderrad
    const fork = new THREE.Group();
    fork.position.set(0, 0, -0.68);
    b.add(fork);
    fork.rotation.x = -0.32; // Lenkkopfwinkel
    add(fork, box(0.05, 0.78, 0.05), '#c9ced6', -0.09, 0.66, 0, { outline: 0 });
    add(fork, box(0.05, 0.78, 0.05), '#c9ced6', 0.09, 0.66, 0, { outline: 0 });
    add(fork, cyl(0.025, 0.025, 0.72, 8), '#26272c', 0, 1.06, 0.02, { rz: Math.PI / 2 });
    add(fork, rbox(0.2, 0.16, 0.12, 0.05), c, 0, 0.98, -0.05);
    add(fork, box(0.12, 0.08, 0.02), glow('#fff3c4'), 0, 0.98, -0.115);
    this.steerers.push(fork);
    // Räder
    const front = wheel(fork, 0.33, 0.13, 0, 0.33, 0);
    front.pivot.rotation.x = 0.32; // Rad bleibt senkrecht
    const back = wheel(this.body, 0.33, 0.15, 0, 0.33, 0.68);
    this.wheels.push(front, back);
    this.wheelRadius = 0.33;
  }

  // Lage und Bewegung darstellen. s = { x, y, z, h, speed, steer, grounded }
  update(dt, s) {
    this.root.position.set(s.x, s.y, s.z);
    this.root.rotation.y = s.h;
    const speed = s.speed || 0;
    this.spin -= (speed / this.wheelRadius) * dt;
    for (const w of this.wheels) w.roll.rotation.x = this.spin;
    const steer = THREE.MathUtils.clamp(s.steer || 0, -1, 1);
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle ?? 0, steer * 0.42, 10, dt);
    for (const p of this.steerers) p.rotation.y = this.steerAngle;
    // Motorrad legt sich in die Kurve, Auto wankt leicht; beim Bremsen nickt die Front
    const turn = steer * Math.min(1, Math.abs(speed) / 12) * Math.sign(speed || 1);
    this.lean = THREE.MathUtils.damp(this.lean, turn * (this.type === 'moto' ? 0.42 : -0.05), 6, dt);
    const accel = (speed - (this.lastSpeed ?? speed)) / Math.max(dt, 1e-3);
    this.lastSpeed = speed;
    this.pitch = THREE.MathUtils.damp(this.pitch, THREE.MathUtils.clamp(-accel * 0.004, -0.05, 0.05), 5, dt);
    this.body.rotation.z = this.lean;
    this.body.rotation.x = this.pitch;
    this.updateTilt(dt, s);
    if (this.type === 'moto') {
      // Räder kippen mit (sie hängen am Körper bzw. an der Gabel)
      this.body.position.y = Math.abs(this.lean) * 0.08 - this.squash * 0.6;
    } else this.body.position.y = -this.squash;
    this.shadow.visible = s.grounded !== false;
    this.root.updateMatrixWorld(true);
  }

  // Am Boden: Neigung nach vorn/hinten und zur Seite aus der Bodenhöhe unter den Rädern.
  // In der Luft: Nase folgt der Flugbahn. Nach der Landung federt die Karosserie ein.
  updateTilt(dt, s) {
    const vy = dt > 1e-4 && this.lastY !== undefined ? (s.y - this.lastY) / dt : 0;
    this.lastY = s.y;
    const grounded = s.grounded !== false;
    let tx = 0;
    let tz = 0;
    if (this.world) {
      const T = vehicleStats(this.type);
      const fx = -Math.sin(s.h);
      const fz = -Math.cos(s.h);
      if (grounded) {
        const half = T.length * 0.4;
        const ref = s.y + 0.5;
        const front = groundHeight(this.world, s.x + fx * half, s.z + fz * half, ref);
        const back = groundHeight(this.world, s.x - fx * half, s.z - fz * half, ref);
        // Stufen (Bordstein) nicht als Schräge zeigen
        const dF = THREE.MathUtils.clamp(front - back, -0.6 * half * 2, 0.6 * half * 2);
        tx = Math.atan2(dF, half * 2);
        if (this.type === 'car') {
          const w = T.width * 0.5;
          const right = groundHeight(this.world, s.x - fz * w, s.z + fx * w, ref);
          const left = groundHeight(this.world, s.x + fz * w, s.z - fx * w, ref);
          tz = Math.atan2(THREE.MathUtils.clamp(right - left, -0.5, 0.5), w * 2);
        }
      } else {
        // Nase folgt der Flugbahn (gedämpft), höchstens ±25°
        tx = THREE.MathUtils.clamp(Math.atan2(vy, Math.max(4, Math.abs(speed(s)))) * 0.8, -0.45, 0.45);
        tz = this.tiltZ * 0.98;
      }
    }
    this.tiltX = THREE.MathUtils.damp(this.tiltX, tx, grounded ? 12 : 2.5, dt);
    this.tiltZ = THREE.MathUtils.damp(this.tiltZ, tz, 10, dt);
    this.tilt.rotation.set(this.tiltX, 0, this.tiltZ, 'YXZ');
    // Landung: Einfedern je nach Fallgeschwindigkeit, danach gedämpfte Feder
    if (grounded && this.airborne && this.fallSpeed > 2) {
      this.squashV = Math.min(2.2, this.fallSpeed * 0.16);
    }
    if (!grounded) this.fallSpeed = Math.max(0, -vy);
    this.airborne = !grounded;
    this.squashV += (-this.squash * 140 - this.squashV * 14) * dt;
    this.squash = THREE.MathUtils.clamp(this.squash + this.squashV * dt, -0.08, 0.16);
  }

  // Weltposition der Figur auf einem Sitzplatz (folgt Neigung und Federung der Karosserie).
  // lean: im Auto zum Schießen aus dem Fenster gelehnt (weiter außen und höher)
  seatWorld(seat, lean, out) {
    const T = vehicleStats(this.type);
    const S = T.seats[seat] || T.seats[0];
    let x = S.b;
    let y = this.type === 'moto' && seat > 0 ? MOTO_PILLION_Y : SEAT_Y[this.type];
    if (lean && this.type === 'car') {
      x = (S.b < 0 ? -1 : 1) * LEAN_OUT.side;
      y = LEAN_OUT.y;
    }
    out.set(x, y, -S.a);
    return this.body.localToWorld(out);
  }

  // Geometrien und Materialien sind geteilt bzw. zwischengespeichert: nur aus der Szene nehmen
  dispose() {
    this.root.removeFromParent();
  }
}
