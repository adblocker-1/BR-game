// Darstellung der Stadtkarte „Tokio“: gemalter Straßenplan, Hochhäuser mit Fensterfassaden,
// Leuchtschilder, Autos, Getränkeautomaten, Brücken, Hochbahn mit Zügen und Fernsehturm.
// Alles entsteht aus der gemeinsamen Weltbeschreibung (shared/city.js) und wird gebündelt gerendert.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toon, canvasTexture } from './toon.js';
import { realisticSurfaces, bindSurface, surfaceMean, plainMaterial, SURFACES } from './surfaces.js';
import { mulberry32 } from '../../../shared/rng.js';
import { SIGN_FONT } from '../assets.js';
import {
  STREET_LINES, streetWidth, isAvenue, SIDEWALK, riverZ, RIVER, PARK, SHRINE, CROSSING, TV_TOWER, RAIL, cityRiverHeight,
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
    paintDevastation(ctx, world, rand);
  });
  tex.flipY = false;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Welche Oberfläche wo liegt (für realistische Texturen): R = Asphalt, G = Gehwegplatten, B = Rasen,
// nichts = Beton (Bordsteine, Kaimauern). Gleiche Aufteilung wie paintGround, nur gröber (2 px je Meter).
function paintZones(world) {
  const H = world.half;
  const span = H * 2 + 24;
  const N = 2048;
  const tex = canvasTexture(N, N, (ctx) => {
    const k = N / span;
    ctx.setTransform(k, 0, 0, k, N / 2, N / 2);
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(-span / 2, -span / 2, span, span);
    ctx.fillStyle = '#00ff00';
    ctx.fillRect(-H, -H, H * 2, H * 2);
    for (const line of STREET_LINES) {
      const w = streetWidth(line);
      ctx.fillStyle = '#000000';
      ctx.fillRect(line - w / 2 - 0.35, -H, w + 0.7, H * 2);
      ctx.fillRect(-H, line - w / 2 - 0.35, H * 2, w + 0.7);
    }
    ctx.fillStyle = '#ff0000';
    for (const line of STREET_LINES) {
      const w = streetWidth(line);
      ctx.fillRect(line - w / 2, -H, w, H * 2);
      ctx.fillRect(-H, line - w / 2, H * 2, w);
    }
    ctx.fillStyle = '#0000ff';
    ctx.fillRect(PARK.x0, PARK.z0, PARK.x1 - PARK.x0, PARK.z1 - PARK.z0);
    ctx.strokeStyle = '#00ff00';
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
    ctx.fillStyle = '#00ff00';
    ctx.fillRect(SHRINE.x - 14, SHRINE.z - 10, 28, 22);
    for (let x = -H - 12; x < H + 12; x += 0.5) {
      const zc = riverZ(x);
      ctx.fillStyle = '#00ff00';
      ctx.fillRect(x, zc - RIVER.half - RIVER.bank - 4, 0.6, 4);
      ctx.fillRect(x, zc + RIVER.half + RIVER.bank, 0.6, 4);
      ctx.fillStyle = '#000000';
      ctx.fillRect(x, zc - RIVER.half - RIVER.bank, 0.6, RIVER.half * 2 + RIVER.bank * 2);
    }
  });
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

// Realistischer Stadtboden: die gemalte Karte (Markierungen, Zebrastreifen, Ruß, Risse) bleibt der Farbton,
// darüber liegt je nach Zone die Struktur von Asphalt, Gehwegplatten, Rasen oder Beton samt Normal-Map.
function realGroundMaterial(world, map, size) {
  const material = new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, roughness: 0.9, metalness: 0 });
  // Normal-Map nur, damit Three.js die Tangenten-Berechnung einbaut; die echte Normale kommt aus tN
  bindSurface('asphalt', 'normal', (t) => { material.normalMap = t; });
  const ids = ['asphalt', 'sidewalk', 'grass', 'concrete'];
  const uniforms = { uZones: { value: paintZones(world) } };
  ids.forEach((id, i) => {
    uniforms[`uT${i}`] = { value: null };
    uniforms[`uN${i}`] = { value: null };
    uniforms[`uM${i}`] = { value: surfaceMean(id) };
    bindSurface(id, 'color', (t) => { uniforms[`uT${i}`].value = t; });
    bindSurface(id, 'normal', (t) => { uniforms[`uN${i}`].value = t; });
  });
  const k = (id) => (size / SURFACES[id].size).toFixed(4);
  const ns = (id) => SURFACES[id].normal.toFixed(2);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uZones, uT0, uT1, uT2, uT3, uN0, uN1, uN2, uN3;
        uniform vec3 uM0, uM1, uM2, uM3;
        vec3 nrm(sampler2D t, vec2 uv, float s) { vec3 n = texture2D(t, uv).xyz * 2.0 - 1.0; n.xy *= s; return n; }`)
      .replace('#include <map_fragment>', `
        #include <map_fragment>
        vec3 tN = vec3(0.0, 0.0, 1.0);
        {
          vec3 z = texture2D(uZones, vMapUv).rgb;
          float c = clamp(1.0 - z.r - z.g - z.b, 0.0, 1.0);
          vec2 u0 = vMapUv * ${k('asphalt')}, u1 = vMapUv * ${k('sidewalk')}, u2 = vMapUv * ${k('grass')}, u3 = vMapUv * ${k('concrete')};
          // Struktur relativ zur mittleren Farbe der Textur: gemalter Farbton bleibt, Details kommen dazu
          vec3 detail = z.r * texture2D(uT0, u0).rgb / uM0 + z.g * mix(vec3(1.0), texture2D(uT1, u1).rgb / uM1, 0.55)
            + z.b * texture2D(uT2, u2).rgb / uM2 + c * texture2D(uT3, u3).rgb / uM3;
          diffuseColor.rgb *= clamp(detail, 0.0, 2.5);
          tN = z.r * nrm(uN0, u0, ${ns('asphalt')}) + z.g * nrm(uN1, u1, ${ns('sidewalk')}) + z.b * nrm(uN2, u2, ${ns('grass')}) + c * nrm(uN3, u3, ${ns('concrete')});
          tN = normalize(tN + vec3(0.0, 0.0, 0.001));
        }`)
      .replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', 'vec3 mapN = tN;');
  };
  material.customProgramCacheKey = () => 'city-ground-real';
  material.userData.transient = true;
  return material;
}

// Flaches Gelände der Stadt (Fluss liegt tiefer), 4 × 4 Kacheln für die Sichtfeld-Auswahl
export function buildCityGround(world, step = 1.5) {
  const map = paintGround(world);
  const H = world.half;
  const size = H * 2 + 24;
  const tiles = 4;
  const tileSize = size / tiles;
  const seg = Math.max(8, Math.ceil(tileSize / Math.max(2, step)));
  // Löcher im Boden (Risse, Krater) sind in der Textur durchsichtig, darunter liegt das feine Rissgelände
  const material = realisticSurfaces() ? realGroundMaterial(world, map, size) : new THREE.MeshLambertMaterial({ map, alphaTest: 0.5 });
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
        pos.setY(i, cityRiverHeight(x, z));
        uv.setXY(i, x / size + 0.5, z / size + 0.5);
        n.set(cityRiverHeight(x - 0.5, z) - cityRiverHeight(x + 0.5, z), 1, cityRiverHeight(x, z - 0.5) - cityRiverHeight(x, z + 0.5)).normalize();
        normal.setXYZ(i, n.x, n.y, n.z);
      }
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, material);
      m.receiveShadow = true;
      group.add(m);
    }
  }
  if (world.cracks?.length) group.add(buildCrackMesh(world));
  group.userData.map = map;
  return group;
}

// ---------- Verwüstung: Risse, Krater, Brandflecken, Staub ----------

function jaggedLine(ctx, rand, ax, az, bx, bz, amp, step = 0.8) {
  const len = Math.hypot(bx - ax, bz - az);
  const n = Math.max(2, Math.ceil(len / step));
  const px = -(bz - az) / len, pz = (bx - ax) / len;
  ctx.moveTo(ax, az);
  for (let i = 1; i <= n; i++) {
    const t = i / n, o = i === n ? 0 : (rand() * 2 - 1) * amp;
    ctx.lineTo(ax + (bx - ax) * t + px * o, az + (bz - az) * t + pz * o);
  }
}

function paintDevastation(ctx, world, rand) {
  if (!world.ruins) return;
  const { fissures, craters, collapsed } = world.ruins;
  // Staub und kleine Trümmer um eingestürzte Häuser
  for (const d of collapsed) {
    for (let i = 0; i < 60; i++) {
      const a = rand() * TAU, r = Math.max(d.hx, d.hz) + 2 + rand() * 12;
      ctx.fillStyle = rand() < 0.6 ? 'rgba(150,144,134,0.35)' : 'rgba(90,84,78,0.35)';
      const s = 0.3 + rand() * (rand() < 0.15 ? 2.5 : 0.8);
      ctx.fillRect(d.x + Math.cos(a) * r, d.z + Math.sin(a) * r, s, s * (0.5 + rand()));
    }
  }
  // Rußflecken unter den Bränden
  for (const f of [...world.fires, ...(world.windowFires || [])]) {
    const r = (f.r || 1.8) * 2.6;
    const g = ctx.createRadialGradient(f.x, f.z, 0, f.x, f.z, r);
    g.addColorStop(0, 'rgba(20,16,14,0.85)');
    g.addColorStop(0.55, 'rgba(30,24,20,0.45)');
    g.addColorStop(1, 'rgba(30,24,20,0)');
    ctx.fillStyle = g;
    ctx.fillRect(f.x - r, f.z - r, r * 2, r * 2);
  }
  // Haarrisse rund um die großen Risse
  ctx.strokeStyle = 'rgba(28,26,24,0.75)';
  ctx.lineCap = 'round';
  for (const f of fissures) {
    for (const [px, pz] of f.pts) {
      for (let k = 0; k < 3; k++) {
        const a = rand() * TAU, len = f.w + 1.5 + rand() * 5;
        ctx.lineWidth = 0.12 + rand() * 0.1;
        ctx.beginPath();
        jaggedLine(ctx, rand, px, pz, px + Math.cos(a) * len, pz + Math.sin(a) * len, 0.35, 0.7);
        ctx.stroke();
      }
    }
  }
  for (const c of craters) {
    const g = ctx.createRadialGradient(c.x, c.z, c.r * 0.7, c.x, c.z, c.r * 1.9);
    g.addColorStop(0, 'rgba(40,34,30,0.7)');
    g.addColorStop(1, 'rgba(40,34,30,0)');
    ctx.fillStyle = g;
    ctx.fillRect(c.x - c.r * 2, c.z - c.r * 2, c.r * 4, c.r * 4);
    for (let k = 0; k < 10; k++) {
      const a = rand() * TAU, len = c.r * (0.5 + rand() * 0.9);
      ctx.lineWidth = 0.14 + rand() * 0.12;
      ctx.beginPath();
      jaggedLine(ctx, rand, c.x + Math.cos(a) * c.r * 0.9, c.z + Math.sin(a) * c.r * 0.9, c.x + Math.cos(a) * (c.r + len), c.z + Math.sin(a) * (c.r + len), 0.4, 0.8);
      ctx.stroke();
    }
  }
  // Bruchkante (dunkel, gezackt) und darin das Loch (durchsichtig)
  for (const s of world.cracks) {
    ctx.strokeStyle = '#2d2a27';
    ctx.lineWidth = s.w * 2 * 1.02;
    ctx.beginPath();
    if (s.ax === s.bx && s.az === s.bz) { ctx.fillStyle = '#2d2a27'; ctx.arc(s.ax, s.az, s.w * 1.02, 0, TAU); ctx.fill(); continue; }
    jaggedLine(ctx, rand, s.ax, s.az, s.bx, s.bz, 0.25, 0.6);
    ctx.stroke();
  }
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.strokeStyle = '#000';
  ctx.fillStyle = '#000';
  for (const s of world.cracks) {
    ctx.lineWidth = s.w * 2 * 0.9;
    ctx.beginPath();
    if (s.ax === s.bx && s.az === s.bz) { ctx.arc(s.ax, s.az, s.w * 0.9, 0, TAU); ctx.fill(); continue; }
    ctx.moveTo(s.ax, s.az);
    ctx.lineTo(s.bx, s.bz);
    ctx.stroke();
  }
  ctx.restore();
}

// Feines Gelände in den Rissen und Kratern (folgt world.heightAt), dunkle Erde mit Schotter
function buildCrackMesh(world) {
  const geos = [];
  const res = 0.4;
  const top = new THREE.Color('#4a423a'), deep = new THREE.Color('#1e1a17'), earth = new THREE.Color('#5b4634');
  const c = new THREE.Color();
  for (const s of world.cracks) {
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    const L = len + s.w * 2 + 0.8, Wd = s.w * 2 + 0.8;
    const geo = new THREE.PlaneGeometry(L, Wd, Math.ceil(L / res), Math.ceil(Wd / res));
    geo.rotateX(-Math.PI / 2);
    geo.rotateY(-Math.atan2(s.bz - s.az, s.bx - s.ax));
    geo.translate((s.ax + s.bx) / 2, 0, (s.az + s.bz) / 2);
    const pos = geo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const y = world.heightAt(x, z);
      pos.setY(i, y - 0.03);
      const t = Math.min(1, -y / 1.6);
      const n = Math.sin(x * 3.1 + z * 1.7) * Math.sin(x * 1.3 - z * 2.9);
      c.copy(top).lerp(deep, t).lerp(earth, Math.max(0, n) * 0.5 * (1 - t));
      col.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.deleteAttribute('uv');
    geo.computeVertexNormals();
    geos.push(geo);
  }
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  const mesh = new THREE.Mesh(merged, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  mesh.name = 'cracks';
  return mesh;
}

// ---------- Fassaden ----------

const FLOOR = 3.5; // Stockwerkshöhe
const BAY = 3; // Fensterachse
const facadeCache = new Map();

// Kachelbare Fassade: 4 Achsen × 4 Geschosse je Textur (burnt: zerbrochene Fenster und Ruß darüber)
function facadeTexture(style, burnt = false) {
  const cacheKey = burnt ? `${style}-burnt` : style;
  if (facadeCache.has(cacheKey)) return facadeCache.get(cacheKey);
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
    if (burnt) {
      const rand = mulberry32(style.length * 977);
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 4; j++) {
          if (rand() < 0.45) continue;
          const x = i * cw, y = j * ch;
          // ausgebranntes Fenster und Rußfahne nach oben
          const wx = x + cw * 0.2, wy = y + ch * 0.25, ww = cw * 0.6, wh = ch * 0.5;
          // Rußstreifen über dem Fenster
          const g = ctx.createLinearGradient(0, wy, 0, wy - ch * 0.4);
          g.addColorStop(0, 'rgba(30,24,20,0.55)');
          g.addColorStop(1, 'rgba(30,24,20,0)');
          ctx.fillStyle = g;
          ctx.fillRect(wx + 2, wy - ch * 0.4, ww - 4, ch * 0.4);
          ctx.fillStyle = '#17130f';
          ctx.fillRect(wx, wy, ww, wh);
          ctx.fillStyle = 'rgba(255,140,60,0.18)';
          ctx.fillRect(wx + 2, wy + wh * 0.6, ww - 4, wh * 0.4);
          // Glassplitter am Rand
          ctx.fillStyle = 'rgba(160,190,210,0.7)';
          ctx.beginPath();
          ctx.moveTo(wx, wy); ctx.lineTo(wx + ww * 0.3, wy); ctx.lineTo(wx, wy + wh * 0.4);
          ctx.fill();
        }
      }
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  facadeCache.set(cacheKey, tex);
  return tex;
}

function darker(hex, k) {
  return `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;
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
// Fassade mit gemalten Fenstern; bei realistischen Texturen weich beleuchtet und mit Betonstruktur.
// metersPerUv: wie viele Meter eine UV-Einheit der Geometrie breit ist
function facadeMat(color, map, metersPerUv) {
  if (!realisticSurfaces()) return toon(color, { map });
  return plainMaterial(color, { map, roughness: 0.7, normalFrom: 'concrete', normalRepeat: Math.round(metersPerUv / SURFACES.concrete.size) });
}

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

