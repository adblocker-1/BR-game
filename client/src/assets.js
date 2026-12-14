// Lädt die gemalten Texturen vor, damit beim ersten Bild nichts untexturiert aufblitzt.
// Die Dateien liegen in client/public/textures und werden vom Spielserver selbst ausgeliefert.
export const TEXTURE_FILES = [
  'sky.jpg', 'mountains.webp', 'grass.jpg', 'paving.jpg', 'wall.jpg', 'roof.jpg', 'crate.jpg', 'stonewall.jpg',
  'rock.jpg', 'bark.jpg', 'blossom.jpg', 'leaves.jpg',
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
  return Promise.race([Promise.all(loads), new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
}
