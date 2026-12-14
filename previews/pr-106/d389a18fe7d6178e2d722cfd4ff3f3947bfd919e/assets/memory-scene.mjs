// Orthographic projection of a stack of glass plates. The camera and the
// materials are independent of the diagram's storage model and animation loop.
const width = 760, height = 600;
const cx = width / 2, cy = height / 2;
const sockets = [[112, 155], [648, 155], [112, 445], [648, 445]];
const mix = (a, b, t) => a + (b - a) * t;
const clamp = n => Math.max(0, Math.min(1, n));
const smooth = n => n * n * (3 - 2 * n);

function randomSequence() {
  let seed = 491;
  return () => (seed = seed * 16807 % 2147483647) / 2147483647;
}

function surface(w, h, scale) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  return ctx;
}

function stroke(ctx, path, color, thickness = 1) {
  ctx.strokeStyle = color;
  ctx.lineWidth = thickness;
  ctx.stroke(path);
}

function gradient(ctx, x, y, x2, y2, ...stops) {
  const g = ctx.createLinearGradient(x, y, x2, y2);
  stops.forEach(([at, color]) => g.addColorStop(at, color));
  return g;
}

function bloom(ctx, x, y, radius, color, squash = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, squash);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  g.addColorStop(0, color);
  g.addColorStop(1, color.slice(0, 7) + '00');
  ctx.fillStyle = g;
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
  ctx.restore();
}

// Keep the two top-face textures in object space. Each plate has an etched
// lattice, illuminated contacts, and a polished light-catching rim.
function faceTexture(lid) {
  // The backing surfaces are capped at 2×, including on high-DPI displays.
  const ctx = surface(300, 300, 2);
  const random = randomSequence();
  ctx.translate(150, 150);
  const outer = new Path2D();
  outer.roundRect(-135, -135, 270, 270, 19);
  ctx.clip(outer);
  ctx.fillStyle = gradient(ctx, -100, 120, 90, -135,
    [0, '#093dc3'], [.24, '#082d9d'], [.5, '#082696'], [.83, '#104cc9'], [1, '#2166d6']);
  ctx.fill(outer);
  ctx.globalCompositeOperation = 'lighter';
  bloom(ctx, 0, 0, 165, lid ? '#092274' : '#0b48e8');
  bloom(ctx, -135, 112, 154, '#0652ee');
  bloom(ctx, 122, -85, 140, '#06288a');
  for (let i = -13; i <= 13; i++) {
    const p = new Path2D();
    p.moveTo(i * 10, -135); p.lineTo(i * 10, 135);
    p.moveTo(-135, i * 10); p.lineTo(135, i * 10);
    stroke(ctx, p, i % 3 === 0 ? '#6fbaff30' : '#91c3ff12', .55);
  }
  for (let x = -125; x <= 125; x += 5) {
    for (let y = -125; y <= 125; y += 5) {
      const light = random();
      const size = light > .977 ? 2.2 : (x % 10 || y % 10) ? .55 : 1.35;
      ctx.globalAlpha = .07 + light ** 3 * (lid ? .63 : .9);
      if (light > .98) bloom(ctx, x, y, 8, '#1579ff90');
      ctx.fillStyle = '#9aeaff';
      ctx.fillRect(x - size / 2, y - size / 2, size, size);
    }
  }
  ctx.globalAlpha = 1;
  for (let k = 0; k < 4; k++) {
    ctx.rotate(Math.PI / 2);
    for (let i = 0; i < 18; i++) {
      const p = new Path2D();
      const x = (i - 8.5) * 10;
      const y = 105 - Math.floor(random() * 7) * 5;
      const bend = i < 9 ? 10 : -10;
      p.moveTo(x, 126);
      p.lineTo(x, y + 10);
      p.lineTo(x + bend, y);
      p.lineTo(x + bend, y - 10);
      stroke(ctx, p, i % 3 ? '#83d8ff36' : '#4aedff61', .65);
      ctx.fillStyle = '#c2f5ff68';
      ctx.fillRect(x + bend - .9, y - 11, 1.8, 1.8);
    }
    // Two separate bevels, with finer markings along the inside.
    for (let i = -105; i <= 105; i += 3) {
      ctx.fillStyle = i % 5 ? '#6ac9ff80' : '#b2eeff';
      ctx.fillRect(i, 125, 1, i % 5 ? 2.5 : 4);
    }
    bloom(ctx, -80, 133, 110, '#116eff', .1);
  }
  for (const [radius, color, size] of [[134, '#bcdfff', 2], [132, '#4b83ff', 1], [129, '#66cbff8c', .7], [122, '#4a9aff94', .7]]) {
    const ring = new Path2D();
    ring.roundRect(-radius, -radius, radius * 2, radius * 2, radius - 117);
    stroke(ctx, ring, color, size);
  }
  // Soft light grazing the upper face.
  ctx.fillStyle = gradient(ctx, -145, 145, 130, -130,
    [0, '#80e5ff18'], [.45, '#67bcff00'], [.46, '#589bff14'], [1, '#b6e2ff42']);
  ctx.fill(outer);
  return ctx.canvas;
}

