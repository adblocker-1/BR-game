// Prozedurale Fahrzeugmodelle (Jeep und Motorrad) im Toon-Stil der Stadtautos.
// Vorn ist −Z (wie bei den Figuren): root.rotation.y = Fahrtrichtung h.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mesh, canvasTexture, darken } from './toon.js';
import { mergeStatic } from './merge.js';
import { groundHeight } from '../../../shared/world.js';
import { vehicleStats, hasCabin } from '../../../shared/vehicles.js';

const CAR_COLORS = ['#6b7a4a', '#c8b07a', '#e94f4f', '#3a7ca5', '#f4f1ea', '#2f3a48', '#f08a24', '#4f6b5a'];
const SPORT_COLORS = ['#e01f2b', '#f2c230', '#1f6fe0', '#f4f1ea', '#1d1f24', '#ff7a1a'];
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
// Getönte Scheiben: man sieht die Insassen gedämpft (opacity = Deckkraft)
export const GLASS_OPACITY = 0.55;
const glass = () => shared('glass', () => new THREE.MeshPhongMaterial({
  color: '#2f4a63', specular: '#d8ecff', shininess: 90,
  transparent: true, opacity: GLASS_OPACITY, depthWrite: false,
}));
// Sitzhöhe der Figuren (Wurzel der Figur über dem Fahrzeugboden) je Typ, beim Hinauslehnen weiter außen und höher
const SEAT_Y = { car: 0.9, moto: 0.74, sport: 0.17 };
const MOTO_PILLION_Y = 0.8;
// Lenkrad im Sportwagen (vor den Händen des Fahrers)
const SPORT_WHEEL = { y: 0.69, z: -0.21 };
// Gabel des Motorrads: Lage der Radachse (z) und Lenkkopfwinkel (oben zum Fahrer)
const MOTO_FORK = { z: -0.86, rake: 0.32 };
// Größter Lenkeinschlag des Motorradlenkers (rad): weiter kommt die äußere Hand des Fahrers nicht mit
const MOTO_STEER = 0.2;
// Lenkergriffe in Fahrzeuglage (y hoch, z nach hinten, w = halbe Breite): dort liegen die Hände des Fahrers
export const MOTO_GRIP = { y: 1.22, z: -0.37, w: 0.27 };
// Griffpunkt im (gedrehten) Gabelsystem
function gripLocal() {
  const wy = MOTO_GRIP.y, wz = MOTO_GRIP.z - MOTO_FORK.z;
  const c = Math.cos(MOTO_FORK.rake), s = Math.sin(MOTO_FORK.rake);
  return new THREE.Vector3(0, wy * c + wz * s, -wy * s + wz * c);
}
// Lenkrad: Radius des Kranzes, Lenkradumdrehung je Radeinschlag, Griffpunkte der Hände (Winkel von oben, „zehn
// vor zwei“)
const WHEEL_R = 0.17;
const WHEEL_TURN = 1.8;
const WHEEL_HOLD = 1.0;
const LEAN_OUT = { side: 0.6, roll: 0.75 }; // Hüfte bleibt im Wagen, Oberkörper kippt aus dem Fenster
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
// style: 'tread' = Geländereifen mit Stollen, 'sport' = flacher Reifen, schwarze Felge mit fünf Speichen und
// roter Bremssattel (steht still), sonst einfache Felge
function wheel(parent, r, w, x, y, z, style = '') {
  const pivot = new THREE.Group(); // Lenkung (y)
  pivot.position.set(x, y, z);
  parent.add(pivot);
  const roll = new THREE.Group(); // Rollen (x)
  pivot.add(roll);
  add(roll, cyl(r, r, w, 18), '#1d1e22', 0, 0, 0, { rz: Math.PI / 2 });
  if (style === 'sport') {
    const side = x < 0 ? -1 : 1;
    add(roll, cyl(r * 0.74, r * 0.74, w + 0.01, 18), '#2b2d33', 0, 0, 0, { rz: Math.PI / 2, outline: 0 });
    for (let i = 0; i < 5; i++) {
      const t = (i / 5) * Math.PI * 2;
      add(roll, box(0.03, r * 0.62, 0.06), '#d3d8df', side * (w / 2 + 0.01), Math.cos(t) * r * 0.36, Math.sin(t) * r * 0.36, { outline: 0, cast: false, rx: t });
    }
    add(roll, cyl(0.06, 0.06, w + 0.04, 8), '#d3d8df', 0, 0, 0, { rz: Math.PI / 2, outline: 0 });
    add(pivot, box(0.06, 0.16, 0.12), '#d4252c', side * (w / 2 - 0.02), r * 0.42, r * 0.25, { outline: 0, cast: false, rx: 0.5 });
    return { pivot, roll };
  }
  add(roll, cyl(r * 0.55, r * 0.55, w + 0.02, 10), '#c9ced6', 0, 0, 0, { rz: Math.PI / 2, outline: 0 });
  // Speiche, damit man das Drehen sieht
  add(roll, box(w + 0.03, r * 1.5, 0.06), '#8d939c', 0, 0, 0, { outline: 0, cast: false });
  // Stollen auf der Lauffläche (Geländereifen)
  if (style === 'tread' || style === true) {
    for (let i = 0; i < 10; i++) {
      const t = (i / 10) * Math.PI * 2;
      add(roll, box(w * 0.86, 0.035, 0.09), '#2a2b30', 0, Math.cos(t) * (r - 0.005), Math.sin(t) * (r - 0.005), { outline: 0, cast: false, rx: -t });
    }
  }
  return { pivot, roll };
}

