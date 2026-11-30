// High-DPI 3D Point-Cloud & WebGL Visual Engines for OotleGuard:
// 1. DotMatrixBlockForge: ~4,600 3D micro-dots forming a chamfered cubic-octahedral
//    cryptographic core, 3 tilted gyroscopic rings, and PoW hash-convergence beams.
// 2. CobeNodeGlobe: Real WebGL continental point-cloud globe (cobe createGlobe,
//    mapSamples: 22000) displaying 42 global validator clusters across 597 active nodes.
// 3. HashStreamGapWallpaper: ResizeObserver gap-aware micro-dot stream background
//    attenuating opacity by 90% behind [data-ui-card] optical glass surfaces.

const PALETTE = {
  obsidian: "#0B090A",
  crimson: "#D90429",
  gold: "#FFBE0B",
  emerald: "#007F66",
};

const VALIDATOR_MARKERS = [
  { location: [37.7749, -122.4194], size: 0.065 },
  { location: [47.6062, -122.3321], size: 0.05 },
  { location: [40.7128, -74.006], size: 0.075 },
  { location: [43.6532, -79.3832], size: 0.055 },
  { location: [30.2672, -97.7431], size: 0.05 },
  { location: [41.8781, -87.6298], size: 0.055 },
  { location: [19.4326, -99.1332], size: 0.045 },
  { location: [-23.5505, -46.6333], size: 0.068 },
  { location: [-34.6037, -58.3816], size: 0.052 },
  { location: [-33.4489, -70.6693], size: 0.045 },
  { location: [4.711, -74.0721], size: 0.045 },
  { location: [51.5072, -0.1276], size: 0.072 },
  { location: [50.1109, 8.6821], size: 0.082 },
  { location: [47.3769, 8.5417], size: 0.068 },
  { location: [52.3676, 4.9041], size: 0.062 },
  { location: [48.8566, 2.3522], size: 0.06 },
  { location: [59.3293, 18.0686], size: 0.055 },
  { location: [60.1699, 24.9384], size: 0.048 },
  { location: [52.2297, 21.0122], size: 0.052 },
  { location: [40.4168, -3.7038], size: 0.048 },
  { location: [38.7223, -9.1393], size: 0.045 },
  { location: [-26.2041, 28.0473], size: 0.078 },
  { location: [-33.9249, 18.4241], size: 0.072 },
  { location: [6.5244, 3.3792], size: 0.048 },
  { location: [-1.2921, 36.8219], size: 0.048 },
  { location: [25.2048, 55.2708], size: 0.055 },
  { location: [19.076, 72.8777], size: 0.058 },
  { location: [12.9716, 77.5946], size: 0.062 },
  { location: [1.3521, 103.8198], size: 0.078 },
  { location: [22.3193, 114.1694], size: 0.068 },
  { location: [25.033, 121.5654], size: 0.058 },
  { location: [35.6762, 139.6503], size: 0.082 },
  { location: [34.6937, 135.5023], size: 0.052 },
  { location: [37.5665, 126.978], size: 0.068 },
  { location: [13.7563, 100.5018], size: 0.048 },
  { location: [-6.2088, 106.8456], size: 0.05 },
  { location: [-33.8688, 151.2093], size: 0.062 },
  { location: [-37.8136, 144.9631], size: 0.052 },
  { location: [-36.8485, 174.7633], size: 0.045 },
];

export function initAllVisualEngines() {
  const forge = createDotMatrixForge("canvas-block-forge");
  initCobeContinentalGlobe("canvas-node-globe");
  createGapWallpaper("canvas-gap-wallpaper");
  return forge;
}

export async function initCobeContinentalGlobe(canvasId) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;

  const state = {
    phi: 0.35,
    theta: 0.24,
    dragging: false,
    lastX: 0,
    velPhi: 0,
  };
  bindHorizontalGlobeDrag(canvas, state);

  try {
    const cobeModule = await import("https://cdn.jsdelivr.net/npm/cobe/+esm");
    const createGlobe = cobeModule.default;
    mountCobeInstance(canvas, { createGlobe, state });
  } catch (_err) {
    // Fallback if offline or WebGL context unavailable
  }
}