// Schiefes Hochhaus: alle Teile um die hintere Unterkante gedreht (gleiche Lage wie die Kollisionsscheiben in shared/ruins.js)
function leanMatrix(d) {
  const { axis, s, ang, pivot, py } = d.lean;
  const p = axis === 'x' ? new THREE.Vector3(pivot, py, d.z) : new THREE.Vector3(d.x, py, pivot);
  const r = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(axis === 'z' ? s * ang : 0, 0, axis === 'x' ? -s * ang : 0));
  return new THREE.Matrix4().makeTranslation(p.x, p.y, p.z).multiply(r).multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
}

function addBuilding(b, fine, d, helpers) {
  let { mat } = helpers;
  if (d.lean) {
    const L = leanMatrix(d);
    const base = mat;
    mat = (...a) => L.clone().multiply(base(...a));
    if (d.leanRubble) addRubble(b, fine, d.leanRubble, d.color, mulberry32(Math.floor(d.x * 31 + d.z * 17) >>> 0), base);
  }
  const burnt = d.burnt || d.lean;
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
  b.add(shopGeo, mat(x, y0 + shop / 2, z), facadeMat('#ffffff', shopTexture(), 16));
  b.add(facadeBox(hx * 2, bodyH, hz * 2), mat(x, y0 + shop + bodyH / 2, z), facadeMat(burnt ? darker(d.color, 0.8) : d.color, facadeTexture(d.style, burnt), BAY * 4));
  // Gesims über dem Laden und Dachrand
  fine.add(new THREE.BoxGeometry(hx * 2 + 0.5, 0.25, hz * 2 + 0.5), mat(x, y0 + shop, z), '#7b7670');
  b.add(new THREE.BoxGeometry(hx * 2 + 0.3, 0.4, hz * 2 + 0.3), mat(x, top - 0.1, z), d.sheared ? '#4a423c' : '#6f6b66');
  if (d.sheared) { addShearedTop(b, fine, d, mat, top); return; }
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

// Abgerissene obere Stockwerke: zackige Wandreste, Stützen mit Bewehrung, Deckenplatten und Schutt
function addShearedTop(b, fine, d, mat, top) {
  const rand = mulberry32(d.sheared.seed >>> 0);
  const { x, z, hx, hz } = d;
  const wall = darker(d.color, 0.62);
  for (const s of d.sheared.stubs) {
    b.add(new THREE.BoxGeometry(s.hx * 2, s.h, s.hz * 2), mat(s.x, top + s.h / 2, s.z), wall);
    // abgebrochene, schräge Kante oben
    fine.add(new THREE.BoxGeometry(s.hx * 2 * 0.8, 0.9, s.hz * 2 * 0.8), mat(s.x, top + s.h + 0.2, s.z, (rand() - 0.5) * 0.7, 0, (rand() - 0.5) * 0.7), wall);
    for (let k = 0; k < 3; k++) fine.add(new THREE.BoxGeometry(0.07, 1.2 + rand() * 1.4, 0.07), mat(s.x + (rand() - 0.5) * s.hx * 1.5, top + s.h + 0.6, s.z + (rand() - 0.5) * s.hz * 1.5, (rand() - 0.5) * 0.9, 0, (rand() - 0.5) * 0.9), '#3b2c25');
  }
  // niedrige, ausgefranste Brüstung an den übrigen Kanten
  for (const [ax, sgn] of [['x', 1], ['x', -1], ['z', 1], ['z', -1]]) {
    const len = ax === 'x' ? hz * 2 : hx * 2;
    let u = -len / 2;
    while (u < len / 2 - 0.5) {
      const w = 1 + rand() * 3;
      const h = rand() < 0.35 ? 0 : 0.3 + rand() * 1.4;
      if (h > 0) {
        const cx = ax === 'x' ? x + sgn * hx : x + u + w / 2;
        const cz = ax === 'x' ? z + u + w / 2 : z + sgn * hz;
        fine.add(new THREE.BoxGeometry(ax === 'x' ? 0.3 : w, h, ax === 'x' ? w : 0.3), mat(cx, top + h / 2, cz), wall);
      }
      u += w;
    }
  }
  // schräg liegende Deckenplatten und Schutt auf dem Dach
  for (let i = 0; i < 3; i++) {
    const px = x + (rand() - 0.5) * hx * 1.2, pz = z + (rand() - 0.5) * hz * 1.2;
    b.add(new THREE.BoxGeometry(2.5 + rand() * 3, 0.35, 2 + rand() * 3), mat(px, top + 0.6, pz, (rand() - 0.5) * 0.5, rand() * TAU, (rand() - 0.5) * 0.5), '#6d655d');
  }
  for (let i = 0; i < 14; i++) {
    const px = x + (rand() - 0.5) * hx * 1.7, pz = z + (rand() - 0.5) * hz * 1.7;
    fine.add(new THREE.BoxGeometry(0.5 + rand() * 1.1, 0.3 + rand() * 0.6, 0.5 + rand()), mat(px, top + 0.3, pz, rand(), rand() * TAU, rand()), rand() < 0.5 ? RUBBLE[0] : wall);
  }
}

function addCar(b, fine, d, { mat }) {
  const { x, z } = d;
  const y = d.y0 + 0.35;
  const along = d.alongX; // Längsachse entlang x?
  const L = 4.2, W = 1.8;
  const ry = along ? Math.PI / 2 : 0;
  if (d.wreck) {
    // ausgebranntes Wrack: verkohlt, Scheiben weg, auf den Felgen; manche liegen auf dem Dach
    const body = d.flip ? '#4a3a32' : '#3b322d';
    const r = ry + (d.turn || 0);
    const parts = [];
    const part = (geo, px, py, pz, color, rx = 0, rz = 0) => parts.push([geo, px, py, pz, color, rx, rz]);
    part(new THREE.BoxGeometry(W, 0.7, L), 0, 0.45, 0, body, 0, 0.03);
    part(new THREE.BoxGeometry(W * 0.9, 0.55, L * 0.5), 0, 1.05, 0.1, '#191513', 0, 0.03);
    part(new THREE.BoxGeometry(W * 0.92, 0.08, L * 0.48), 0, 1.36, 0.1, '#5a4c42', 0.05, 0.03);
    part(new THREE.BoxGeometry(W * 0.7, 0.05, L * 0.3), 0, 0.81, -1.2, '#8a4a2a', -0.25, 0);
    for (const [u, v] of [[-0.85, -1.3], [0.85, -1.3], [-0.85, 1.3], [0.85, 1.3]]) part(new THREE.CylinderGeometry(0.26, 0.26, 0.2, 8), u, 0.26, v, '#2a2624', 0, Math.PI / 2);
    const flipY = d.flip ? 1.55 : 0;
    for (const [geo, px, py, pz, color, rx, rz] of parts) {
      // Wrack lokal aufbauen, ggf. um die Längsachse auf das Dach drehen, dann drehen und verschieben
      const local = new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)), new THREE.Vector3(1, 1, 1));
      const flip = new THREE.Matrix4().makeRotationZ(d.flip ? Math.PI : 0).setPosition(0, flipY, 0);
      const world = mat(x, y, z, 0, r, 0).multiply(flip).multiply(local);
      b.add(geo, world, color);
    }
    return;
  }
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
const BEND_Y = 64; // verwüstet: oberhalb davon ist die Turmspitze abgeknickt
function addTvTower(b, fine, d, { mat }) {
  const { x, z, deck, legs, deckHalf } = d;
  const red = '#ec5a2c', white = '#f3efe6';
  const bend = d.broken ? new THREE.Matrix4().makeTranslation(x, BEND_Y, z)
    .multiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(1, 0, 0.6).normalize(), 0.75))
    .multiply(new THREE.Matrix4().makeTranslation(-x, -BEND_Y, -z)) : null;
  const beam = (a, c, w, color, batch = b) => {
    const dir = new THREE.Vector3().subVectors(c, a);
    const len = dir.length();
    let m = new THREE.Matrix4().compose(
      new THREE.Vector3().addVectors(a, c).multiplyScalar(0.5),
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()),
      new THREE.Vector3(1, 1, 1),
    );
    if (bend && Math.min(a.y, c.y) >= BEND_Y - 0.01) m = bend.clone().multiply(m);
    batch.add(new THREE.BoxGeometry(w, len, w), m, color);
  };
  const tip = (m) => (bend ? bend.clone().multiply(m) : m);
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
  b.add(new THREE.CylinderGeometry(0.35, 0.7, 16, 8), tip(mat(x, 86, z)), red);
  for (let i = 0; i < 4; i++) b.add(new THREE.CylinderGeometry(0.75, 0.75, 1, 8), tip(mat(x, 80 + i * 3.5, z)), i % 2 ? red : white);
  fine.add(new THREE.SphereGeometry(0.5, 10, 8), tip(mat(x, 94.3, z)), new THREE.MeshBasicMaterial({ color: d.broken ? '#3a2a26' : '#ff3b30' }));
  // Knickstelle: verbogene Streben
  if (bend) for (let i = 0; i < 6; i++) fine.add(new THREE.BoxGeometry(0.25, 3, 0.25), mat(x + Math.cos(i) * 1.8, BEND_Y + 0.5, z + Math.sin(i) * 1.8, Math.sin(i * 3) * 0.9, 0, Math.cos(i * 5) * 0.9), i % 2 ? red : '#5a4034');
}

