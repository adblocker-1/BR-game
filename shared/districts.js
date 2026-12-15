// Gebäudegrundrisse sind Teil der gemeinsamen Welt, inklusive Dach und Mobiliar.
// style wählt die Inneneinrichtung (school, archive, atelier).
export const DISTRICTS = [
  { x: 0, z: -112, name: 'Wolkenakademie', label: 'Schule', color: '#356477', style: 'school' },
  { x: -158, z: 92, name: 'Talarchiv', label: 'Archiv', color: '#874033', style: 'archive' },
  { x: 162, z: 74, name: 'Sonnenatelier', label: 'Atelier', color: '#67557e', style: 'atelier' },
  // Außenring (große Karte)
  { x: -300, z: -255, name: 'Kranichspeicher', label: 'Speicher', color: '#6b5a2e', style: 'archive' },
  { x: 305, z: -235, name: 'Teehaus der Winde', label: 'Teehaus', color: '#2f6b55', style: 'atelier' },
  { x: 320, z: 270, name: 'Mondbibliothek', label: 'Bibliothek', color: '#3c4a86', style: 'archive' },
  { x: -315, z: 285, name: 'Halle der Wächter', label: 'Halle', color: '#8a3b4f', style: 'school' },
];

export function addDistrict(world, site) {
  const parts = [];
  function box(type, x, z, width, depth, h, y0 = 0) {
    const part = { t: 'b', x: site.x+x, z: site.z+z, hx: width/2, hz: depth/2, h, y0, type };
    parts.push(part);
    world.colliders.push(part);
  }
  // Ein durchgehender Kreuzgang verbindet vier Räume mit allen Ausgängen.
  for (const side of [-1,1]) {
    for (const wing of [-1,1]) {
      box('outer', wing*9, side*11, 14, 0.4, 4.8);
      box('outer', side*16, wing*6.5, 0.4, 9.4, 4.8);
      box('inner', side*2, wing*6.8, 0.32, 8.4, 4.8);
      box('inner', side*4, wing*2.6, 4, 0.32, 4.8);
      box('inner', side*13, wing*2.6, 6, 0.32, 4.8);
      box('desk', side*5, wing*6.8, 3.1, 1.15, 0.92);
      box('desk', side*11.8, wing*6.8, 3.1, 1.15, 0.92);
      box('shelf', side*15.25, wing*7.8, 1, 4.1, 2.3);
      world.lootSpots.push({ x: site.x+side*8, z: site.z+wing*8.6, kind:'district' });
    }
  }
  box('roof',0,0,32.4,22.4,0.42,4.8);
  world.decor.push({ ...site, type:'district', parts });
}
