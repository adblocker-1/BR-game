// Lebendige Karten: reine Darstellung ohne Einfluss auf das Spiel (keine Kollision, keine Beute,
// keine Änderung an shared/). Alles bewegt sich im Shader mit uTime, damit die CPU nichts tut:
// - Vogelschwärme am Himmel (im Tal Schwalben und Reiher, in Tokio Krähen, Tauben und Möwen)
// - fallende Kirschblüten und Blätter unter den Bäumen
// - Schmetterlinge über den Wildblumen (Tokio: im Schreinpark)
// - Rauch aus den Dächern einiger Bauernhäuser, Dampf aus Gullys in Tokio
// - Entenfamilien und Seerosen auf Teichen und dem Fluss
// - Tokio: blinkende Flugwarnlichter auf Hochhäusern und Fernsehturm, wehende Laternenketten
// Der Zufall kommt aus einem eigenen Generator (nicht aus dem der Welt), die Welt bleibt bitgleich.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../../../shared/rng.js';
import { WATER_LEVEL } from '../../../shared/constants.js';
import { STREET_LINES, BLOCK, RIVER, PARK, TV_TOWER, RAIL, isAvenue, riverZ, streetWidth, SIDEWALK } from '../../../shared/city.js';

const TAU = Math.PI * 2;
// Gemeinsamer Wind (gleiche Richtung wie Gras und Fahnen ungefähr: nach Nordosten)
const WIND = new THREE.Vector2(0.8, 0.45);

const BILLBOARD = /* glsl */ `
  vec3 camRight() { return vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]); }
  vec3 camUp() { return vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); }
  mat2 rot2(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
  vec4 hidden() { return vec4(0.0, 0.0, 2.0, 1.0); } // hinter der fernen Ebene: wird verworfen
`;

function material({ vertex, fragment, uniforms = {}, transparent = false, side = THREE.FrontSide, blending }) {
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uWind: { value: WIND.clone() }, ...uniforms }]),
    vertexShader: `
      uniform float uTime;
      uniform vec2 uWind;
      ${BILLBOARD}
      #include <fog_pars_vertex>
      ${vertex}`,
    fragmentShader: `
      uniform float uTime;
      #include <fog_pars_fragment>
      ${fragment}`,
    fog: true,
    transparent,
    depthWrite: !transparent,
    side,
  });
  if (blending) mat.blending = blending;
  return mat;
}

// Instanzierte Geometrie aus einer Grundform und Attributen je Instanz
function instanced(base, count, attrs) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  for (const [k, v] of Object.entries(base.attributes)) geo.setAttribute(k, v);
  for (const [name, [size, data]] of Object.entries(attrs)) geo.setAttribute(name, new THREE.InstancedBufferAttribute(data, size));
  geo.instanceCount = count;
  return geo;
}

function addMesh(ctx, name, geo, mat, order = 0) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.frustumCulled = false; // Lage entsteht erst im Shader
  mesh.renderOrder = order;
  mesh.matrixAutoUpdate = false;
  ctx.group.add(mesh);
  ctx.animated.push(mat);
  return mesh;
}

// Frei von Hindernissen? (Kollisionsboxen und -zylinder der Welt, grob geprüft)
function clearOf(world, x, z, margin) {
  for (const c of world.colliders) {
    if (c.t === 'b') {
      if (Math.abs(x - c.x) < c.hx + margin && Math.abs(z - c.z) < c.hz + margin) return false;
    } else if (Math.hypot(x - c.x, z - c.z) < c.r + margin) return false;
  }
  return true;
}