// Auspuffflammen des Sportwagens: zwei gekreuzte Flächen mit gemalter Flammenzunge (Spitze nach hinten),
// davor ein leuchtender Glutpunkt am Endrohr
const flameTex = () => shared('flameTex', () => canvasTexture(64, 160, (ctx, w, h) => {
  ctx.filter = 'blur(3px)';
  const tongue = (color, wf, len) => {
    ctx.beginPath();
    ctx.moveTo(w / 2, h * (1 - len));
    ctx.bezierCurveTo(w / 2 + w * wf * 0.35, h * (1 - len * 0.6), w / 2 + w * wf, h * 0.86, w / 2, h - 4);
    ctx.bezierCurveTo(w / 2 - w * wf, h * 0.86, w / 2 - w * wf * 0.35, h * (1 - len * 0.6), w / 2, h * (1 - len));
    ctx.fillStyle = color;
    ctx.fill();
  };
  tongue('rgba(255,60,10,0.85)', 0.44, 0.95);
  tongue('rgba(255,150,30,0.95)', 0.32, 0.72);
  tongue('rgba(255,236,160,1)', 0.2, 0.45);
  tongue('rgba(255,255,255,1)', 0.1, 0.22);
}));
const flameGeo = () => shared('flameGeo', () => {
  const a = new THREE.PlaneGeometry(0.34, 1);
  a.translate(0, 0.5, 0);
  a.rotateX(Math.PI / 2);
  const b2 = a.clone();
  b2.rotateZ(Math.PI / 2);
  const g = new THREE.BufferGeometry();
  const pos = [...a.attributes.position.array, ...b2.attributes.position.array];
  const uv = [...a.attributes.uv.array, ...b2.attributes.uv.array];
  const idx = [...a.index.array, ...[...b2.index.array].map((i) => i + 4)];
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
});
const flameMat = () => shared('flameMat', () => new THREE.MeshBasicMaterial({
  map: flameTex(), transparent: true, depthWrite: false, side: THREE.DoubleSide,
}));
const emberMat = () => shared('emberMat', () => new THREE.SpriteMaterial({
  map: canvasTexture(64, 64, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,250,220,1)');
    g.addColorStop(0.35, 'rgba(255,170,60,0.9)');
    g.addColorStop(1, 'rgba(255,80,20,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }),
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
}));
// Auspuffenden des Sportwagens (Fahrzeugsystem, hinten ist +z)
const SPORT_EXHAUST = [{ x: -0.24, y: 0.3, z: 2.26 }, { x: 0.24, y: 0.3, z: 2.26 }];
// ab diesem Anteil der Höchstgeschwindigkeit schlagen Flammen aus dem Auspuff
export const FLAME_SPEED = 0.95;

export class VehicleModel {
  // Fahrbare Fahrzeuge sind immer heil, auch im verwüsteten Tokio
  constructor(type, id = 0, { world = null } = {}) {
    this.type = type;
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
    this.color = type === 'moto' ? MOTO_COLORS[id % MOTO_COLORS.length]
      : type === 'sport' ? SPORT_COLORS[id % SPORT_COLORS.length] : CAR_COLORS[(id * 3) % CAR_COLORS.length];
    if (type === 'moto') this.buildMoto();
    else if (type === 'sport') this.buildSport();
    else this.buildCar();
    // Starre Teile je Material zusammenfassen (Karosserie, Gabel, Räder): ein Bruchteil der Zeichenaufrufe
    mergeStatic(this.body, { cacheKey: 'vehicle' });
    for (const p of this.steerers) mergeStatic(p, { cacheKey: 'vehicle' });
    for (const w of this.wheels) mergeStatic(w.roll, { cacheKey: 'vehicle' });
    this.shadow = new THREE.Mesh(shared('shadowGeo', () => new THREE.PlaneGeometry(1, 1)), shadowMaterial());
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.scale.set(type === 'moto' ? 1.1 : 2.4, type === 'moto' ? 2.4 : 5, 1);
    this.shadow.position.y = 0.03;
    this.root.add(this.shadow);
  }

  // Geländewagen (Jeep): kantige Wanne mit flacher Haube, Schlitzgrill und Rundscheinwerfern, große
  // Stollenreifen unter Kotflügelverbreiterungen, steile Frontscheibe, Hardtop mit getönten Seitenscheiben,
  // Reserverad am Heck. Innenraum (Boden, Sitzlehnen, Armaturenbrett, Lenkrad) sieht man durch die Scheiben.
  buildCar() {
    const b = this.body;
    const c = this.color;
    const dark = '#2b2d32', steel = '#3d4148';
    const seats = vehicleStats('car').seats;
    // Leiterrahmen, Wanne, Motorhaube, Trittbretter
    add(b, box(1.5, 0.18, 3.9), '#1f2024', 0, 0.62, 0, { outline: 0 });
    // Wanne hohl (Seitenwände, Heck, Spritzwand, Bodenblech): von oben sieht man in den Fußraum
    for (const sx of [-1, 1]) add(b, rbox(0.08, 0.74, 3.02, 0.03), c, sx * 0.84, 0.93, 0.45);
    add(b, rbox(1.76, 0.74, 0.08, 0.03), c, 0, 0.93, 1.92);
    add(b, box(1.68, 0.74, 0.08), c, 0, 0.93, -1.02, { outline: 0 });
    add(b, box(1.76, 0.05, 3.02), '#1f2024', 0, 0.585, 0.45, { outline: 0 });
    add(b, rbox(1.62, 0.5, 1.2, 0.06), c, 0, 1.03, -1.6);
    add(b, box(1.0, 0.03, 0.9), darken(c, 0.12), 0, 1.29, -1.55, { outline: 0, cast: false }); // Haubenmitte
    for (const sx of [-1, 1]) add(b, box(0.2, 0.06, 1.3), dark, sx * 0.94, 0.68, 0.1, { outline: 0 });
    // Grill mit sieben Schlitzen, runde Scheinwerfer, Blinker
    add(b, box(1.2, 0.42, 0.04), dark, 0, 1.0, -2.21, { outline: 0 });
    for (let i = -3; i <= 3; i++) add(b, box(0.07, 0.34, 0.02), '#121316', i * 0.12, 1.0, -2.235, { outline: 0, cast: false });
    for (const sx of [-1, 1]) {
      add(b, cyl(0.13, 0.13, 0.06, 14), steel, sx * 0.63, 1.04, -2.21, { rx: Math.PI / 2, outline: 0 });
      add(b, cyl(0.1, 0.1, 0.02, 14), glow('#fff3c4'), sx * 0.63, 1.04, -2.245, { rx: Math.PI / 2 });
      add(b, box(0.12, 0.06, 0.03), glow('#ffb347'), sx * 0.66, 0.86, -2.215);
    }
    // Kotflügelverbreiterungen über allen Rädern
    for (const z of [-1.38, 1.32]) for (const sx of [-1, 1]) add(b, rbox(0.24, 0.12, 1.1, 0.04), dark, sx * 0.88, 0.94, z);
    // Innenraum: Boden, Sitze (Polster, Lehne, Kopfstütze) unter den Figuren, Armaturenbrett, Lenkrad vor dem Fahrer
    add(b, box(1.6, 0.02, 2.86), '#26282d', 0, 0.62, 0.45, { outline: 0, cast: false });
    add(b, box(0.26, 0.3, 0.7), '#1f2125', 0, 0.78, -0.3, { outline: 0, cast: false }); // Mittelkonsole
    for (const S of seats) {
      const z = -S.a;
      add(b, box(0.4, 0.24, 0.36), '#1d1f23', S.b, 0.74, z - 0.1, { outline: 0, cast: false });
      add(b, rbox(0.52, 0.14, 0.52, 0.05), '#3a3d45', S.b, 0.92, z - 0.12, { outline: 0, cast: false });
      add(b, rbox(0.52, 0.62, 0.13, 0.05), '#3a3d45', S.b, 1.27, z + 0.2, { outline: 0, cast: false, rx: 0.12 });
      add(b, rbox(0.3, 0.16, 0.1, 0.04), '#2f3239', S.b, 1.68, z + 0.25, { outline: 0, cast: false, rx: 0.12 });
    }
    add(b, rbox(1.56, 0.24, 0.3, 0.05), '#24262b', 0, 1.36, -0.8, { outline: 0, cast: false });
    add(b, cyl(0.03, 0.03, 0.3, 6), '#1b1c20', seats[0].b, 1.38, -0.57, { outline: 0, cast: false, rx: 1.0 });
    this.buildSteeringWheel(seats[0].b, 1.45, -0.45, -0.5);
    // Türen: innen Verkleidung mit Armlehne und Griff, außen Fugen, Griffe, Scharniere, Spiegel
    const seam = '#1a1b1e';
    for (const sx of [-1, 1]) {
      for (const [z0, z1] of [[-0.93, 0.35], [0.39, 1.12]]) {
        add(b, box(0.02, 0.5, z1 - z0 - 0.04), '#4a4d55', sx * 0.79, 1.02, (z0 + z1) / 2, { outline: 0, cast: false });
        add(b, box(0.07, 0.05, 0.4), '#2a2c31', sx * 0.76, 1.12, (z0 + z1) / 2 + 0.05, { outline: 0, cast: false });
        add(b, box(0.03, 0.04, 0.12), '#8d939c', sx * 0.775, 1.2, z1 - 0.16, { outline: 0, cast: false });
        add(b, box(0.04, 0.05, 0.16), dark, sx * 0.9, 1.18, z1 - 0.17, { outline: 0 });
        for (const y of [0.84, 1.16]) add(b, box(0.04, 0.08, 0.06), dark, sx * 0.9, y, z0 + 0.05, { outline: 0 });
      }
      add(b, box(0.012, 0.58, 0.02), seam, sx * 0.885, 1.0, -0.93, { outline: 0, cast: false });
      add(b, box(0.012, 0.58, 0.02), seam, sx * 0.885, 1.0, 0.37, { outline: 0, cast: false });
      add(b, box(0.012, 0.02, 1.3), seam, sx * 0.885, 0.72, -0.28, { outline: 0, cast: false });
      add(b, box(0.012, 0.02, 0.4), seam, sx * 0.885, 0.72, 0.57, { outline: 0, cast: false });
      add(b, box(0.012, 0.28, 0.02), seam, sx * 0.885, 0.86, 0.77, { outline: 0, cast: false });
      add(b, box(0.012, 0.3, 0.02), seam, sx * 0.885, 1.15, 1.12, { outline: 0, cast: false });
      add(b, box(0.14, 0.03, 0.03), dark, sx * 0.94, 1.38, -0.88, { outline: 0 });
      add(b, rbox(0.05, 0.14, 0.2, 0.02), dark, sx * 1.02, 1.42, -0.86);
    }
    // Steile Frontscheibe im Rahmen, dahinter die Fahrgastzelle aus getöntem Glas mit Hardtop
    add(b, box(1.6, 0.62, 0.04), glass(), 0, 1.6, -0.95, { rx: -0.1 });
    for (const sx of [-1, 1]) add(b, box(0.07, 0.66, 0.08), c, sx * 0.8, 1.6, -0.95, { rx: -0.1, outline: 0 });
    add(b, box(1.66, 0.07, 0.09), c, 0, 1.31, -0.97, { outline: 0 });
    add(b, rbox(1.7, 0.6, 2.86, 0.05), glass(), 0, 1.6, 0.5);
    add(b, rbox(1.76, 0.1, 2.96, 0.04), dark, 0, 1.95, 0.48);
    // Säulen (B, C) und Querstrebe am Heck
    for (const z of [0.36, 1.9]) for (const sx of [-1, 1]) add(b, box(0.07, 0.6, 0.12), dark, sx * 0.85, 1.6, z, { outline: 0 });
    // Stoßfänger aus Stahl, Abschlepphaken, Rücklichter, Nummernschild
    add(b, rbox(1.9, 0.2, 0.22, 0.04), steel, 0, 0.7, -2.2);
    for (const sx of [-1, 1]) add(b, box(0.08, 0.12, 0.12), '#c33b2f', sx * 0.5, 0.7, -2.33, { outline: 0 });
    add(b, rbox(1.84, 0.18, 0.2, 0.04), steel, 0, 0.72, 2.0);
    for (const sx of [-1, 1]) add(b, box(0.14, 0.26, 0.04), glow('#ff3b30'), sx * 0.78, 1.06, 1.97);
    add(b, box(0.42, 0.12, 0.02), glow('#f6f1df'), 0, 0.9, 1.97);
    // Reserverad an der Hecktür
    add(b, cyl(0.36, 0.36, 0.22, 16), '#1d1e22', 0, 1.22, 2.1, { rx: Math.PI / 2 });
    add(b, cyl(0.2, 0.2, 0.24, 10), steel, 0, 1.22, 2.1, { rx: Math.PI / 2, outline: 0 });
    // Große Stollenreifen (vorn lenkbar)
    for (const [x, z] of [[-0.88, -1.38], [0.88, -1.38], [-0.88, 1.32], [0.88, 1.32]]) {
      const w = wheel(this.tilt, 0.42, 0.32, x, 0.42, z, 'tread');
      this.wheels.push(w);
      if (z < 0) this.steerers.push(w.pivot);
    }
    this.wheelRadius = 0.42;
  }

  // Sportwagen (Supersportler): flache Keilnase mit LED-Scheinwerfern und Lufteinlässen, stark geneigte
  // Frontscheibe, kurzes schwarzes Dach, Fließheck mit Heckscheibe, breite Hinterbacken mit Lufthutzen,
  // Seitenschweller, Diffusor, großer Heckflügel, zwei dicke Endrohre (Flammen bei Höchsttempo),
  // schwarze Fünfspeichenfelgen mit roten Bremssätteln. Innen Schalensitze, Konsole, Lenkrad.
  buildSport() {
    const b = this.body;
    const c = this.color;
    const dark = '#16171a', trim = '#1f2024';
    const stripe = this.color === '#f4f1ea' ? '#1d1f24' : '#f4f1ea';
    const seats = vehicleStats('sport').seats;
    const HOOD = -0.17, BACK = 0.37; // Neigung von Haube und Fließheck
    // Unterboden, Seitenschweller, Spritzwand, Rückwand der Kabine
    add(b, box(1.7, 0.14, 4.0), trim, 0, 0.2, 0, { outline: 0 });
    for (const sx of [-1, 1]) add(b, box(0.1, 0.1, 2.1), dark, sx * 0.97, 0.25, -0.05, { outline: 0 });
    add(b, box(1.7, 0.42, 0.08), c, 0, 0.44, -0.98, { outline: 0 });
    add(b, box(1.7, 0.5, 0.08), c, 0, 0.48, 0.45, { outline: 0 });
    // Seitenwände bis zur Gürtellinie, vorn Kotflügel, hinten breite Hinterbacken
    for (const sx of [-1, 1]) {
      add(b, rbox(0.12, 0.36, 2.2, 0.06), c, sx * 0.9, 0.46, -0.1);
      add(b, rbox(0.24, 0.36, 1.15, 0.14), c, sx * 0.88, 0.47, -1.45);
      add(b, rbox(0.3, 0.46, 1.6, 0.18), c, sx * 0.88, 0.52, 1.3);
      add(b, box(0.05, 0.16, 0.5), dark, sx * 1.02, 0.56, 0.62, { outline: 0, cast: false }); // Lufthutze
      add(b, box(0.012, 0.32, 0.02), '#0f1012', sx * 0.965, 0.45, -0.86, { outline: 0, cast: false }); // Türfuge
      add(b, box(0.012, 0.32, 0.02), '#0f1012', sx * 0.965, 0.45, 0.3, { outline: 0, cast: false });
      add(b, box(0.02, 0.03, 0.16), dark, sx * 0.97, 0.58, 0.14, { outline: 0 }); // Griffmulde
      add(b, rbox(0.06, 0.09, 0.17, 0.03), dark, sx * 0.97, 0.72, -0.78); // Spiegel
      add(b, box(0.1, 0.02, 0.05), dark, sx * 0.92, 0.69, -0.76, { outline: 0 });
    }
    // Flache Keilnase: geneigte Haube über einem Block, Spoilerlippe, drei Lufteinlässe
    add(b, rbox(1.74, 0.26, 1.25, 0.1), c, 0, 0.36, -1.6);
    add(b, box(1.66, 0.08, 1.24), c, 0, 0.53, -1.58, { rx: HOOD });
    add(b, box(1.94, 0.035, 0.3), dark, 0, 0.21, -2.16, { outline: 0 });
    add(b, box(0.7, 0.12, 0.04), dark, 0, 0.32, -2.24, { outline: 0 });
    for (const sx of [-1, 1]) add(b, box(0.32, 0.12, 0.04), dark, sx * 0.62, 0.3, -2.23, { outline: 0, ry: sx * 0.2 });
    // LED-Scheinwerfer (schmal, schräg) mit Tagfahrlicht
    for (const sx of [-1, 1]) {
      add(b, box(0.44, 0.05, 0.14), dark, sx * 0.56, 0.5, -2.08, { outline: 0, ry: sx * 0.28 });
      add(b, box(0.4, 0.025, 0.04), glow('#e8f6ff'), sx * 0.56, 0.5, -2.15, { ry: sx * 0.28 });
    }
    // Stark geneigte Frontscheibe, kurzes schwarzes Dach, Seitenscheiben, Fließheck mit Heckscheibe
    add(b, box(1.6, 0.035, 1.0), glass(), 0, 0.91, -0.6, { rx: -0.63 });
    for (const sx of [-1, 1]) add(b, box(0.06, 0.06, 1.0), dark, sx * 0.8, 0.91, -0.6, { rx: -0.63, outline: 0 });
    add(b, rbox(1.6, 0.52, 0.66, 0.04), glass(), 0, 0.94, 0.05);
    add(b, rbox(1.5, 0.05, 0.62, 0.02), dark, 0, 1.22, 0.04);
    add(b, box(1.5, 0.05, 1.24), c, 0, 0.96, 0.93, { rx: BACK });
    add(b, box(1.24, 0.02, 0.62), glass(), 0, 1.09, 0.66, { rx: BACK });
    for (const sx of [-1, 1]) {
      add(b, box(0.07, 0.07, 1.24), c, sx * 0.79, 0.97, 0.93, { rx: BACK });
    }
    // Heck: Deck, Leuchtband, Diffusor mit Lamellen, zwei Endrohre, Flügel mit Endplatten
    add(b, rbox(1.84, 0.34, 0.8, 0.1), c, 0, 0.58, 1.78);
    add(b, box(1.62, 0.05, 0.04), glow('#ff2a2a'), 0, 0.66, 2.19);
    for (const sx of [-1, 1]) add(b, box(0.2, 0.1, 0.04), glow('#ff2a2a'), sx * 0.76, 0.62, 2.17);
    add(b, box(1.5, 0.14, 0.2), dark, 0, 0.27, 2.12, { outline: 0 });
    for (let i = -2; i <= 2; i++) add(b, box(0.03, 0.14, 0.24), '#2a2c31', i * 0.3, 0.25, 2.12, { outline: 0, cast: false });
    for (const E of SPORT_EXHAUST) {
      add(b, cyl(0.085, 0.085, 0.16, 12), '#c9ced6', E.x, E.y, E.z - 0.06, { rx: Math.PI / 2, outline: 0 });
      add(b, cyl(0.06, 0.06, 0.02, 12), '#0c0c0e', E.x, E.y, E.z + 0.02, { rx: Math.PI / 2, outline: 0, cast: false });
    }
    for (const sx of [-1, 1]) {
      add(b, box(0.04, 0.24, 0.08), dark, sx * 0.48, 0.85, 1.92, { outline: 0 });
      add(b, box(0.03, 0.22, 0.4), dark, sx * 0.9, 1.0, 1.95, { outline: 0 });
    }
    add(b, rbox(1.8, 0.045, 0.38, 0.02), dark, 0, 1.0, 1.95, { rx: -0.08 });
    // Rennstreifen über Haube, Dach, Fließheck und Deck
    for (const sx of [-1, 1]) {
      add(b, box(0.15, 0.012, 1.22), stripe, sx * 0.13, 0.575, -1.58, { outline: 0, cast: false, rx: HOOD });
      add(b, box(0.15, 0.012, 1.2), stripe, sx * 0.13, 0.99, 0.93, { outline: 0, cast: false, rx: BACK });
      add(b, box(0.15, 0.012, 0.8), stripe, sx * 0.13, 0.755, 1.78, { outline: 0, cast: false });
    }
    // Innenraum: Boden, Mittelkonsole, Schalensitze mit roten Wangen, Armaturenbrett, Lenkrad
    add(b, box(1.66, 0.02, 1.4), '#26282d', 0, 0.21, -0.25, { outline: 0, cast: false });
    add(b, box(0.22, 0.2, 1.1), '#1f2125', 0, 0.36, -0.35, { outline: 0, cast: false });
    for (const S of seats) {
      const z = -S.a;
      add(b, rbox(0.5, 0.1, 0.5, 0.04), '#2c2e35', S.b, 0.24, z - 0.1, { outline: 0, cast: false });
      add(b, rbox(0.5, 0.64, 0.12, 0.05), '#2c2e35', S.b, 0.58, z + 0.22, { outline: 0, cast: false, rx: 0.28 });
      for (const sx of [-1, 1]) add(b, box(0.06, 0.4, 0.14), '#c33b2f', S.b + sx * 0.24, 0.54, z + 0.18, { outline: 0, cast: false, rx: 0.28 });
    }
    add(b, rbox(1.56, 0.14, 0.3, 0.05), '#24262b', 0, 0.66, -0.84, { outline: 0, cast: false });
    this.buildSteeringWheel(seats[0].b, SPORT_WHEEL.y, SPORT_WHEEL.z, -0.35);
    // Breite Räder (vorn lenkbar)
    for (const [x, z] of [[-0.86, -1.42], [0.86, -1.42], [-0.86, 1.3], [0.86, 1.3]]) {
      const w = wheel(this.tilt, 0.37, 0.32, x, 0.37, z, 'sport');
      this.wheels.push(w);
      if (z < 0) this.steerers.push(w.pivot);
    }
    this.wheelRadius = 0.37;
    // Auspuffflammen (nur bei Höchsttempo sichtbar)
    this.flames = new THREE.Group();
    for (const E of SPORT_EXHAUST) {
      const g = new THREE.Group();
      g.position.set(E.x, E.y, E.z + 0.02);
      const tongue = new THREE.Mesh(flameGeo(), flameMat());
      tongue.renderOrder = 2;
      g.add(tongue);
      const ember = new THREE.Sprite(emberMat());
      ember.scale.setScalar(0.32);
      g.add(ember);
      g.userData.ember = ember;
      this.flames.add(g);
    }
    this.flames.visible = false;
    this.flameK = 0;
    b.add(this.flames);
  }

  // Motorrad: vorn die Gabel mit Lenkkopfwinkel (oben zum Fahrer geneigt), Lenker mit Griffen genau dort,
  // wo die Hände des Fahrers liegen (MOTO_GRIP). Langer Sitz für Fahrer und Sozius, Fußrasten.
  buildMoto() {
    const b = this.body;
    const c = this.color;
    const steel = '#3b3f46', chrome = '#c9ced6', black = '#26272c';
    // Rahmen: Rückgrat vom Lenkkopf zum Heck, Unterzug zum Motor
    add(b, rbox(0.16, 0.3, 1.0, 0.05), steel, 0, 0.55, 0.1);
    add(b, box(0.1, 0.1, 0.62), steel, 0, 0.84, -0.42, { rx: 0.42, outline: 0 });
    add(b, box(0.1, 0.1, 0.5), steel, 0, 0.6, -0.5, { rx: -0.75, outline: 0 });
    // Tank, Sitzbank (Fahrer + Sozius), Heck
    add(b, rbox(0.38, 0.26, 0.5, 0.1), c, 0, 0.86, -0.3);
    add(b, rbox(0.3, 0.1, 0.78, 0.05), black, 0, 0.9, 0.3);
    add(b, rbox(0.26, 0.14, 0.34, 0.06), c, 0, 0.9, 0.78);
    // Motorblock, Auspuff, Rücklicht
    add(b, rbox(0.34, 0.3, 0.42, 0.07), '#7d838c', 0, 0.42, -0.02);
    add(b, cyl(0.055, 0.07, 0.7, 10), chrome, 0.2, 0.38, 0.45, { rx: Math.PI / 2 - 0.12 });
    add(b, box(0.14, 0.06, 0.03), glow('#ff3b30'), 0, 0.92, 0.96);
    // Fußrasten: Fahrer vorn, Sozius hinten
    for (const sx of [-1, 1]) {
      add(b, box(0.16, 0.03, 0.05), black, sx * 0.26, 0.32, -0.25, { outline: 0 });
      add(b, box(0.16, 0.03, 0.05), black, sx * 0.26, 0.36, 0.17, { outline: 0 });
    }
    // Gabel (lenkt), Lenkkopf oben zum Fahrer geneigt
    const fork = new THREE.Group();
    fork.position.set(0, 0, MOTO_FORK.z);
    fork.rotation.x = MOTO_FORK.rake;
    b.add(fork);
    add(fork, box(0.05, 0.84, 0.05), chrome, -0.09, 0.66, 0, { outline: 0 });
    add(fork, box(0.05, 0.84, 0.05), chrome, 0.09, 0.66, 0, { outline: 0 });
    add(fork, rbox(0.26, 0.07, 0.12, 0.03), steel, 0, 1.06, 0, { outline: 0 }); // Gabelbrücke
    add(fork, rbox(0.2, 0.16, 0.12, 0.05), c, 0, 0.94, -0.1); // Lampenmaske
    add(fork, box(0.12, 0.08, 0.02), glow('#fff3c4'), 0, 0.94, -0.165);
    // Lenker: Steigrohr von der Gabelbrücke zum Griffrohr (Griffe in Weltlage MOTO_GRIP)
    const grip = gripLocal();
    const rise = new THREE.Vector3(0, 1.06, 0).distanceTo(grip);
    const riser = add(fork, box(0.05, rise, 0.05), black, 0, (1.06 + grip.y) / 2, grip.z / 2, { outline: 0 });
    riser.rotation.x = Math.atan2(grip.z, grip.y - 1.06);
    add(fork, cyl(0.022, 0.022, MOTO_GRIP.w * 2 - 0.1, 8), black, 0, grip.y, grip.z, { rz: Math.PI / 2, outline: 0 });
    for (const sx of [-1, 1]) add(fork, cyl(0.032, 0.032, 0.12, 8), '#18191c', sx * (MOTO_GRIP.w - 0.02), grip.y, grip.z, { rz: Math.PI / 2, outline: 0 });
    this.steerers.push(fork);
    // Räder
    const front = wheel(fork, 0.33, 0.13, 0, 0.33, 0);
    front.pivot.rotation.x = -MOTO_FORK.rake; // Rad bleibt senkrecht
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
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle ?? 0, steer * (this.type === 'moto' ? MOTO_STEER : 0.42), 10, dt);
    for (const p of this.steerers) p.rotation.y = this.steerAngle;
    if (this.wheelSpin) this.wheelSpin.rotation.z = this.steerAngle * WHEEL_TURN;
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
    if (this.flames) this.updateFlames(dt, speed);
    this.shadow.visible = s.grounded !== false;
    this.root.updateMatrixWorld(true);
  }

  // Sportwagen bei Höchsttempo: Flammen flackern aus beiden Endrohren (Länge und Dicke zufällig je Bild)
  updateFlames(dt, speed) {
    const hot = speed >= vehicleStats(this.type).maxSpeed * FLAME_SPEED;
    this.flameK = THREE.MathUtils.damp(this.flameK, hot ? 1 : 0, hot ? 8 : 14, dt);
    this.flames.visible = this.flameK > 0.04;
    if (!this.flames.visible) return;
    for (const g of this.flames.children) {
      const pop = Math.random() < 0.08 ? 1.6 : 1; // gelegentlicher Fehlzündungsstoß
      const k = this.flameK * pop;
      const tongue = g.children[0];
      tongue.scale.set(0.8 + Math.random() * 0.5, 0.8 + Math.random() * 0.5, k * (0.6 + Math.random() * 0.7));
      tongue.rotation.z = Math.random() * Math.PI; // gekreuzte Flächen drehen, damit es nicht starr wirkt
      g.userData.ember.scale.setScalar(0.22 + 0.18 * k * Math.random());
    }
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
        if (hasCabin(this.type)) {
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

  // Lenkrad vor dem Fahrersitz (Kranz, Speichen, Nabe); dreht sich mit dem Lenkeinschlag um seine Achse.
  // Eigene Gruppe, damit mergeStatic es nicht mit der Karosserie verschmilzt.
  buildSteeringWheel(x, y, z, rx) {
    const mount = new THREE.Group();
    mount.position.set(x, y, z);
    mount.rotation.x = rx;
    this.body.add(mount);
    const spin = new THREE.Group();
    mount.add(spin);
    const ink = '#1b1c20';
    add(spin, shared('wheelRing', () => new THREE.TorusGeometry(WHEEL_R, 0.025, 6, 16)), ink, 0, 0, 0, { outline: 0, cast: false });
    add(spin, box(WHEEL_R * 2 - 0.02, 0.035, 0.018), ink, 0, 0, 0, { outline: 0, cast: false });
    add(spin, box(0.035, WHEEL_R - 0.01, 0.018), ink, 0, -WHEEL_R / 2, 0, { outline: 0, cast: false });
    add(spin, cyl(0.045, 0.045, 0.03, 10), '#2c2e34', 0, 0, 0, { rx: Math.PI / 2, outline: 0, cast: false });
    this.wheelSpin = spin;
  }

  // Wo der Fahrer greift: [links, rechts] in Weltlage, je { p: Griffpunkt, axis: Richtung des umfassten Rohrs,
  // push: Richtung Handfläche → Rohr }. Motorrad: Lenkergriffe (drehen mit der Gabel), Autos: Lenkradkranz.
  driverGrips(out = [{ p: new THREE.Vector3(), axis: new THREE.Vector3(), push: new THREE.Vector3() },
    { p: new THREE.Vector3(), axis: new THREE.Vector3(), push: new THREE.Vector3() }]) {
    const frame = this.type === 'moto' ? this.steerers[0] : this.wheelSpin;
    if (!frame) return null;
    frame.updateWorldMatrix(true, false);
    const M = frame.matrixWorld;
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, g = out[i];
      if (this.type === 'moto') {
        const L = gripLocal();
        g.p.set(side * (MOTO_GRIP.w - 0.02), L.y, L.z);
        g.axis.set(1, 0, 0);
        g.push.set(0, -0.55, -0.85); // Hand liegt oben hinten am Griff
      } else {
        const a = side * WHEEL_HOLD, sn = Math.sin(a), cs = Math.cos(a);
        g.p.set(WHEEL_R * sn, WHEEL_R * cs, 0);
        g.axis.set(cs, -sn, 0); // entlang des Kranzes
        g.push.set(-sn * 0.75, -cs * 0.75, -0.65); // von außen und vom Fahrer her um den Kranz
      }
      g.p.applyMatrix4(M);
      g.axis.transformDirection(M);
      g.push.transformDirection(M);
    }
    return out;
  }

  // Weltposition der Figur auf einem Sitzplatz (folgt Neigung und Federung der Karosserie).
  // lean: im Jeep zum Schießen aus dem Fenster gelehnt (Oberkörper gekippt; Winkel danach in this.seatRoll)
  seatWorld(seat, lean, out) {
    const T = vehicleStats(this.type);
    const S = T.seats[seat] || T.seats[0];
    let x = S.b;
    let y = this.type === 'moto' && seat > 0 ? MOTO_PILLION_Y : SEAT_Y[this.type];
    this.seatRoll = 0;
    if (lean && hasCabin(this.type)) {
      x = (S.b < 0 ? -1 : 1) * (this.type === 'sport' ? 0.5 : LEAN_OUT.side);
      this.seatRoll = (S.b < 0 ? 1 : -1) * LEAN_OUT.roll; // im Fahrzeugsystem um die Längsachse
    }
    out.set(x, y, -S.a);
    // Fahrzeuge außer Sicht bekommen keine Matrix je Bild (scene/matrices.js)
    this.body.updateWorldMatrix(true, false);
    return this.body.localToWorld(out);
  }

  // Geometrien und Materialien sind geteilt bzw. zwischengespeichert: nur aus der Szene nehmen
  dispose() {
    this.root.removeFromParent();
  }
}