// ---------- Ruinen ----------

const RUBBLE = ['#7d776f', '#6a645d', '#575250', '#8f887d', '#4a4643', '#9a9184'];

// Schuttstufe (Kollisionsbox t) mit Brocken obendrauf; die Brocken ragen höchstens ~0,4 m über die Box
function addRubble(b, fine, t, color, rand, mat) {
  const top = t.y0 + t.h;
  b.add(new THREE.BoxGeometry(t.hx * 2 - 0.2, t.h - 0.3, t.hz * 2 - 0.2), mat(t.x, t.y0 + (t.h - 0.3) / 2, t.z), '#6f6a63');
  const n = Math.min(40, Math.ceil(t.hx * t.hz * 1.2));
  for (let i = 0; i < n; i++) {
    const u = rand() * 2 - 1, v = rand() * 2 - 1;
    const edge = Math.max(Math.abs(u), Math.abs(v));
    const sx = 0.6 + rand() * 1.6, sy = 0.4 + rand() * 0.7, sz = 0.6 + rand() * 1.6;
    const py = edge > 0.85 ? t.y0 + t.h * (0.35 + rand() * 0.4) : top - sy * 0.25;
    const c = rand() < 0.3 ? color : RUBBLE[Math.floor(rand() * RUBBLE.length)];
    b.add(new THREE.BoxGeometry(sx, sy, sz), mat(t.x + u * (t.hx - 0.1), py, t.z + v * (t.hz - 0.1), (rand() - 0.5) * 0.7, rand() * TAU, (rand() - 0.5) * 0.7), c);
  }
  // Bewehrungseisen
  for (let i = 0; i < Math.min(8, n / 3); i++) {
    fine.add(new THREE.BoxGeometry(0.06, 1.2 + rand() * 1.2, 0.06), mat(t.x + (rand() * 2 - 1) * t.hx, top + 0.2, t.z + (rand() * 2 - 1) * t.hz, (rand() - 0.5) * 1.6, 0, (rand() - 0.5) * 1.6), '#5a4034');
  }
}