// ---------- Vögel ----------
// Schwärme kreisen über Punkten der Karte. Flügelschlag mit Gleitphasen, alles im Shader.
function birds(ctx) {
  const { world, rand, city, amount } = ctx;
  const H = world.half;
  // Hälfte der Schwärme über bekannten Orten (Dörfer, Bezirke), der Rest verteilt
  const spots = [...(world.hotspots || []), ...world.districts];
  const flocks = Math.round((city ? 12 : 14) * Math.max(0.6, amount));
  const data = { a: [], b: [], c: [] };
  for (let f = 0; f < flocks; f++) {
    const near = f % 2 === 0 && spots.length ? spots[Math.floor(rand() * spots.length)] : null;
    const cx = near ? near.x + (rand() - 0.5) * 40 : (rand() * 2 - 1) * H * 0.8;
    const cz = near ? near.z + (rand() - 0.5) * 40 : (rand() * 2 - 1) * H * 0.8;
    const kind = rand();
    // Stadt: Krähen (dunkel), Tauben (grau), Möwen über dem Fluss (weiß)
    // Tal: Schwalben (dunkelblau), ab und zu Reiher (weiß, groß, langsam)
    let color, size, n, height, speed;
    if (city) {
      const gull = f % 4 === 1;
      color = gull ? [0.96, 0.96, 0.94] : kind < 0.5 ? [0.16, 0.16, 0.2] : [0.55, 0.57, 0.64];
      size = gull ? 1.2 : 0.85;
      n = 4 + Math.floor(rand() * 6);
      height = 62 + rand() * 30; // über den höchsten Häusern (57 m)
      speed = 0.13 + rand() * 0.1;
    } else {
      const heron = kind < 0.2;
      color = heron ? [0.97, 0.96, 0.93] : [0.17, 0.2, 0.3];
      size = heron ? 1.6 : 0.7;
      n = heron ? 2 + Math.floor(rand() * 2) : 6 + Math.floor(rand() * 8);
      height = 16 + rand() * 34;
      speed = heron ? 0.07 + rand() * 0.04 : 0.16 + rand() * 0.12;
    }
    const radius = 25 + rand() * 70;
    const dir = rand() < 0.5 ? -1 : 1;
    const phase = rand() * TAU;
    const groundY = city ? 0 : Math.max(world.heightAt(cx, cz), WATER_LEVEL);
    for (let i = 0; i < n; i++) {
      // lockere Formation: seitlicher und senkrechter Versatz, leicht verschobene Phase
      data.a.push(cx, groundY + height, cz, radius + (rand() - 0.5) * 8);
      data.b.push(speed * dir, phase - i * 0.035 * dir - rand() * 0.02, (rand() - 0.5) * 6, (rand() - 0.5) * 3);
      data.c.push(...color, size * (0.85 + rand() * 0.3));
    }
  }
  // Grundform: Körper in der Mitte, zwei Flügel (x = -1 … 1), Spitzen nach hinten gezogen
  const base = new THREE.BufferGeometry();
  base.setAttribute('position', new THREE.Float32BufferAttribute([
    // linker Flügel
    0, 0, 0.25, -1, 0, -0.15, 0, 0, -0.3,
    // rechter Flügel
    0, 0, 0.25, 0, 0, -0.3, 1, 0, -0.15,
    // Körper mit Schwanz (senkrecht, damit er von der Seite sichtbar bleibt)
    0, 0.06, 0.45, 0, -0.04, -0.55, 0, 0.05, -0.55,
  ], 3));
  const count = data.a.length / 4;
  const geo = instanced(base, count, {
    aA: [4, new Float32Array(data.a)],
    aB: [4, new Float32Array(data.b)],
    aC: [4, new Float32Array(data.c)],
  });
  const mat = material({
    side: THREE.DoubleSide,
    vertex: `
      attribute vec4 aA; attribute vec4 aB; attribute vec4 aC;
      varying vec3 vColor;
      vec3 pathAt(float t) {
        float th = aB.y + t * aB.x;
        float r = aA.w + sin(th * 2.3 + aB.y) * 6.0;
        return aA.xyz + vec3(cos(th) * r, sin(th * 1.7 + aB.y) * 4.0, sin(th) * r);
      }
      void main() {
        float seed = aB.y * 13.1;
        vec3 p = pathAt(uTime);
        vec3 ahead = pathAt(uTime + 0.4);
        vec3 fwd = normalize(ahead - p);
        vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
        p += side * aB.z + vec3(0.0, aB.w, 0.0);
        // Flügelschlag mit Gleitphasen
        float glide = smoothstep(-0.2, 0.4, sin(uTime * 0.6 + seed));
        float flap = sin(uTime * (aC.w > 1.1 ? 5.0 : 10.0) + seed) * mix(0.75, 0.08, glide);
        vec3 l = position;
        float wing = abs(l.x);
        l.y += wing * flap;
        l.x *= 1.0 - wing * abs(flap) * 0.25;
        l *= aC.w * 1.6;
        vec3 wp = p + side * l.x + vec3(0.0, l.y, 0.0) + fwd * l.z;
        // leichte Neigung in die Kurve
        wp.y += l.x * 0.25 * sign(aB.x);
        vColor = aC.rgb * (0.85 + 0.15 * (1.0 - wing));
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragment: `
      varying vec3 vColor;
      void main() {
        gl_FragColor = vec4(vColor, 1.0);
        #include <fog_fragment>
      }`,
  });
  addMesh(ctx, 'birds', geo, mat);
}

// ---------- Fallende Blüten und Blätter ----------
// Jeder Baum lässt einige Blüten oder Blätter aus der Krone fallen; sie treiben mit dem Wind
// und tanzen dabei. Weit entfernte Teilchen schrumpfen auf null (nur in der Nähe sichtbar).
function petals(ctx) {
  const { world, rand, amount, city } = ctx;
  const a = [], b = [], c = [];
  const PINK = [[1.0, 0.72, 0.82], [1.0, 0.86, 0.9], [0.98, 0.62, 0.76]];
  const LEAF = [[0.55, 0.68, 0.3], [0.85, 0.55, 0.22], [0.92, 0.75, 0.3]];
  for (const t of world.decor) {
    if (t.type !== 'tree') continue;
    const cherry = t.kind === 'cherry';
    const n = cherry ? Math.round((city ? 4 : 6) * amount + rand()) : (rand() < 0.5 * amount ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const s = t.scale || 1;
      const ang = rand() * TAU, r = rand() * 2.2 * s;
      const x = t.x + Math.cos(ang) * r, z = t.z + Math.sin(ang) * r;
      const top = t.y0 + (cherry ? 4.6 : 5.5) * s + rand() * 1.2;
      const ground = Math.max(world.heightAt(x, z), WATER_LEVEL) + 0.05;
      a.push(x, top, z, rand());
      // Fallhöhe, Dauer, Abdrift, Zufall
      b.push(top - ground, 7 + rand() * 6, 2.5 + rand() * 4, rand());
      const col = cherry ? PINK[Math.floor(rand() * 3)] : LEAF[Math.floor(rand() * 3)];
      c.push(...col, cherry ? 0.13 : 0.16);
    }
  }
  if (!a.length) return;
  const geo = instanced(new THREE.PlaneGeometry(2, 2), a.length / 4, {
    aA: [4, new Float32Array(a)], aB: [4, new Float32Array(b)], aC: [4, new Float32Array(c)],
  });
  const mat = material({
    side: THREE.DoubleSide,
    uniforms: { uRange: { value: 55 } },
    vertex: `
      attribute vec4 aA; attribute vec4 aB; attribute vec4 aC;
      uniform float uRange;
      varying vec2 vUv; varying vec3 vColor;
      void main() {
        float t = fract(uTime / aB.y + aA.w);
        vec3 p = aA.xyz;
        p.y -= aB.x * t;
        float sway = t * aB.y; // Sekunden seit dem Ablösen
        p.xz += uWind * t * aB.z + vec2(sin(sway * 1.9 + aB.w * 20.0), cos(sway * 1.3 + aB.w * 11.0)) * 0.45;
        float d = distance(p, cameraPosition);
        float size = aC.w * smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.93, t) * (1.0 - smoothstep(uRange * 0.75, uRange, d));
        if (size <= 0.0) { gl_Position = hidden(); return; }
        // taumeln: Drehung in der Bildebene und Kippen (Breite schwankt)
        float spin = sway * (1.5 + aB.w * 2.5) + aB.w * 30.0;
        vec2 q = position.xy * vec2(abs(cos(sway * 2.7 + aB.w * 9.0)) * 0.8 + 0.2, 0.6);
        q = rot2(spin) * q * size;
        vec3 wp = p + camRight() * q.x + camUp() * q.y;
        vUv = uv;
        vColor = aC.rgb;
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragment: `
      varying vec2 vUv; varying vec3 vColor;
      void main() {
        vec2 q = vUv * 2.0 - 1.0;
        if (dot(q, q) > 1.0) discard;
        gl_FragColor = vec4(vColor * (0.88 + 0.12 * q.y), 1.0);
        #include <fog_fragment>
      }`,
  });
  addMesh(ctx, 'petals', geo, mat);
}

