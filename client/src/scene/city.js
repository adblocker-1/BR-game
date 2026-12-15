// Darstellung der Stadtkarte „Tokio“: gemalter Straßenplan, Hochhäuser mit Fensterfassaden,
// Leuchtschilder, Autos, Getränkeautomaten, Brücken, Hochbahn mit Zügen und Fernsehturm.
// Alles entsteht aus der gemeinsamen Weltbeschreibung (shared/city.js) und wird gebündelt gerendert.
import * as THREE from 'three';
import { toon, canvasTexture } from './toon.js';
import { mulberry32 } from '../../../shared/rng.js';
import { SIGN_FONT } from '../assets.js';
import {
  STREET_LINES, streetWidth, isAvenue, SIDEWALK, riverZ, RIVER, PARK, SHRINE, CROSSING, TV_TOWER, RAIL,
} from '../../../shared/city.js';

const TAU = Math.PI * 2;

// ---------- Boden: Straßen, Gehwege, Zebrastreifen, Park, Ufer ----------

function paintGround(world) {
  const H = world.half;
  const span = H * 2 + 24;
  const N = 4096;
  const tex = canvasTexture(N, N, (ctx) => {
    const k = N / span;
    ctx.setTransform(k, 0, 0, k, N / 2, N / 2);
    const rand = mulberry32(world.seed ^ 0x77c1);
    // Umland und Gehwegplatten
    ctx.fillStyle = '#6d6f73';
    ctx.fillRect(-span / 2, -span / 2, span, span);
    ctx.fillStyle = '#c8c2b6';
    ctx.fillRect(-H, -H, H * 2, H * 2);
    // Innenhöfe und Gassen: etwas dunkleres Pflaster mit Fugen
    ctx.fillStyle = '#b4ada1';
    const edges = [-H, ...STREET_LINES, H];
    for (let i = 0; i < edges.length - 1; i++) {
      for (let j = 0; j < edges.length - 1; j++) {
        const x0 = edges[i] + (i ? streetWidth(edges[i]) / 2 + SIDEWALK : 0);
        const x1 = edges[i + 1] - (i < edges.length - 2 ? streetWidth(edges[i + 1]) / 2 + SIDEWALK : 0);
        const z0 = edges[j] + (j ? streetWidth(edges[j]) / 2 + SIDEWALK : 0);
        const z1 = edges[j + 1] - (j < edges.length - 2 ? streetWidth(edges[j + 1]) / 2 + SIDEWALK : 0);
        ctx.fillRect(x0, z0, x1 - x0, z1 - z0);
      }
    }
    ctx.strokeStyle = 'rgba(80,70,60,0.18)';
    ctx.lineWidth = 0.12;
    for (let v = -H; v < H; v += 2) {
      ctx.beginPath(); ctx.moveTo(v, -H); ctx.lineTo(v, H); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-H, v); ctx.lineTo(H, v); ctx.stroke();
    }
    // Fahrbahnen mit Bordstein
    for (const line of STREET_LINES) {
      const w = streetWidth(line);
      ctx.fillStyle = '#8f8a82';
      ctx.fillRect(line - w / 2 - 0.35, -H, w + 0.7, H * 2);
      ctx.fillRect(-H, line - w / 2 - 0.35, H * 2, w + 0.7);
    }
    for (const line of STREET_LINES) {
      const w = streetWidth(line);
      ctx.fillStyle = '#4d5157';
      ctx.fillRect(line - w / 2, -H, w, H * 2);
      ctx.fillRect(-H, line - w / 2, H * 2, w);
    }
    // Asphaltflecken
    for (let i = 0; i < 2600; i++) {
      const line = STREET_LINES[Math.floor(rand() * STREET_LINES.length)];
      const w = streetWidth(line);
      const t = (rand() * 2 - 1) * H, o = (rand() - 0.5) * w;
      ctx.fillStyle = rand() < 0.5 ? 'rgba(30,32,36,0.18)' : 'rgba(120,124,128,0.14)';
      const r = 0.4 + rand() * 1.6;
      if (rand() < 0.5) ctx.fillRect(line + o, t, r, r * 2);
      else ctx.fillRect(t, line + o, r * 2, r);
    }
    // Markierungen zwischen den Kreuzungen
    const isCross = (t) => STREET_LINES.some((l) => Math.abs(l - t) < streetWidth(l) / 2 + 3.2);
    for (const line of STREET_LINES) {
      const w = streetWidth(line);
      const avenue = isAvenue(line);
      for (let t = -H; t < H; t += 1) {
        if (isCross(t) || isCross(t + 1)) continue;
        const dash = Math.floor(t / 3) % 2 === 0;
        const marks = avenue ? [[0, '#f2c230', true], [-w / 4, '#f4f4ef', dash], [w / 4, '#f4f4ef', dash]] : [[0, '#f4f4ef', dash]];
        for (const [o, color, on] of marks) {
          if (!on) continue;
          ctx.fillStyle = color;
          ctx.fillRect(line + o - 0.08, t, 0.16, 1.02);
          ctx.fillRect(t, line + o - 0.08, 1.02, 0.16);
        }
      }
    }
    // Zebrastreifen an jeder Kreuzung (auf allen vier Seiten)
    ctx.fillStyle = '#f2f1ec';
    for (const a of STREET_LINES) {
      for (const b of STREET_LINES) {
        const wa = streetWidth(a) / 2, wb = streetWidth(b) / 2;
        for (const s of [-1, 1]) {
          for (let o = -wa + 0.4; o < wa - 0.4; o += 1) ctx.fillRect(a + o, b + s * (wb + 1.2) - 1.2, 0.5, 2.4);
          for (let o = -wb + 0.4; o < wb - 0.4; o += 1) ctx.fillRect(a + s * (wa + 1.2) - 1.2, b + o, 2.4, 0.5);
        }
      }
    }
    // Große Kreuzung: zusätzlich diagonal (alle Richtungen gleichzeitig grün)
    {
      const { x, z } = CROSSING;
      const w = streetWidth(0) / 2;
      ctx.save();
      ctx.translate(x, z);
      for (const ang of [Math.PI / 4, -Math.PI / 4]) {
        ctx.save();
        ctx.rotate(ang);
        for (let o = -w * 1.25; o < w * 1.25; o += 1) ctx.fillRect(o, -2, 0.5, 4);
        ctx.restore();
      }
      ctx.restore();
    }
    // Plätze am Fernsehturm und vor den großen Gebäuden
    ctx.fillStyle = '#d8cfbf';
    ctx.fillRect(TV_TOWER.x - 18, TV_TOWER.z - 18, 36, 36);
    ctx.strokeStyle = 'rgba(150,120,90,0.5)';
    ctx.lineWidth = 0.4;
    for (let r = 4; r < 18; r += 4) ctx.strokeRect(TV_TOWER.x - r, TV_TOWER.z - r, r * 2, r * 2);
    ctx.fillStyle = '#d6cdbd';
    for (const d of world.districts) ctx.fillRect(d.x - 21, d.z - 18, 42, 36);
    // Schreinpark: Rasen über die Parkfläche, Kieswege, Moos
    ctx.fillStyle = '#5f8a46';
    ctx.fillRect(PARK.x0, PARK.z0, PARK.x1 - PARK.x0, PARK.z1 - PARK.z0);
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(40,80,30,0.25)' : 'rgba(150,170,80,0.2)';
      const r = 1 + rand() * 5;
      ctx.beginPath();
      ctx.arc(PARK.x0 + rand() * (PARK.x1 - PARK.x0), PARK.z0 + rand() * (PARK.z1 - PARK.z0), r, 0, TAU);
      ctx.fill();
    }
    ctx.strokeStyle = '#d9ceb2';
    ctx.lineCap = 'round';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(SHRINE.x, PARK.z1 + 2);
    ctx.lineTo(SHRINE.x, SHRINE.z);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(SHRINE.x, (PARK.z0 + PARK.z1) / 2, 62, 66, 0, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = '#d9ceb2';
    ctx.fillRect(SHRINE.x - 14, SHRINE.z - 10, 28, 22);
    // Flussufer: Kaimauer aus Stein und Uferweg
    for (let x = -H - 12; x < H + 12; x += 0.5) {
      const zc = riverZ(x);
      ctx.fillStyle = '#d3cbbb';
      ctx.fillRect(x, zc - RIVER.half - RIVER.bank - 4, 0.6, 4);
      ctx.fillRect(x, zc + RIVER.half + RIVER.bank, 0.6, 4);
      ctx.fillStyle = '#8e8a80';
      ctx.fillRect(x, zc - RIVER.half - RIVER.bank, 0.6, RIVER.bank + 1);
      ctx.fillRect(x, zc + RIVER.half - 1, 0.6, RIVER.bank + 1);
      ctx.fillStyle = '#5d6b5c';
      ctx.fillRect(x, zc - RIVER.half + 0.8, 0.6, RIVER.half * 2 - 1.6);
    }
  });
  tex.flipY = false;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Flaches Gelände der Stadt (Fluss liegt tiefer), 4 × 4 Kacheln für die Sichtfeld-Auswahl
