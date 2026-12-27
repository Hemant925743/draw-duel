// Full-screen drawing surface. The drawing is finished shortly after the pen is lifted.
const PAUSE = 900; // milliseconds, long enough to start another line

export function createPad(canvas, onDone) {
  const ctx = canvas.getContext('2d');
  let strokes = [], active = null, timer = 0, color = '#fff', edge = '#000';

  function redraw() {
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.width = innerWidth * ratio;
    canvas.height = innerHeight * ratio;
    ctx.scale(ratio, ratio);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const [width, style] of [[11, edge], [6, color]]) { // outline first, visible on any background
      ctx.lineWidth = width;
      ctx.strokeStyle = style;
      for (const stroke of strokes) {
        ctx.beginPath();
        stroke.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.stroke();
      }
    }
  }

  function clear() {
    clearTimeout(timer);
    strokes = [];
    active = null;
    redraw();
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (active !== null || e.button > 0) return;
    clearTimeout(timer);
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
  });
  const end = (e) => {
    if (e.pointerId !== active) return;
    active = null;
    timer = setTimeout(() => onDone(strokes), PAUSE);
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  addEventListener('resize', redraw);

  return {
    clear,
    setColors(line, outline) { color = line; edge = outline; },
  };
}