// Project a horizontal face onto the view plane.
function plane(ctx, angle, tilt, y) {
  const a = Math.cos(angle), b = Math.sin(angle);
  ctx.transform(a, b * tilt, -b, a * tilt, 0, y);
}
function outline(angle, tilt, y, size, radius) {
  const path = new Path2D(), frame = new Path2D();
  frame.roundRect(-size, -size, size * 2, size * 2, radius);
  const a = Math.cos(angle), b = Math.sin(angle);
  path.addPath(frame, { a, b: b * tilt, c: -b, d: a * tilt, e: 0, f: y });
  return path;
}

function paintPlate(ctx, lid, angle, tilt, texture) {
  ctx.clearRect(0, 0, 500, 340);
  ctx.save();
  ctx.translate(250, 150);
  const edge = h => outline(angle, tilt, h, 135, 19);
  const front = 116 * (Math.cos(angle) - Math.sin(angle));
  const bottom = 116 * (Math.cos(angle) + Math.sin(angle)) * tilt + 19 * tilt;
  const depth = lid ? 22 : 18;
  const side = gradient(ctx, -187, 0, 187, 0,
    [0, '#7afaff'], [.02, '#216dff'], [.08, '#09329f'], [.28, '#1038b6'],
    [.45, '#1d6bff'], [.5 + front / 375, '#93ecff'], [.57, '#0b66ff'],
    [.76, '#0d39a6'], [.93, '#1863eb'], [.98, '#49bfff'], [1, '#aeffff']);
  bloom(ctx, 0, 12, 246, '#125dff8c', .59);
  // The bottom lips reflect the light of the plate beneath them.
  for (let h = depth + 6; h > depth; h--) stroke(ctx, edge(h), '#0864ff36', 7);
  stroke(ctx, edge(depth + 2), '#3ebfff', 1.4);
  ctx.fillStyle = side;
  // Join the extreme points of the projected rounded faces to form the
  // vertical sides. This avoids overpainting the interior at every depth.
  const extent = 116 * (Math.cos(angle) + Math.sin(angle)) + 19;
  ctx.fill(edge(depth));
  ctx.beginPath();
  ctx.moveTo(-extent, front * tilt);
  ctx.lineTo(extent, -front * tilt);
  ctx.lineTo(extent, depth - front * tilt);
  ctx.lineTo(-extent, depth + front * tilt);
  ctx.fill();
  ctx.fill(edge(0));
  stroke(ctx, edge(depth), '#9be7ff', 1);
  stroke(ctx, edge(depth - 3), '#2d82ff', 3.5);
  stroke(ctx, edge(depth - 3), '#94e9ff', .75);
  stroke(ctx, edge(3), '#032eb3ae', 3);
  stroke(ctx, edge(2), '#81eaff', 1);
  ctx.save();
  ctx.clip(edge(depth));
  ctx.globalCompositeOperation = 'lighter';
  for (let i = -114; i <= 114; i += 3) {
    for (const [dx, dy] of [[135, i], [i, 135]]) {
      const x = Math.cos(angle) * dx - Math.sin(angle) * dy;
      const y = (Math.sin(angle) * dx + Math.cos(angle) * dy) * tilt;
      ctx.fillStyle = i % 12 === 0 ? '#3bafff68' : '#3dafff32';
      ctx.fillRect(x, y + 5, .85, depth - 10);
    }
  }
  bloom(ctx, front, bottom + depth / 2, 23, '#057dff');
  bloom(ctx, -140, 42, 42, '#0865fa');
  ctx.restore();
  ctx.save();
  plane(ctx, angle, tilt, 0);
  ctx.drawImage(texture, -150, -150, 300, 300);
  ctx.restore();
  ctx.globalCompositeOperation = 'lighter';
  stroke(ctx, edge(0), '#6fceff82', 1.1);
  for (const [x, y] of [[front, bottom], [-183, -front * tilt], [183, front * tilt], [-front, -bottom]]) {
    bloom(ctx, x, y, 31, '#005eff83');
    bloom(ctx, x, y, 18, '#4acfff96', .17);
    bloom(ctx, x, y, 11, '#a9fcff5c', .15);
  }
  if (lid) {
    ctx.save();
    plane(ctx, angle, tilt, 0);
    bloom(ctx, 0, 0, 110, '#275aff48');
    ctx.rotate(-Math.PI / 2);
    ctx.globalCompositeOperation = 'source-over';
    const mark = new Path2D('M-30-51H57L33-27H-54ZM3-15H42L-3 15H-42ZM-33 27H54L30 51H-57Z');
    ctx.translate(0, 3);
    ctx.fillStyle = '#70baff';
    ctx.fill(mark);
    ctx.translate(0, -3);
    ctx.fillStyle = '#f3fcff';
    ctx.fill(mark);
    ctx.restore();
  }
  ctx.restore();
}