export function buildCityGround(world, step = 1.5) {
  const map = paintGround(world);
  const H = world.half;
  const size = H * 2 + 24;
  const tiles = 4;
  const tileSize = size / tiles;
  const seg = Math.max(8, Math.ceil(tileSize / Math.max(2, step)));
  const material = new THREE.MeshLambertMaterial({ map });
  material.userData.transient = true;
  const group = new THREE.Group();
  const n = new THREE.Vector3();
  for (let tx = 0; tx < tiles; tx++) {
    for (let tz = 0; tz < tiles; tz++) {
      const cx = -size / 2 + (tx + 0.5) * tileSize;
      const cz = -size / 2 + (tz + 0.5) * tileSize;
      const geo = new THREE.PlaneGeometry(tileSize, tileSize, seg, seg);
      geo.rotateX(-Math.PI / 2);
      geo.translate(cx, 0, cz);
      const pos = geo.attributes.position, uv = geo.attributes.uv, normal = geo.attributes.normal;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        pos.setY(i, world.heightAt(x, z));
        uv.setXY(i, x / size + 0.5, z / size + 0.5);
        n.set(world.heightAt(x - 0.5, z) - world.heightAt(x + 0.5, z), 1, world.heightAt(x, z - 0.5) - world.heightAt(x, z + 0.5)).normalize();
        normal.setXYZ(i, n.x, n.y, n.z);
      }
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, material);
      m.receiveShadow = true;
      group.add(m);
    }
  }
  group.userData.map = map;
  return group;
}