// Eingestürztes Hochhaus: Stumpf mit gezackten Wandresten, Schuttberg, abgestürzte Fassadenplatte
function addRuin(b, fine, d, { mat }) {
  const rand = mulberry32(d.seed >>> 0);
  const { x, z, hx, hz, color, style } = d;
  const y0 = d.y0 + 0.35;
  const top = d.y0 + d.h;
  const shop = 4.2;
  const wall = darker(color, 0.78);
  const facade = facadeMat(wall, facadeTexture(style, true), BAY * 4);
  b.add(new THREE.BoxGeometry(hx * 2 + 0.1, shop, hz * 2 + 0.1), mat(x, y0 + shop / 2, z), '#3d3833');
  if (top - y0 - shop > 0.5) b.add(facadeBox(hx * 2, top - y0 - shop, hz * 2), mat(x, (y0 + shop + top) / 2, z), facade);
  // ausgebranntes Inneres (dunkle Decke knapp unter der Oberkante)
  b.add(new THREE.BoxGeometry(hx * 2 - 0.8, 0.3, hz * 2 - 0.8), mat(x, top + 0.05, z), '#4a4540');
  // abgebrochene Außenwände und stehengebliebene Ecke (Lage und Höhe aus shared/ruins.js, dort mit Kollision)
  for (const w of d.walls) {
    b.add(facadeBox(w.hx * 2, w.top - top, w.hz * 2), mat(w.x, (top + w.top) / 2, w.z), facade);
    if (rand() < 0.6) fine.add(new THREE.BoxGeometry(0.06, 1.4, 0.06), mat(w.x, w.top + 0.5, w.z, (rand() - 0.5) * 0.8, 0, (rand() - 0.5) * 0.8), '#5a4034');
  }
  if (d.spire) {
    for (const w of d.spire.bays) {
      b.add(facadeBox(w.hx * 2, w.top - top, w.hz * 2), mat(w.x, (top + w.top) / 2, w.z), facade);
      // Deckenplatten hängen in jedem Geschoss ein Stück aus der Wand
      for (let y = top + FLOOR; y < w.top - 1; y += FLOOR) {
        if (rand() < 0.45) continue;
        const along = w.hx > w.hz;
        const ix = along ? 0 : -d.spire.kx * 1.4, iz = along ? -d.spire.kz * 1.4 : 0;
        b.add(new THREE.BoxGeometry(along ? w.hx * 2 : 2.8, 0.3, along ? 2.8 : w.hz * 2), mat(w.x + ix, y - 0.15 - rand() * 0.4, w.z + iz, along ? d.spire.kz * (0.1 + rand() * 0.4) : 0, 0, along ? 0 : -d.spire.kx * (0.1 + rand() * 0.4)), '#8d877e');
      }
      fine.add(new THREE.BoxGeometry(0.07, 1.8, 0.07), mat(w.x, w.top + 0.7, w.z, (rand() - 0.5) * 0.6, 0, (rand() - 0.5) * 0.6), '#5a4034');
      // abgebrochene Kante: schräges Mauerstück auf der Achse
      const along = w.hx > w.hz;
      b.add(facadeBox(along ? w.hx * 1.4 : w.hx * 2, 1.6, along ? w.hz * 2 : w.hz * 1.4), mat(w.x, w.top + 0.1, w.z, along ? 0 : (rand() - 0.5) * 1.1, 0, along ? (rand() - 0.5) * 1.1 : 0), facade);
    }
  }
  // abgebrochene Deckenplatten, die schräg aus dem Stumpf ragen
  for (let i = 0; i < 3; i++) {
    const w = 2 + rand() * 3;
    b.add(new THREE.BoxGeometry(w, 0.3, 2.5 + rand() * 2), mat(x + (rand() - 0.5) * hx, top + 0.6 + rand(), z + (rand() - 0.5) * hz, (rand() - 0.5) * 0.9, rand() * TAU, (rand() - 0.5) * 0.9), '#8d877e');
  }
  // Schuttberg
  for (const t of d.tiers) addRubble(b, fine, t, color, rand, mat);
  if (d.section) addSection(b, fine, d, d.section, facade, rand, mat);
  // abgestürzte Fassadenplatte flach auf dem Schutt der Fallseite
  const main = d.tiers[d.mainTier];
  const along = d.fall < 2 ? 'z' : 'x';
  const pw = (along === 'z' ? main.hz : main.hx) * 1.3, pl = (along === 'z' ? main.hx : main.hz) * 1.6;
  const geo = facadeBox(along === 'z' ? pl : pw, 0.45, along === 'z' ? pw : pl);
  // Fassadenseite nach oben: die Platte liegt auf der Seite
  const tilt = 0.12 + rand() * 0.1;
  b.add(geo, mat(main.x, main.y0 + main.h + 0.35, main.z, along === 'x' ? tilt : 0, (rand() - 0.5) * 0.4, along === 'z' ? tilt : 0), facade);
}