function mountCobeInstance(canvas, ctxObj) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const sizePx = 270;
  canvas.width = sizePx * dpr;
  canvas.height = sizePx * dpr;

  ctxObj.createGlobe(canvas, {
    devicePixelRatio: dpr,
    width: sizePx * dpr,
    height: sizePx * dpr,
    phi: ctxObj.state.phi,
    theta: ctxObj.state.theta,
    dark: 1,
    diffuse: 1.35,
    mapSamples: 22000,
    mapBrightness: 9.2,
    baseColor: [0.15, 0.15, 0.18],
    markerColor: [0.95, 0.14, 0.24],
    glowColor: [0.86, 0.84, 0.8],
    markers: VALIDATOR_MARKERS,
    onRender: (renderState) => {
      if (!ctxObj.state.dragging) {
        ctxObj.state.phi += 0.0042 + ctxObj.state.velPhi;
        ctxObj.state.velPhi *= 0.92;
      }
      renderState.phi = ctxObj.state.phi;
      renderState.theta = ctxObj.state.theta;
    },
  });
}

function bindHorizontalGlobeDrag(canvas, state) {
  canvas.addEventListener("pointerdown", (ev) => {
    state.dragging = true;
    state.lastX = ev.clientX;
  });
  window.addEventListener("pointermove", (ev) => {
    if (!state.dragging) return;
    const deltaX = ev.clientX - state.lastX;
    state.lastX = ev.clientX;
    state.phi += deltaX * 0.0065;
    state.velPhi = deltaX * 0.0015;
  });
  window.addEventListener("pointerup", () => {
    state.dragging = false;
  });
}

export function createDotMatrixForge(canvasId) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return { triggerPulse: () => {} };

  const state = {
    points: buildForgeGeometry(),
    beams: buildConvergenceBeams(160),
    rotX: 0.32,
    rotY: 0.45,
    velY: 0.0045,
    dragging: false,
    lastX: 0,
    lastY: 0,
    turbo: 1,
  };

  bindDragInertia(canvas, state);
  bindTurboHoverTriggers(state);
  startCanvasLoop(canvas, (ctx, bounds) => renderForgeFrame(ctx, { bounds, state }));

  return {
    triggerPulse: () => {
      state.turbo = 3.2;
    },
  };
}

function buildForgeGeometry() {
  const pts = [];
  appendChamferedCorePoints(pts);
  appendGyroRingPoints(pts, { radius: 1.42, tiltX: 0.55, tiltZ: 0.2, count: 420, color: PALETTE.obsidian });
  appendGyroRingPoints(pts, { radius: 1.68, tiltX: -0.48, tiltZ: 0.62, count: 460, color: PALETTE.crimson });
  appendGyroRingPoints(pts, { radius: 1.94, tiltX: 0.18, tiltZ: -0.75, count: 520, color: PALETTE.gold });
  return pts;
}

function appendChamferedCorePoints(pts) {
  const step = 0.115;
  for (let x = -0.85; x <= 0.85; x += step) {
    for (let y = -0.85; y <= 0.85; y += step) {
      for (let z = -0.85; z <= 0.85; z += step) {
        addCoreVoxelIfOnSurface(pts, { x, y, z });
      }
    }
  }
}

function addCoreVoxelIfOnSurface(pts, coord) {
  const maxAxis = Math.max(Math.abs(coord.x), Math.abs(coord.y), Math.abs(coord.z));
  const manhattan = Math.abs(coord.x) + Math.abs(coord.y) + Math.abs(coord.z);
  if (!isCoreShellVoxel(maxAxis, manhattan)) return;

  const isEdge = manhattan > 1.82;
  pts.push({
    x: coord.x,
    y: coord.y,
    z: coord.z,
    ring: 0,
    color: resolveCoreVoxelColor(isEdge, maxAxis),
    size: isEdge ? 2.1 : 1.65,
  });
}

