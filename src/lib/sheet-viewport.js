// Safari keeps fixed sheets on the layout viewport while the keyboard covers it.
// Fit the sheet to the visual viewport, then reveal its focused control.
export function sheetViewport(node) {
  const viewport = window.visualViewport;
  if (!viewport) return {};
  let frame;
  let previousHeight = viewport.height;

  function update() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const shrinking = viewport.height < previousHeight - 60;
      previousHeight = viewport.height;
      node.style.top = viewport.offsetTop + 'px';
      node.style.height = viewport.height + 'px';
      node.style.bottom = 'auto';
      node.style.setProperty('--sheet-viewport-height', viewport.height + 'px');

      const active = document.activeElement;
      const body = node.querySelector('.sheet-body');
      if (!body || !node.contains(active) || !active.matches('input, textarea, select, [contenteditable="true"]')) return;
      if (shrinking) body.scrollTop = body.scrollHeight;
      const field = active.getBoundingClientRect();
      const visible = body.getBoundingClientRect();
      if (field.top < visible.top + 12) body.scrollTop -= visible.top + 12 - field.top;
      else if (field.bottom > visible.bottom - 12) body.scrollTop += field.bottom - visible.bottom + 12;
    });
  }

  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
  node.addEventListener('focusin', update);
  update();
  return {
    destroy() {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      node.removeEventListener('focusin', update);
    },
  };
}