// ---------- Schmetterlinge ----------
function butterflies(ctx) {
  const { world, rand, amount, city } = ctx;
  const spots = [];
  if (city) {
    for (let i = 0; i < 60 && spots.length < 30 * amount + 6; i++) {
      const x = PARK.x0 + 12 + rand() * (PARK.x1 - PARK.x0 - 24);
      const z = PARK.z0 + 12 + rand() * (PARK.z1 - PARK.z0 - 24);
      if (clearOf(world, x, z, 3)) spots.push([x, 0, z]);
    }
  } else {
    const flowers = world.decor.filter((d) => d.type === 'flower');
    const want = Math.round(flowers.length * 0.1 * amount);
    for (let i = 0; i < want * 3 && spots.length < want; i++) {
      const f = flowers[Math.floor(rand() * flowers.length)];
      if (f.y0 > WATER_LEVEL + 0.2 && clearOf(world, f.x, f.z, 3)) spots.push([f.x, f.y0, f.z]);
    }
  }
  if (!spots.length) return;
  const COLORS = [[1.0, 0.85, 0.25], [1.0, 1.0, 0.96], [0.45, 0.7, 1.0], [1.0, 0.55, 0.3], [0.95, 0.6, 0.9]];
  const a = [], c = [];
  for (const [x, y, z] of spots) {
    a.push(x, y, z, rand() * 100);
    c.push(...COLORS[Math.floor(rand() * COLORS.length)], 0.15 + rand() * 0.05);
  }
  // zwei Flügel, Scharnier entlang der z-Achse
  const base = new THREE.BufferGeometry();
  base.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, -0.6, -1, 0, -0.9, -1, 0, 0.8, 0, 0, -0.6, -1, 0, 0.8, 0, 0, 0.5,
    0, 0, -0.6, 1, 0, 0.8, 1, 0, -0.9, 0, 0, -0.6, 0, 0, 0.5, 1, 0, 0.8,
  ], 3));
  const geo = instanced(base, spots.length, { aA: [4, new Float32Array(a)], aC: [4, new Float32Array(c)] });
  const mat = material({
    side: THREE.DoubleSide,
    uniforms: { uRange: { value: 60 } },
    vertex: `
      attribute vec4 aA; attribute vec4 aC;
      uniform float uRange;
      varying vec3 vColor;
      vec3 wander(float t) {
        float s = aA.w;
        return aA.xyz + vec3(
          sin(t * 0.31 + s) * 2.6 + sin(t * 0.83 + s * 2.0) * 0.9,
          1.05 + 0.5 * sin(t * 1.1 + s * 3.0) + 0.15 * sin(t * 4.3 + s),
          cos(t * 0.27 + s * 1.7) * 2.6 + cos(t * 0.71 + s) * 0.9);
      }
      void main() {
        vec3 p = wander(uTime);
        float d = distance(p, cameraPosition);
        float size = aC.w * (1.0 - smoothstep(uRange * 0.7, uRange, d));
        if (size <= 0.0) { gl_Position = hidden(); return; }
        vec3 fwd = wander(uTime + 0.3) - p;
        fwd.y = 0.0;
        fwd = length(fwd) > 0.001 ? normalize(fwd) : vec3(0.0, 0.0, 1.0);
        vec3 side = vec3(fwd.z, 0.0, -fwd.x);
        float flap = sin(uTime * 17.0 + aA.w * 7.0) * 1.15;
        vec3 l = position;
        float w = abs(l.x);
        vec3 local = vec3(sign(l.x) * w * cos(flap), w * abs(sin(flap)), l.z) * size * 1.4;
        vec3 wp = p + side * local.x + vec3(0.0, local.y, 0.0) + fwd * local.z;
        vColor = aC.rgb * (0.75 + 0.25 * w);
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragment: `
      varying vec3 vColor;
      void main() {
        gl_FragColor = vec4(vColor, 1.0);
        #include <fog_fragment>
      }`,
  });
  addMesh(ctx, 'butterflies', geo, mat);
}

// ---------- Rauch und Dampf ----------
// Weiche Wölkchen steigen auf, wachsen und verblassen. Eine Quelle = mehrere versetzte Wölkchen.
function puffs(ctx, sources, { per = 7, color = [1.0, 0.99, 0.98], range = 260, name = 'puffs', alpha = 0.8, fog = 1 } = {}) {
  if (!sources.length) return;
  const a = [], b = [];
  for (const s of sources) {
    for (let i = 0; i < per; i++) {
      a.push(s.x, s.y, s.z, i / per);
      // Dauer, Steighöhe, Endgröße, Zufall
      b.push(s.period, s.rise, s.size, ctx.rand());
    }
  }
  const geo = instanced(new THREE.PlaneGeometry(1, 1), a.length / 4, { aA: [4, new Float32Array(a)], aB: [4, new Float32Array(b)] });
  const mat = material({
    transparent: true,
    uniforms: { uColor: { value: new THREE.Color(...color) }, uRange: { value: range } },
    vertex: `
      attribute vec4 aA; attribute vec4 aB;
      uniform float uRange;
      varying vec2 vUv; varying float vAlpha; varying float vT;
      void main() {
        float t = fract(uTime / aB.x + aA.w + aB.w * 0.07);
        vec3 p = aA.xyz;
        p.y += aB.y * t;
        p.xz += uWind * aB.y * 0.35 * t * t + vec2(sin(t * 7.0 + aB.w * 30.0), cos(t * 5.0 + aB.w * 20.0)) * 0.25 * t;
        float d = distance(p, cameraPosition);
        vAlpha = smoothstep(0.0, 0.12, t) * (1.0 - t) * (1.0 - smoothstep(uRange * 0.8, uRange, d));
        if (vAlpha <= 0.0) { gl_Position = hidden(); return; }
        float size = aB.z * (0.3 + 0.7 * sqrt(t));
        vec2 q = rot2(aB.w * 6.28 + t * 0.8) * position.xy * size;
        vec3 wp = p + camRight() * q.x + camUp() * q.y;
        vUv = uv; vT = t;
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragment: `
      uniform vec3 uColor;
      varying vec2 vUv; varying float vAlpha; varying float vT;
      void main() {
        vec2 q = vUv * 2.0 - 1.0;
        // gezeichnete Wolke: drei überlappende Kreise
        float m = max(max(1.0 - length(q - vec2(-0.28, -0.12)) / 0.62, 1.0 - length(q - vec2(0.3, -0.08)) / 0.58),
                      1.0 - length(q - vec2(0.0, 0.25)) / 0.66);
        if (m <= 0.0) discard;
        float a = smoothstep(0.0, 0.12, m) * vAlpha * ${alpha.toFixed(2)};
        vec3 col = uColor * (0.86 + 0.14 * vUv.y) * (1.0 - vT * 0.06);
        gl_FragColor = vec4(col, a);
        ${fog < 1 ? `#ifdef USE_FOG
          float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor * ${fog.toFixed(2)});
        #endif` : '#include <fog_fragment>'}
      }`,
  });
  addMesh(ctx, name, geo, mat, 3);
}

function smoke(ctx) {
  const { world, rand, amount } = ctx;
  const sources = [];
  for (const d of world.decor) {
    if (d.type !== 'house' || rand() > 0.32 * amount + 0.08) continue;
    const alongX = d.hx >= d.hz;
    const lh = alongX ? d.hx : d.hz;
    const off = (rand() < 0.5 ? -1 : 1) * lh * 0.55;
    // Rauchloch am First (wie bei alten Bauernhäusern mit offener Feuerstelle)
    sources.push({ x: d.x + (alongX ? off : 0), y: d.y0 + d.h + 0.1, z: d.z + (alongX ? 0 : off), period: 7 + rand() * 3, rise: 9 + rand() * 5, size: 2.6 + rand() * 1.2 });
  }
  puffs(ctx, sources, { per: 8 });
}

function steam(ctx) {
  const { world, rand, amount } = ctx;
  const sources = [];
  for (const v of STREET_LINES) {
    for (const u of STREET_LINES) {
      if (rand() > 0.33 * amount) continue;
      // Gully in der Fahrbahn zwischen zwei Kreuzungen (abwechselnd in Nord-Süd- und Ost-West-Straßen)
      const along = rand() < 0.5;
      const x = along ? u + BLOCK / 2 + (rand() - 0.5) * 20 : v + (rand() - 0.5) * streetWidth(v) * 0.4;
      const z = along ? v + (rand() - 0.5) * streetWidth(v) * 0.4 : u + BLOCK / 2 + (rand() - 0.5) * 20;
      if (Math.abs(z - riverZ(x)) < RIVER.half + RIVER.bank + 8) continue;
      if (x > PARK.x0 - 6 && x < PARK.x1 + 6 && z > PARK.z0 - 6 && z < PARK.z1 + 6) continue;
      if (Math.abs(x) > world.half - 10 || Math.abs(z) > world.half - 10) continue;
      if (!clearOf(world, x, z, 1.5)) continue;
      sources.push({ x, y: 0.05, z, period: 3.2 + rand() * 1.5, rise: 3.2 + rand() * 1.5, size: 2.1 + rand() * 0.7 });
    }
  }
  puffs(ctx, sources, { per: 6, color: [0.97, 0.97, 0.98], range: 90 });
  // Kanaldeckel unter dem Dampf
  const geo = new THREE.CircleGeometry(0.42, 14).rotateX(-Math.PI / 2);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: '#3f4246' }), sources.length);
  const m = new THREE.Matrix4();
  sources.forEach((s, i) => mesh.setMatrixAt(i, m.makeTranslation(s.x, 0.025, s.z)));
  mesh.material.polygonOffset = true;
  mesh.material.polygonOffsetFactor = -2;
  mesh.material.polygonOffsetUnits = -2;
  mesh.material.userData.transient = true;
  mesh.computeBoundingSphere();
  ctx.group.add(mesh);
}

// ---------- Brände im verwüsteten Tokio ----------
// Gezeichnete Flammenzungen (Billboards um die Hochachse, im Shader flackernd), Glut am Boden und
// dunkle Rauchsäulen. Die Flammen zeigen immer alle Brände (sie machen Schaden), der Rauch folgt der Qualitätsstufe.
function fires(ctx) {
  const { world, rand, amount } = ctx;
  const list = [...(world.fires || []).map((f) => ({ ...f, wall: -1 })), ...(world.windowFires || []).map((f) => ({ ...f, r: 1.2, wall: f.side }))];
  if (!list.length) return;
  const a = [], b = [];
  const glow = [];
  for (const f of list) {
    const n = f.wall >= 0 ? 3 : Math.max(4, Math.round(f.r * 4));
    for (let i = 0; i < n; i++) {
      let x = f.x, z = f.z;
      if (f.wall >= 0) {
        const o = (i - 1) * 1.1;
        if (f.wall < 2) z += o; else x += o;
      } else {
        const ang = rand() * TAU, r = Math.sqrt(rand()) * f.r * 0.7;
        x += Math.cos(ang) * r;
        z += Math.sin(ang) * r;
      }
      const big = 1 - (i / n) * 0.5;
      // Lage, Zufall | Höhe, Breite, Tempo, Wandseite
      a.push(x, f.y, z, rand());
      b.push((f.wall >= 0 ? 2.0 : 1.4 + f.r * 0.9) * big * (0.75 + rand() * 0.5), (f.wall >= 0 ? 1.1 : 0.8 + f.r * 0.35) * (0.8 + rand() * 0.4), 0.8 + rand() * 0.6, f.wall);
    }
    glow.push(f.x, f.y + 0.06, f.z, f.r * 2.2);
  }
  const geo = instanced(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), a.length / 4, { aA: [4, new Float32Array(a)], aB: [4, new Float32Array(b)] });
  const mat = material({
    vertex: `
      attribute vec4 aA; attribute vec4 aB;
      varying vec2 vUv; varying float vSeed;
      void main() {
        vec3 p = aA.xyz;
        float t = uTime * aB.z + aA.w * 40.0;
        float h = aB.x * (0.82 + 0.12 * sin(t * 5.3) + 0.08 * sin(t * 11.7));
        vec3 right;
        if (aB.w < -0.5) {
          vec3 toCam = cameraPosition - p;
          right = normalize(vec3(toCam.z, 0.0, -toCam.x));
        } else {
          right = aB.w < 1.5 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
        }
        vec3 wp = p + right * position.x * aB.y + vec3(0.0, position.y * h, 0.0);
        vUv = vec2(position.x * 2.0, position.y); vSeed = aA.w;
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragment: `
      varying vec2 vUv; varying float vSeed;
      void main() {
        float y = vUv.y;
        float t = uTime * (1.6 + vSeed) + vSeed * 30.0;
        float x = vUv.x + sin(y * 6.0 - t * 6.0) * 0.16 * y + sin(y * 13.0 - t * 9.0) * 0.06 * y;
        // Flammenform: unten bauchig, oben spitz, mit zwei Zacken
        float w = pow(1.0 - y, 0.75) * (0.9 + 0.25 * sin(y * 9.0 - t * 4.0));
        float d = abs(x) / max(w, 0.001);
        if (d > 1.0 || y > 0.98) discard;
        vec3 col = d < 0.42 && y < 0.62 ? vec3(2.2, 1.75, 0.75) : d < 0.72 && y < 0.82 ? vec3(2.1, 0.95, 0.22) : vec3(1.55, 0.36, 0.1);
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }`,
    side: THREE.DoubleSide,
  });
  addMesh(ctx, 'flames', geo, mat, 2);
  // Glut am Boden (additiv)
  const ggeo = instanced(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), glow.length / 4, { aA: [4, new Float32Array(glow)] });
  const gmat = material({
    transparent: true,
    blending: THREE.AdditiveBlending,
    vertex: `
      attribute vec4 aA;
      varying vec2 vUv; varying float vSeed;
      void main() {
        vUv = uv; vSeed = fract(aA.x * 0.37 + aA.z * 0.11);
        vec4 mvPosition = viewMatrix * vec4(aA.xyz + position * aA.w, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragment: `
      varying vec2 vUv; varying float vSeed;
      void main() {
        float r = length(vUv * 2.0 - 1.0);
        float k = (1.0 - smoothstep(0.0, 1.0, r)) * (0.75 + 0.25 * sin(uTime * 7.0 + vSeed * 50.0));
        gl_FragColor = vec4(vec3(1.0, 0.45, 0.12) * k * 0.9, 1.0);
        #include <fog_fragment>
      }`,
  });
  addMesh(ctx, 'fireGlow', ggeo, gmat, 4);
  // Rauchsäulen
  // Rauch über höchstens ~90 Bränden (Überzeichnung bleibt begrenzt), auf Handy weniger
  const keep = Math.min(1, (90 * (0.4 + 0.6 * amount)) / list.length);
  const smokeSources = list.filter(() => rand() < keep).map((f) => ({
    x: f.x, y: f.y + 2, z: f.z, period: 10 + rand() * 4, rise: f.wall >= 0 ? 24 + rand() * 10 : 32 + rand() * 20, size: 7 + rand() * 5,
  }));
  puffs(ctx, smokeSources, { per: Math.round(6 + 6 * amount), color: [0.1, 0.095, 0.09], range: 800, name: 'fireSmoke', alpha: 0.9, fog: 0.45 });
}

// ---------- Wasser: Seerosen und Entenfamilien ----------
function waterSpots(ctx) {
  const { world, city } = ctx;
  const out = [];
  if (city) {
    for (let x = -world.half + 20; x < world.half - 20; x += 9) {
      if (Math.abs(x - RAIL.x) < 12) continue;
      out.push([x, riverZ(x)]);
    }
    // Brücken freihalten
    const bridges = world.decor.filter((d) => d.type === 'bridge');
    return out.filter(([x, z]) => !bridges.some((b) => Math.abs(x - b.x) < b.hx + 10 && Math.abs(z - b.z) < b.hz + 4));
  }
  const H = world.half;
  for (let x = -H; x < H; x += 5) {
    for (let z = -H; z < H; z += 5) if (world.heightAt(x, z) < WATER_LEVEL - 0.18) out.push([x, z]);
  }
  return out;
}

function isWet(world, city, x, z) {
  if (city) return Math.abs(z - riverZ(x)) < RIVER.half - 2;
  return world.heightAt(x, z) < WATER_LEVEL - 0.1;
}

function waterLife(ctx) {
  const { world, rand, city, amount } = ctx;
  const spots = waterSpots(ctx);
  if (!spots.length) return;
  // Seerosen (nicht im Stadtfluss)
  if (!city) {
    const pads = [];
    const want = Math.min(spots.length, Math.round(900 * amount));
    for (let i = 0; i < want; i++) {
      const [sx, sz] = spots[Math.floor(rand() * spots.length)];
      const x = sx + (rand() - 0.5) * 5, z = sz + (rand() - 0.5) * 5;
      // gern in Ufernähe, nicht mitten im Teich
      const shallow = world.heightAt(x, z);
      if (shallow > WATER_LEVEL - 0.08 || shallow < WATER_LEVEL - 0.9) continue;
      pads.push([x, z, rand() * TAU, 0.35 + rand() * 0.35, rand() < 0.18]);
    }
    if (pads.length) {
      const padGeo = new THREE.CircleGeometry(1, 12, 0.35, TAU - 0.5).rotateX(-Math.PI / 2);
      const padMesh = new THREE.InstancedMesh(padGeo, new THREE.MeshLambertMaterial({ color: '#5f9a4a', side: THREE.DoubleSide }), pads.length);
      const flowers = pads.filter((p) => p[4]);
      const flowerGeo = new THREE.ConeGeometry(0.22, 0.2, 6, 1, true).rotateX(Math.PI);
      const flowerMesh = new THREE.InstancedMesh(flowerGeo, new THREE.MeshBasicMaterial({ color: '#ffc4dc', side: THREE.DoubleSide }), Math.max(1, flowers.length));
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
      pads.forEach(([x, z, r, k], i) => {
        q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, r);
        padMesh.setMatrixAt(i, m.compose(p.set(x, WATER_LEVEL + 0.03, z), q, s.set(k, 1, k)));
      });
      flowers.forEach(([x, z, r, k], i) => flowerMesh.setMatrixAt(i, m.compose(p.set(x + Math.cos(r) * k * 0.3, WATER_LEVEL + 0.12, z + Math.sin(r) * k * 0.3), q.identity(), s.set(1, 1, 1))));
      flowerMesh.count = flowers.length;
      for (const mesh of [padMesh, flowerMesh]) {
        mesh.material.userData.transient = true;
        mesh.computeBoundingSphere();
        ctx.group.add(mesh);
      }
    }
  }
  // Entenfamilien ziehen Kreise (Altvogel vorn, Küken dahinter)
  const families = [];
  const want = Math.round((city ? 10 : 14) * Math.max(0.5, amount));
  for (let tries = 0; tries < want * 30 && families.length < want; tries++) {
    const [x, z] = spots[Math.floor(rand() * spots.length)];
    const r = 2.2 + rand() * 3;
    let ok = !families.some((f) => Math.hypot(f[0] - x, f[1] - z) < 25);
    for (let k = 0; ok && k < 12; k++) ok = isWet(world, city, x + Math.cos((k / 12) * TAU) * (r + 1), z + Math.sin((k / 12) * TAU) * (r + 1));
    if (ok) families.push([x, z, r]);
  }
  if (!families.length) return;
  const a = [], b = [];
  for (const [x, z, r] of families) {
    const dir = rand() < 0.5 ? -1 : 1;
    const speed = (0.55 / r) * dir; // ca. 0,55 m/s
    const phase = rand() * TAU;
    const chicks = 2 + Math.floor(rand() * 4);
    a.push(x, z, r, phase);
    b.push(speed, 1, 0, rand());
    for (let i = 1; i <= chicks; i++) {
      a.push(x, z, r + (rand() - 0.5) * 0.4, phase - dir * (0.55 + i * 0.42) / r);
      b.push(speed, 0.48, 1, rand());
    }
  }
  // Ente aus drei Teilen mit Vertexfarben (Farbe der Küken im Shader)
  // Ente aus Körper (0), Kopf (1) und Schnabel (2); Farbe je Teil im Shader
  const parts = [
    new THREE.SphereGeometry(0.28, 8, 6).scale(1, 0.62, 1.45).translate(0, 0.08, 0),
    new THREE.SphereGeometry(0.15, 8, 6).translate(0, 0.34, 0.3),
    new THREE.ConeGeometry(0.06, 0.17, 5).rotateX(Math.PI / 2).translate(0, 0.32, 0.5),
  ].map((g, k) => {
    g = g.toNonIndexed();
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(k), 1));
    return g;
  });
  const merged = mergeGeometries(parts);
  const geo = instanced(merged, a.length / 4, { aA: [4, new Float32Array(a)], aB: [4, new Float32Array(b)] });
  const mat = material({
    uniforms: { uRange: { value: 110 }, uWater: { value: WATER_LEVEL + (city ? 0.25 : 0) } },
    vertex: `
      attribute vec4 aA; attribute vec4 aB; attribute float aPart;
      uniform float uRange; uniform float uWater;
      varying vec3 vColor;
      void main() {
        float th = aA.w + uTime * aB.x;
        vec3 p = vec3(aA.x + cos(th) * aA.z, uWater - 0.02 + 0.025 * sin(uTime * 2.3 + aB.w * 9.0), aA.y + sin(th) * aA.z);
        float d = distance(p, cameraPosition);
        float size = aB.y * (1.0 - smoothstep(uRange * 0.8, uRange, d));
        if (size <= 0.0) { gl_Position = hidden(); return; }
        vec3 fwd = normalize(vec3(-sin(th), 0.0, cos(th)) * sign(aB.x));
        vec3 side = vec3(fwd.z, 0.0, -fwd.x);
        vec3 l = position * size;
        vec3 wp = p + side * l.x + vec3(0.0, l.y, 0.0) + fwd * l.z;
        vec3 n = normalize(side * normal.x + vec3(0.0, normal.y, 0.0) + fwd * normal.z);
        float light = 0.62 + 0.45 * max(dot(n, normalize(vec3(-0.5, 0.8, -0.4))), 0.0);
        // Schnabel orange; Küken gelb; Altvogel: Erpel (grauer Körper, grüner Kopf) oder Ente (braun)
        bool drake = aB.w > 0.5;
        vec3 col = aPart > 1.5 ? vec3(0.95, 0.62, 0.2)
          : aB.z > 0.5 ? vec3(1.0, 0.86, 0.38)
          : aPart > 0.5 ? (drake ? vec3(0.16, 0.45, 0.3) : vec3(0.5, 0.36, 0.24))
          : (drake ? vec3(0.84, 0.82, 0.78) : vec3(0.6, 0.45, 0.3));
        vColor = col * light;
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragment: `
      varying vec3 vColor;
      void main() {
        gl_FragColor = vec4(vColor, 1.0);
        #include <fog_fragment>
      }`,
  });
  addMesh(ctx, 'ducks', geo, mat);
}

