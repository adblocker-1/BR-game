// Nachladen: Ablauf je Waffenart, gemeinsam für die Ich-Sicht (viewmodel.js) und die Figur (characters.js).
// Alles im Waffenraum (Waffe zeigt entlang −Z, Ursprung am Griff). Die Waffe trägt in userData.reload das
// abnehmbare Teil (weapons.js splitParts): Magazin, Revolvertrommel oder Rakete; die Schrotflinte nur die
// Ladeklappe (port), dort wandern einzelne Patronen hinein.
//
// reloadPose() liefert für einen Zeitpunkt:
//   tilt   0–1  Waffe gekippt (Magazin zeigt zur Stützhand), pitch 0–1 Mündung hoch (Revolver, Panzerfaust)
//   hand   Verschiebung der Stützhand gegenüber ihrer Ruhelage am Handschutz (Waffenraum, m)
//   kick   kleiner Stoß (Magazin eingerastet, Verschluss vorgeschnellt)
// und stellt das abnehmbare Teil, lose Patronen und den Schnelllader direkt am Modell.
import * as THREE from 'three';
import { reloadTime, weaponStats } from '../../../shared/weapons.js';

const S = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;
const G = 9.8;

// Ablauf eines Nachladens: Art, Dauer (s), leeres Magazin (Verschluss muss vor), Anzahl Patronen (Schrotflinte)
export function reloadPlan(id, rarity, empty, n, att = 0) {
  const W = weaponStats(id, rarity, att);
  if (W.type !== 'gun' || !W.mag) return null;
  const style = W.reloadStyle || 'mag';
  const shells = style === 'shell' ? Math.max(1, Math.min(W.mag, n ?? W.mag)) : 0;
  const time = style === 'shell' ? reloadTime(W, empty, shells) : reloadTime(W, empty);
  // Schrotflinte: Zeiten je Abschnitt (Ansetzen, je Patrone, Pumpen) mit der Seltenheit verkürzt
  const f = time / ((W.reloadStart || 0) + shells * W.reload + (empty && style === 'shell' ? W.reloadEmpty : 0) || 1);
  return {
    id, att: W.att || 0, style, empty: !!empty, time, shells,
    start: (W.reloadStart || 0) * f, per: W.reload * f, pump: empty && style === 'shell' ? W.reloadEmpty * f : 0,
  };
}

// Zustand, der jedes Bild neu gefüllt wird
export function reloadState() {
  return { tilt: 0, pitch: 0, kick: 0, hand: new THREE.Vector3(), active: false };
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _q = new THREE.Quaternion();
const Z = new THREE.Vector3(0, 0, 1);
const X = new THREE.Vector3(1, 0, 0);

// Weg zwischen Ankerpunkten: keys = [[u, Punkt], ...], weich übergeblendet
function path(keys, u, out) {
  if (u <= keys[0][0]) return out.copy(keys[0][1]);
  for (let i = 1; i < keys.length; i++) {
    const [u1, p1] = keys[i];
    if (u <= u1) {
      const [u0, p0] = keys[i - 1];
      return out.copy(p0).lerp(p1, S(u, u0, u1));
    }
  }
  return out.copy(keys[keys.length - 1][1]);
}

// Lose Teile (Patronen, Schnelllader) einer Waffe: einmal je Modell gebaut, hängen an der Waffe
const brass = new THREE.MeshStandardMaterial({ color: '#d9a441', metalness: 0.8, roughness: 0.3 });
const shellRed = new THREE.MeshStandardMaterial({ color: '#b3261e', metalness: 0.1, roughness: 0.55 });
const loaderMat = new THREE.MeshStandardMaterial({ color: '#23252d', metalness: 0.4, roughness: 0.5 });
const CHAMBER_R = 0.0105;

function extras(gun, rl) {
  if (rl.extras) return rl.extras;
  const ex = {};
  if (rl.key === 'port') {
    // Schrotpatrone: rote Hülse, Messingboden
    const shell = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.0105, 0.0105, 0.055, 12).rotateX(Math.PI / 2), shellRed);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.0112, 0.0112, 0.014, 12).rotateX(Math.PI / 2), brass);
    base.position.z = 0.025;
    shell.add(body, base);
    shell.visible = false;
    gun.add(shell);
    ex.shell = shell;
  }
  if (rl.key === 'cyl') {
    // Sechs leere Hülsen (fallen beim Ausstoßen) und ein Schnelllader mit sechs neuen Patronen
    const geo = new THREE.CylinderGeometry(0.0046, 0.0046, 0.03, 8).rotateX(Math.PI / 2);
    ex.cases = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(geo, brass);
      m.visible = false;
      gun.add(m);
      ex.cases.push(m);
    }
    const loader = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.012, 16).rotateX(Math.PI / 2), loaderMat);
    disc.position.z = 0.022;
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.009, 0.018, 12).rotateX(Math.PI / 2), loaderMat);
    knob.position.z = 0.036;
    loader.add(disc, knob);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const m = new THREE.Mesh(geo, brass);
      m.position.set(Math.cos(a) * CHAMBER_R, Math.sin(a) * CHAMBER_R, 0.002);
      loader.add(m);
    }
    loader.visible = false;
    gun.add(loader);
    ex.loader = loader;
  }
  for (const o of Object.values(ex).flat()) {
    o.traverse((m) => {
      if (m.isMesh) {
        m.layers.mask = gun.layers.mask;
        m.frustumCulled = false;
      }
    });
  }
  rl.extras = ex;
  return ex;
}

