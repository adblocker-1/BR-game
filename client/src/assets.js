// Lädt die gemalten Texturen vor, damit beim ersten Bild nichts untexturiert aufblitzt.
// Die Dateien liegen in client/public/textures und werden vom Spielserver selbst ausgeliefert.
export const TEXTURE_FILES = [
  'mountains.webp', 'grass.jpg', 'paving.jpg', 'wall.jpg', 'roof.jpg', 'crate.jpg', 'stonewall.jpg',
  'rock.jpg',
  'face-kaito.png', 'face-ren.png', 'face-takeshi.png', 'face-aiko.png', 'face-yuna.png', 'face-hikari.png',
];

export function preloadTextures(onProgress, timeoutMs = 12000) {
  const base = `${import.meta.env.BASE_URL || '/'}textures/`;
  let done = 0;
  const loads = TEXTURE_FILES.map((file) => new Promise((resolve) => {
    const img = new Image();
    const finish = () => {
      done++;
      onProgress?.(done / TEXTURE_FILES.length);
      resolve();
    };
    img.onload = finish;
    img.onerror = finish; // fehlende Datei: Spiel startet trotzdem (Ersatzdarstellung)
    img.src = base + file;
  }));
  loads.push(loadSignFont());
  return Promise.race([Promise.all(loads), new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
}

// Schrift für die japanischen Leuchtschilder auf der Karte Tokio. Ohne sie zeigen Rechner ohne
// japanische Schriften nur Kästchen. Die Datei enthält nur die Zeichen der Schilder (Noto Sans JP, OFL).
export const SIGN_FONT = 'Kumo Schilder';
function loadSignFont() {
  if (typeof FontFace === 'undefined' || !document.fonts) return Promise.resolve();
  const url = `${import.meta.env.BASE_URL || '/'}fonts/noto-sans-jp-schilder.woff2`;
  const face = new FontFace(SIGN_FONT, `url(${url})`, { weight: '700' });
  document.fonts.add(face);
  return face.load().catch(() => {});
}
