// Cel-Shading-Bausteine im Anime-Stil:
// - Toon-Material mit abgestuften Schatten und optionalem Randlicht (Rim Light)
// - Umrisslinien per "Inverted Hull" (Rückseiten entlang der Normalen aufgebläht, Linienstärke wächst mit Entfernung)
import * as THREE from 'three';

let gradientMap = null;

// 8 Stufen für Schatten, Halbtöne und direktes Licht.
function makeGradient(tones) {
  const data = new Uint8Array(tones.length * 4);
  tones.forEach((t, i) => {
    const v = Math.round(t * 255);
    data.set([v, v, v, 255], i * 4);
  });
  const tex = new THREE.DataTexture(data, tones.length, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

const TONES = {
  anime: { hard: [0.28, 0.31, 0.36, 0.43, 0.65, 0.82, 0.94, 1.0], soft: [0.74, 0.74, 0.74, 0.8, 0.9, 1.0, 1.0, 1.0] },
  // Papier: drei helle, harte Stufen wie übereinandergeklebte Buntpapierlagen
  paper: { hard: [0.6, 0.6, 0.6, 0.78, 0.78, 1.0, 1.0, 1.0], soft: [0.86, 0.86, 0.86, 0.86, 1.0, 1.0, 1.0, 1.0] },
};
let toneTheme = 'anime';

export function getGradientMap() {
  if (!gradientMap) gradientMap = makeGradient(TONES[toneTheme].hard);
  return gradientMap;
}

function writeTones(tex, tones) {
  tones.forEach((t, i) => {
    const v = Math.round(t * 255);
    tex.image.data.set([v, v, v, 255], i * 4);
  });
  tex.needsUpdate = true;
}

// Schattierung und Umrisse aller Toon-Materialien auf einmal umstellen (geteilte Texturen und Farben)
export function setToonTheme(name) {
  toneTheme = TONES[name] ? name : 'anime';
  writeTones(getGradientMap(), TONES[toneTheme].hard);
  writeTones(getSoftGradientMap(), TONES[toneTheme].soft);
  OUTLINE_COLOR.set(toneTheme === 'paper' ? '#3b2a1f' : '#24183a');
  for (const [key, m] of outlineCache) {
    m.uniforms.uThickness.value = Number(key) * (toneTheme === 'paper' ? 1.1 : 1);
    m.uniforms.uColor.value.copy(OUTLINE_COLOR);
  }
}

// Weicherer Verlauf für Haut: Schatten bleiben hell und freundlich (typisch für Anime-Gesichter)
let softGradientMap = null;
export function getSoftGradientMap() {
  if (!softGradientMap) softGradientMap = makeGradient(TONES[toneTheme].soft);
  return softGradientMap;
}

const materialCache = new Map();

/**
 * Toon-Material (zwischengespeichert).
 * opts.rim: Stärke des Randlichts (0 = aus), opts.rimColor, sowie normale Materialoptionen.
 */
export function toon(color, opts = {}) {
  const { rim = 0, rimColor = '#fff6e8', soft = false, ...rest } = opts;
  // Schlüssel für den Zwischenspeicher. Texturen gehen nur mit ihrer Kennung ein
  // (JSON.stringify würde sonst über toJSON() das komplette Bild serialisieren – extrem langsam).
  const { map, ...plain } = rest;
  const key = `${color}|${rim}|${rimColor}|${soft}|${map ? map.uuid : ''}|${JSON.stringify(plain)}`;
  let m = materialCache.get(key);
  if (m) return m;
  m = new THREE.MeshToonMaterial({ color, gradientMap: soft ? getSoftGradientMap() : getGradientMap(), ...rest });
  if (rim > 0) {
    const uniforms = { uRimColor: { value: new THREE.Color(rimColor) }, uRim: { value: rim } };
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uRimColor;\nuniform float uRim;')
        .replace(
          '#include <opaque_fragment>',
          `{
            // Randlicht nur auf der dem Licht zugewandten Seite (Gegenlicht-Kante wie im Anime)
            vec3 rimN = normalize(normal);
            float rimDot = 1.0 - max(dot(rimN, normalize(vViewPosition)), 0.0);
            float rimMask = smoothstep(0.48, 0.88, rimDot);
            #if NUM_DIR_LIGHTS > 0
              rimMask *= smoothstep(0.05, 0.35, dot(rimN, directionalLights[0].direction));
            #endif
            outgoingLight += uRimColor * rimMask * uRim;
          }
          #include <opaque_fragment>`,
        );
    };
    m.customProgramCacheKey = () => 'toon-rim';
  }
  materialCache.set(key, m);
  return m;
}

export const OUTLINE_COLOR = new THREE.Color('#24183a');

const outlineCache = new Map();

// Umriss-Shader: verschiebt Rückseiten entlang der Normalen. Die Dicke wird mit der Entfernung leicht größer,
// damit Linien auch auf Distanz sichtbar bleiben (wirkt wie gezeichnete Konturen).
export function outlineShaderMaterial(thickness = 0.006) {
  const key = thickness.toFixed(4);
  let m = outlineCache.get(key);
  if (m) return m;
  m = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { uThickness: { value: thickness * (toneTheme === 'paper' ? 1.1 : 1) }, uColor: { value: OUTLINE_COLOR } },
    ]),
    vertexShader: `
      uniform float uThickness;
      #include <morphtarget_pars_vertex>
      #include <fog_pars_vertex>
      void main() {
        #include <begin_vertex>
        #include <morphtarget_vertex>
        vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        float dist = max(0.0, -mvPosition.z);
        float k = uThickness * clamp(0.7 + dist * 0.09, 1.0, 7.0);
        mvPosition.xyz += n * k;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      #include <fog_pars_fragment>
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  outlineCache.set(key, m);
  return m;
}

// Weißer Schnittrand für Papierfiguren: aufgeblähte Rückseiten, in Blickrichtung nach hinten versetzt,
// damit der Rand nur außen an der Silhouette sichtbar ist und nie über Teile der Figur fällt.
let backing = null;
export function paperBackingMaterial() {
  if (backing) return backing;
  backing = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { uColor: { value: new THREE.Color('#fffdf6') } },
    vertexShader: `
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        float dist = max(0.0, -mvPosition.z);
        mvPosition.xy += normalize(n.xy + 1e-5) * 0.022 * clamp(0.6 + dist * 0.05, 1.0, 4.0);
        mvPosition.z -= 0.16;
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  return backing;
}

// Fügt einem Mesh eine Umrisslinie als Kind hinzu
export function addOutline(mesh, thickness = 0.006) {
  const o = new THREE.Mesh(mesh.geometry, outlineShaderMaterial(thickness));
  o.castShadow = false;
  o.receiveShadow = false;
  o.raycast = () => {};
  o.userData.isOutline = true;
  mesh.add(o);
  return o;
}

/**
 * Erzeugt ein Toon-Mesh mit Umriss. outline: Dicke in Metern (false = kein Umriss).
 */
export function mesh(geometry, color, { outline = 0.006, cast = true, rim = 0, opts = {} } = {}) {
  const mat = typeof color === 'object' && color.isMaterial ? color : toon(color, { rim, ...opts });
  const m = new THREE.Mesh(geometry, mat);
  m.castShadow = cast;
  m.receiveShadow = false;
  if (outline) addOutline(m, outline);
  return m;
}

export function canvasTexture(width, height, draw) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  draw(ctx, width, height);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function lighten(hex, amount) {
  return '#' + new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), amount).getHexString();
}

export function darken(hex, amount) {
  return '#' + new THREE.Color(hex).lerp(new THREE.Color('#1a1030'), amount).getHexString();
}