function makeSocket(scale, main) {
  const ctx = surface(180, 130, scale);
  ctx.translate(90, 65);
  const angle = Math.PI / 4;
  const tilt = .53;
  const face = (y, r) => outline(angle, tilt, y, r, 8);
  bloom(ctx, 0, 11, 90, '#165cffa1', .55);
  for (let d = 12; d >= 0; d -= 1) {
    ctx.fillStyle = d === 9 || d === 8 ? '#539aff' : d > 9 ? '#061136' : '#0d235a';
    ctx.fill(face(d, 41));
  }
  stroke(ctx, face(12, 41), '#345ab5', .85);
  ctx.fillStyle = gradient(ctx, 0, -33, 0, 29, [0, '#153984'], [.54, '#102356'], [1, '#14328c']);
  ctx.fill(face(0, 41));
  stroke(ctx, face(0, 41), '#659dff', 1.4);
  for (let i = 0; i < 2; i++) {
    stroke(ctx, face(-i * 2, 36 - i * 2), '#4785ff87', .8);
  }
  ctx.save();
  plane(ctx, angle, tilt, -1);
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    for (let j = -22; j <= 22; j += 4) {
      ctx.fillStyle = '#458cff';
      ctx.fillRect(j, 35, 1.2, 4);
    }
  }
  const chip = new Path2D();
  chip.roundRect(-15, -15, 30, 30, 4);
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    for (let j = -10; j <= 10; j += 10) {
      chip.moveTo(j, 15); chip.lineTo(j, 21);
    }
  }
  const terminal = new Path2D('M-14-13L0 0L-14 13M3 13h16');
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const glyph = main ? terminal : chip;
  bloom(ctx, 0, 0, 38, '#2167fecc');
  stroke(ctx, glyph, '#528fff', main ? 7 : 4.5);
  stroke(ctx, glyph, '#c5ecff', main ? 4 : 2.5);
  if (!main) { ctx.fillStyle = '#c5edff'; ctx.fillRect(-7, -7, 14, 14); }
  ctx.restore();
  return ctx.canvas;
}