// Abgebrochenes Turmstück, das quer über Schutt und Straße liegt (Kollision: shared/ruins.js, vier Stufen)
function addSection(b, fine, d, sec, facade, rand, mat) {
  const fdx = [1, -1, 0, 0][d.fall], fdz = [0, 0, 1, -1][d.fall];
  const { nx, nz, Ls, ws, T, hNear, y0 } = sec;
  const a = Math.atan2(hNear, Ls);
  const cx = nx + fdx * Ls / 2, cz = nz + fdz * Ls / 2, cy = y0 + hNear / 2 + T / 2;
  if (fdz) b.add(facadeBox(ws, Ls, T), mat(cx, cy, cz, fdz * (Math.PI / 2 + a), 0, 0), facade);
  else b.add(facadeBox(T, Ls, ws), mat(cx, cy, cz, 0, 0, -fdx * (Math.PI / 2 + a)), facade);
  // gezackte Bruchkante am Ende und Brocken drumherum
  const ex = nx + fdx * Ls, ez = nz + fdz * Ls;
  for (let i = 0; i < 8; i++) {
    const u = (rand() - 0.5) * ws;
    b.add(new THREE.BoxGeometry(1 + rand() * 1.6, 0.8 + rand() * 1.4, 1 + rand() * 1.6), mat(ex + (fdz ? u : fdx * rand() * 1.5), y0 + rand() * T * 0.8, ez + (fdx ? u : fdz * rand() * 1.5), rand(), rand() * 6, rand()), RUBBLE[Math.floor(rand() * RUBBLE.length)]);
    fine.add(new THREE.BoxGeometry(0.06, 1.6, 0.06), mat(ex + (fdz ? u : 0), y0 + T * (0.2 + rand() * 0.6), ez + (fdx ? u : 0), fdz * 1.2 + (rand() - 0.5), 0, -fdx * 1.2 + (rand() - 0.5)), '#5a4034');
  }
}