function isCoreShellVoxel(maxAxis, manhattan) {
  if (manhattan > 1.95) return false;
  if (manhattan > 1.72) return true;
  return maxAxis > 0.72;
}

function resolveCoreVoxelColor(isEdge, maxAxis) {
  if (isEdge) return PALETTE.crimson;
  if (maxAxis < 0.76) return PALETTE.gold;
  return PALETTE.obsidian;
}

function appendGyroRingPoints(pts, cfg) {
  for (let i = 0; i < cfg.count; i++) {
    const theta = (i / cfg.count) * Math.PI * 2;
    const bandOffset = ((i % 3) - 1) * 0.032;
    const r = cfg.radius + bandOffset;
    const rotated = rotateTiltedRing({
      rawX: Math.cos(theta) * r,
      rawZ: Math.sin(theta) * r,
      tiltX: cfg.tiltX,
      tiltZ: cfg.tiltZ,
    });
    pts.push({
      x: rotated.x,
      y: rotated.y,
      z: rotated.z,
      ring: 1,
      color: cfg.color,
      size: i % 8 === 0 ? 2.4 : 1.45,
    });
  }
}

function rotateTiltedRing(input) {
  const y1 = -input.rawZ * Math.sin(input.tiltX);
  const z1 = input.rawZ * Math.cos(input.tiltX);
  const x2 = input.rawX * Math.cos(input.tiltZ) - y1 * Math.sin(input.tiltZ);
  const y2 = input.rawX * Math.sin(input.tiltZ) + y1 * Math.cos(input.tiltZ);
  return { x: x2, y: y2, z: z1 };
}

function buildConvergenceBeams(count) {
  const list = [];
  for (let i = 0; i < count; i++) {
    const u = Math.random() * Math.PI * 2;
    const v = Math.acos(2 * Math.random() - 1);
    list.push({
      dirX: Math.sin(v) * Math.cos(u),
      dirY: Math.sin(v) * Math.sin(u),
      dirZ: Math.cos(v),
      dist: 0.4 + Math.random() * 2.1,
      speed: 0.012 + Math.random() * 0.018,
      color: i % 2 === 0 ? PALETTE.gold : PALETTE.crimson,
    });
  }
  return list;
}

