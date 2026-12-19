// Hauptmenü oben: Gruppen (Career, Social …) klappen als Dropdown auf.
// Klick öffnet/schließt, bei offenem Menü wechselt Überfahren mit der Maus die Gruppe,
// Escape / Klick daneben / Wahl eines Eintrags schließt.
export function setupMainNav(nav) {
  if (!nav) return { close() {} };
  const groups = [...nav.querySelectorAll('.nav-group')].map((el) => ({
    el,
    trigger: el.querySelector('.nav-trigger'),
    menu: el.querySelector('.nav-menu'),
  }));
  let open = null;

  const items = (g) => [...g.menu.querySelectorAll('button')].filter((b) => !b.hidden);

  function close(focusTrigger = false) {
    if (!open) return;
    const g = open;
    open = null;
    g.menu.hidden = true;
    g.trigger.setAttribute('aria-expanded', 'false');
    if (focusTrigger) g.trigger.focus();
  }

  function show(g, focusFirst = false) {
    if (open === g) return;
    close();
    open = g;
    g.menu.hidden = false;
    g.trigger.setAttribute('aria-expanded', 'true');
    if (focusFirst) items(g)[0]?.focus();
  }

  for (const g of groups) {
    g.trigger.addEventListener('click', () => (open === g ? close() : show(g)));
    g.trigger.addEventListener('pointerenter', (e) => {
      if (open && open !== g && e.pointerType === 'mouse') show(g);
    });
    g.trigger.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        show(g, true);
      }
    });
    g.menu.addEventListener('click', (e) => {
      if (e.target.closest('button')) close();
    });
    g.menu.addEventListener('keydown', (e) => {
      const list = items(g);
      const i = list.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        list[(i + step + list.length) % list.length]?.focus();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const j = groups.indexOf(g) + (e.key === 'ArrowRight' ? 1 : -1);
        const next = groups[(j + groups.length) % groups.length];
        show(next, true);
      } else if (e.key === 'Tab') {
        close();
      }
    });
  }

  document.addEventListener('pointerdown', (e) => {
    if (open && !open.el.contains(e.target)) close();
  });
  document.addEventListener('keydown', (e) => {
    if (open && e.key === 'Escape') {
      e.preventDefault();
      close(true);
    }
  });
  window.addEventListener('blur', () => close());

  return { close };
}