// Ausgebrannter Bus (längs oder quer, manchmal auf der Seite)
function addBus(b, fine, d, { mat }) {
  const rand = mulberry32(d.seed >>> 0);
  const L = 11, W = 2.6, H = 3.1;
  const ry = d.alongX ? Math.PI / 2 : 0;
  const base = mat(d.x, d.y0 + 0.35, d.z, 0, ry + (rand() - 0.5) * 0.06, 0);
  if (d.side) base.multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(H / 2 - 0.05, W / 2, 0));
  const part = (geo, px, py, pz, color, rx = 0, rz = 0) => b.add(geo, base.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)), new THREE.Vector3(1, 1, 1))), color);
  const paint = darker(d.color, 0.34);
  part(new THREE.BoxGeometry(W, 1.3, L), 0, 0.95, 0, paint);
  // Rußflecken und verbrannte Stellen an beiden Seiten
  for (let i = 0; i < 7; i++) {
    const s = rand() < 0.5 ? -1 : 1;
    part(new THREE.BoxGeometry(0.06, 0.6 + rand() * 0.9, 1 + rand() * 2.6), s * (W / 2 + 0.02), 0.9 + rand() * 0.9, (rand() - 0.5) * (L - 2), rand() < 0.6 ? '#1b1715' : '#3b2a22');
  }
  part(new THREE.BoxGeometry(W - 0.1, 1.1, L - 0.4), 0, 2.15, 0, '#1a1614');
  part(new THREE.BoxGeometry(W, 0.25, L), 0, H - 0.1, 0, '#4a3e37', 0.02, 0);
  for (let i = -4; i <= 4; i++) part(new THREE.BoxGeometry(W + 0.04, 1.1, 0.16), 0, 2.15, i * 1.2, paint);
  part(new THREE.BoxGeometry(W * 0.9, 0.5, 2.5), 0.1, H + 0.15, -2 + rand() * 3, '#3a302b', 0.2, 0.1);
  for (const z of [-3.6, 3.6]) for (const s of [-1, 1]) part(new THREE.CylinderGeometry(0.45, 0.45, 0.3, 10), s * 1.15, 0.45, z, '#2a2624', 0, Math.PI / 2);
}