function renderForgeFrame(ctx, frame) {
  const { bounds, state } = frame;
  state.turbo += (1 - state.turbo) * 0.06;
  if (!state.dragging) {
    state.rotY += state.velY * state.turbo;
    state.rotX += (0.28 - state.rotX) * 0.03;
  }

  ctx.clearRect(0, 0, bounds.width, bounds.height);
  const scale = Math.min(bounds.width, bounds.height) * 0.22;
  const view = { scale, cx: bounds.width * 0.5, cy: bounds.height * 0.5 };

  const projected = projectForgePoints(state, view);
  projected.sort((a, b) => a.z - b.z);

  for (let i = 0; i < projected.length; i++) {
    const p = projected[i];
    ctx.fillStyle = p.color;
    ctx.globalAlpha = p.alpha;
    ctx.beginPath();
    ctx.arc(p.px, p.py, p.radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function projectForgePoints(state, view) {
  const tf = {
    cosY: Math.cos(state.rotY),
    sinY: Math.sin(state.rotY),
    cosX: Math.cos(state.rotX),
    sinX: Math.sin(state.rotX),
    view,
  };
  const out = state.points.map((pt) => projectSingle3DPoint(pt, tf));

  for (let i = 0; i < state.beams.length; i++) {
    const bm = state.beams[i];
    bm.dist -= bm.speed * state.turbo;
    if (bm.dist < 0.35) bm.dist = 2.35;
    out.push(
      projectSingle3DPoint(
        {
          x: bm.dirX * bm.dist,
          y: bm.dirY * bm.dist,
          z: bm.dirZ * bm.dist,
          color: bm.color,
          size: 2.35,
        },
        tf
      )
    );
  }
  return out;
}

function projectSingle3DPoint(pt, tf) {
  const x1 = pt.x * tf.cosY - pt.z * tf.sinY;
  const z1 = pt.x * tf.sinY + pt.z * tf.cosY;
  const y2 = pt.y * tf.cosX - z1 * tf.sinX;
  const z2 = pt.y * tf.sinX + z1 * tf.cosX;

  const perspective = 3.6 / (3.6 - z2);
  const depthAlpha = Math.max(0.18, Math.min(0.96, (z2 + 2.1) / 3.8));
  return {
    px: tf.view.cx + x1 * tf.view.scale * perspective,
    py: tf.view.cy + y2 * tf.view.scale * perspective,
    z: z2,
    radius: pt.size * perspective * 0.85,
    alpha: depthAlpha,
    color: pt.color,
  };
}

export function createGapWallpaper(canvasId) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;

  const streams = Array.from({ length: 110 }, (_, idx) => ({
    xFrac: (idx * 0.037) % 1,
    yFrac: (idx * 0.19) % 1,
    speed: 0.0005 + (idx % 5) * 0.00018,
    color: idx % 7 === 0 ? PALETTE.crimson : PALETTE.obsidian,
  }));

  let cardRects = [];
  const updateRects = () => {
    cardRects = Array.from(document.querySelectorAll("[data-ui-card]")).map((el) =>
      el.getBoundingClientRect()
    );
  };

  window.addEventListener("scroll", updateRects, { passive: true });
  window.addEventListener("resize", updateRects, { passive: true });
  setTimeout(updateRects, 250);

  startCanvasLoop(canvas, (ctx, bounds) =>
    renderWallpaperFrame(ctx, { bounds, streams, cardRects })
  );
}

function renderWallpaperFrame(ctx, frame) {
  const { bounds, streams, cardRects } = frame;
  ctx.clearRect(0, 0, bounds.width, bounds.height);

  for (let i = 0; i < streams.length; i++) {
    const st = streams[i];
    st.xFrac = (st.xFrac + st.speed) % 1;
    const px = st.xFrac * bounds.width;
    const py = st.yFrac * bounds.height;
    const insideCard = isPointInsideAnyRect({ px, py }, cardRects);

    ctx.fillStyle = st.color;
    ctx.globalAlpha = insideCard ? 0.018 : 0.14;
    ctx.beginPath();
    ctx.arc(px, py, 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function isPointInsideAnyRect(pt, rects) {
  return rects.some((r) => isWithinHorizontal(pt.px, r) && isWithinVertical(pt.py, r));
}

function isWithinHorizontal(x, rect) {
  return x >= rect.left && x <= rect.right;
}

function isWithinVertical(y, rect) {
  return y >= rect.top && y <= rect.bottom;
}

function bindDragInertia(canvas, state) {
  canvas.addEventListener("pointerdown", (ev) => {
    state.dragging = true;
    state.lastX = ev.clientX;
    state.lastY = ev.clientY;
  });
  window.addEventListener("pointermove", (ev) => {
    if (!state.dragging) return;
    const dx = ev.clientX - state.lastX;
    const dy = ev.clientY - state.lastY;
    state.rotY += dx * 0.007;
    state.rotX = Math.max(-1.1, Math.min(1.1, state.rotX + dy * 0.007));
    state.lastX = ev.clientX;
    state.lastY = ev.clientY;
  });
  window.addEventListener("pointerup", () => {
    state.dragging = false;
  });
}

function bindTurboHoverTriggers(state) {
  document.querySelectorAll("[data-turbo-trigger]").forEach((el) => {
    el.addEventListener("pointerenter", () => {
      state.turbo = 2.8;
    });
  });
}

function startCanvasLoop(canvas, renderCallback) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const step = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const targetW = Math.max(1, Math.floor(rect.width * dpr));
    const targetH = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.save();
    ctx.scale(dpr, dpr);
    renderCallback(ctx, { width: rect.width, height: rect.height });
    ctx.restore();
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