// Teil in Ruhelage, lose Teile weg (nach dem Nachladen, beim Waffenwechsel)
export function resetReload(gun) {
  const rl = gun?.userData.reload;
  if (!rl) return;
  if (rl.pivot) {
    rl.pivot.position.copy(rl.rest);
    rl.pivot.quaternion.identity();
    rl.pivot.visible = !rl.spent;
  }
  for (const o of Object.values(rl.extras || {}).flat()) o.visible = false;
}

// Rakete abgefeuert: Sprengkopf fehlt, bis nachgeladen ist (Panzerfaust)
export function setSpent(gun, spent) {
  const rl = gun?.userData.reload;
  if (!rl || rl.key !== 'warhead') return;
  rl.spent = spent;
  rl.pivot.visible = !spent;
}

// Stellt das Modell für den Zeitpunkt el (s) des Nachladens plan; fore = Ruhelage der Stützhand (Waffenraum)
export function reloadPose(gun, plan, el, fore, st) {
  st.tilt = st.pitch = st.kick = 0;
  st.hand.set(0, 0, 0);
  st.active = !!plan && el >= 0 && el < plan.time;
  const rl = gun?.userData.reload;
  if (!st.active || !rl) {
    if (rl) resetReload(gun);
    return st;
  }
  const ex = extras(gun, rl);
  if (plan.style === 'shell') return poseShell(rl, ex, plan, el, fore, st);
  const u = el / plan.time;
  if (rl.key === 'cyl') return poseCylinder(rl, ex, plan, u, fore, st);
  if (rl.key === 'warhead') return poseRocket(rl, plan, u, fore, st);
  return poseMag(rl, plan, u, el, fore, st);
}

// Magazin: Stützhand ans Magazin, raus und fallen lassen, neues aus der Tasche, einsetzen, bei leerem
// Magazin Ladehebel bzw. Schlitten ziehen, zurück an den Handschutz
function poseMag(rl, plan, u, el, fore, st) {
  const p = rl.pivot, len = rl.size.y;
  const dir = _a.fromArray(rl.dir || [0, -1, 0]).normalize();
  const down = _b.copy(fore).add(_c.set(-0.06, -0.32, 0.18));
  st.tilt = S(u, 0, 0.14) * (1 - S(u, 0.78, 1));
  // Magazin: Weg s entlang des Schachts, beim Fallen freier Fall und Drehung
  const tOut = 0.14, tDrop = 0.22, tNew = 0.42, tSeat0 = 0.6, tSeat = 0.68;
  let s = 0, fall = 0, spin = 0, side = 0;
  if (u < tOut) s = 0;
  else if (u < tDrop) s = 0.05 * S(u, tOut, tDrop);
  else if (u < tNew) {
    const tau = el - tDrop * plan.time;
    s = 0.05;
    fall = 0.5 * G * tau * tau;
    spin = tau * 3;
  } else if (u < tSeat0) {
    s = lerp(0.3, 0.05, S(u, tNew, tSeat0));
    side = lerp(-0.08, 0, S(u, tNew, tSeat0));
  } else s = 0.05 * (1 - S(u, tSeat0, tSeat));
  p.visible = true;
  p.position.copy(rl.rest).addScaledVector(dir, s);
  p.position.y -= fall;
  p.position.x += side;
  p.quaternion.setFromAxisAngle(X, spin).multiply(_q.setFromAxisAngle(Z, spin * 0.4));
  if (u >= tDrop && u < tNew && fall > 0.6) p.visible = false;
  // Griffpunkt der Hand: Unterkante des Magazins
  const bottom = (s0) => _e.copy(rl.rest).addScaledVector(dir, s0 + len * 0.85);
  const magAt = _d.copy(p.position).addScaledVector(dir, len * 0.85);
  let target;
  if (u < tOut) target = _c.copy(fore).lerp(bottom(0), S(u, 0, tOut));
  else if (u < tDrop) target = magAt;
  else if (u < tNew) target = _c.copy(bottom(0.05)).lerp(down, S(u, tDrop, tNew));
  else if (u < tSeat) target = u < tNew + 0.04 ? _c.copy(down).lerp(magAt, S(u, tNew, tNew + 0.04)) : magAt;
  else if (!plan.empty || !rl.charge) target = _c.copy(bottom(0)).lerp(fore, S(u, tSeat, 0.86));
  else {
    // Ladehebel bzw. Schlitten: hin, kräftig nach hinten (chargeDir: Weg, Gewehr schlägt stattdessen seitlich
    // auf den Verschlussfang), loslassen, zurück an den Handschutz
    const ch = _d.fromArray(rl.charge);
    const pull = S(u, 0.78, 0.82) * (1 - S(u, 0.84, 0.86));
    if (u < 0.78) target = _c.copy(bottom(0)).lerp(ch, S(u, tSeat, 0.78));
    else if (u < 0.86) target = _c.copy(ch).add(_b.fromArray(rl.chargeDir || [0, 0, 0.06]).multiplyScalar(pull));
    else target = _c.copy(ch).lerp(fore, S(u, 0.86, 0.98));
    st.kick += 0.5 * S(u, 0.84, 0.86) * (1 - S(u, 0.86, 0.92));
  }
  st.hand.copy(target).sub(fore);
  st.kick += 0.6 * S(u, 0.66, 0.68) * (1 - S(u, 0.68, 0.74));
  return st;
}