// Abgestürzter Hubschrauber auf einem Dach
function addHeli(b, fine, d, { mat }) {
  const rand = mulberry32(d.seed >>> 0);
  const base = mat(d.x, d.y0, d.z, 0, d.yaw, d.roll);
  const part = (geo, px, py, pz, color, rx = 0, ry = 0, rz = 0, batch = b) => batch.add(geo, base.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1))), color);
  part(new THREE.BoxGeometry(3.6, 1.7, 1.9), 0, 1.15, 0, '#3e4a3a');
  part(new THREE.BoxGeometry(1.2, 1.2, 1.7), -2.1, 1.0, 0, '#1d1a18', 0, 0, -0.3);
  part(new THREE.BoxGeometry(4.2, 0.45, 0.45), 3.6, 1.5, 0, '#3e4a3a', 0, 0.3, 0.15);
  part(new THREE.BoxGeometry(0.3, 1.3, 0.8), 5.6, 2.0, 0.5, '#3e4a3a', 0.2, 0.3, 0.2);
  for (const s of [-1, 1]) part(new THREE.BoxGeometry(3.8, 0.12, 0.12), -0.2, 0.15, s * 0.95, '#2b2b2b');
  part(new THREE.CylinderGeometry(0.2, 0.2, 0.5, 8), 0, 2.2, 0, '#2b2b2b');
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + rand() * 0.3;
    part(new THREE.BoxGeometry(4.2, 0.08, 0.35), Math.cos(a) * 2.1, 2.4 - (rand() * 0.8), Math.sin(a) * 2.1, '#262626', (rand() - 0.5) * 0.6, -a, -0.25 - rand() * 0.4, fine);
  }
  part(new THREE.BoxGeometry(3.4, 0.05, 1.7), 0, 2.01, 0, '#2c2420');
}