function ground(scale, light) {
  const ctx = surface(width + 240, height + 120, scale);
  ctx.translate(120, 60);
  const random = randomSequence();
  ctx.save();
  ctx.translate(cx, cy);
  plane(ctx, Math.PI / 4, .54, 0);
  for (let i = -25; i <= 25; i++) {
    const p = new Path2D();
    p.moveTo(i * 38, -900); p.lineTo(i * 38, 900);
    p.moveTo(-900, i * 38); p.lineTo(900, i * 38);
    stroke(ctx, p, light ? '#2864f027' : '#2854a14d', .8);
    for (let j = -25; j <= 25; j++) {
      const x = i * 38, y = j * 38;
      const mark = random();
      if (mark > .89) {
        const cross = new Path2D();
        cross.moveTo(x - 4, y); cross.lineTo(x + 4, y);
        cross.moveTo(x, y - 4); cross.lineTo(x, y + 4);
        stroke(ctx, cross, '#499dffa6');
      } else if (mark < .32) {
        ctx.fillStyle = '#4389ff67';
        ctx.fillRect(x - 1.2, y - 1.2, 2.4, 2.4);
      }
    }
  }
  ctx.restore();
  // Short branches, through-holes and parallel bus lines etched in the floor.
  for (let i = 0; i < 116; i++) {
    const x = random() * 960 - 100, y = random() * 700 - 50;
    const dx = random() > .5 ? 1 : -1, dy = random() > .5 ? .54 : -.54;
    const length = random() * 120 + 12;
    const p = new Path2D();
    p.moveTo(x, y);
    p.lineTo(x + dx * length, y + dy * length);
    p.lineTo(x + dx * (length + 18), y + dy * (length - 18));
    stroke(ctx, p, '#4285fa40', .7);
    ctx.beginPath(); ctx.arc(x, y, 1 + random() * 1.7, 0, 7);
    ctx.strokeStyle = '#4786ff82'; ctx.stroke();
  }
  for (const [x, y] of sockets) {
    const dx = Math.sign(x - cx), dy = Math.sign(y - cy);
    const path = new Path2D();
    path.moveTo(x, y);
    path.lineTo(x + dx * 100, y + dy * 54);
    path.lineTo(x + dx * 140, y + dy * 54);
    path.lineTo(x + dx * 250, y + dy * 114);
    for (let k = -2; k <= 2; k++) {
      ctx.save(); ctx.translate(0, k * 7);
      stroke(ctx, path, '#3679f466', .9);
      ctx.restore();
    }
  }
  return ctx.canvas;
}