// Revolver: Trommel nach links ausschwenken, Mündung hoch (Hülsen fallen), Schnelllader einsetzen,
// Trommel zuschwenken
function poseCylinder(rl, ex, plan, u, fore, st) {
  const p = rl.pivot;
  const open = S(u, 0.08, 0.18) * (1 - S(u, 0.74, 0.8));
  const ang = 1.35 * open;
  // Drehung um die Kranachse (parallel zum Lauf) unten links an der Trommel
  const ax = _a.set(rl.axis[0], rl.axis[1], rl.rest.z);
  _q.setFromAxisAngle(Z, ang);
  p.quaternion.copy(_q);
  p.position.copy(rl.rest).sub(ax).applyQuaternion(_q).add(ax);
  p.visible = true;
  st.tilt = S(u, 0, 0.12) * (1 - S(u, 0.82, 1));
  st.pitch = S(u, 0.2, 0.3) * (1 - S(u, 0.36, 0.46));
  // Kammern: Mitte der Trommel (lokal), Rückseite
  const center = _b.set(0, -rl.size.y / 2, 0).applyQuaternion(_q).add(p.position);
  const rearZ = rl.rear;
  // Leere Hülsen: rutschen bei hochgehaltener Mündung hinten heraus und fallen
  const eject = (u - 0.27) * plan.time;
  ex.cases.forEach((m, i) => {
    m.visible = u > 0.27 && u < 0.5;
    if (!m.visible) return;
    const a = (i / 6) * Math.PI * 2;
    m.position.set(center.x + Math.cos(a) * CHAMBER_R, center.y + Math.sin(a) * CHAMBER_R, rearZ + 0.01 + 0.3 * eject + 0.5 * G * eject * eject * 0.5);
    m.position.y -= 0.5 * G * eject * eject * 0.4;
    m.rotation.set(eject * (4 + i), eject * 3, 0);
  });
  // Hand: an die Trommel (ausschwenken), runter zum Gürtel, mit dem Schnelllader hinter die Trommel, zurück
  const down = _c.copy(fore).add(_d.set(-0.08, -0.3, 0.15));
  const loaderAt = new THREE.Vector3(center.x, center.y, rearZ + lerp(0.06, 0.0, S(u, 0.6, 0.66)));
  const cylSide = new THREE.Vector3(center.x - 0.03, center.y - 0.01, center.z ?? rl.rest.z);
  cylSide.z = rl.rest.z;
  const keys = [[0, fore], [0.1, cylSide], [0.2, cylSide], [0.4, down], [0.42, down], [0.6, loaderAt], [0.66, loaderAt],
    [0.72, _d.copy(loaderAt).add(new THREE.Vector3(-0.02, -0.06, 0.08))], [0.78, cylSide], [0.92, fore]];
  const target = path(keys, u, new THREE.Vector3());
  // Schnelllader in der Hand bis zum Einsetzen, danach weg
  ex.loader.visible = u > 0.4 && u < 0.68;
  if (ex.loader.visible) ex.loader.position.copy(u < 0.6 ? target : loaderAt);
  st.hand.copy(target).sub(fore);
  st.kick = 0.4 * S(u, 0.78, 0.8) * (1 - S(u, 0.8, 0.86));
  return st;
}