// Hochgedrückte Asphaltplatten an den Rissrändern, Brocken in den Kratern
function addCracks(b, fine, d, { mat }) {
  const rand = mulberry32(0xc4ac);
  for (const f of d.fissures) {
    for (let k = 0; k < f.pts.length - 1; k++) {
      const [ax, az] = f.pts[k], [bx, bz] = f.pts[k + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const ang = Math.atan2(bz - az, bx - ax);
      const px = -Math.sin(ang), pz = Math.cos(ang);
      for (const s of [-1, 1]) {
        if (rand() < 0.35) continue;
        const o = f.w * 0.95 + 0.4;
        const tilt = (0.18 + rand() * 0.2) * s;
        const mx = (ax + bx) / 2 + px * o * s, mz = (az + bz) / 2 + pz * o * s;
        const m = new THREE.Matrix4().compose(
          new THREE.Vector3(mx, 0.12, mz),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, -ang, 0, 'YXZ')),
          new THREE.Vector3(1, 1, 1),
        );
        b.add(new THREE.BoxGeometry(len * (0.5 + rand() * 0.3), 0.32, 1.5), m, '#4f5258');
      }
    }
  }
  for (const c of d.craters) {
    for (let i = 0; i < 14; i++) {
      const a = rand() * TAU, r = c.r * (0.9 + rand() * 0.25);
      b.add(new THREE.BoxGeometry(1 + rand() * 1.4, 0.3, 0.8 + rand()), mat(c.x + Math.cos(a) * r, 0.1, c.z + Math.sin(a) * r, (rand() - 0.5) * 0.6, -a, 0.25), '#4f5258');
    }
  }
}

// Abgebranntes Altstadthaus: Mauerstümpfe mit Ruß, verkohlte Balken und eingestürztes Dach innen
function addHouseRuin(b, fine, d, { mat }) {
  const rand = mulberry32(d.seed >>> 0);
  const { x, z, hx, hz } = d;
  const top = d.y0 + d.h;
  const wall = '#5a4e46'; // verrußte Mauer
  b.add(new THREE.BoxGeometry(hx * 2 + 0.35, 0.5, hz * 2 + 0.35), mat(x, d.y0 + 0.25, z), '#6e6863');
  // Außenmauern (der Kollider ist die ganze Grundfläche bis zur Mauerhöhe)
  for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const len = sx ? hz * 2 : hx * 2;
    const n = Math.max(2, Math.round(len / 1.6));
    for (let i = 0; i < n; i++) {
      const o = -len / 2 + (len / n) * (i + 0.5);
      const h = (top - d.y0) * (0.75 + rand() * 0.25) + (rand() < 0.3 ? rand() * 1.4 : 0);
      b.add(new THREE.BoxGeometry(sx ? 0.35 : len / n + 0.02, h, sx ? len / n + 0.02 : 0.35), mat(sx ? x + sx * (hx - 0.17) : x + o, d.y0 + h / 2, sz ? z + sz * (hz - 0.17) : z + o), wall);
    }
  }
  // Schutt und Asche innen
  b.add(new THREE.BoxGeometry(hx * 2 - 0.6, 0.3, hz * 2 - 0.6), mat(x, top - 0.1, z), '#3a3330');
  // verkohlte Balken, schräg über den Mauern
  for (let i = 0; i < 6; i++) {
    const along = rand() < 0.5;
    const len = (along ? hx : hz) * (1.4 + rand() * 0.8);
    b.add(new THREE.BoxGeometry(along ? len : 0.22, 0.22, along ? 0.22 : len), mat(x + (rand() - 0.5) * hx, top + 0.2 + rand() * 0.8, z + (rand() - 0.5) * hz, along ? 0 : (rand() - 0.5) * 0.7, rand() * 0.3, along ? (rand() - 0.5) * 0.7 : 0), '#2a211d');
  }
  // eingestürztes Ziegeldach (zwei schräge Platten)
  for (let i = 0; i < 2; i++) {
    b.add(new THREE.BoxGeometry(hx * 1.1, 0.18, hz * 1.1), mat(x + (rand() - 0.5) * hx * 0.6, top + 0.2, z + (rand() - 0.5) * hz * 0.6, (rand() - 0.5) * 0.5, rand() * 6.28, (rand() - 0.5) * 0.5), '#4a3c36');
  }
  // Stück für Stück Schutt vor den Mauern
  for (let i = 0; i < 6; i++) {
    const a = rand() * TAU;
    fine.add(new THREE.BoxGeometry(0.4 + rand() * 0.6, 0.25 + rand() * 0.3, 0.4 + rand() * 0.6), mat(x + Math.cos(a) * (hx + 0.6), d.y0 + 0.45, z + Math.sin(a) * (hz + 0.6), rand(), rand() * 6, rand()), RUBBLE[Math.floor(rand() * RUBBLE.length)]);
  }
}

export function addCityDecor(b, fine, d, helpers) {
  switch (d.type) {
    case 'houseRuin': addHouseRuin(b, fine, d, helpers); break;
    case 'bus': addBus(b, fine, d, helpers); break;
    case 'heli': addHeli(b, fine, d, helpers); break;
    case 'debris': addRubble(b, fine, d, '#8d877e', mulberry32(d.seed >>> 0), helpers.mat); break;
    case 'ruin': addRuin(b, fine, d, helpers); break;
    case 'cracks': addCracks(b, fine, d, helpers); break;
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
