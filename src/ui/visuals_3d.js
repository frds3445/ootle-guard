// High-DPI Canvas engine rendering matte chiaroscuro faceted polyhedra for the Ootle L2 bridge
// and validator quorum topology under telephoto perspective with calm rotational inertia.

const LIGHT_DIR = normalizeVec3([0.58, -0.52, 0.63]);
const TELEPHOTO_DIST = 11.5;

function normalizeVec3(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function subVec3(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function crossVec3(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dotVec3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function rotatePoint(pt, angles) {
  const [x, y, z] = pt;
  const cy = Math.cos(angles.yaw);
  const sy = Math.sin(angles.yaw);
  const x1 = x * cy - z * sy;
  const z1 = x * sy + z * cy;
  const cp = Math.cos(angles.pitch);
  const sp = Math.sin(angles.pitch);
  return [x1, y * cp - z1 * sp, y * sp + z1 * cp];
}

function pushAxisPairVertices(verts, pair) {
  const [a, b] = pair;
  for (const s1 of [1, -1]) {
    for (const s2 of [1, -1]) {
      const p = [0, 0, 0];
      p[a] = s1;
      p[b] = 2 * s2;
      verts.push(normalizeVec3(p).map((n) => n * 1.48));
    }
  }
}

function buildTruncatedOctahedron() {
  const verts = [];
  const axisPairs = [[0, 1], [0, 2], [1, 0], [1, 2], [2, 0], [2, 1]];
  for (const pair of axisPairs) {
    pushAxisPairVertices(verts, pair);
  }
  return buildConvexHullFaces(verts, "vault");
}

function buildConvexHullFaces(verts, paletteMode) {
  const faces = [];
  const n = verts.length;
  for (let a = 0; a < n; a += 1) {
    for (let b = a + 1; b < n; b += 1) {
      for (let c = b + 1; c < n; c += 1) {
        tryAddHullTriangle({ verts, faces, tri: [a, b, c], paletteMode });
      }
    }
  }
  return { verts, faces };
}

function tryAddHullTriangle(cfg) {
  const [ia, ib, ic] = cfg.tri;
  const v0 = cfg.verts[ia];
  const e1 = subVec3(cfg.verts[ib], v0);
  const e2 = subVec3(cfg.verts[ic], v0);
  let normal = crossVec3(e1, e2);
  const len = Math.hypot(normal[0], normal[1], normal[2]);
  if (len < 1e-6) return;
  normal = [normal[0] / len, normal[1] / len, normal[2] / len];
  if (dotVec3(normal, v0) < 0) normal = [-normal[0], -normal[1], -normal[2]];
  if (!isBoundaryTriangle(cfg.verts, v0, normal)) return;
  const indices = dotVec3(crossVec3(e1, e2), normal) >= 0 ? [ia, ib, ic] : [ia, ic, ib];
  const band = (cfg.faces.length % 7 === 0) ? "amber" : ((cfg.faces.length % 5 === 0) ? "emerald" : cfg.paletteMode);
  cfg.faces.push({ indices, band });
}

function isBoundaryTriangle(verts, anchor, normal) {
  for (const pt of verts) {
    if (dotVec3(subVec3(pt, anchor), normal) > 1e-4) return false;
  }
  return true;
}

function buildGeodesicSolid() {
  const t = (1 + Math.sqrt(5)) / 2;
  const baseVerts = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map((v) => normalizeVec3(v).map((n) => n * 1.44));
  const seed = buildConvexHullFaces(baseVerts, "slate");
  return subdivideMesh(seed);
}

function subdivideMesh(mesh) {
  const verts = mesh.verts.slice();
  const midpointMap = new Map();
  const faces = [];
  for (const face of mesh.faces) {
    const [i0, i1, i2] = face.indices;
    const m01 = getMidpointIndex({ verts, map: midpointMap, pair: [i0, i1] });
    const m12 = getMidpointIndex({ verts, map: midpointMap, pair: [i1, i2] });
    const m20 = getMidpointIndex({ verts, map: midpointMap, pair: [i2, i0] });
    pushSubTriangles(faces, { i0, i1, i2, m01, m12, m20 });
  }
  return { verts, faces };
}

function getMidpointIndex(cfg) {
  const [a, b] = cfg.pair;
  const key = a < b ? `${a}:${b}` : `${b}:${a}`;
  if (cfg.map.has(key)) return cfg.map.get(key);
  const mid = [
    (cfg.verts[a][0] + cfg.verts[b][0]) * 0.5,
    (cfg.verts[a][1] + cfg.verts[b][1]) * 0.5,
    (cfg.verts[a][2] + cfg.verts[b][2]) * 0.5,
  ];
  const idx = cfg.verts.length;
  cfg.verts.push(normalizeVec3(mid).map((n) => n * 1.44));
  cfg.map.set(key, idx);
  return idx;
}

function pushSubTriangles(faces, node) {
  const quads = [
    [node.i0, node.m01, node.m20],
    [node.i1, node.m12, node.m01],
    [node.i2, node.m20, node.m12],
    [node.m01, node.m12, node.m20],
  ];
  for (const indices of quads) {
    const idx = faces.length;
    const band = (idx % 9 === 0) ? "emerald" : ((idx % 6 === 0) ? "amber" : "slate");
    faces.push({ indices, band });
  }
}

function resolveFacetColor(band, lum) {
  if (band === "amber" || band === "vault") {
    const r = Math.round(115 + lum * 105);
    const g = Math.round(52 + lum * 72);
    const b = Math.round(10 + lum * 28);
    return `rgb(${r}, ${g}, ${b})`;
  }
  if (band === "emerald") {
    const r = Math.round(6 + lum * 28);
    const g = Math.round(78 + lum * 96);
    const b = Math.round(62 + lum * 80);
    return `rgb(${r}, ${g}, ${b})`;
  }
  const r = Math.round(10 + lum * 42);
  const g = Math.round(22 + lum * 54);
  const b = Math.round(46 + lum * 74);
  return `rgb(${r}, ${g}, ${b})`;
}

function renderMatteSolid(ctx, scene) {
  const { width, height, mesh, angles, scaleBoost } = scene;
  ctx.clearRect(0, 0, width, height);
  const projected = mesh.verts.map((pt) => projectVertex(pt, { width, height, angles, scaleBoost }));
  const sorted = collectVisibleFacets(mesh.faces, projected);
  for (const item of sorted) {
    drawFacet(ctx, item);
  }
}

function projectVertex(pt, cfg) {
  const rot = rotatePoint(pt, cfg.angles);
  const fov = Math.min(cfg.width, cfg.height) * 1.95 * cfg.scaleBoost;
  const persp = fov / (TELEPHOTO_DIST - rot[2]);
  return {
    x: cfg.width * 0.5 + rot[0] * persp,
    y: cfg.height * 0.52 + rot[1] * persp,
    v3: rot,
  };
}

function collectVisibleFacets(faces, projected) {
  const list = [];
  for (const face of faces) {
    const pts = face.indices.map((idx) => projected[idx]);
    const e1 = subVec3(pts[1].v3, pts[0].v3);
    const e2 = subVec3(pts[2].v3, pts[0].v3);
    const n = normalizeVec3(crossVec3(e1, e2));
    if (n[2] > 0.04) {
      const lum = Math.max(0.14, Math.min(1, 0.24 + Math.max(0, dotVec3(n, LIGHT_DIR)) * 0.76));
      const depth = (pts[0].v3[2] + pts[1].v3[2] + pts[2].v3[2]) / 3;
      list.push({ pts, color: resolveFacetColor(face.band, lum), depth });
    }
  }
  return list.sort((a, b) => a.depth - b.depth);
}

function drawFacet(ctx, item) {
  ctx.beginPath();
  ctx.moveTo(item.pts[0].x, item.pts[0].y);
  ctx.lineTo(item.pts[1].x, item.pts[1].y);
  ctx.lineTo(item.pts[2].x, item.pts[2].y);
  ctx.closePath();
  ctx.fillStyle = item.color;
  ctx.fill();
  ctx.strokeStyle = "#08142C";
  ctx.lineWidth = 0.75;
  ctx.stroke();
}

function attachSolidCanvas(canvasId, meshBuilder) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const mesh = meshBuilder();
  const state = { yaw: 0.45, pitch: -0.28, targetYaw: 0.45, targetPitch: -0.28, pulse: 0 };
  const dims = syncCanvasSize(canvas, ctx);
  bindPointerInertia(canvas, state);
  runSolidLoop({ canvas, ctx, mesh, state, dims });
  return state;
}

function syncCanvasSize(canvas, ctx) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(240, rect.width || canvas.width || 440);
  const height = Math.max(240, rect.height || canvas.height || 440);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { width, height };
}

function bindPointerInertia(canvas, state) {
  canvas.addEventListener("pointermove", (ev) => {
    const rect = canvas.getBoundingClientRect();
    const nx = ((ev.clientX - rect.left) / Math.max(1, rect.width)) - 0.5;
    const ny = ((ev.clientY - rect.top) / Math.max(1, rect.height)) - 0.5;
    state.targetYaw = nx * 1.15 + 0.45;
    state.targetPitch = ny * 0.75 - 0.25;
  });
}

function runSolidLoop(cfg) {
  let prev = performance.now();
  const step = (now) => {
    const dt = Math.min(0.05, (now - prev) / 1000);
    prev = now;
    cfg.state.targetYaw += dt * 0.11;
    cfg.state.yaw += (cfg.state.targetYaw - cfg.state.yaw) * 0.06;
    cfg.state.pitch += (cfg.state.targetPitch - cfg.state.pitch) * 0.06;
    cfg.state.pulse *= 0.92;
    renderMatteSolid(cfg.ctx, {
      width: cfg.dims.width,
      height: cfg.dims.height,
      mesh: cfg.mesh,
      angles: { yaw: cfg.state.yaw, pitch: cfg.state.pitch },
      scaleBoost: 1 + cfg.state.pulse * 0.06,
    });
    window.requestAnimationFrame(step);
  };
  window.requestAnimationFrame(step);
}

/** Initializes the chiaroscuro polyhedral canvases and returns the shared pulse handle. */
export function initAllVisualEngines() {
  const wallpaper = document.getElementById("canvas-gap-wallpaper");
  const wCtx = wallpaper?.getContext("2d");
  if (wCtx && wallpaper) wCtx.clearRect(0, 0, wallpaper.width, wallpaper.height);
  const forgeState = attachSolidCanvas("canvas-block-forge", buildTruncatedOctahedron);
  const globeState = attachSolidCanvas("canvas-node-globe", buildGeodesicSolid);
  return {
    triggerPulse: () => {
      if (forgeState) forgeState.pulse = 1;
      if (globeState) globeState.pulse = 0.75;
    },
  };
}