// ---------- Fassaden ----------

const FLOOR = 3.5; // Stockwerkshöhe
const BAY = 3; // Fensterachse
const facadeCache = new Map();

// Kachelbare Fassade: 4 Achsen × 4 Geschosse je Textur
function facadeTexture(style) {
  if (facadeCache.has(style)) return facadeCache.get(style);
  const tex = canvasTexture(256, 256, (ctx, w, h) => {
    const cw = w / 4, ch = h / 4;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        const x = i * cw, y = j * ch;
        const lit = ((i * 7 + j * 13) % 5) === 0;
        const glass = lit ? '#ffe6a8' : ((i + j) % 3 === 0 ? '#5d7591' : '#3e5571');
        if (style === 'glass') {
          ctx.fillStyle = lit ? '#cfe6f3' : '#9ec1da';
          ctx.fillRect(x + 1, y + 1, cw - 2, ch - 2);
          ctx.fillStyle = 'rgba(255,255,255,0.35)';
          ctx.fillRect(x + 4, y + 4, cw * 0.25, ch - 10);
          ctx.fillStyle = '#4d6a85';
          ctx.fillRect(x, y + ch - 5, cw, 5);
        } else if (style === 'office') {
          ctx.fillStyle = glass;
          ctx.fillRect(x, y + ch * 0.3, cw, ch * 0.5);
          ctx.fillStyle = '#d8dde3';
          ctx.fillRect(x + cw - 3, y + ch * 0.3, 3, ch * 0.5);
        } else if (style === 'tile') {
          ctx.fillStyle = glass;
          ctx.fillRect(x + cw * 0.18, y + ch * 0.2, cw * 0.64, ch * 0.55);
          // Balkon mit Brüstung
          ctx.fillStyle = '#e9e5de';
          ctx.fillRect(x, y + ch * 0.72, cw, ch * 0.2);
          ctx.fillStyle = '#b9b2a6';
          ctx.fillRect(x, y + ch * 0.9, cw, 3);
        } else {
          ctx.fillStyle = 'rgba(0,0,0,0.18)';
          ctx.fillRect(x + cw * 0.2 + 2, y + ch * 0.22 + 2, cw * 0.6, ch * 0.56);
          ctx.fillStyle = glass;
          ctx.fillRect(x + cw * 0.2, y + ch * 0.22, cw * 0.6, ch * 0.56);
          ctx.fillStyle = 'rgba(255,255,255,0.8)';
          ctx.fillRect(x + cw * 0.18, y + ch * 0.78, cw * 0.64, 3);
          if (style === 'brick') {
            ctx.fillStyle = 'rgba(80,30,20,0.18)';
            for (let r = 0; r < ch; r += 6) ctx.fillRect(x, y + r, cw, 1);
          }
        }
      }
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  facadeCache.set(style, tex);
  return tex;
}

let shopTex;
function shopTexture() {
  if (shopTex) return shopTex;
  shopTex = canvasTexture(256, 64, (ctx, w, h) => {
    const colors = ['#d94f5c', '#f2b134', '#3a7ca5', '#5c946e', '#8a5cc2', '#e07a3f', '#2a2f3a', '#f5f5f0'];
    for (let i = 0; i < 4; i++) {
      const x = i * 64;
      ctx.fillStyle = '#3d3a3a';
      ctx.fillRect(x, 0, 64, h);
      ctx.fillStyle = colors[i * 2];
      ctx.fillRect(x, 0, 64, 14);
      ctx.fillStyle = '#ffe9b8';
      ctx.fillRect(x + 6, 22, 52, 36);
      ctx.fillStyle = 'rgba(60,40,30,0.55)';
      ctx.fillRect(x + 30, 22, 3, 36);
      ctx.fillStyle = colors[i * 2 + 1];
      for (let k = 0; k < 4; k++) ctx.fillRect(x + 8 + k * 13, 15, 7, 6);
    }
  });
  shopTex.wrapS = shopTex.wrapT = THREE.RepeatWrapping;
  return shopTex;
}

// Leuchtschilder mit Wörtern (senkrecht, wie in Einkaufsstraßen)
const SIGN_WORDS = ['ラーメン', 'カラオケ', '本屋', 'ゲーム', 'すし', '薬局', 'カフェ', '雲'];
let signTex;
function signTexture() {
  if (signTex) return signTex;
  signTex = canvasTexture(512, 512, (ctx) => {
    const bg = ['#c81d3a', '#1d5fc8', '#f2b41d', '#1da36b', '#7b2fc8', '#e8651d', '#111827', '#d61d8f'];
    SIGN_WORDS.forEach((word, i) => {
      const x = i * 64;
      ctx.fillStyle = bg[i];
      ctx.fillRect(x, 0, 64, 512);
      ctx.strokeStyle = '#fff6d8';
      ctx.lineWidth = 4;
      ctx.strokeRect(x + 5, 5, 54, 502);
      ctx.fillStyle = i === 2 ? '#1b1b1b' : '#fffdf2';
      ctx.font = `bold 46px "${SIGN_FONT}", "Noto Sans JP", "Hiragino Sans", "Yu Gothic", "Meiryo", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const chars = [...word];
      const step = Math.min(96, 460 / chars.length);
      chars.forEach((c, k) => ctx.fillText(c, x + 32, 256 + (k - (chars.length - 1) / 2) * step));
    });
  });
  return signTex;
}

let screenTex;
function screenTexture() {
  if (screenTex) return screenTex;
  screenTex = canvasTexture(512, 256, (ctx) => {
    // vier abstrakte Werbetafeln nebeneinander
    const sets = [['#ff5fa2', '#ffd23f'], ['#3fd0ff', '#7b2fc8'], ['#7dff6a', '#1d5fc8'], ['#ff8c3a', '#c81d3a']];
    sets.forEach(([a, b], i) => {
      const x = i * 128;
      const g = ctx.createLinearGradient(x, 0, x + 128, 256);
      g.addColorStop(0, a);
      g.addColorStop(1, b);
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 128, 256);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.arc(x + 64, 100, 34 + i * 4, 0, TAU);
      ctx.fill();
      ctx.fillStyle = b;
      ctx.beginPath();
      ctx.arc(x + 64 + (i - 1.5) * 6, 100, 18, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + 18, 170, 92, 14);
      ctx.fillRect(x + 30, 196, 68, 10);
    });
  });
  return screenTex;
}

// Leuchtschilder und Automaten pulsieren leicht (einzelne flackern wie eine defekte Röhre),
// Videowände wechseln alle paar Sekunden die Werbung. Jedes Schild trägt einen eigenen Zufallswert (aSeed).
const basic = new Map();
const glowTime = { value: 0 };
function glowMaterial(kind) {
  if (!basic.has(kind)) {
    const map = kind === 'sign' ? signTexture() : screenTexture();
    const m = new THREE.MeshBasicMaterial({ map, toneMapped: false });
    m.uniforms = { uTime: glowTime }; // wird mit den animierten Materialien der Welt fortgeschrieben
    if (kind === 'screen') m.defines = { GLOW_SCREEN: '' };
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = glowTime;
      shader.vertexShader = 'attribute float aSeed;\nvarying float vSeed;\n' + shader.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSeed = aSeed;');
      shader.fragmentShader = 'uniform float uTime;\nvarying float vSeed;\n' + shader.fragmentShader
        .replace('#include <map_fragment>', `
          vec2 gUv = vMapUv;
          #ifdef GLOW_SCREEN
            float slot = floor(uTime / 7.0 + vSeed * 4.0);
            gUv.x = mod(gUv.x + slot * 0.25, 1.0);
            float since = fract(uTime / 7.0 + vSeed * 4.0) * 7.0;
          #endif
          diffuseColor *= texture2D(map, gUv);
          #ifdef GLOW_SCREEN
            diffuseColor.rgb *= 0.9 + 0.1 * sin(uTime * 2.0 + vSeed * 30.0);
            diffuseColor.rgb += smoothstep(0.35, 0.0, since) * 0.5; // kurzes Aufblitzen beim Wechsel
            diffuseColor.rgb += smoothstep(0.985, 1.0, sin(gUv.y * 2.5 - uTime * 1.4 + vSeed * 9.0)) * 0.2;
          #else
            float pulse = 0.86 + 0.14 * sin(uTime * (1.1 + vSeed * 2.2) + vSeed * 40.0);
            float flick = vSeed > 0.88 ? step(0.22, fract(sin(floor(uTime * 9.0) * (vSeed * 91.7 + 1.3)) * 437.58)) : 1.0;
            diffuseColor.rgb *= pulse * mix(0.45, 1.0, flick);
          #endif
        `);
    };
    m.customProgramCacheKey = () => `city-glow-${kind}`;
    basic.set(kind, m);
  }
  return basic.get(kind);
}

// Für game.js -> animateWorld (uTime)
export function cityGlowMaterials() {
  return [...basic.values()];
}

function withSeed(geo, seed) {
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count).fill(seed), 1));
  return geo;
}

// UVs einer Box auf einen Ausschnitt der Textur (u0..u1) legen
function atlasUv(geo, u0, u1) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, u0 + uv.getX(i) * (u1 - u0));
  return geo;
}

// Box mit Fassaden-UVs in Metern (Fensterachsen bleiben auf allen Seiten gleich breit)
function facadeBox(w, h, d) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  // Reihenfolge der Seiten: +x, -x, +y, -y, +z, -z (je 4 Punkte)
  const widths = [d, d, w, w, w, w];
  for (let f = 0; f < 6; f++) {
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      if (f === 2 || f === 3) uv.setXY(i, 0.01, 0.01);
      else uv.setXY(i, (uv.getX(i) * widths[f]) / (BAY * 4), (uv.getY(i) * h) / (FLOOR * 4));
    }
  }
  return geo;
}

function addBuilding(b, fine, d, { mat }) {
  const { x, z, hx, hz } = d;
  const y0 = d.y0 + 0.35;
  const top = d.y0 + d.h;
  const shop = 4.2;
  const bodyH = top - y0 - shop;
  // Erdgeschoss mit Läden, darüber die Fassade
  const shopGeo = new THREE.BoxGeometry(hx * 2 + 0.1, shop, hz * 2 + 0.1);
  {
    const uv = shopGeo.attributes.uv;
    const widths = [hz * 2, hz * 2, hx * 2, hx * 2, hx * 2, hx * 2];
    for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      if (f === 2 || f === 3) uv.setXY(i, 0.99, 0.5);
      else uv.setX(i, (uv.getX(i) * widths[f]) / 16);
    }
  }
  b.add(shopGeo, mat(x, y0 + shop / 2, z), toon('#ffffff', { map: shopTexture() }));
  b.add(facadeBox(hx * 2, bodyH, hz * 2), mat(x, y0 + shop + bodyH / 2, z), toon(d.color, { map: facadeTexture(d.style) }));
  // Gesims über dem Laden und Dachrand
  fine.add(new THREE.BoxGeometry(hx * 2 + 0.5, 0.25, hz * 2 + 0.5), mat(x, y0 + shop, z), '#7b7670');
  b.add(new THREE.BoxGeometry(hx * 2 + 0.3, 0.4, hz * 2 + 0.3), mat(x, top - 0.1, z), '#6f6b66');
  for (const s of [-1, 1]) {
    b.add(new THREE.BoxGeometry(hx * 2 + 0.3, 0.9, 0.3), mat(x, top + 0.45, z + s * hz), '#8b8680');
    b.add(new THREE.BoxGeometry(0.3, 0.9, hz * 2 + 0.3), mat(x + s * hx, top + 0.45, z), '#8b8680');
  }
  // Dachaufbauten: Technikhaus, Lüfter, Wassertank
  const kit = d.roofKit;
  if (kit !== 0 && hx > 3 && hz > 3) {
    b.add(new THREE.BoxGeometry(Math.min(5, hx), 2.6, Math.min(4, hz)), mat(x - hx * 0.35, top + 1.3, z + hz * 0.3), '#a9a49c');
    for (let i = 0; i < 2; i++) fine.add(new THREE.BoxGeometry(1.3, 0.9, 1.0), mat(x + hx * 0.4, top + 0.45, z - hz * 0.5 + i * 1.6), '#d7d9db');
    if (kit === 2) {
      b.add(new THREE.CylinderGeometry(1.2, 1.2, 2.4, 12), mat(x + hx * 0.3, top + 3.2, z + hz * 0.3), '#7d8a96');
      for (const [u, v] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) fine.add(new THREE.BoxGeometry(0.15, 2, 0.15), mat(x + hx * 0.3 + u, top + 1, z + hz * 0.3 + v), '#5b636b');
    }
  }
  // Senkrechtes Leuchtschild an einer Hausecke
  if (d.sign) {
    const side = d.signSide;
    const len = Math.min(bodyH * 0.6, 14);
    const word = (Math.abs(Math.floor(x * 7 + z * 3)) % SIGN_WORDS.length);
    const geo = atlasUv(new THREE.BoxGeometry(side < 2 ? 0.35 : 1.6, len, side < 2 ? 1.6 : 0.35), word / 8 + 0.004, (word + 1) / 8 - 0.004);
    const sx = side === 0 ? hx + 0.9 : side === 1 ? -hx - 0.9 : hx * 0.6;
    const sz = side === 2 ? hz + 0.9 : side === 3 ? -hz - 0.9 : hz * 0.6;
    b.add(withSeed(geo, (Math.abs(Math.sin(x * 12.9898 + z * 78.233)) * 43758.5453) % 1), mat(x + sx, y0 + shop + 1 + len / 2, z + sz), glowMaterial('sign'));
  }
  // Große Videowand an der Kreuzung
  if (d.screen) {
    const fx = Math.abs(x) > Math.abs(z);
    const sgn = fx ? -Math.sign(x) : -Math.sign(z);
    const sw = Math.min(fx ? hz : hx, 9) * 1.6;
    const sh = Math.min(bodyH * 0.45, 10);
    const pick = Math.abs(Math.floor(x + z)) % 4;
    const geo = atlasUv(new THREE.PlaneGeometry(sw, sh), pick / 4, (pick + 1) / 4);
    const px = fx ? x + sgn * (hx + 0.3) : x;
    const pz = fx ? z : z + sgn * (hz + 0.3);
    const ry = fx ? (sgn > 0 ? Math.PI / 2 : -Math.PI / 2) : (sgn > 0 ? 0 : Math.PI);
    b.add(withSeed(geo, (Math.abs(Math.sin(x * 4.1 + z * 7.7)) * 9187.31) % 1), mat(px, top - sh / 2 - 2, pz, 0, ry, 0), glowMaterial('screen'));
    b.add(new THREE.BoxGeometry(fx ? 0.2 : sw + 0.6, sh + 0.6, fx ? sw + 0.6 : 0.2), mat(px - (fx ? sgn * 0.2 : 0), top - sh / 2 - 2, pz - (fx ? 0 : sgn * 0.2)), '#22252b');
  }
}

function addCar(b, fine, d, { mat }) {
  const { x, z } = d;
  const y = d.y0 + 0.35;
  const along = d.alongX; // Längsachse entlang x?
  const L = 4.2, W = 1.8;
  const ry = along ? Math.PI / 2 : 0;
  b.add(new THREE.BoxGeometry(W, 0.75, L), mat(x, y + 0.6, z, 0, ry, 0), d.color);
  b.add(new THREE.BoxGeometry(W * 0.9, 0.6, L * 0.5), mat(x, y + 1.25, z, 0, ry, 0), '#2c3640');
  b.add(new THREE.BoxGeometry(W * 0.92, 0.08, L * 0.48), mat(x, y + 1.58, z, 0, ry, 0), d.color);
  for (const [u, v] of [[-0.85, -1.3], [0.85, -1.3], [-0.85, 1.3], [0.85, 1.3]]) {
    const [ox, oz] = along ? [v, u] : [u, v];
    fine.add(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 10), mat(x + ox, y + 0.34, z + oz, along ? Math.PI / 2 : 0, 0, along ? 0 : Math.PI / 2), '#1b1c1f');
  }
  for (const s of [-1, 1]) {
    const [ox, oz] = along ? [s * L * 0.5, 0] : [0, s * L * 0.5];
    fine.add(new THREE.BoxGeometry(along ? 0.05 : 1.2, 0.18, along ? 1.2 : 0.05), mat(x + ox, y + 0.75, z + oz), s > 0 ? '#fff3c4' : '#ff3b30');
  }
}

function addVending(b, fine, d, { mat }) {
  const y = d.y0 + 0.35;
  b.add(new THREE.BoxGeometry(d.hx * 2, 1.9, d.hz * 2), mat(d.x, y + 0.95, d.z), d.color);
  const f = d.facing; // 0: +x, 1: -x, 2: +z, 3: -z (zur Straße)
  const nx = f === 0 ? 1 : f === 1 ? -1 : 0, nz = f === 2 ? 1 : f === 3 ? -1 : 0;
  const along = nz !== 0;
  fine.add(withSeed(new THREE.BoxGeometry(along ? d.hx * 1.6 : 0.04, 0.9, along ? 0.04 : d.hz * 1.6), (Math.abs(Math.sin(d.x * 3.7 + d.z * 5.3)) * 7919.3) % 1),
    mat(d.x + nx * (d.hx + 0.02), y + 1.25, d.z + nz * (d.hz + 0.02)), glowMaterial('vending'));
}

function addBarrier(b, fine, d, { mat }) {
  const y = d.y0 + 0.35;
  b.add(new THREE.BoxGeometry(d.hx * 2, 0.75, d.hz * 2), mat(d.x, y + 0.38, d.z), '#f2c230');
  fine.add(new THREE.BoxGeometry(d.hx * 2 + 0.02, 0.16, d.hz * 2 + 0.02), mat(d.x, y + 0.5, d.z), '#2a2a2a');
}

function addBridge(b, fine, d, { mat }) {
  const { x, z, hx, hz } = d;
  b.add(new THREE.BoxGeometry(hx * 2, 0.75, hz * 2), mat(x, -0.37, z), '#9a958c');
  b.add(new THREE.BoxGeometry(hx * 2 - 0.4, 0.03, hz * 2), mat(x, 0.01, z), '#53575d');
  for (const s of [-1, 1]) {
    // rote Holzgeländer wie an alten Stadtbrücken
    b.add(new THREE.BoxGeometry(0.3, 0.16, hz * 2), mat(x + s * (hx - 0.25), 1.0, z), '#c8442f');
    for (let t = -hz; t <= hz; t += 2.5) fine.add(new THREE.BoxGeometry(0.22, 1.0, 0.22), mat(x + s * (hx - 0.25), 0.5, z + t), '#c8442f');
    for (const e of [-1, 1]) b.add(new THREE.CylinderGeometry(0.22, 0.28, 1.5, 8), mat(x + s * (hx - 0.25), 0.75, z + e * hz), '#7a2a22');
  }
  // Bogen unter der Fahrbahn
  const arch = new THREE.TorusGeometry(RIVER.half + 1, 0.5, 6, 24, Math.PI);
  b.add(arch, mat(x, -3.6, z, 0, Math.PI / 2, 0, 1, 0.18, 1), '#8c877e');
}

function addRailway(b, fine, d, { mat }) {
  const { x, len, y0, top, half } = d;
  const seg = 32;
  for (let z = -len / 2; z < len / 2; z += seg) {
    const zc = z + seg / 2;
    b.add(new THREE.BoxGeometry(half * 2, top - y0, seg), mat(x, (y0 + top) / 2, zc), '#b8b3aa');
    b.add(new THREE.BoxGeometry(half * 2 + 0.4, 0.3, seg), mat(x, y0 + 0.15, zc), '#8e8a83');
    for (const s of [-1, 1]) {
      b.add(new THREE.BoxGeometry(0.4, 1.0, seg), mat(x + s * (half - 0.2), top + 0.5, zc), '#d4cfc5');
      fine.add(new THREE.BoxGeometry(0.12, 0.14, seg), mat(x - 1.6 + s * 0.75, top + 0.07, zc), '#7c7f84');
      fine.add(new THREE.BoxGeometry(0.12, 0.14, seg), mat(x + 1.6 + s * 0.75, top + 0.07, zc), '#7c7f84');
    }
    // Oberleitungsmasten
    fine.add(new THREE.BoxGeometry(0.2, 5, 0.2), mat(x + half - 0.5, top + 2.5, zc), '#5d6166');
    fine.add(new THREE.BoxGeometry(half * 2 - 1, 0.15, 0.15), mat(x, top + 4.9, zc), '#5d6166');
  }
}

function addPillar(b, fine, d, { mat }) {
  const { x, z, top, half } = d;
  for (const s of [-1, 1]) b.add(new THREE.BoxGeometry(0.9, top, 1.4), mat(x + s * (half + 0.45), top / 2 - 0.4, z), '#a8a399');
  b.add(new THREE.BoxGeometry(half * 2 + 1.8, 0.9, 1.6), mat(x, top - 1.05, z), '#a8a399');
}

function addTrain(b, fine, d, { mat }) {
  const { x, z, hx, hz, h, y0, color } = d;
  b.add(new THREE.BoxGeometry(hx * 2, h - 0.5, hz * 2), mat(x, y0 + 0.5 + (h - 0.5) / 2, z), color);
  b.add(new THREE.BoxGeometry(hx * 2 + 0.04, 0.9, hz * 2 - 1.2), mat(x, y0 + 2.2, z), '#2d3742');
  b.add(new THREE.BoxGeometry(hx * 2 + 0.05, 0.3, hz * 2), mat(x, y0 + 1.25, z), '#3a9b5c');
  b.add(new THREE.BoxGeometry(hx * 2 - 0.4, 0.2, hz * 2 - 0.4), mat(x, y0 + h + 0.1, z), '#b6b9bd');
  b.add(new THREE.BoxGeometry(hx * 2 - 0.2, 0.5, hz * 2 - 0.6), mat(x, y0 + 0.25, z), '#3b3d42');
  for (const s of [-1, 1]) {
    if ((s < 0 && d.first) || (s > 0 && d.last)) fine.add(new THREE.BoxGeometry(hx * 1.6, 1, 0.05), mat(x, y0 + 2.2, z + s * (hz + 0.02)), '#20262e');
  }
}

// Fernsehturm: Stahlgerüst in Rot und Weiß, Plattform in 24 m, Spitze bei 92 m
function addTvTower(b, fine, d, { mat }) {
  const { x, z, deck, legs, deckHalf } = d;
  const red = '#ec5a2c', white = '#f3efe6';
  const beam = (a, c, w, color, batch = b) => {
    const dir = new THREE.Vector3().subVectors(c, a);
    const len = dir.length();
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3().addVectors(a, c).multiplyScalar(0.5),
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()),
      new THREE.Vector3(1, 1, 1),
    );
    batch.add(new THREE.BoxGeometry(w, len, w), m, color);
  };
  // Radius des Gerüsts über der Höhe: unten fast senkrecht (passt zu den kletterbaren Beinen), oben schlank
  const radius = (y) => (y <= deck ? legs - (legs - 9) * (y / deck) : 6.2 - 5 * ((y - deck) / (78 - deck)) ** 0.8);
  const levels = [0, 8, 16, deck, 34, 44, 54, 64, 72, 78];
  for (let i = 0; i < levels.length - 1; i++) {
    const ya = levels[i], yb = levels[i + 1];
    const ra = ya === deck ? 6.2 : radius(ya), rb = radius(yb);
    const color = i % 2 ? white : red;
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      beam(new THREE.Vector3(x + sx * ra, ya, z + sz * ra), new THREE.Vector3(x + sx * rb, yb, z + sz * rb), i < 3 ? 1.3 : 0.8, color);
    }
    // Kreuzstreben auf allen vier Seiten
    for (let k = 0; k < 4; k++) {
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      const [ax, az] = c[k], [bx, bz] = c[(k + 1) % 4];
      beam(new THREE.Vector3(x + ax * ra, ya, z + az * ra), new THREE.Vector3(x + bx * rb, yb, z + bz * rb), 0.28, color, fine);
      beam(new THREE.Vector3(x + bx * ra, ya, z + bz * ra), new THREE.Vector3(x + ax * rb, yb, z + az * rb), 0.28, color, fine);
      beam(new THREE.Vector3(x + ax * rb, yb, z + az * rb), new THREE.Vector3(x + bx * rb, yb, z + bz * rb), 0.4, color);
    }
  }
  // Fußpunkte als Betonsockel
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.add(new THREE.CylinderGeometry(1.1, 1.3, 1.2, 10), mat(x + sx * legs, 0.4, z + sz * legs), '#a39d93');
  // Aussichtsplattform mit Geländer
  b.add(new THREE.BoxGeometry(deckHalf * 2, 0.6, deckHalf * 2), mat(x, deck + 0.3, z), '#d9d4cb');
  b.add(new THREE.BoxGeometry(deckHalf * 2 + 0.4, 0.25, deckHalf * 2 + 0.4), mat(x, deck, z), red);
  const rail = (deckHalf - 2.4) * 2;
  for (const s of [-1, 1]) {
    b.add(new THREE.BoxGeometry(0.3, 1.1, rail), mat(x + s * (deckHalf - 0.15), deck + 1.15, z), red);
    b.add(new THREE.BoxGeometry(rail, 1.1, 0.3), mat(x, deck + 1.15, z + s * (deckHalf - 0.15)), red);
  }
  // Obere Kanzel (nur Kulisse) und Antenne
  b.add(new THREE.CylinderGeometry(4.2, 3.6, 4, 12), mat(x, 56, z), white);
  b.add(new THREE.CylinderGeometry(4.4, 4.4, 0.4, 12), mat(x, 58.2, z), red);
  b.add(new THREE.CylinderGeometry(0.35, 0.7, 16, 8), mat(x, 86, z), red);
  for (let i = 0; i < 4; i++) b.add(new THREE.CylinderGeometry(0.75, 0.75, 1, 8), mat(x, 80 + i * 3.5, z), i % 2 ? red : white);
  fine.add(new THREE.SphereGeometry(0.5, 10, 8), mat(x, 94.3, z), new THREE.MeshBasicMaterial({ color: '#ff3b30' }));
}

export function addCityDecor(b, fine, d, helpers) {
  switch (d.type) {
    case 'building': addBuilding(b, fine, d, helpers); break;
    case 'car': addCar(b, fine, d, helpers); break;
    case 'vending': addVending(b, fine, d, helpers); break;
    case 'barrier': addBarrier(b, fine, d, helpers); break;
    case 'bridge': addBridge(b, fine, d, helpers); break;
    case 'railway': addRailway(b, fine, d, helpers); break;
    case 'pillar': addPillar(b, fine, d, helpers); break;
    case 'train': addTrain(b, fine, d, helpers); break;
    case 'tvtower': addTvTower(b, fine, d, helpers); break;
    default: break;
  }
}

// Vorstadt hinter der Kartengrenze: dichte, schlichte Häuserblöcke als Silhouette
export function buildCitySkyline(batch, world) {
  const rand = mulberry32(world.seed ^ 0x5c1e);
  const H = world.half;
  const colors = ['#8e98a6', '#a7aeb8', '#7a8594', '#b9b3a8', '#6f7d8f'];
  const m = new THREE.Matrix4();
  for (let i = 0; i < 900; i++) {
    const a = rand() * TAU;
    const r = H * 1.08 + rand() * 330;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.max(Math.abs(x), Math.abs(z)) < H + 30) continue;
    const far = (r - H) / 330;
    const h = 8 + rand() * 30 + (rand() < 0.12 ? 50 + rand() * 60 : 0) * (1 - far * 0.3);
    const w = 10 + rand() * 16, l = 10 + rand() * 16;
    m.compose(new THREE.Vector3(x, h / 2 - 1, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.round(a / (Math.PI / 2)) * (Math.PI / 2)), new THREE.Vector3(1, 1, 1));
    batch.add(new THREE.BoxGeometry(w, h, l), m.clone(), colors[Math.floor(rand() * colors.length)]);
  }
}