// Panzerfaust: Rohr hochnehmen, neue Rakete vorn aufsetzen und hineinschieben
function poseRocket(rl, plan, u, fore, st) {
  const p = rl.pivot;
  st.tilt = 0;
  st.pitch = S(u, 0, 0.25) * (1 - S(u, 0.78, 1));
  const shown = u > 0.3;
  if (plan.empty && !shown) rl.spent = true; // leer = alte Rakete ist verschossen, auch wenn der Schuss nicht gesehen wurde
  p.visible = shown || !rl.spent;
  // Rakete kommt von unten vor die Mündung und gleitet ins Rohr
  const lift = 1 - S(u, 0.3, 0.55);
  const push = 1 - S(u, 0.55, 0.75);
  if (!shown && rl.spent) p.visible = false;
  p.position.copy(rl.rest).add(_a.set(0, -0.3 * lift, -0.32 * push - 0.15 * lift));
  p.quaternion.setFromAxisAngle(X, -0.6 * lift);
  if (u > 0.75) rl.spent = false;
  const grab = _b.copy(p.position).add(_c.set(0, -0.035, -0.1)); // Hand am Raketenkörper
  const down = _c.copy(fore).add(_d.set(-0.05, -0.3, 0.1));
  let target;
  if (u < 0.3) target = _d.copy(fore).lerp(down, S(u, 0, 0.3));
  else if (u < 0.75) target = u < 0.34 ? _d.copy(down).lerp(grab, S(u, 0.3, 0.34)) : _d.copy(grab);
  else target = _d.copy(grab).lerp(fore, S(u, 0.75, 0.95));
  st.hand.copy(target).sub(fore);
  st.kick = 0.4 * S(u, 0.73, 0.75) * (1 - S(u, 0.75, 0.82));
  return st;
}

// Schrotflinte: Waffe nach rechts gedreht (Ladeklappe unten sichtbar), Patrone für Patrone einschieben,
// bei leerer Waffe am Ende einmal durchpumpen
function poseShell(rl, ex, plan, el, fore, st) {
  const port = rl.port;
  const down = _a.copy(fore).add(_b.set(-0.06, -0.3, 0.2));
  // Ansetzen: 60 % vorher (Waffe drehen, Hand runter), 40 % nachher (Hand zurück an den Vorderschaft)
  const intro = 0.6 * plan.start, back = 0.4 * plan.start;
  const end = intro + plan.shells * plan.per;
  st.tilt = S(el, 0, intro) * (1 - S(el, end, end + back + plan.pump * 0.3));
  const entry = _b.copy(port).add(_c.set(0, -0.06, 0.03));
  const target = new THREE.Vector3();
  ex.shell.visible = false;
  if (el < intro) target.copy(fore).lerp(down, S(el, 0, intro));
  else if (el < end) {
    const v = ((el - intro) % plan.per) / plan.per;
    if (v < 0.45) target.copy(down).lerp(entry, S(v, 0, 0.45));
    else if (v < 0.7) target.copy(entry).lerp(port, S(v, 0.45, 0.7));
    else target.copy(port).lerp(down, S(v, 0.7, 1));
    if (v < 0.7) {
      // Patrone liegt zwischen Daumen und Zeigefinger, zeigt nach vorn in die Klappe
      ex.shell.visible = true;
      ex.shell.position.copy(target).add(_c.set(0, 0.012, -0.03 * S(v, 0.45, 0.7)));
      ex.shell.rotation.set(0.5 * (1 - S(v, 0.3, 0.6)), 0, 0);
    }
  } else if (el < end + back) target.copy(down).lerp(fore, S(el, end, end + back));
  else {
    // Pumpen: Vorderschaft zurück und vor
    const w = (el - end - back) / Math.max(0.01, plan.time - end - back);
    const pump = plan.pump ? S(w, 0.1, 0.45) * (1 - S(w, 0.55, 0.9)) : 0;
    target.copy(fore).add(_c.set(0, 0, 0.09 * pump));
    st.kick = plan.pump ? 0.4 * S(w, 0.55, 0.7) * (1 - S(w, 0.7, 0.9)) : 0;
  }
  st.hand.copy(target).sub(fore);
  return st;
}
