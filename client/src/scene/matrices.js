// Weltmatrizen einmal je Bild und nur für sichtbare Objekte berechnen.
//
// three.js rechnet vor jedem renderer.render() die Matrizen der ganzen Szene neu, auch für
// unsichtbare Teile (ferne Beute, Fahrzeuge außer Sicht, abgelegte Waffen der Figuren).
// In Tokio sind das über 25.000 Objekte und rund zwei Drittel der Zeichenzeit.
// Unsichtbare Teilbäume werden übersprungen und nur als „veraltet“ markiert; sobald sie
// wieder sichtbar sind, holt der nächste Durchlauf sie nach.
//
// Wer die Weltmatrix eines womöglich unsichtbaren Objekts braucht, ruft vorher
// updateWorldMatrix(true, false) oder getWorldPosition() auf (die rechnen selbst).

export function updateVisibleMatrices(object, force = false) {
  if (object.matrixAutoUpdate) object.updateMatrix();
  if (object.matrixWorldNeedsUpdate || force) {
    if (object.matrixWorldAutoUpdate === true) {
      if (object.parent === null) object.matrixWorld.copy(object.matrix);
      else object.matrixWorld.multiplyMatrices(object.parent.matrixWorld, object.matrix);
    }
    object.matrixWorldNeedsUpdate = false;
    force = true;
  }
  const children = object.children;
  for (let i = 0, l = children.length; i < l; i++) {
    const child = children[i];
    if (child.visible) updateVisibleMatrices(child, force);
    // Eltern haben sich bewegt: beim nächsten sichtbaren Durchlauf nachrechnen
    else if (force) child.matrixWorldNeedsUpdate = true;
  }
}

/**
 * Szene auf eigene Matrixberechnung umstellen: three.js rechnet dann nicht mehr bei jedem
 * renderer.render() (Hauptbild, Spiegelung, Ich-Sicht-Waffe) alles neu.
 */
export function manualMatrices(scene) {
  scene.matrixWorldAutoUpdate = false;
  return () => updateVisibleMatrices(scene);
}
