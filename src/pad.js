// Full-screen drawing surface. Works with mouse, finger and pen.
export function createPad(canvas, onChange) {
  const ctx = canvas.getContext('2d');
  let strokes = [], active = null, color = '#fff';

  function redraw() {
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.width = innerWidth * ratio;
    canvas.height = innerHeight * ratio;
    ctx.scale(ratio, ratio);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.lineWidth = 7;
    ctx.strokeStyle = color;
    ctx.shadowColor = '#000a';
    ctx.shadowBlur = 8;
    for (const stroke of strokes) {
      ctx.beginPath();
      stroke.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (active !== null || e.button > 0) return;
    active = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
    strokes.push([{ x: e.clientX, y: e.clientY }]);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== active) return;
    const stroke = strokes.at(-1), last = stroke.at(-1);
    if (Math.hypot(e.clientX - last.x, e.clientY - last.y) < 4) return;
    stroke.push({ x: e.clientX, y: e.clientY });
    redraw();
    onChange(strokes);
  });
  const end = (e) => { if (e.pointerId === active) active = null; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  addEventListener('resize', redraw);

  return {
    get strokes() { return strokes; },
    clear() { strokes = []; active = null; redraw(); onChange(strokes); },
    setColor(value) { color = value; },
  };
}