// Only the small moving highlights and the positions of the cached plates
// change while idle. The schematic never imports the library or runs a worker.
export async function memoryScene(figure) {
  const canvas = figure.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  // The static render remains visible on browsers without the drawing APIs.
  if (!ctx || !window.Path2D?.prototype.roundRect || !window.Path2D.prototype.addPath) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const pause = figure.querySelector('.pause-scene');
  const buttons = [...figure.querySelectorAll('[data-storage]')];
  const textures = [faceTexture(false), faceTexture(true)];
  const random = randomSequence();
  const particles = Array.from({ length: 170 }, () => ({
    x: random() * 318 - 159, y: random(), phase: random() * 7,
    speed: random() * .15 + .04, size: random() * 1.8 + .4,
  }));
  let scale, socket, owner, floor, plates;
  let active = false, paused = false, frame = 0, previous, time = 0;
  let cloned = 0, target = 0, x = 0, y = 0, aimX = 0, aimY = 0;
  let light = document.documentElement.dataset.theme === 'light';
  const still = () => paused || reduced.matches;
  const paintLayer = (texture, index) => {
    paintPlate(plates[index], index, Math.PI / 4 + x * .1, .5 + y * .065, texture);
  };
  const paintPlates = () => textures.forEach(paintLayer);

  function allocate() {
    const next = Math.max(1, Math.min(2, Math.round(canvas.clientWidth * Math.max(devicePixelRatio, 1.5) / 1000 * 4) / 4));
    if (next === scale) return false;
    scale = next;
    canvas.width = 1000 * scale;
    canvas.height = 720 * scale;
    ctx.setTransform(scale, 0, 0, scale, 120 * scale, 60 * scale);
    // Reuse the same two backing surfaces during pointer movement.
    plates = textures.map(() => surface(500, 340, scale));
    socket = makeSocket(scale, false);
    owner = makeSocket(scale, true);
    floor = ground(scale, light);
    return true;
  }

  function size() {
    if (!allocate()) return;
    paintPlates();
    draw();
  }

  function wires(x, y, index, copies) {
    const t = (time * .37 + .23 + index * .39) % 1;
    const amount = index === 0 ? 1 - t : t;
    const path = new Path2D();
    path.moveTo(cx, cy);
    path.lineTo(x, y);
    ctx.save();
    ctx.globalAlpha = 1 - copies * .92;
    for (let k = -2; k <= 2; k++) {
      ctx.save(); ctx.translate(0, k * 9);
      stroke(ctx, path, k ? '#357dfa9d' : '#449dff', k ? .9 : 1.7);
      if (Math.abs(k) < 2) {
        const d = (amount + k * .19 + 1) % 1;
        const hx = mix(cx, x, d), hy = mix(cy, y, d);
        const tail = d + (index ? -.28 : .28);
        const streak = gradient(ctx, mix(cx, x, tail), mix(cy, y, tail), hx, hy,
          [0, '#1677ff00'], [.75, '#398bff'], [.99, '#affeef'], [1, '#58dfff00']);
        stroke(ctx, path, streak, 2.4);
        bloom(ctx, hx, hy, 18, '#007bffbd');
        bloom(ctx, hx, hy, 5, '#43dfff');
        ctx.fillStyle = '#ebffff'; ctx.beginPath(); ctx.arc(hx, hy, 1.65, 0, 7); ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function stack(offsetX, offsetY, factor, copies) {
    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.scale(factor, factor);
    // Keep the opacity of every layer in sync as the four stores separate.
    const opacity = ctx.globalAlpha;
    const lift = Math.sin(time * 1.42) * 5;
    const gap = 57 + Math.cos(time * 1.42) * 3.7 + y * 3;
    bloom(ctx, 0, 113, 230, '#0741ff88', .49);
    for (let k = 0; k < 4; k++) {
      const top = k === 3;
      const altitude = (1.5 - k) * gap + lift - 14;
      ctx.drawImage(plates[+top].canvas, -250, altitude - 150, 500, 340);
      if (copies > .65 || top) continue;
      // Tiny lights move through the volume connecting adjacent planes.
      ctx.globalCompositeOperation = 'lighter';
      for (let j = k; j < particles.length; j += 3) {
        const p = particles[j], phase = (p.y + time * p.speed * 2) % 1;
        const py = altitude + (185 - Math.abs(p.x)) * (.5 + y * .065) + 2 - phase * gap;
        const strength = .5 + .45 * Math.cos(time * 2.6 + p.phase);
        ctx.fillStyle = '#74cfff';
        ctx.globalAlpha = opacity * strength * .22; ctx.fillRect(p.x, py, .6, 11 + p.size * 4);
        ctx.globalAlpha = opacity * strength; ctx.fillRect(p.x - p.size / 2, py, p.size, p.size);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = opacity;
    }
    ctx.restore();
  }

  function draw() {
    const copies = smooth(cloned);
    ctx.clearRect(-120, -60, 1000, 720);
    ctx.drawImage(floor, -120, -60, 1000, 720);
    sockets.forEach(([px, py], i) => {
      wires(px, py, i, copies);
      ctx.drawImage(i ? socket : owner, px - 90, py - 65, 180, 130);
    });
    if (copies < 1) {
      const f = 1 - copies * .78;
      ctx.globalAlpha = 1 - smooth(clamp(3 * copies - 2));
      stack(cx, cy, f, copies);
      ctx.globalAlpha = 1;
    }
    if (copies > 0) sockets.forEach(([px, py], i) => {
      ctx.globalAlpha = smooth(clamp(copies * 4));
      stack(mix(cx, px, copies), mix(cy, py - 34, copies), .31 + .18 * (1 - copies), copies);
      ctx.globalAlpha = 1;
    });
  }

  function schedule() {
    if (frame || !active || document.hidden) return;
    if (still()) {
      cloned = target; draw();
      return;
    }
    frame = requestAnimationFrame(tick);
  }
  function tick(now) {
    frame = 0;
    const dt = Math.min(.05, (now - (previous ?? now)) / 1000);
    // Limit idle work on high-refresh displays.
    if (previous === undefined || dt >= 1 / 40 || cloned !== target) {
      previous = now;
      time += dt;
      cloned += Math.sign(target - cloned) * Math.min(Math.abs(target - cloned), dt * 1.25);
      if (Math.abs(aimX - x) + Math.abs(aimY - y) > .012) {
        x = mix(x, aimX, Math.min(1, dt * 8));
        y = mix(y, aimY, Math.min(1, dt * 8));
        paintPlates();
      }
      draw();
    }
    schedule();
  }
  function sync() {
    cancelAnimationFrame(frame); frame = 0; previous = undefined;
    pause.hidden = reduced.matches;
    figure.toggleAttribute('data-static', still());
    if (reduced.matches) {
      const wasTilted = x !== 0 || y !== 0;
      aimX = aimY = x = y = time = 0;
      if (wasTilted) paintPlates();
    }
    schedule();
  }
  function present(clone) {
    target = +clone;
    figure.dataset.model = clone ? 'cloned' : 'shared';
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.storage === figure.dataset.model));
    figure.querySelector('#storage-count').textContent = clone
      ? 'Four separate stores. The main thread and each worker hold their own copy.'
      : 'One backing store. The main thread and three workers share the same data.';
    schedule();
  }
  buttons.forEach(button => button.addEventListener('click', () => present(button.dataset.storage === 'cloned')));
  pause.addEventListener('click', () => {
    paused = !paused;
    pause.title = paused ? 'Resume animation' : 'Pause animation';
    pause.setAttribute('aria-label', pause.title);
    pause.toggleAttribute('data-paused', paused);
    sync();
  });
  canvas.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch' || still()) return;
    aimX = event.offsetX / canvas.clientWidth * 2 - 1;
    aimY = 1 - event.offsetY / canvas.clientHeight * 2;
  });
  canvas.addEventListener('pointerleave', () => { aimX = aimY = 0; });
  // Rasterizing both glass textures and compositing them in a single task
  // can delay input on slower devices. Yield between the first few passes.
  allocate();
  for (const [index, texture] of textures.entries()) {
    paintLayer(texture, index);
    if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
    else await new Promise(resolve => setTimeout(resolve, 0));
  }
  // A theme choice during the two yields must also apply to the grid.
  if (light !== (document.documentElement.dataset.theme === 'light')) {
    light = !light;
    floor = ground(scale, light);
  }
  draw();
  figure.setAttribute('data-ready', '');
  new ResizeObserver(size).observe(canvas);
  new IntersectionObserver(([entry]) => {
    active = entry.isIntersecting; sync();
  }).observe(figure);
  reduced.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  document.addEventListener('themechange', () => {
    light = document.documentElement.dataset.theme === 'light';
    floor = ground(scale, light); draw();
  });
  sync();
}