// ---------- Tokio: Flugwarnlichter und Laternenketten ----------
function warningLights(ctx) {
  const { world, rand } = ctx;
  const a = [];
  for (const d of world.decor) {
    if (d.type !== 'building' || d.h < 34 || d.lean || d.sheared) continue; // schiefe Hochhäuser: kein Licht
    const top = d.y0 + d.h + 1.0;
    const phase = rand();
    for (const [sx, sz] of [[1, 1], [-1, -1]]) a.push(d.x + sx * d.hx, top, d.z + sz * d.hz, phase);
  }
  const t = TV_TOWER;
  // Fernsehturm (Maße wie client/src/scene/city.js -> addTvTower): Antennenspitze und Kanzelrand
  if (!world.ruins) a.push(t.x, 95, t.z, 0.5); // verwüstet: Spitze abgeknickt, Licht aus
  for (const s of [-1, 1]) a.push(t.x + s * 4.4, 58.6, t.z, 0.25), a.push(t.x, 58.6, t.z + s * 4.4, 0.25);
  if (!a.length) return;
  const geo = instanced(new THREE.PlaneGeometry(1, 1), a.length / 4, { aA: [4, new Float32Array(a)] });
  const mat = material({
    vertex: `
      attribute vec4 aA;
      varying vec2 vUv; varying float vOn;
      void main() {
        float d = distance(aA.xyz, cameraPosition);
        // langsames Blinken, gemeinsamer Takt je Gebäude
        float c = fract(uTime * 0.55 + aA.w);
        vOn = smoothstep(0.0, 0.08, c) * smoothstep(0.42, 0.3, c);
        float size = (0.7 + d * 0.005) * (0.75 + 0.25 * vOn);
        vec3 wp = aA.xyz + (camRight() * position.x + camUp() * position.y) * size;
        vUv = uv;
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragment: `
      varying vec2 vUv; varying float vOn;
      void main() {
        float r = length(vUv * 2.0 - 1.0);
        if (r > 1.0) discard;
        // aus: dunkles Rot, an: hell leuchtend (Bloom auf Hoch/Mittel)
        vec3 col = mix(vec3(0.45, 0.06, 0.05), vec3(2.2, 0.3, 0.2), vOn) * mix(1.0, 0.75, r * r);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  addMesh(ctx, 'lights', geo, mat, 5);
}

function lanternStrings(ctx) {
  const { world, rand, amount } = ctx;
  const buildings = world.decor.filter((d) => d.type === 'building' || d.type === 'house');
  const facade = (x, z) => buildings.find((d) => Math.abs(x - d.x) < d.hx + 0.6 && Math.abs(z - d.z) < d.hz + 0.6);
  const strings = [];
  for (const v of STREET_LINES) {
    if (isAvenue(v)) continue;
    for (const u of STREET_LINES) {
      if (rand() > 0.45 * amount + 0.1) continue;
      const along = rand() < 0.5; // Straße entlang x (z = v) oder entlang z (x = v)
      const m = u + BLOCK / 2 + (rand() - 0.5) * 24;
      const reach = streetWidth(v) / 2 + SIDEWALK + 0.4;
      const p0 = along ? [m, v - reach] : [v - reach, m];
      const p1 = along ? [m, v + reach] : [v + reach, m];
      // nur zwischen zwei Hauswänden aufhängen
      if (!facade(...p0) || !facade(...p1)) continue;
      if (Math.abs(p0[1] - riverZ(p0[0])) < 30) continue;
      strings.push([p0, p1]);
    }
  }
  if (!strings.length) return;
  const per = 7;
  const COLS = [[1.0, 0.32, 0.26], [1.0, 0.95, 0.86], [1.0, 0.62, 0.2]];
  const a = [], b = [], c = [], heights = [];
  for (const [[x0, z0], [x1, z1]] of strings) {
    const y = 6.4 + rand() * 1.2;
    heights.push(y);
    const col = COLS[Math.floor(rand() * COLS.length)];
    for (let i = 1; i < per; i++) {
      const t = i / per;
      const sag = 1.3 * 4 * t * (1 - t);
      a.push(x0 + (x1 - x0) * t, y - sag, z0 + (z1 - z0) * t, rand());
      b.push(x1 - x0, z1 - z0, 0, 0);
      c.push(...(i % 2 ? col : [1.0, 0.95, 0.86]), 1);
    }
  }
  // Laterne: kurzer Zylinder (Papier), oben und unten dunkle Ringe kommen aus dem Shader
  const base = new THREE.CylinderGeometry(0.22, 0.22, 0.42, 10, 3).toNonIndexed();
  const pos = base.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const bulge = 1 + 0.35 * Math.cos((y / 0.21) * Math.PI * 0.5);
    pos.setXYZ(i, pos.getX(i) * bulge, y, pos.getZ(i) * bulge);
  }
  const geo = instanced(base, a.length / 4, { aA: [4, new Float32Array(a)], aB: [4, new Float32Array(b)], aC: [4, new Float32Array(c)] });
  const mat = material({
    uniforms: { uRange: { value: 140 } },
    vertex: `
      attribute vec4 aA; attribute vec4 aB; attribute vec4 aC;
      uniform float uRange;
      varying vec3 vColor; varying float vY;
      void main() {
        float d = distance(aA.xyz, cameraPosition);
        if (d > uRange) { gl_Position = hidden(); return; }
        // Pendeln quer zur Leine im Wind
        vec3 across = normalize(vec3(-aB.y, 0.0, aB.x));
        float swing = sin(uTime * 1.6 + aA.w * 6.28) * 0.12 + 0.05;
        vec3 l = position;
        vec3 wp = aA.xyz + l + across * (swing * (0.21 - l.y) * 2.0);
        vY = l.y;
        vColor = aC.rgb;
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragment: `
      varying vec3 vColor; varying float vY;
      void main() {
        float band = step(0.17, abs(vY));
        vec3 col = mix(vColor * 1.15, vec3(0.16, 0.12, 0.12), band);
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }`,
  });
  addMesh(ctx, 'lanterns', geo, mat);
  // Leinen: dünne dunkle Linien knapp über den Laternen (gleicher Durchhang)
  const pts = [];
  strings.forEach(([[x0, z0], [x1, z1]], k) => {
    const y = heights[k] + 0.23;
    for (let i = 0; i < 8; i++) {
      const t0 = i / 8, t1 = (i + 1) / 8;
      pts.push(x0 + (x1 - x0) * t0, y - 1.3 * 4 * t0 * (1 - t0), z0 + (z1 - z0) * t0);
      pts.push(x0 + (x1 - x0) * t1, y - 1.3 * 4 * t1 * (1 - t1), z0 + (z1 - z0) * t1);
    }
  });
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const line = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: '#3a3236' }));
  line.material.userData.transient = true;
  ctx.group.add(line);
}

/**
 * Baut alle belebenden Details einer Karte. Gibt eine Gruppe zurück; die animierten Materialien
 * kommen in `animated` (uTime wird in game.js -> animateWorld gesetzt). `amount` ist die Menge je
 * Grafik-Einstellung „Belebte Karte“ (graphics.js, 0.4 = wenig … 1 = viel).
 */
export function buildAmbience(world, animated, amount = 1) {
  const group = new THREE.Group();
  group.name = 'ambience';
  const city = world.map?.kind === 'city';
  const ctx = { world, group, animated, city, amount, rand: mulberry32((world.seed ^ 0x5eed1e) >>> 0) };
  birds(ctx);
  petals(ctx);
  butterflies(ctx);
  waterLife(ctx);
  if (city) {
    steam(ctx);
    warningLights(ctx);
    lanternStrings(ctx);
  } else {
    smoke(ctx);
  }
  return group;
}

/**
 * Brände des verwüsteten Tokio (eigene Gruppe, weil sie zum Spiel gehören: Feuer macht Schaden).
 * Leere Gruppe auf Karten ohne Feuer.
 */
export function buildFires(world, animated, amount = 1) {
  const group = new THREE.Group();
  group.name = 'fires';
  const ctx = { world, group, animated, city: true, amount, rand: mulberry32((world.seed ^ 0xf17e) >>> 0) };
  fires(ctx);
  return group;
}
