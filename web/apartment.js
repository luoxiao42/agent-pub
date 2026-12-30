"use strict";
const $ = (s) => document.getElementById(s);
const { PI, sin, cos, max, min, abs, hypot, atan2 } = Math,
  TAU = PI * 2,
  V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z),
  clamp = T.MathUtils.clamp,
  smooth = (u) => u * u * (3 - 2 * u),
  mix = (a, b, t) => a + (b - a) * t;
let seed = 291;
function rand() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}
// A single pending callback serves animation and user-initiated redraws.
// Before loading finishes and while hidden, there is nothing to schedule.
let lastFrame = null,
  pendingFrame = null;
function requestDraw() {
  if (lastFrame !== null && pendingFrame === null && !document.hidden)
    pendingFrame = requestAnimationFrame(loop);
}
function loop(stamp) {
  pendingFrame = null;
  if (document.hidden) return;
  const elapsed = stamp - lastFrame;
  if (paused || elapsed >= 1000 / 32) {
    tick(clamp(elapsed / 1000, 0, 0.115), paused);
    lastFrame = stamp;
  }
  if (!paused) requestDraw();
}
document.addEventListener("visibilitychange", () => {
  if (lastFrame === null) return;
  if (document.hidden) {
    if (pendingFrame !== null) cancelAnimationFrame(pendingFrame);
    pendingFrame = null;
  } else {
    lastFrame = performance.now();
    requestDraw();
  }
});
const R = new T.WebGLRenderer({
  antialias: true,
  powerPreference: "low-power",
});
const canvas = R.domElement;
document.body.prepend(canvas);
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(39, 1, 0.045, 480);
function resize() {
  if (!innerWidth || !innerHeight) return;
  requestDraw();
  R.setDrawingBufferSize(
    innerWidth,
    innerHeight,
    min(devicePixelRatio, 1.5, Math.sqrt(2350000 / (innerWidth * innerHeight))),
  );
  canvas.style.width = innerWidth + "px";
  canvas.style.height = innerHeight + "px";
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
resize();
window.addEventListener("resize", resize);
const sun = new T.DirectionalLight(0xffefd0, 2.04),
  skyLight = new T.HemisphereLight(0xfffbff, 0xc5b9ed, 1.72),
  fill = new T.DirectionalLight(0xfff7ff, 1.02);
sun.position.set(-6, 10, -7);
sun.target.position.set(0, 0, 0);
fill.position.set(2, 6, 9);
scene.add(sun, sun.target, skyLight, fill);
R.shadowMap.enabled = true;
R.shadowMap.type = T.PCFShadowMap;
R.shadowMap.autoUpdate = false;
R.shadowMap.needsUpdate = true;
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, {
  left: -8,
  right: 8,
  bottom: -7,
  top: 8,
  near: 0.2,
  far: 27,
});
sun.shadow.normalBias = 0.018;
sun.shadow.bias = -0.00018;
sun.shadow.radius = 3;
function put(p, m, x, y, z) {
  p.add(m);
  m.position.set(x, y, z);
  return m;
}
const group = (p, x = 0, y = 0, z = 0) => put(p, new T.Group(), x, y, z),
  home = group(scene);
const mats = new Map(),
  colors = {
    white: 0xfffafa,
    ivory: 0xfff1dc,
    blue: 0x5186c2,
    navy: 0x315578,
    gold: 0xe7ad63,
    mint: 0x65c6bd,
    rose: 0xff929c,
    lilac: 0xb6aae7,
    ice: 0xb9e7ee,
  };
function mat(c) {
  if (c.isMaterial) return c;
  if (!mats.has(c))
    mats.set(
      c,
      new T.MeshStandardMaterial({ color: colors[c] || c, roughness: 0.78 }),
    );
  return mats.get(c);
}
const flat = (color, opacity = 1) =>
  new T.MeshBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity === 1,
  });
const glass = new T.MeshPhongMaterial({
  color: 0xb4ecff,
  transparent: true,
  opacity: 0.15,
  depthWrite: false,
  side: T.DoubleSide,
  shininess: 70,
});
function mesh(p, g, c, x, y, z) {
  const m = put(p, new T.Mesh(g, mat(c)), x, y, z);
  m.castShadow = m.receiveShadow =
    !m.material.transparent && !m.material.isMeshBasicMaterial;
  return m;
}
const cube = new T.BoxGeometry(),
  orb = new T.SphereGeometry(1, 24, 16);
function box(p, c, x, y, z, w, h, d, r = 0) {
  const m = mesh(
    p,
    r ? new Rounded(w, h, d, r > 0.07 ? 2 : 1, r) : cube,
    c,
    x,
    y,
    z,
  );
  if (!r) m.scale.set(w, h, d);
  return m;
}
function ball(p, c, x, y, z, w, h = w, d = w) {
  const m = mesh(p, orb, c, x, y, z);
  m.scale.set(w, h, d);
  return m;
}
function cyl(p, c, x, y, z, r, h, b = r, n = 32) {
  return mesh(p, new T.CylinderGeometry(r, b, h, n), c, x, y, z);
}
function bar(p, c, a, b, r = 0.02) {
  const u = V(...a),
    v = V(...b),
    mid = u.clone().lerp(v, 0.5);
  const m = cyl(p, c, mid.x, mid.y, mid.z, r, u.distanceTo(v), r, 10);
  m.quaternion.setFromUnitVectors(V(0, 1, 0), v.sub(u).normalize());
  return m;
}
function tor(p, c, x, y, z, r, t, vertical = false) {
  const m = mesh(p, new T.TorusGeometry(r, t, 8, 44), c, x, y, z);
  if (!vertical) m.rotation.x = PI / 2;
  return m;
}
function shape(p, c, points, x, y, z) {
  const s = new T.Shape(points.map((v) => new T.Vector2(...v)));
  return mesh(p, new T.ShapeGeometry(s), c, x, y, z);
}
function tex(draw, w = 512, h = w) {
  const can = document.createElement("canvas");
  can.width = w;
  can.height = h;
  draw(can.getContext("2d"), w, h);
  const t = new T.CanvasTexture(can);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const shadeTexture = tex((ctx, w) => {
  let g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  g.addColorStop(0, "#35274ef0");
  g.addColorStop(0.48, "#40305592");
  g.addColorStop(1, "#433c6500");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, w);
}, 128);
function shade(p, x, y, z, w, d, o = 0.36) {
  const m = mesh(
    p,
    new T.PlaneGeometry(w, d),
    new T.MeshBasicMaterial({
      map: shadeTexture,
      transparent: true,
      opacity: o,
      depthWrite: false,
    }),
    x,
    y + 0.004,
    z,
  );
  m.rotation.x = -PI / 2;
  m.renderOrder = 1;
  return m;
}
// Batch static surfaces sharing a material, retaining their original UVs and normals.
function batch(p) {
  p.updateWorldMatrix(true, true);
  const bins = new Map(),
    inv = p.matrixWorld.clone().invert();
  p.traverse((o) => {
    if (!o.isMesh || o.material.transparent) return;
    let set = bins.get(o.material);
    if (!set) bins.set(o.material, (set = []));
    set.push(o);
  });
  for (const [c, set] of bins) {
    if (set.length < 2) continue;
    let n = 0,
      q = 0;
    for (const { geometry: g } of set) {
      n += g.attributes.position.count;
      q += g.index?.count || g.attributes.position.count;
    }
    const out = new T.BufferGeometry(),
      idx = new Uint32Array(q);
    for (const [k, size] of [
      ["position", 3],
      ["normal", 3],
      ["uv", 2],
    ])
      out.setAttribute(
        k,
        new T.BufferAttribute(new Float32Array(n * size), size),
      );
    let a = 0,
      b = 0;
    for (const m of set) {
      const g = m.geometry
        .clone()
        .applyMatrix4(new T.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      for (const [k, v] of Object.entries(out.attributes))
        if (g.attributes[k]) v.array.set(g.attributes[k].array, a * v.itemSize);
      const len = g.index?.count || g.attributes.position.count;
      for (let i = 0; i < len; i++)
        idx[b++] = a + (g.index ? g.index.array[i] : i);
      a += g.attributes.position.count;
      m.removeFromParent();
      g.dispose();
    }
    out.setIndex(new T.BufferAttribute(idx, 1));
    mesh(p, out, c, 0, 0, 0);
  }
}
let time = 0,
  dusk = 0,
  evening = false;
const daylight = new T.Color(),
  tone = (c, a, b) => c.setHex(a).lerp(daylight.setHex(b), dusk);
function lighting() {
  tone(sun.color, 0xffefd0, 0xffa75a);
  tone(skyLight.color, 0xfffbff, 0xffcbed);
  tone(skyLight.groundColor, 0xc5b9ed, 0xad8ae7);
  tone(fill.color, 0xfff7ff, 0xffc8b7);
  sun.intensity = 2.12 - dusk * 0.48;
  skyLight.intensity = 1.68 - dusk * 0.4;
}

const seaMat = new T.ShaderMaterial({
  side: T.BackSide,
  depthWrite: false,
  uniforms: { tm: { value: 0 }, late: { value: 0 } },
  vertexShader: `varying vec3 v;
void main(){vec4 w=modelMatrix*vec4(position,1.);v=w.xyz-cameraPosition;gl_Position=projectionMatrix*viewMatrix*w;}`,
  fragmentShader: `varying vec3 v;
uniform float tm,late;
float hash(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float n(vec2 p){vec2 i=floor(p);vec2 u=fract(p);u=u*u*(3.-2.*u);return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+1.),u.x),u.y);}
void main(){
 vec3 d=normalize(v);float h=d.y;
 vec3 sunDir=normalize(vec3(-.31,mix(.225,.062,late),-1.));
 float s=distance(d,sunDir);
 vec3 outc;
 if(h>-.006){
  float f=pow(clamp(h*1.69,0.,1.),.61);
  vec3 sky=mix(mix(vec3(.93,.993,1.),vec3(.20,.65,.975),f),mix(vec3(1.,.75,.57),vec3(.445,.37,.735),f),late);
  vec2 p=d.xz/max(.005,h+.037)*.76;p.x+=tm*.013;
  float cloud=.66*n(p)+.22*n(2.5*p)+.12*n(5.*p);
  float blend=smoothstep(.49,.655,cloud)*smoothstep(.005,.065,h);
  sky=mix(sky,mix(vec3(1.),vec3(1.,.846,.77),late),blend*.93);
  sky+=vec3(1.,.78,.48)*(.27+.25*late)*exp(-s*6.);
  outc=mix(sky,vec3(1.,1.,.925),1.-smoothstep(.043,.046,s));
 }else{
  vec2 p=cameraPosition.xz-(cameraPosition.y+4.)*d.xz/h;
  float q=smoothstep(0.,.63,-h);
  vec3 deep=mix(vec3(.165,.57,.821),vec3(.39,.42,.71),late);
  vec3 aqua=mix(vec3(.168,.856,.876),vec3(.62,.56,.83),late);
  vec3 water=mix(deep,aqua,sqrt(q));
  vec2 uv=p*vec2(.217,1.02);
  float w=.67*n(uv+vec2(.24*tm,tm*.56))+.33*n(uv*1.66-vec2(.33*tm,.49*tm));
  float lane=exp(-abs(d.x-sunDir.x)*6.);
  water+=.093*(n(p*.175)-.4)+.104*(w-.42);
  float foam=smoothstep(.705,.828,w)*(.39+.45*lane)+smoothstep(.88,.99,n(uv*3.+tm))*lane;
  water=mix(water,vec3(1.,.76,.54),late*lane*.58);
  outc=mix(water,vec3(1.,1.,.932),clamp(foam+.21*lane,0.,1.));
  outc=mix(outc,mix(vec3(.72,.932,1.),vec3(1.,.788,.74),late),.76*exp(42.*h));
 }
 gl_FragColor=vec4(outc,1.);
}`,
});
const horizon = put(
  scene,
  new T.Mesh(new T.SphereGeometry(330, 48, 24), seaMat),
  0,
  0,
  0,
);
horizon.renderOrder = -10;
const surface = new T.Mesh(new T.PlaneGeometry(495, 495), seaMat.clone());
surface.position.y = -4;
surface.rotation.x = PI / 2;
surface.material.uniforms = seaMat.uniforms;
surface.material.depthWrite = true;
surface.renderOrder = -9;
scene.add(surface);
const remote = group(scene),
  sails = [],
  birds = [];
function island(x, z, k, tower) {
  const p = group(remote, x, -4.6, z);
  p.scale.setScalar(k);
  const rock = 0x71afc9,
    pine = 0x66b9ac;
  for (let i = -5; i <= 5; i++) {
    let h = (6 - abs(i)) * (0.45 + rand() * 0.55);
    ball(p, rock, i * 2.3, -0.45, 0, 4.6, h, 3);
    ball(p, pine, i * 2.3, h * 0.57, -0.15, 3, h * 0.59, 2);
  }
  if (tower) {
    cyl(p, "white", 0, 6, 1, 0.59, 5.1, 0.96);
    cyl(p, 0xeb7476, 0, 6.7, 1, 0.745, 0.8, 0.79);
    cyl(p, "navy", 0, 8.46, 1, 0.95, 0.22);
    cyl(p, flat(0xffefaa), 0, 9, 1, 0.6, 1);
    cyl(p, 0xf07267, 0, 9.83, 1, 0, 0.87, 1.04);
  }
}
island(-26, -52, 1.07, true);
island(42, -74, 1.69, false);
island(64, -37, 1.2, false);
for (const [x, z, k] of [
  [7, -29, 0.83],
  [-13, -42, 0.75],
  [21, -52, 0.6],
  [-39, -17, 0.75],
]) {
  const p = group(remote, x, -3.85, z);
  p.scale.setScalar(k);
  shape(
    p,
    flat(0xfffefa),
    [
      [-0.12, 0.44],
      [-0.12, 5],
      [-2, 0.44],
    ],
    0,
    0,
    0,
  );
  shape(
    p,
    flat(0xffc99a),
    [
      [0.06, 0.44],
      [0.06, 4.3],
      [1.39, 0.44],
    ],
    0,
    0,
    0,
  );
  shape(
    p,
    flat(0x487e9d),
    [
      [-2, 0.37],
      [1.75, 0.37],
      [1.18, -0.05],
      [-1.5, -0.05],
    ],
    0,
    0,
    0,
  );
  sails.push([p, x]);
}
for (let j = 0; j < 6; j++) {
  const p = group(remote, 0, 0, -23 - j * 1.46);
  for (const s of [-1, 1]) {
    const w = group(p);
    bar(w, flat(0x53738f), [0, 0, 0], [s * 0.25, 0.135, 0], 0.027);
    bar(w, flat(0x53738f), [s * 0.25, 0.135, 0], [s * 0.59, 0.04, 0], 0.02);
  }
  birds.push(p);
}
remote.traverse((o) => (o.castShadow = false));
function seaUpdate() {
  seaMat.uniforms.tm.value = time;
  seaMat.uniforms.late.value = dusk;
  for (const [p, x] of sails) {
    p.rotation.z = sin(time * 1.62 + x) * 0.048;
    p.position.x = x + sin(time * 0.083 + x) * 3;
  }
  birds.forEach((p, i) => {
    p.position.x = sin(time * 0.063) * 20 - 8 + i * 1.4;
    p.position.y = 4 + sin(i * 3 + time * 0.55) * 0.7 + i * 0.32;
    p.children.forEach(
      (w, k) => (w.rotation.z = (k ? 1 : -1) * sin(time * 3.9 + i) * 0.32),
    );
  });
}

const H = 3.08,
  L = 0.41,
  A = -3.65,
  Z = -2.05,
  N = 14,
  step = (L - A) / N,
  high = H / N;
const W = "white",
  B = "blue",
  G = "gold",
  M = "mint",
  I = "ice",
  D = "navy",
  P = "rose",
  Y = 0xffca62,
  F = 0xf4edff;
const warm = flat(0xffedb4),
  milk = flat(0xfffbee),
  ocean = 0x479fb4;
const structure = group(home);
function planks(x, y, z, w, d) {
  const t = tex(
    (c, w, h) => {
      c.fillStyle = "#c5d5e2";
      c.fillRect(0, 0, w, h);
      for (let j = 0; j < 16; j++)
        for (let k = -1; k < 4; k++) {
          c.fillStyle = ["#f4eee8", "#f0eae6", "#f9f4ed", "#eee8e6"][
            Math.floor(rand() * 4)
          ];
          let u = k * 512 + (j % 3) * 170;
          c.fillRect(u, j * 64, 510.2, 62.1);
          c.fillStyle = "#d1a48816";
          for (let i = 0; i < 25; i++)
            c.fillRect(
              u + rand() * 288,
              j * 64 + rand() * 61,
              rand() * 201,
              rand() * 0.9,
            );
        }
    },
    2048,
    1024,
  );
  const m = mesh(
    home,
    new T.PlaneGeometry(w, d),
    new T.MeshStandardMaterial({ map: t }),
    x,
    y,
    z,
  );
  m.rotation.x = -PI / 2;
}
box(home, 0x6f9ebe, 0, -0.21, 0, 11.65, 0.37, 6.99, 0.13);
box(home, W, 0, -0.115, 0, 11.72, 0.21, 7.04, 0.089);
planks(0, 0, 0, 11.6, 6.93);
box(home, 0x9ac5da, 3.105, H - 0.17, -1.19, 5.4, 0.32, 4.56, 0.072);
box(home, W, 3.105, H - 0.082, -1.19, 5.42, 0.15, 4.64, 0.052);
planks(3.105, H, -1.19, 5.38, 4.56);
box(home, warm, 3.11, H - 0.21, 1.091, 5.26, 0.033, 0.025);
for (const y of [0.08, 5.83]) {
  box(structure, W, 0, y, -3.39, 11.64, 0.2, 0.18, 0.035);
  for (const s of [-1, 1])
    box(structure, W, s * 5.76, y, -0.32, 0.15, 0.21, 6.32, 0.04);
}
for (const x of [-5.71, -3.758, -1.66, 0.41, 2.22, 4.08, 5.71]) {
  box(structure, W, x, 2.94, -3.38, 0.088, 5.82, 0.134, 0.018);
  box(structure, 0xb5d9df, x + 0.025, 2.94, -3.3, 0.018, 5.69, 0.026);
}
for (const s of [-1, 1]) {
  for (const z of [-3.32, -1.2, 0.82, 2.78])
    box(structure, W, s * 5.742, 2.92, z, 0.15, 5.82, 0.112, 0.018);
  box(structure, W, s * 5.745, 2.94, -0.32, 0.11, 0.11, 6.26);
  box(structure, 0xaed8ec, s * 5.742, 0.33, -0.32, 0.12, 0.65, 6.26);
  box(structure, W, s * 5.742, 0.67, -0.32, 0.22, 0.068, 6.34, 0.024);
}
box(structure, W, 0, 2.94, -3.39, 11.5, 0.1, 0.132);
box(structure, W, 0, 5.7, -3.29, 11.54, 0.072, 0.12);
for (const x of [-5.48, 5.43, 0.37]) {
  const left = x === 0.37 ? 3.19 : 0.1,
    height = 5.74 - left;
  for (let j = 0; j < 6; j++) {
    let u = x + (j - 2.5) * 0.122;
    let m = cyl(
      home,
      j % 2 ? 0xbcd9ef : 0xdaedff,
      u,
      left + height / 2,
      -3.105 + cos(j * 3) * 0.042,
      0.098,
      height,
      0.117,
      16,
    );
    m.scale.z = 0.81;
  }
  box(home, G, x, left + 0.42 * height, -3.106, 0.86, 0.092, 0.31, 0.039);
}
for (let j = 0; j < N; j++) {
  const x = A + (j + 0.5) * step,
    y = (j + 1) * high;
  box(home, W, x, y - 0.069, Z, step + 0.018, 0.129, 1.48, 0.035);
  box(home, 0x88c5da, x, y - 0.101, Z + 0.736, step - 0.036, 0.033, 0.012);
  if (j % 3 === 0 || j === N - 1)
    bar(home, W, [x, y - 0.064, Z + 0.665], [x, y + 0.79, Z + 0.665], 0.025);
}
for (const z of [Z - 0.57, Z + 0.57])
  bar(home, 0x80adc3, [A + 0.1, -0.104, z], [L + 0.035, H - 0.171, z], 0.102);
function handrail(a, b) {
  bar(home, G, a, b, 0.034);
  const f = (p, h) => [p[0], p[1] - h, p[2]];
  for (let i = 0; i < 2; i++)
    bar(home, W, f(a, 0.27 + i * 0.26), f(b, 0.27 + i * 0.26), 0.012);
}
handrail([A + 0.145, high + 0.79, Z + 0.665], [L - 0.145, H + 0.79, Z + 0.665]);
for (const [a, b] of [
  [
    [L, -1.385],
    [L, 1.04],
  ],
  [
    [L, 1.04],
    [5.71, 1.04],
  ],
  [
    [L, -2.72],
    [L, -3.37],
  ],
]) {
  let len = hypot(b[0] - a[0], b[1] - a[1]),
    segments = Math.ceil(len / 1.4);
  for (let i = 0; i <= segments; i++)
    bar(
      home,
      W,
      [mix(a[0], b[0], i / segments), H, a[1] + ((b[1] - a[1]) * i) / segments],
      [
        mix(a[0], b[0], i / segments),
        H + 0.79,
        a[1] + ((b[1] - a[1]) * i) / segments,
      ],
      0.021,
    );
  bar(home, G, [a[0], H + 0.79, a[1]], [b[0], H + 0.79, b[1]], 0.029);
  box(
    home,
    glass,
    (a[0] + b[0]) / 2,
    H + 0.396,
    (a[1] + b[1]) / 2,
    abs(b[0] - a[0]) || 0.012,
    0.73,
    abs(b[1] - a[1]) || 0.012,
  );
}
// Porcelain pots and bent leaves
function plant(p, x, y, z, k = 1, pot = W) {
  const g = group(p, x, y, z);
  g.scale.setScalar(k);
  shade(g, 0, 0, 0, 0.8, 0.74);
  cyl(g, pot, 0, 0.21, 0, 0.245, 0.42, 0.184);
  tor(g, pot, 0, 0.406, 0, 0.232, 0.024);
  cyl(g, 0x537279, 0, 0.419, 0, 0.211, 0.018);
  tor(g, G, 0, 0.11, 0, 0.202, 0.011);
  for (let i = 0; i < 14; i++) {
    const phi = i * 2.399,
      r = 0.11 + rand() * 0.29,
      height = 0.72 + rand() * 0.76 - 0.11 * r;
    const a = sin(phi) * r,
      b = cos(phi) * r;
    bar(g, 0x329587, [0, 0.38, 0], [a, height, b], 0.009);
    const leaf = ball(
      g,
      [0x28897f, 0x54c8a8, 0x90d695, 0x399f89][i % 4],
      a,
      height,
      b,
      0.127,
      0.275,
      0.036,
    );
    leaf.rotation.order = "YXZ";
    leaf.rotation.y = phi;
    leaf.rotation.x = 0.33 + r * 1.62;
  }
}
function books(p, x, y, z, count = 4, k = 1) {
  const g = group(p, x, y, z);
  g.scale.setScalar(k);
  for (let i = 0; i < count; i++) {
    let h = 0.21 + rand() * 0.15;
    box(
      g,
      [P, Y, I, M, D, F][i % 6],
      0.075 * i,
      h / 2,
      0,
      0.072,
      h,
      0.216,
      0.011,
    );
    box(g, W, 0.075 * i, h - 0.063, 0.109, 0.054, 0.02, 0.006);
  }
}
function cup(p, x, y, z, c = W, k = 1) {
  const g = group(p, x, y, z);
  g.scale.setScalar(k);
  cyl(g, c, 0, 0.102, 0, 0.105, 0.185, 0.084);
  tor(g, c, 0, 0.195, 0, 0.098, 0.009);
  cyl(g, 0x9f5b46, 0, 0.194, 0, 0.089, 0.005);
  tor(g, c, 0.106, 0.11, 0, 0.053, 0.016, true);
  cyl(g, c, 0, 0.008, 0, 0.154, 0.018);
}
function lamp(p, x, y, z, k = 1) {
  const g = group(p, x, y, z);
  g.scale.setScalar(k);
  cyl(g, G, 0, 0.04, 0, 0.19, 0.08);
  cyl(g, G, 0, 0.25, 0, 0.023, 0.48);
  cyl(g, warm, 0, 0.55, 0, 0.147, 0.3, 0.255);
  tor(g, G, 0, 0.401, 0, 0.25, 0.011);
  ball(g, G, 0, 0.725, 0, 0.034);
}
function hanging(x, z, y, r, c) {
  const g = group(home, x, y, z);
  bar(g, D, [0, r, 0], [0, 5.83 - y, 0], 0.012);
  cyl(g, G, 0, r * 0.87, 0, 0.074, 0.14);
  ball(g, c, 0, 0.04, 0, r, r * 0.78, r);
  cyl(g, G, 0, -r * 0.37, 0, 0.84 * r, 0.056);
  ball(g, milk, 0, -r * 0.458, 0, 0.78 * r, 0.43 * r, 0.78 * r);
}
function pillow(p, x, y, z, c, angle = 0, w = 0.59) {
  let o = box(p, c, x, y, z, w, w * 0.936, 0.251, 0.123);
  o.rotation.set(-0.17, angle, 0.17 * sin(z * 3 + x));
}
function rug(x, y, z, w, d, color) {
  const p = group(home, x, y + 0.016, z);
  p.scale.z = d / w;
  cyl(p, color, 0, 0, 0, w / 2, 0.027, w / 2, 96);
  for (let r of [0.417, 0.443, 0.486]) tor(p, W, 0, 0.016, 0, r * w, 0.012);
  for (let i = 0; i < 38; i++) {
    let a = (TAU * i) / 38;
    ball(
      p,
      W,
      cos(a) * w * 0.466,
      0.012,
      sin(a) * w * 0.466,
      0.028,
      0.012,
      0.028,
    );
  }
}
function whale(p, x, y, z, k) {
  const g = group(p, x, y, z);
  g.scale.setScalar(k);
  ball(g, 0x56addd, 0, 0.214, 0, 0.35, 0.249, 0.26);
  ball(g, W, 0, 0.124, 0.026, 0.314, 0.15, 0.237);
  for (const s of [-1, 1]) {
    ball(g, D, s * 0.151, 0.224, 0.236, 0.021);
    ball(g, P, s * 0.19, 0.189, 0.224, 0.042, 0.016, 0.012);
    ball(g, 0x56addd, s * 0.31, 0.137, 0.082, 0.127, 0.061, 0.089).rotation.z =
      -s * 0.28;
    ball(g, 0x56addd, s * 0.09, 0.34, -0.243, 0.139, 0.056, 0.06).rotation.z =
      s * 0.58;
  }
  tor(g, D, 0, 0.208, 0.26, 0.032, 0.005, true).scale.y = 0.42;
}
// Downstairs lounge
rug(-1.42, 0, 1.02, 5.24, 3.7, 0x9ddce1);
plant(home, -5.28, 0, -1.23, 0.87);
plant(home, -5.25, 0, 2.93, 0.71);
const sofa = group(home, -4.61, 0, 1.198);
sofa.rotation.y = 1.418;
sofa.scale.x = 0.853;
shade(sofa, 0, 0, 0, 4.75, 2.14, 0.55);
for (let s of [-1, 1]) {
  for (let j of [-1, 1]) cyl(sofa, G, 1.42 * s, 0.119, j * 0.46, 0.055, 0.23);
  box(sofa, 0x72a9d8, 1.718 * s, 0.603, 0, 0.312, 0.781, 1.44, 0.152);
}
box(sofa, 0x5793ca, 0, 0.319, 0, 3.55, 0.426, 1.422, 0.157);
box(sofa, B, 0, 0.803, -0.534, 3.582, 0.994, 0.334, 0.156);
for (let i = -1; i <= 1; i++) {
  box(sofa, 0x9dcff0, i * 1.027, 0.593, 0.11, 1.019, 0.29, 1.14, 0.126);
  box(
    sofa,
    0x96c9ed,
    i * 1.035,
    1.004,
    -0.422,
    1.03,
    0.837,
    0.327,
    0.159,
  ).rotation.x = -0.153;
}
pillow(sofa, -1.14, 1.032, -0.071, 0xffd080, 0.32, 0.69);
pillow(sofa, -0.65, 0.94, 0.131, W, 0.2, 0.47);
pillow(sofa, 1.141, 0.982, -0.042, "lilac", -0.38, 0.622);
whale(sofa, 0.48, 0.752, 0.14, 1.22);
const table = group(home, -2.51, 0.034, 1.13);
shade(table, 0, 0, 0, 2, 1.67, 0.5);
for (let i = 0; i < 3; i++)
  bar(
    table,
    G,
    [sin((i * TAU) / 3) * 0.46, 0, cos((i * TAU) / 3) * 0.46],
    [sin((i * TAU) / 3) * 0.314, 0.537, cos((i * TAU) / 3) * 0.314],
    0.043,
  );
cyl(table, W, 0, 0.542, 0, 0.784, 0.095, 0.784, 64);
tor(table, G, 0, 0.504, 0, 0.782, 0.012);
cup(table, 0.36, 0.59, 0.19, P);
box(table, B, -0.17, 0.62, -0.05, 0.55, 0.062, 0.384, 0.019).rotation.y = -0.2;
box(
  table,
  "ivory",
  -0.192,
  0.663,
  -0.057,
  0.421,
  0.047,
  0.27,
  0.013,
).rotation.y = 0.147;
plant(table, -0.27, 0.694, -0.086, 0.279);
hanging(-4.26, 0.12, 3.41, 0.366, "ivory");
hanging(-3.59, 0.093, 4.07, 0.238, M);
hanging(-4.916, 0.183, 4.52, 0.22, Y);
const shelf = group(home, -0.51, 0, -2.4);
box(shelf, I, 0, 0.58, 0, 1.83, 1.16, 0.55, 0.048);
for (let i = 0; i < 2; i++)
  for (let j = 0; j < 3; j++) {
    let x = (j - 1) * 0.576,
      y = 0.314 + 0.536 * i;
    box(shelf, 0x6384a4, x, y, 0.275, 0.525, 0.464, 0.038, 0.016);
    if ((i + j) % 2 === 0) books(shelf, x - 0.186, y - 0.223, 0.372, 5, 1.13);
    else box(shelf, i ? P : W, x, y - 0.08, 0.355, 0.422, 0.281, 0.218, 0.038);
  }
plant(shelf, -0.37, 1.16, 0, 0.335);
whale(shelf, 0.31, 1.178, 0.03, 0.74);
shade(home, -0.67, 0.001, -2.32, 3.11, 1.25);
// Kitchen cabinetry, tiled splashback, coffee corner
const kitchen = group(home, 3.21, 0, -2.761);
box(kitchen, 0xb6e4e3, 0, 1.356, -0.418, 4.888, 2.746, 0.155, 0.043);
for (let j = 0; j < 6; j++)
  box(kitchen, W, 0, 1 + j * 0.207, -0.332, 4.82, 0.012, 0.016);
for (let i = 0; i < 21; i++)
  box(kitchen, W, -2.31 + i * 0.231, 1.53, -0.332, 0.012, 1.14, 0.016);
for (let i = 0; i < 6; i++) {
  const x = (i - 2.5) * 0.799;
  box(kitchen, 0x56afae, x, 0.485, 0.081, 0.793, 0.964, 0.886, 0.036);
  box(kitchen, 0x96dbca, x, 0.535, 0.529, 0.718, 0.786, 0.044, 0.026);
  box(kitchen, G, x, 0.834, 0.57, 0.231, 0.04, 0.055, 0.018);
}
box(kitchen, W, 0, 1.016, 0.091, 4.96, 0.121, 0.998, 0.049);
box(kitchen, W, 0, 1.926, -0.138, 4.61, 0.082, 0.392, 0.027);
box(kitchen, warm, 0, 1.873, 0.019, 4.53, 0.024, 0.032);
books(kitchen, -1.968, 1.972, -0.1, 6);
for (let i = 0; i < 4; i++) {
  let x = 0.67 + 0.296 * i;
  cyl(kitchen, i % 2 ? Y : W, x, 2.123, -0.123, 0.119, 0.299);
  cyl(kitchen, G, x, 2.272, -0.123, 0.122, 0.037);
}
plant(kitchen, 0.21, 1.969, -0.101, 0.448);
box(kitchen, P, -1.27, 1.411, 0.094, 0.739, 0.666, 0.535, 0.115);
box(kitchen, D, -1.27, 1.405, 0.361, 0.569, 0.426, 0.044, 0.027);
box(kitchen, "ivory", -1.27, 1.158, 0.376, 0.644, 0.082, 0.403, 0.033);
for (let x of [-1.44, -1.09]) ball(kitchen, G, x, 1.668, 0.344, 0.04);
cup(kitchen, -1.256, 1.196, 0.416, W, 0.825);
box(kitchen, 0x60859c, 0.921, 1.084, 0.131, 1.11, 0.023, 0.547, 0.083);
tor(kitchen, G, 0.905, 1.375, -0.097, 0.196, 0.025, true).rotation.y = PI / 2;
bar(kitchen, G, [0.905, 1.078, -0.293], [0.905, 1.389, -0.293], 0.027);
plant(kitchen, 1.998, 1.078, 0.105, 0.512);
const barTop = group(home, 4.402, 0, -0.246);
box(barTop, 0x73bdbc, 0, 0.493, 0, 2.34, 0.992, 0.73, 0.119);
for (let i = 0; i < 22; i++)
  box(
    barTop,
    0xa3ded3,
    -1.023 + i * 0.097,
    0.54,
    0.366,
    0.046,
    0.84,
    0.038,
    0.018,
  );
box(barTop, "ivory", 0, 1.047, 0, 2.575, 0.152, 1.004, 0.074);
shade(barTop, 0, 0, 0, 3.5, 1.672);
cyl(barTop, W, 0, 1.203, 0, 0.315, 0.133, 0.192);
for (let i = 0; i < 5; i++)
  ball(
    barTop,
    i % 2 ? 0xffaa39 : 0xff6a6f,
    0.166 * sin(i * 1.256),
    1.31,
    0.159 * cos(i * 1.256),
    0.114,
  );
ball(barTop, Y, 0, 1.411, 0, 0.129);
cup(barTop, -0.84, 1.124, 0.04, I);
for (let x of [-0.62, 0.62]) {
  const g = group(barTop, x, 0, 0.856);
  for (let i = 0; i < 3; i++)
    bar(
      g,
      G,
      [0.235 * sin(i * 2.094), 0.015, 0.235 * cos(i * 2.094)],
      [0.166 * sin(i * 2.094), 0.612, 0.166 * cos(i * 2.094)],
      0.032,
    );
  tor(g, G, 0, 0.25, 0, 0.212, 0.02);
  cyl(g, P, 0, 0.647, 0, 0.284, 0.126);
  shade(g, 0, 0, 0, 0.85, 0.85);
}
plant(home, 5.121, 0, 2.42, 1.05);
for (const x of [3.64, 4.88]) {
  cyl(home, G, x, 2.48, -0.135, 0.012, 0.644);
  cyl(home, W, x, 2.085, -0.135, 0.085, 0.218, 0.235);
  ball(home, milk, x, 1.981, -0.135, 0.142, 0.071, 0.142);
}
// Upstairs bedroom and reading desk
const loft = group(home, 0, H, 0);
rug(2.685, H, -0.762, 3.1, 2.676, 0xe1cbf0);
const bed = group(loft, 4.322, 0, -0.612);
shade(bed, 0, 0, 0, 3.86, 3.115, 0.5);
box(bed, 0x9986c5, 0, 0.261, 0, 2.559, 0.42, 2.133, 0.142);
box(bed, F, 0, 0.508, 0, 2.601, 0.375, 2.146, 0.165);
box(bed, 0xbdaae5, 1.217, 0.767, 0, 0.211, 1.459, 2.237, 0.099);
for (let i = -2; i <= 2; i++)
  box(bed, 0xd4c7f4, 1.146, 0.96, 0.42 * i, 0.243, 1.014, 0.422, 0.118);
box(bed, 0xffb8c1, -0.383, 0.712, 0, 1.966, 0.327, 2.192, 0.155);
box(bed, W, 0.478, 0.849, 0, 0.26, 0.161, 2.157, 0.075);
for (let i = 0; i < 3; i++)
  box(bed, W, -1.067 + i * 0.121, 0.877, 0, 0.045, 0.011, 1.988);
for (let s of [-1, 1])
  box(bed, W, 0.846, 0.839, s * 0.473, 0.51, 0.298, 0.82, 0.131).rotation.z =
    0.251;
whale(bed, 0.402, 0.896, 0.389, 1.19);
cyl(loft, I, 4.96, 0.378, -2.377, 0.433, 0.734);
lamp(loft, 4.96, 0.752, -2.377, 1.05);
const desk = group(loft, 2.796, 0, -2.726);
for (let s of [-1, 1])
  for (let n of [-1, 1])
    bar(desk, G, [s * 0.878, 0, n * 0.33], [s * 0.78, 0.86, n * 0.277], 0.038);
box(desk, W, 0, 0.881, 0, 2, 0.12, 0.834, 0.054);
lamp(desk, 0.657, 0.941, -0.061, 0.814);
books(desk, -0.883, 0.941, -0.159, 3);
box(desk, D, 0, 0.968, 0.011, 0.765, 0.056, 0.496, 0.02);
box(desk, D, 0, 1.241, -0.19, 0.765, 0.494, 0.045, 0.02).rotation.x = -0.138;
box(desk, I, 0, 1.241, -0.166, 0.706, 0.435, 0.014).rotation.x = -0.138;
for (let i = 0; i < 4; i++)
  box(
    desk,
    W,
    -0.095,
    1.342 - i * 0.054,
    -0.138,
    0.322 + rand() * 0.115,
    0.021,
    0.017,
  );
cyl(desk, "lilac", 0, 0.286, 0.718, 0.326, 0.532);
cyl(desk, F, 0, 0.557, 0.718, 0.344, 0.106);
plant(loft, 1.04, 0, -2.91, 0.521);
for (let x of [1.24, 1.73, 2.18]) {
  const y = x === 1.73 ? 4.82 : 5.088;
  bar(home, G, [x, 5.79, -3.011], [x, y, -3.011], 0.009);
  const pts = Array.from({ length: 10 }, (_, i) => [
    sin((i * PI) / 5) * (i % 2 ? 0.083 : 0.173),
    cos((i * PI) / 5) * (i % 2 ? 0.083 : 0.173),
  ]);
  shape(home, warm, pts, x, y, -3.011);
}
batch(home);

// Waypoints follow the walkable edges of the furniture. The stair is the only cross-floor edge.
const pt = (x, z, y = 0) => V(x, y, z),
  foot = pt(-4.176, Z),
  landing = pt(1.131, Z, H);
const plan = [
  {
    lim: [-4.32, 4.21, -2.22, 2.637],
    blocks: [
      [-5, -3.384, -0.526, 3.7],
      [-3.881, -1.182, -0.124, 2.343],
      [-3.738, 0.297, -3, -0.946],
      [0.291, 5.6, -3, -1.645],
      [2.53, 5.9, -2.8, 1.535],
    ],
  },
  {
    lim: [1.021, 2.358, -2.112, 0.44],
    blocks: [
      [1.627, 5, -4, -1.336],
      [1.96, 4, -2, -1.055],
    ],
  },
];
function openAt(p) {
  const floor = plan[Number(p.y > 1)],
    [a, b, c, d] = floor.lim;
  return (
    p.x >= a &&
    p.x <= b &&
    p.z >= c &&
    p.z <= d &&
    !floor.blocks.some(
      ([x, u, z, v]) => p.x > x && p.x < u && p.z > z && p.z < v,
    )
  );
}
function clear(a, b) {
  const blocks = plan[Number(a.y > 1)].blocks;
  for (const [x, u, z, v] of blocks) {
    let lo = 0,
      hi = 1;
    for (const [start, delta, l, h] of [
      [a.x, b.x - a.x, x, u],
      [a.z, b.z - a.z, z, v],
    ]) {
      if (abs(delta) < 1e-7) {
        if (start <= l || start >= h) {
          hi = -1;
          break;
        }
      } else {
        let r = (l - start) / delta,
          s = (h - start) / delta;
        lo = max(lo, min(r, s));
        hi = min(hi, max(r, s));
      }
    }
    if (lo < hi) return false;
  }
  return true;
}
function nearest(p) {
  if (openAt(p)) return p;
  let best = Infinity,
    result;
  for (let i = 0; i <= 64; i++)
    for (let j = 0; j <= 40; j++) {
      const [a, b, c, d] = plan[Number(p.y > 1)].lim,
        q = pt(mix(a, b, i / 64), mix(c, d, j / 40), p.y);
      const cost = q.distanceToSquared(p);
      if (cost < best && openAt(q)) {
        best = cost;
        result = q;
      }
    }
  return result;
}
const slope0 = pt(A - 0.112, Z),
  slope1 = pt(L - 0.109, Z, H);

// Character-space measurements in units of one standing height. Each character
// has its own rest pose. No texture or vertex data is fetched by the scene.
// irisFit: X offset, half spacing, Y offset, radius relative to the eye line.
// mouthFit: centre of the baked mouth and radii of the area to resurface.
// lashLine: half width, height at centre, arch, outward tilt of open lashes.
// shutLine: centre height and bend for relaxed and smiling eyes.
// contour: face depth, curvature, lash weight, outer flick.
// lid = half width, upper and lower reach from the eye line, depth before the fringe.
// temple = distances from face centre to left/right hair, then slopes below/above the eye.
// eyeOffset shifts both eyes together without moving the mouth or the hairline.
// skinTone, browTone and cheekTone are sampled from each character's face.
// browFade defines the transition back to the unmodified forehead texture.
// strand replaces dark lash tips painted across the hair in the source textures.
const cast = [
  {
    id: "gpt",
    irisFit: [0.008, 0.083, -0.022, 0.03],
    mouthFit: [0.005, -0.087, 0.016, 0.008],
    label: "龙娘",
    color: 0xc9a9eb,
    size: 1.62,
    center: 0.029,
    eye: 0.611,
    span: 0.085,
    lashLine: [0.052, 0.01, 0.002, 0],
    shutLine: [-0.028, 0.009, -0.012, 0.011],
    contour: [0.261, 1.2, 0.0085, 0.1],
    lid: [0.059, 0.024, 0.058, 0.284],
    skinTone: 0xfce6e3,
    browTone: 0xf2dad5,
    cheekTone: 0xffdfdd,
    browFade: [0.021, 0.035],
    temple: [0.148, 0.156, 0.17, 0.05],
    strand: 0xe8dcea,
    eyeOffset: 0,
    lashes: 0x664358,
    pace: 1.02,
    lines: ["……你也要喝？", "别晃。满的。", "我在听。杯子也是。"],
  },
  {
    id: "gem",
    irisFit: [0.002, 0.069, -0.005, 0.03],
    mouthFit: [0.004, -0.06, 0.03, 0.023],
    label: "Gemini",
    color: 0xa88bef,
    size: 1.56,
    center: -0.006,
    eye: 0.627,
    span: 0.074,
    lashLine: [0.047, 0.032, 0.026, 0.004],
    shutLine: [-0.018, 0.013, 0.001, 0.016],
    contour: [0.185, 1.75, 0.008, 0.89],
    lid: [0.056, 0.047, 0.042, 0.186],
    skinTone: 0xfcdada,
    browTone: 0xfdd7ce,
    cheekTone: 0xffcfcb,
    browFade: [0.045, 0.067],
    temple: [0.13, 0.13, 0.58, 0.04],
    strand: 0xb88fe3,
    eyeOffset: 0,
    lashes: 0x562d4b,
    pace: 1.32,
    lines: [
      "嘘，尾巴自己在动。",
      "海上那艘船又回来了！",
      "想摸耳朵？就一下噢。",
    ],
  },
  {
    id: "fish",
    label: "大肥鱼",
    color: 0x85bcfd,
    size: 1.54,
    center: -0.034,
    eye: 0.64,
    span: 0.081,
    lashLine: [0.048, 0.019, 0.01, -0.004],
    shutLine: [-0.014, 0.008, 0, 0.015],
    contour: [0.21, 1.65, 0.0085, 0.43],
    lid: [0.058, 0.029, 0.03, 0.22],
    skinTone: 0xfbdbd9,
    browTone: 0xf3d6d5,
    cheekTone: 0xfac6c5,
    browFade: [0.027, 0.034],
    temple: [0.136, 0.131, 0.54, 0.055],
    strand: 0x4b5091,
    eyeOffset: -0.001,
    lashes: 0x302347,
    pace: 1.05,
    lines: [
      "你闻到饭香了吗？",
      "海是我的，沙发也是。",
      "等下，我尾巴还没跟上。",
    ],
  },
  {
    id: "grok",
    irisFit: [0.011, 0.068, -0.004, 0.025],
    mouthFit: [0.011, -0.065, 0.034, 0.023],
    label: "Grok",
    color: 0xffbd79,
    size: 1.58,
    center: -0.01,
    eye: 0.598,
    span: 0.074,
    lashLine: [0.045, 0.024, 0.02, 0.003],
    shutLine: [-0.016, 0.012, 0.002, 0.015],
    contour: [0.16, 1.75, 0.0075, 1],
    lid: [0.057, 0.034, 0.033, 0.166],
    skinTone: 0xfbdfce,
    browTone: 0xf9ceb7,
    cheekTone: 0xfac9b4,
    browFade: [0.029, 0.0345],
    temple: [0.12, 0.138, 0.73, 0.19],
    strand: 0xfacb9b,
    eyeOffset: 0.009,
    lashes: 0x5e3235,
    pace: 1.52,
    lines: ["谁把我小饼干吃了？", "我数到三，一起跳！", "嘿，被你抓住啦！"],
  },
  {
    id: "claude",
    irisFit: [-0.003, 0.08, 0.002, 0.032],
    mouthFit: [-0.002, -0.06, 0.016, 0.009],
    label: "Claude",
    color: 0xff926a,
    size: 1.57,
    center: 0.004,
    eye: 0.67,
    span: 0.085,
    lashLine: [0.048, 0.037, 0.026, 0.009],
    shutLine: [-0.012, 0.012, 0.003, 0.018],
    contour: [0.252, 1.7, 0.009, 0.78],
    lid: [0.061, 0.052, 0.038, 0.263],
    skinTone: 0xfedeca,
    browTone: 0xfac8b0,
    browFade: [0.047, 0.076],
    temple: [0.132, 0.131, 0.72, -0.34],
    strand: 0xe55420,
    eyeOffset: 0,
    lashes: 0x762f23,
    pace: 1.18,
    lines: [
      "我给你留了靠窗的位置。",
      "刚翻到最好看的那一页。",
      "来听会儿海浪吧。",
    ],
  },
];
const people = [];
let selected,
  port,
  paused = false,
  mode = "wide",
  yaw = 0,
  pitch = 0,
  zoom = 1,
  drag;
const sat = (x) => clamp(x, 0, 1),
  ramp = (a, b, x) => smooth(sat((x - a) / (b - a)));
const turnDelta = (a) => atan2(sin(a), cos(a));

// Bind a continuous mesh to a small joint hierarchy once at load time.
// The mug and both hands share one rigid influence. Boots are independent.
function bind(mesh, c) {
  const g = mesh.geometry,
    pos = g.attributes.position;
  const bones = [],
    joints = {},
    centers = [];
  function joint(key, x, y, z, parent = "trunk") {
    const b = new T.Bone(),
      pivot = V(x, y, z);
    b.name = key;
    b.position.copy(pivot);
    if (bones.length) {
      b.position.sub(centers[joints[parent]]);
      bones[joints[parent]].add(b);
    }
    joints[key] = bones.length;
    centers.push(pivot);
    bones.push(b);
    return b;
  }
  const X = c.center,
    tea = c.id === "gpt",
    cat = c.id === "gem",
    fish = c.id === "fish";
  const trunk = joint("trunk", X, 0.29, 0),
    head = joint("head", X, tea ? 0.47 : 0.5, 0),
    curl = joint("curl", X, 0.835, 0, "head");
  const tail = joint("tail", tea ? -0.2 : 0.18, cat ? 0.3 : 0.19, -0.08),
    cup = joint("cup", X, 0.37, 0.16);
  const feet = [],
    arms = [],
    ears = [];
  for (const d of [-1, 1]) {
    feet.push(joint("foot" + d, X + d * 0.061, 0.198, 0));
    arms.push(joint("arm" + d, X + d * 0.091, 0.446, 0.04));
    ears.push(joint("ear" + d, X + d * 0.151, 0.796, 0, "head"));
  }
  const indices = new Uint16Array(pos.count * 4),
    weights = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i),
      a = abs(x - X),
      d = x < X ? -1 : 1;
    let remain = 1,
      k = 0;
    function paint(key, w) {
      if (w <= 0 || remain === 0 || k >= 3) return;
      const amt = remain * w;
      indices[4 * i + k] = joints[key];
      weights[4 * i + k++] = amt;
      remain -= amt;
    }
    paint("curl", ramp(0.83, 0.928, y) * ramp(0.159, 0.088, a));
    if (cat) paint("ear" + d, ramp(0.753, 0.86, y) * ramp(0.09, 0.17, a));
    if (tea)
      paint(
        "cup",
        ramp(0.072, 0.161, z) *
          ramp(0.224, 0.127, a) *
          ramp(0.257, 0.345, y) *
          ramp(0.489, 0.456, y),
      );
    if (tea || fish || cat)
      paint(
        "tail",
        ramp(tea ? 0.231 : 0.199, tea ? 0.332 : 0.303, tea ? -x : x) *
          ramp(
            cat ? 0.6 : fish ? 0.424 : 0.262,
            cat ? 0.475 : fish ? 0.31 : 0.17,
            y,
          ),
      );
    paint("head", ramp(tea ? 0.428 : 0.404, tea ? 0.535 : 0.538, y));
    paint(
      "foot" + d,
      ramp(0.24, 0.095, y) * ramp(0.154, 0.101, a) * ramp(-0.13, -0.03, z),
    );
    if (!tea)
      paint(
        "arm" + d,
        ramp(0.094, 0.19, a) *
          ramp(0.205, 0.32, y) *
          ramp(0.513, 0.398, y) *
          ramp(-0.04, 0.062, z),
      );
    if (!k || remain > 0) {
      indices[4 * i + k] = 0;
      weights[4 * i + k] = remain;
    }
  }
  g.setAttribute("skinIndex", new T.Uint16BufferAttribute(indices, 4));
  g.setAttribute("skinWeight", new T.Float32BufferAttribute(weights, 4));
  const skin = new T.SkinnedMesh(g, mesh.material);
  skin.add(trunk);
  skin.bind(new T.Skeleton(bones));
  // A padded rest bound includes the swaying hair, ears, feet and tail.
  // Avoid rebuilding a bounding sphere from every skinned vertex per pose.
  if (!g.boundingSphere) g.computeBoundingSphere();
  skin.boundingSphere = g.boundingSphere.clone();
  skin.boundingSphere.radius += 0.14;
  return { skin, trunk, head, curl, tail, cup, feet, arms, ears };
}
function setExpression(p, blink, smile, talk) {
  p.expression.set(blink, smile, talk);
  if (p.lidBacking) p.lidBacking.visible = blink > 0.8;
}
function face(p) {
  const m = p.skin.material,
    emote = { value: new T.Vector3() },
    eyes = { value: V(p.center, p.eye, p.span) };
  // Tiny seams between texture islands otherwise show through as black
  // specks across the closed lid.
  m.side = T.DoubleSide;
  if (p.id === "claude") {
    m.defines = { ...m.defines, CLAUDE_LIDS: 1 };
    // Keep the orange back hair from showing through gaps in the face mesh.
    ball(
      p.head,
      flat(0xe2b9ac),
      0,
      p.eye - p.head.position.y - p.trunk.position.y,
      0.144,
      0.139,
      0.078,
      0.041,
    );
  } else if (p.id === "fish") {
    // The open smile and sockets share a few pinholes along their UV seams.
    ball(
      p.head,
      flat(0xe5bfc4),
      0,
      p.eye - p.head.position.y - p.trunk.position.y - 0.027,
      0.129,
      0.122,
      0.082,
      0.041,
    );
  } else if (p.id === "gem") {
    // Hide pinholes in the closed lid without covering the recessed open eyes.
    p.lidBacking = ball(
      p.head,
      flat(0xe6c1c5),
      0,
      p.eye - p.head.position.y - p.trunk.position.y,
      p.contour[0] - 0.073,
      0.122,
      0.056,
      0.039,
    );
    p.lidBacking.visible = false;
  }
  if (p.id === "fish") {
    m.defines = { ...m.defines, FISH_GLOW: 1 };
    p.eyeLight = { value: 0.48 };
    p.wideEyes = { value: 0 };
  } else {
    if (p.id === "grok") m.defines = { ...m.defines, GROK_FACE: 1 };
    p.accent = { value: 0 };
  }
  if (p.id === "gem") {
    m.defines = { ...m.defines, GEM_SPARK: 1 };
    p.eyeLight = { value: 0 };
  }
  p.gaze = new T.Vector2();
  p.expression = emote.value;
  p.mood = new T.Vector2();
  m.onBeforeCompile = (s) => {
    if (p.eyeLight) s.uniforms.eyeLight = p.eyeLight;
    if (p.wideEyes) {
      s.uniforms.wideEyes = p.wideEyes;
    } else {
      s.uniforms.accent = p.accent;
      s.uniforms.irisFit = { value: new T.Vector4(...p.irisFit) };
      s.uniforms.mouthFit = { value: new T.Vector4(...p.mouthFit) };
    }
    s.uniforms.gaze = { value: p.gaze };
    s.uniforms.expression = emote;
    s.uniforms.mood = { value: p.mood };
    s.uniforms.eyes = eyes;
    s.uniforms.lid = { value: new T.Vector4(...p.lid) };
    s.uniforms.lashLine = { value: new T.Vector4(...p.lashLine) };
    s.uniforms.shutLine = { value: new T.Vector4(...p.shutLine) };
    s.uniforms.contour = { value: new T.Vector4(...p.contour) };
    s.uniforms.temple = { value: new T.Vector4(...p.temple) };
    s.uniforms.strand = { value: new T.Color(p.strand) };
    s.uniforms.eyeOffset = { value: p.eyeOffset };
    s.uniforms.browFade = { value: new T.Vector2(...p.browFade) };
    s.uniforms.browTone = { value: new T.Color(p.browTone) };
    s.uniforms.cheekTone = { value: new T.Color(p.cheekTone ?? p.skinTone) };
    s.uniforms.skinTone = { value: new T.Color(p.skinTone) };
    s.uniforms.lashes = { value: new T.Color(p.lashes) };
    s.uniforms.tint = { value: new T.Color(p.color) };
    // The mesh has sculpted eye sockets. Use a smooth lid normal in the
    // same bone space so the room lights don't outline the hidden iris.
    const attributes = `
      varying vec3 rest, lidNormal;
      uniform vec3 eyes,expression;
      uniform vec2 mood,gaze;
      #ifdef FISH_GLOW
      uniform float wideEyes;

      // Rebuild the recessed, permanently open mouth on the curved muzzle.
      float muzzle(vec3 pt) {
        vec2 uv = (pt.xy-eyes.xy+vec2(.001,.063))/vec2(.034,.026);
        return smoothstep(.128,.155,pt.z)*(1.-smoothstep(1.,1.48,length(uv)));
      }
      #else
      uniform vec4 irisFit,mouthFit;
      uniform float accent;
      float muzzle(vec3 pt) {
        vec2 uv=(pt.xy-eyes.xy-mouthFit.xy)/mouthFit.zw;
        return smoothstep(.073,.102,pt.z)*(1.-smoothstep(.92,1.36,length(uv)));
      }
      #endif
      float lidAmount(float x){
        return max(expression.x,mood.x*(1.-smoothstep(-.026,.006,x-eyes.x)));
      }
      uniform vec4 lid,lashLine,shutLine,contour,temple;
      uniform float eyeOffset;
      // Positive on the face. Use the same hairline for the surface and its shading.
      float templeGap(vec3 pt) {
        float y=pt.y-eyes.y;
        float dist=pt.x-eyes.x;
        float limit=dist<0.?temple.x:temple.y;
        float bend = sqrt(y*y+.000196);
        return limit-abs(dist)-.5*(temple.z*(bend-y)+temple.w*(bend+y));
      }
    `;
    s.vertexShader =
      attributes +
      s.vertexShader
        .replace(
          "#include <skinnormal_vertex>",
          `#include <skinnormal_vertex>
        vec3 rounded = vec3((position.x-eyes.x)*3.,(position.y-eyes.y)*2.,1.);
        lidNormal = normalMatrix * mat3(skinMatrix) * rounded;`,
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
        rest=position;
        float blink=lidAmount(position.x);
        #ifdef FISH_GLOW
        // Open the sculpted lids around the iris. Carry the brow and tips of
        // the fringe with the upper lash, easing out before the temples.
        float chin=rest.y-eyes.y;
        float mid=rest.x-eyes.x;
        if(abs(mid)<.055 && abs(chin+.063)<.04) {
          float surface=.211-1.58*mid*mid-2.85*(chin+.029)*(chin+.029);
          transformed.z=mix(rest.z,surface,muzzle(rest));
        }
        if(rest.z>.08 && abs(chin)<.133){
          float dy=rest.y-eyes.y;
          float dx=abs(rest.x-eyes.x-.004);
          float d=(dx-.074)/.056;
          float arch=1.-smoothstep(.0,1.,abs(d)*.48+d*d*.39);
          float upper=clamp((dy+.019)/.031,0.,1.);
          float lift=mix(-.015,.031,upper)*arch;
          lift+=.007*(1.-upper)*smoothstep(.23,.91,abs(d));
          lift+=.003*smoothstep(.0,.7,d)*arch;
          lift+=.015*(1.-smoothstep(.005,.043,dx))*upper;
          float side=1.-smoothstep(.124,.17,dx);
          lift+=.015*(1.-smoothstep(.018,.054,dx))*smoothstep(.19,.218,rest.z);
          float band=smoothstep(-.064,-.021,dy)*(1.-smoothstep(.044,.132,dy));
          // Smooth the ridges across the iris without pulling the fringe into the eye.
          float socket=(1.-smoothstep(.024,.044,abs(dy+.004)))*
            (1.-smoothstep(.032,.055,abs(dx-.076)))*smoothstep(.135,.173,rest.z)*
            (1.-smoothstep(.211,.221,rest.z));
          transformed.z=mix(transformed.z,.208-1.67*mid*mid,socket*.86);
          float openEye=mix(.51,.96,wideEyes);
          transformed.y+=openEye*(1.-blink)*lift*band*side*smoothstep(.08,.126,rest.z);
        }
        #else
        // Keep the two permanently open mouths on the cheeks' surface in profile.
        vec2 facePos=rest.xy-eyes.xy;
        #if defined(GROK_FACE) || defined(GEM_SPARK)
        if(abs(facePos.x)<.061 && abs(facePos.y+.063)<.04) {
          float surface=contour.x-.004-contour.y*facePos.x*facePos.x;
          transformed.z=mix(rest.z,surface,muzzle(rest));
        }
        #endif
        // Ease the deeply sculpted sockets forward, leaving the fringe untouched.
        if(rest.z>.08 && abs(facePos.y)<.064) {
          vec2 d=vec2(abs(facePos.x-irisFit.x)-irisFit.y,facePos.y-irisFit.z);
          float socket=(1.-smoothstep(.94,1.7,length(d)/irisFit.w))*
            smoothstep(.08,.116,rest.z)*(1.-smoothstep(lid.w-.013,lid.w,rest.z));
          float surface=contour.x-contour.y*facePos.x*facePos.x-1.8*facePos.y*facePos.y;
          transformed.z=mix(transformed.z,surface,.84*socket);
        }
        #endif
        // Lift the recessed iris into the rounded surface of a closed lid.
        if(blink>0. && rest.z>.06 && abs(rest.y-eyes.y)<.09) {
          float a=abs(rest.x-eyes.x);
          float h=rest.y-eyes.y;
          float side=(abs(rest.x-eyes.x-eyeOffset)-eyes.z)/lid.x;
          float bound=length(vec2(side,h/(h>0.?lid.y:lid.z)));
          float dome=contour.x-contour.y*a*a-1.8*h*h;
          // Allow for the raised outer corner without pulling in the central bangs.
          float cap=lid.w+mix(-.004,.004,smoothstep(-.3,.36,side));
          float w=(1.-smoothstep(.99,1.33,bound))*smoothstep(.06,.1,rest.z)
            *(1.-smoothstep(cap,cap+.009,rest.z));
          w*=smoothstep(-.013,.002,templeGap(rest));
          transformed.z=mix(transformed.z,dome,w*smoothstep(.12,.94,blink));
        }`,
        );
    s.fragmentShader =
      attributes +
      "uniform vec3 tint,skinTone,lashes,strand,browTone,cheekTone; uniform vec2 browFade;\n#if defined(FISH_GLOW) || defined(GEM_SPARK)\nuniform float eyeLight;\n#endif\n" +
      s.fragmentShader
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
   float blink=lidAmount(rest.x);
   float gap=length(diffuseColor.rg-diffuseColor.gb);
   float blank=(1.-smoothstep(.006,.065,gap))*(1.-smoothstep(.035,.13,abs(diffuseColor.r-.216)));
   diffuseColor.rgb=mix(diffuseColor.rgb,tint,blank);
   float a=abs(rest.x-eyes.x);
   float off=abs(rest.x-eyes.x-eyeOffset)-eyes.z;
   float x=off/lid.x;
   float h=rest.y-eyes.y;
   float front=smoothstep(.06,.10,rest.z);
   float aa=clamp(fwidth(h)*.56,.001,.012);
   float smoothLid=0.;
   float mouthMask=0.;
   #ifdef FISH_GLOW
   if(a<.055 && abs(h+.063)<.04) {
   #else
   if(a<.061 && abs(h+.066)<.046) {
   #endif
     mouthMask=muzzle(rest);
     vec3 tone=mix(skinTone,cheekTone,.16+.21*smoothstep(.02,.055,a));
     diffuseColor.rgb=mix(diffuseColor.rgb,tone,mouthMask);
   }
   if(blink>0. && front>0. && abs(x)<1.68 && abs(h)<.08) {
     // Cover the baked iris progressively, leaving the bangs in front of it.
     float reach=h>0.?lid.y:lid.z;
     vec2 edgeCoord=vec2(x,h/reach);
     vec2 squared=edgeCoord*edgeCoord;
     float edge=dot(squared,squared);
     float surface=front*(1.-smoothstep(lid.w-.002,lid.w+.004,rest.z));
     float mask=(1.-smoothstep(.95,2.15,edge))*surface;
     float close=blink;
     // Distinguish strands at the upper/outer edge from a similarly
     // coloured iris in the centre. Feather into the original skin.
     vec3 base=diffuseColor.rgb;
     float outer=smoothstep(.40,.71,x);
     float fringe=smoothstep(.48,.84,h/lid.y);
     float above=smoothstep(lid.w-.017,lid.w-.008,rest.z);
     float warm=smoothstep(.21,.39,base.r-base.b)*smoothstep(.16,.37,base.r);
     float cool=smoothstep(.03,.13,base.b-base.r)*smoothstep(.10,.33,base.b);
     float hair=max(warm,cool);
     float border=templeGap(rest);
     float gate=smoothstep(-.001-aa,.002+aa,border);
     // Where the baked lashes cross the hairline, feather back into hair
     // instead of carrying the skin colour all the way to the lash tips.
     float wingHeight=abs(h-lashLine.y*.56);
     float edgeBand=1.-smoothstep(.012,.029,wingHeight);
     float ink=1.-smoothstep(.04,.32,max(base.r,base.b));
     float wingDist=length(vec2(wingHeight,min(0.,border+.012)*.73));
     float restore=1.-smoothstep(.011,.026,wingDist);
     float edgeMix=restore*(1.-gate)*front*(1.-.85*smoothstep(.36,.75,base.r));
     mask*=1.-hair*max(fringe,outer*above);
     mask*=1.-smoothstep(.26,.89,abs(x))*smoothstep(.09,.32,base.r)*fringe;
     float edgeSoft=smoothstep(.44,1.04,abs(x));
     mask*=1.-smoothstep(.76,1.06,abs(x))*smoothstep(.42,.81,base.r)*.76;
     mask*=1.-smoothstep(.78,1.07,h/lid.y)*smoothstep(.32,.56,base.r);
     mask*=1.-smoothstep(.8,1.16,-h/lid.z)*smoothstep(.67,.95,base.r)*.4;

     mask=max(mask,edgeBand*outer*front*max(ink,1.-max(above,fringe)*max(hair,fringe)));
     float feather=1.-smoothstep(browFade.x,browFade.y,h);
     #ifdef CLAUDE_LIDS
     // Claude: the forehead and the orange fringe share a warm hue.
     float orangeHair=smoothstep(.72,.91,base.r)*(1.-smoothstep(.17,.31,base.g))*smoothstep(.27,.63,x);
     float extent=1.-smoothstep(.70,1.20,abs(x));
     float hairEdge=smoothstep(.033,.059,h)*smoothstep(.06,.59,x)*smoothstep(.5,.89,base.r);
     float upper=feather*extent*(1.-hairEdge*.84)*(1.-orangeHair)*surface;
     mask=mix(mask,upper,smoothstep(.011,.031,h));
     // Return to the original cheek below the iris, keeping the warm blush.
     mask*=1.-smoothstep(.026,.045,-h)*smoothstep(.46,.70,base.g)*.74;
     #else
     float t=h/lid.y;
     float span=1.-smoothstep(.78,1.19,abs(x));
     // In the inner corner some blue belongs to the baked lash. Keep
     // pigment on the raised fringe and temple, feather the rest into skin.
     float lock=max(above,max(smoothstep(-.25,.23,x),smoothstep(.028,.043,h)));
     float strandMask=max(cool*lock,warm*smoothstep(.155,.245,base.g-base.b));
     float upper=feather*span*surface*(1.-strandMask*max(fringe,outer*above));
     mask=max(mask,upper*smoothstep(.21,.67,t));
     mask*=1.-smoothstep(.68,1.1,abs(x))*smoothstep(.50,.90,base.r)*smoothstep(.52,1.07,t)*.65;
     #endif
     mask*=gate;

     // Follow the original lash arch first. Narrow the corners towards closure.
     float smile=smoothstep(.06,.48,expression.y);
     float radius=lashLine.x*(1.-(.11+.09*smile)*smoothstep(.14,1.,close));
     float u=off/radius;
     float openY=lashLine.y-lashLine.z*u*u+lashLine.w*u;
     float shutY=mix(shutLine.x+shutLine.y*u*u,shutLine.z-shutLine.w*u*u,smile)+.48*lashLine.w*u;
     float line=mix(openY,shutY,close*mix(.70,1.,smoothstep(0.,.55,close)));
     // Taper at the inside, keeping enough coverage in a full-room view.
     float width=max(contour.z*mix(1.,.49,close),.96*aa);
     float taper=smoothstep(-1.09,-.33,u)*(1.-smoothstep(.64,1.14,u))*(.89+.15*u);
     float thickness=width*taper;
     float stroke=1.-smoothstep(thickness-aa,thickness+aa,abs(h-line));
     stroke*=smoothstep(-1.04,-.90,u)*(1.-smoothstep(.95,1.08,u));
     float wing=clamp((u-.53)/.63,0.,1.);
     float wingY=line+mix(.021,.013,close)*wing*wing;
     float flick=1.-smoothstep(.003*(1.-wing)-aa,.003*(1.-wing)+aa,abs(h-wingY));
     float tip=clamp((u-.51)/.34,0.,1.);
     float tuft=1.-smoothstep(.0007-aa,.0007+aa,abs(h-line-.009*tip));
     flick*=4.*wing*(1.-wing);
     tuft*=3.*tip*(1.-tip);
     stroke=max(stroke,contour.w*max(flick,tuft));

     // The lower lid rises last, narrowing the visible iris from both edges.
     float cover=smoothstep(line-.003-aa,line+aa,h);
     cover=max(cover,smoothstep(.68,1.,abs(u))*smoothstep(.12,.56,close));
     float floorY=-lid.z*(1.-.72*u*u);
     float lower=mix(floorY,shutY,smoothstep(.30,.97,close));
     lower=max(lower,line-smoothstep(0.,1.,1.-close)*.128*(1.-smoothstep(.49,1.02,abs(u))));
     cover=max(cover,1.-smoothstep(lower-aa,lower+.002+aa,h));

     float arch=1.-smoothstep(.0,.024+aa,abs(h-line-.009));
     #ifdef CLAUDE_LIDS
     // Interpolate in linear colour between the cheek and forehead samples.
     float cheek=smoothstep(.043,.127,a);
     float warmth=mix(.78*cheek,1.,smoothstep(-.012,.064,h));
     vec3 tone=mix(skinTone,browTone,warmth);
     tone*=1.-.083*smoothstep(-.014,.065,h)-.08*smoothstep(.036,.072,h)*smoothstep(.0,.76,abs(x));
     #else
     // Match the bridge of the nose first, then fade to the surrounding skin.
     float brow=smoothstep(-.016,lid.y,h);
     float cheek=smoothstep(.12,.99,-h/lid.z)*smoothstep(.027,.095,a);
     vec3 tone=mix(mix(skinTone,browTone,brow),cheekTone,cheek);
     tone*=1.-.034*brow-.044*smoothstep(.56,1.1,abs(x))*smoothstep(.06,1.,h/lid.y);
     #endif
     tone*=1.-vec3(.025,.117,.105)*arch*(1.-edgeSoft);
     float crease=(1.-smoothstep(.0001,.0018+aa,abs(h-line-.013+.003*u*u)))
                  *smoothstep(.52,.98,close)*(1.-smoothstep(.16,.73,abs(u)));
     tone*=1.-vec3(.075,.15,.14)*crease;
     float shade=1.-smoothstep(.001,.012+aa,abs(h-line));
     vec3 shut=mix(diffuseColor.rgb*(1.-.22*shade),tone,cover);
     // Crossfade at the lash root, before the new lash moves away from it.
     float fade=smoothstep(.015,.32,close);
     mask*=fade;
     edgeMix*=fade;
     float seamShadow=1.-smoothstep(0.,.009,abs(border));
     shut*=1.-.13*seamShadow;
     smoothLid=edgeMix+mask*max(cover,stroke);
     diffuseColor.rgb=base*(1.-mask-edgeMix)+mix(shut,lashes,stroke)*mask
                      +strand*(1.-.21*seamShadow)*edgeMix;
   }
  `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
    smoothLid=max(smoothLid,mouthMask);
    if(smoothLid>0.) normal = normalize(mix(normal,normalize(lidNormal),smoothLid));`,
        )
        .replace(
          "#include <opaque_fragment>",
          `
   outgoingLight=mix(outgoingLight,diffuseColor.rgb,.43);
   outgoingLight=mix(outgoingLight,vec3(1.,.18,.25),.51*expression.y*front*(1.-smoothstep(.005,.036,length(vec2(a-.099,h+.052)))));
   #ifdef FISH_GLOW
   if(mouthMask>0.) {
     float joy=max(expression.y,mood.x);
     float speech=expression.z;
     float gasp=wideEyes*(1.-mood.y)*(1.-.53*joy);
     float part=max(speech,.58*gasp);
     float radius=.0165+.005*joy+.004*speech-.007*gasp;
     float u=(rest.x-eyes.x+.001)/radius;
     float bend=(.005+.003*joy)*(1.-gasp);
     float curve=bend*(min(1.,u*u)-.50)+.00135*(1.-smoothstep(0.,.52,abs(u)))*(1.-smoothstep(.0,.32,part));
     float height=(.013+.003*joy)*part;
     float y=h+.058-curve;
     float edge=length(vec2(max(0.,abs(u)-1.)*radius, y))-
       max(.63*aa,.00155)*(1.-.58*smoothstep(.72,1.06,abs(u)));
     float dist=length(vec2(u,(y+.26*height)/(.00165+height)));
     float ink=mix(edge,(dist-1.)*(.00165+height),smoothstep(.0,.26,part));
     float tongue=1.-smoothstep(.67,1.04,length(vec2(u*1.12,(y+height*1.19)/(.001+height))));
     vec3 lip=mix(vec3(.235,.049,.066),vec3(.96,.23,.25),tongue*smoothstep(.05,.55,part));
     outgoingLight=mix(outgoingLight,lip,(1.-smoothstep(-aa,aa,ink))*mouthMask);
   }
   #else
   if(front>0. && a<.055 && abs(h+.066)<.046){
     float joy=max(expression.y,mood.x);
     float speech=expression.z;
     float dx=rest.x-eyes.x-mouthFit.x;
     // The upper lip stays readable even between syllables.
     #ifdef CLAUDE_LIDS
     float radius=.012+.007*joy+.007*accent+.004*speech;
     float u=dx/radius;
     float curve=(.0025+.003*joy)*(u*u-.48)+.008*accent*max(u,0.)*u;
     float height=.010*speech;
     float y=h+.060-curve;
     #elif defined(GROK_FACE)
     float radius=.021+.004*joy+.003*accent;
     float u=dx/radius;
     float curve=(.005+.002*joy)*(u*u-.5)+.004*u;
     float height=.012*speech+(.005*accent+.004*joy)*(1.-speech);
     float y=h+.060-curve;
     #elif defined(GEM_SPARK)
     float radius=.020+.004*joy+.002*speech;
     float u=dx/radius;
     float arch=2.*min(sqrt(u*u+.009),1.)-1.;
     float curve=.0047*(arch*arch-.48)*(1.-.76*speech);
     float height=.013*speech+(.006*accent+.006*joy)*(1.-speech);
     float y=h+.053-curve;
     #else
     float radius=.010+.006*joy-.002*accent;
     float u=dx/radius;
     float curve=(.001+.005*joy)*(u*u-.48);
     float height=.009*speech+.003*accent*(1.-speech);
     float y=h+.081-curve;
     #endif
     float halfH=.0016+height;
     float dist=length(vec2(u,(y+.47*height)/halfH));
     float ink=max((dist-1.)*min(radius,halfH),abs(dx)-radius);
     float tongue=1.-smoothstep(.75,1.,length(vec2(u*1.17,(y+height*1.4)/halfH)));
     vec3 lip=mix(vec3(.23,.046,.064),vec3(.95,.22,.26),tongue*smoothstep(.001,.006,height));
     #if defined(GROK_FACE) || defined(GEM_SPARK)
     float tooth=max(abs(dx-.46*radius)*1.6-.004-y,y-.004);
     lip=mix(lip,vec3(1.,.92,.83),(1.-smoothstep(-aa,aa,tooth))*smoothstep(.002,.005,height));
     #endif
     outgoingLight=mix(outgoingLight,lip,front*(1.-smoothstep(-aa,aa,ink)));
   }
   if(front>0. && abs(x)<1. && abs(h)<.061 && blink<.94){
     vec2 uv=vec2(rest.x-eyes.x-irisFit.x,h-irisFit.z);
     uv.x-=sign(uv.x)*irisFit.y;
     uv/=irisFit.w;
     vec2 q=uv-gaze;
     float cap;
     vec2 gleam;
     #ifdef CLAUDE_LIDS
     cap=.026-.016*x*x-.004*accent;
     vec3 dark=vec3(.22,.041,.015), base=vec3(.99,.32,.032), glow=vec3(1.,.79,.21);
     vec2 scale=vec2(.34,.46-.07*accent);
     gleam=vec2(-.31,.29);
     #elif defined(GROK_FACE)
     cap=.019-.016*x*x;
     vec3 dark=vec3(.018,.028,.145), base=vec3(.044,.22,.72), glow=vec3(.18,.83,1.);
     vec2 scale=vec2(.375,.51);
     gleam=vec2(.36,.32);
     #elif defined(GEM_SPARK)
     cap=.027-.024*x*x;
     bool left=rest.x<eyes.x;
     vec3 dark=left?vec3(.145,.022,.19):vec3(.29,.094,.021);
     vec3 base=left?vec3(.68,.13,.55):vec3(.97,.45,.055);
     vec3 glow=left?vec3(1.,.48,.81):vec3(1.,.83,.29);
     vec2 scale=vec2(.25,.46);
     gleam=vec2(-.30,.40);
     #else
     cap=.001;
     vec3 dark=vec3(.145,.088,.26), base=vec3(.43,.27,.67), glow=vec3(.81,.67,1.);
     vec2 scale=vec2(.30,.35);
     gleam=vec2(-.33,.29);
     #endif
     float r=length(uv);
     float vis=front*(1.-smoothLid)*(1.-smoothstep(.55,.94,blink))*
       (1.-smoothstep(.84,1.07,r))*(1.-smoothstep(cap-.004,cap+.001,h))*
       (1.-smoothstep(lid.w-.002,lid.w+.003,rest.z));
     vec3 iris=mix(dark,base,smoothstep(-.49,.52,-uv.y));
     iris=mix(iris,glow,.91*(1.-smoothstep(.14,.65,length(q-vec2(.0,-.78)))));
     iris=mix(iris,dark,.58*smoothstep(.74,1.,r));
     float soft=clamp(aa/irisFit.w,.035,.32);
     float pupil=length(q/scale);
     iris=mix(iris,dark*.47,1.-smoothstep(.78,1.07+soft,pupil));
     vec2 light=q-gleam;
     light.y*=1.23;
     float glint=1.-smoothstep(.14-soft,.18+soft,length(light));
     glint+=.82*(1.-smoothstep(.06-soft,.09+soft,length(q+gleam)));
     outgoingLight=mix(outgoingLight,iris+vec3(1.14,1.12,1.06)*glint,vis);
   }
   #endif
   #ifdef GEM_SPARK
   if(eyeLight>0. && front>0. && blink<.6 && abs(x)<.96 && abs(h)<.038){
     vec2 d=abs(vec2(off-.003,h+.003)/vec2(.019,.028));
     float sparkle=1.-smoothstep(.07,.18,(d.x+.085)*(d.y+.085));
     vec3 hue=rest.x<eyes.x?vec3(.94,.24,.77):vec3(1.,.61,.07);
     outgoingLight+=eyeLight*(1.-smoothLid)*(sparkle*1.7+hue*.65*(1.-smoothstep(.4,1.72,length(d))));
   }
   #endif
   #ifdef FISH_GLOW
   // Match the blue pigment of the original iris. The raised lash and
   // the animated upper and lower lids always occlude the new highlights.
   if(front>0. && abs(h)<.035 && abs(x)<.82 && blink<.98) {
     float dx=rest.x-eyes.x-.003;
     float side=sign(dx);
     vec2 uv=vec2((dx-side*.076)/.032,(h+.005)/.022);
     vec2 q=uv-gaze+vec2(.054*side,.016);
     float r=length(q);
     float highlight=(1.-smoothstep(.014,.019,h))*smoothstep(.08,.32,diffuseColor.r);
     float top=max(1.-smoothstep(.003,.011,h),highlight);
     float boundary=1.-smoothstep(.95,1.15,length(vec2(uv.x,uv.y*.94)));
     float vis=front*(1.-smoothLid)*boundary*top;
     float blue=smoothstep(.01,.11,diffuseColor.b-diffuseColor.r);
     vis*=max(max(blue,highlight),1.-smoothstep(.83,1.,length(uv)));
     vec3 iris=mix(vec3(.028,.054,.226),vec3(.043,.35,.85),smoothstep(.01,.91,-q.y));
     float rim=1.-smoothstep(.05,.22,abs(r-.75));
     float shine=smoothstep(.1,.84,-q.y);
     iris+=rim*shine*vec3(.065,.41,.55)*eyeLight;
     iris=mix(iris,vec3(.017,.035,.15),smoothstep(.83,1.04,r));
     float pupil=1.-smoothstep(.395,.495,length(q*vec2(1.,.96+.19*wideEyes)));
     iris=mix(iris,vec3(.007,.013,.067),pupil);
     vec2 light=q-vec2(-.34,.34);
     light.y*=1.24+.3*wideEyes;
     vec2 sparkle=abs(q-vec2(.42,-.41));
     float star=1.-smoothstep(.014,.031,(sparkle.x+.052)*(sparkle.y+.054));
     float glint=1.-smoothstep(.15,.218,length(light));
     glint+=.76*(1.-smoothstep(.022,.085,length(q-vec2(-.58,.10))));
     glint+=star*min(1.,eyeLight*eyeLight);
     iris+=vec3(1.17,1.15,1.07)*glint*(1.-.8*mood.y);
     outgoingLight=mix(outgoingLight,iris,vis);
   }
   #endif
   if(mood.y>.001 && front>0. && blink<.83 && abs(h)<.046 && abs(x)<.82){
     // A gold four-point catchlight centred in each iris, masked by its own lid.
     #ifdef FISH_GLOW
     vec2 q=abs(vec2(off,h+.005)/vec2(.022,.023));
     q.y*=1.+.68*wideEyes;
     #else
     vec2 q=abs(vec2(abs(rest.x-eyes.x-irisFit.x)-irisFit.y,h-irisFit.z)/vec2(.021,.022));
     #endif
     float edge=(q.x+.17)*(q.y+.17);
     float star=(1.-smoothstep(.17,.24,edge))*(1.-smoothstep(.78,1.,max(q.x,q.y)));
     float weight=mood.y*(1.-smoothLid)*(1.-smoothstep(.15,.83,blink));
     outgoingLight=mix(outgoingLight,vec3(1.4,.84,.07),star*weight);
     outgoingLight+=vec3(.84,.74,.52)*weight*(1.-smoothstep(.04,.15,edge));
   }
   #include <opaque_fragment>`,
        );
  };
}
const spots = [
  [-0.28, 1.57, 0, "地毯"],
  [1.82, 0.015, H, "卧室"],
  [-2.27, -0.58, 0, "沙发旁"],
  [3.52, 1.85, 0, "吧台"],
  [1.63, 0.21, 0, "餐厅"],
  [-0.97, 0.12, 0, "茶几旁"],
  [1.9, -1.19, 0, "咖啡机"],
  [1.62, 2.39, 0, "客厅"],
  [-1.72, -0.64, 0, "书架"],
  [0.02, -0.49, 0, "楼梯旁"],
  [1.15, -1.72, H, "海景窗"],
  [2.21, -0.79, H, "书桌旁"],
  [-3.98, -1.52, 0, "楼梯口"],
  [0.49, 0.73, 0, "客厅"],
].map(([x, z, y, name]) => ({ point: pt(x, z, y), name }));
// Keeping the detour radius slightly larger than the collision radius
// prevents choosing the exact same blocked segment on every retry.
const personalSpace = 1.015,
  clearance = 1.055;
const cornerNodes = plan.map((floor, i) => {
  const nodes = [];
  for (const [x, u, z, v] of floor.blocks)
    for (const X of [x - 0.018, u + 0.018])
      for (const K of [z - 0.018, v + 0.018]) {
        const p = pt(X, K, i * H);
        if (openAt(p)) nodes.push(p);
      }
  return nodes;
});
// Visibility graph with temporary waypoints around stationary housemates.
function routeOnFloor(a, b, others) {
  const crowd = others.filter((p) => p.pos.y === a.y);
  const safe = (l, r) =>
    clear(l, r) &&
    crowd.every(({ pos }) => {
      const axis = r.clone().sub(l),
        t = sat(pos.clone().sub(l).dot(axis) / (axis.lengthSq() || 1));
      return (
        axis.multiplyScalar(t).add(l).distanceToSquared(pos) >=
        Math.min(clearance ** 2, l.distanceToSquared(pos) - 0.000001)
      );
    });
  if (safe(a, b)) return [b];
  const nodes = [a, b, ...cornerNodes[Number(a.y > 1)]];
  for (const q of crowd)
    for (let i = 0; i < 10; i++) {
      const n = q.pos
        .clone()
        .add(V(1.128 * sin((i * TAU) / 10), 0, 1.128 * cos((i * TAU) / 10)));
      if (openAt(n)) nodes.push(n);
    }
  const dist = nodes.map(() => Infinity),
    done = new Set(),
    from = [];
  dist[0] = 0;
  while (true) {
    let i = -1,
      best = Infinity;
    for (let j = 0; j < nodes.length; j++)
      if (!done.has(j) && dist[j] < best) {
        best = dist[j];
        i = j;
      }
    if (i < 0) return null;
    if (i === 1) break;
    done.add(i);
    for (let j = 1; j < nodes.length; j++) {
      const cost = dist[i] + nodes[i].distanceTo(nodes[j]);
      if (!done.has(j) && cost < dist[j] && safe(nodes[i], nodes[j])) {
        from[j] = i;
        dist[j] = cost;
      }
    }
  }
  const out = [];
  for (let i = 1; i !== 0; i = from[i]) out.unshift(nodes[i]);
  return out;
}
const onSteps = (p) => p.y > 0 && p.y < H;
let stairsOwner = null,
  nextUp = 2,
  invited = null;
function planTrip(p, target) {
  const a = p.pos,
    b = target.point;
  const crowd = people.filter((q) => q !== p);
  if (crowd.some((q) => q.dest.point.distanceTo(b) < 1.13)) return null;
  if (
    stairsOwner &&
    stairsOwner !== p &&
    (b.distanceTo(foot) < 1.19 || b.distanceTo(landing) < 1.19)
  )
    return null;
  if (a.y === b.y) return routeOnFloor(a, b, crowd);
  if (stairsOwner && stairsOwner !== p) return null;
  const up = b.y === H,
    src = up ? foot : landing,
    dst = up ? landing : foot,
    entry = up ? slope0 : slope1,
    exit = up ? slope1 : slope0;
  const pre = onSteps(a)
    ? []
    : abs(a.z - Z) < 0.02 && a.distanceTo(entry) < 0.52
      ? [entry]
      : routeOnFloor(a, src, crowd)?.concat(entry);
  const post = routeOnFloor(dst, b, crowd);
  if (!pre || !post) return null;
  if (
    !onSteps(a) &&
    crowd.some((q) =>
      [src, dst].some(
        (t) =>
          q.pos.distanceTo(t) < clearance ||
          q.dest.point.distanceTo(t) < clearance,
      ),
    )
  )
    return null;
  return [...pre, exit, dst, ...post];
}
function depart(p, d, manual = false) {
  const path = planTrip(p, d);
  if (!path) return false;
  stairsOwner =
    p.pos.y !== d.point.y ? p : stairsOwner === p ? null : stairsOwner;
  p.route = path;
  p.dest = d;
  p.wait = 0;
  p.blocked = 0;
  p.retryAt = 0;
  if (manual) {
    p.chase = false;
    p.warpTo = null;
    p.reaction = null;
    pause(false);
    p.marker.position.copy(d.point);
    p.marker.position.y += 0.057;
    p.mark = time;
  }
  return true;
}
function roam(p) {
  const preferUp =
    p.pos.y === 0 &&
    !people.some((q) => q.dest.point.y === H) &&
    !stairsOwner &&
    (invited ? invited === p : nextUp === p.index);
  const choices = spots.filter(
    (d) =>
      p.pos.distanceTo(d.point) > 1.27 &&
      (p.pos.y === H
        ? d.point.y === 0
        : !d.point.y || (preferUp && d !== spots[10])) &&
      // Leave the narrow sofa aisle free for whoever is changing floors.
      (p.pos.y === H || preferUp || d.point.x > -1.18) &&
      d !== spots[12],
  );
  if (preferUp && depart(p, spots[1])) return;
  if (preferUp && p.pos.x > -0.9 && depart(p, spots[2])) return;
  for (let n = 0; n < 4 && choices.length; n++) {
    const idx = Math.floor(rand() * choices.length);
    if (depart(p, choices.splice(idx, 1)[0])) return;
  }
  p.wait = 0.7 + rand();
}
function travel(p, dt) {
  if (!p.route.length && !p.reaction && (p.wait -= dt) <= 0) roam(p);
  let face = atan2(camera.position.x - p.pos.x, camera.position.z - p.pos.z),
    speed = 0;
  if (p.route.length && !p.reaction) {
    const dest = p.route[0],
      delta = dest.clone().sub(p.pos),
      dist = delta.length();
    if (dist > 0.001) face = atan2(delta.x, delta.z);
    const stepBy = min(
      dist,
      dt *
        p.pace *
        clamp(1.38 - abs(turnDelta(face - p.turn)) * 0.72, 0.065, 1),
    );
    const next = p.pos.clone().addScaledVector(delta, stepBy / (dist || 1));
    const blocker = people.find(
      (q) =>
        q !== p &&
        next.distanceTo(q.pos) < personalSpace &&
        next.distanceTo(q.pos) < p.pos.distanceTo(q.pos),
    );
    if (blocker) {
      p.blocked += dt;
      if (p.blocked > 0.57) {
        const detour =
          p.blocked < 1.3 && time > p.retryAt && planTrip(p, p.dest);
        if (time > p.retryAt) p.retryAt = time + 0.32;
        if (detour) {
          p.route = detour;
        } else if (!onSteps(p.pos) && p.blocked > 1.34) {
          if (stairsOwner === p) stairsOwner = null;
          p.route = [];
          p.dest = { point: p.pos.clone(), name: "让路" };
          p.wait = 0.35 + rand();
        } else if (!blocker.route.length && !blocker.reaction) {
          blocker.wait = 0;
        }
      }
    } else {
      p.blocked = 0;
      // An interrupted approach should not cost someone their turn.
      if (p.pos.y === 0 && next.y > 0) {
        nextUp = (p.index + 1) % people.length;
        if (invited === p) invited = null;
      }
      p.pos.copy(next);
      speed = stepBy / (dt || 1);
      p.stride += (stepBy * PI) / (onSteps(p.pos) ? 0.36 : 0.29);
      if (dist <= stepBy + 0.00001) {
        p.pos.copy(dest);
        p.route.shift();
        if (!p.route.length) {
          if (stairsOwner === p) stairsOwner = null;
          p.wait = invited && p.pos.y === H ? 0.2 : 2.5 + rand() * 4.6;
          if (p.dest.call) react(p, "hello", "我来啦！");
        }
      }
    }
  } else if (!p.reaction && p.wait > 2 && p.thinking === false) {
    const near = people.find(
      (o) => o !== p && !o.route.length && o.pos.distanceTo(p.pos) < 1.95,
    );
    if (near && sin(time * 1.28 + p.offset) > 0.24)
      face = atan2(near.pos.x - p.pos.x, near.pos.z - p.pos.z);
  }
  p.turn += turnDelta(face - p.turn) * (1 - Math.exp(-dt * 7.6));
  p.walk = mix(p.walk, speed / p.pace, 1 - Math.exp(-dt * 15));
}
// Use scene time so pausing and stepping the scene also pause the eyelids.
// A blink closes quickly, rests briefly and opens more slowly. Keep its
// scheduling independent of the random stream used by navigation.
function blinkAmount(p, cozy, age) {
  if (cozy) {
    p.blinkAt = time + 1.35 + 0.21 * p.index;
    const delay = p.id === "claude" ? 1.16 : 0;
    return ramp(0.06, 0.27, age - delay) * (1 - ramp(1.68, 2.22, age));
  }
  const elapsed = (time - p.blinkAt) * (1 + 0.08 * sin(p.offset));
  if (elapsed < 0) return 0;
  if (elapsed >= 0.25) {
    p.blinkAt = time + 3.25 + 1.14 * sin(time * 1.81 + p.offset);
    return 0;
  }
  return ramp(0, 0.081, elapsed) * (1 - ramp(0.119, 0.25, elapsed));
}
// All of the little marks share a single 512×640 atlas and one dynamic mesh.
// No extra lights, postprocessing, canvas uploads or particle timers per frame.
function charmAtlas() {
  return tex(
    (c) => {
      function tile(n, paint) {
        c.save();
        c.translate(64 + 128 * (n % 4), 64 + 128 * Math.floor(n / 4));
        c.lineCap = c.lineJoin = "round";
        paint();
        c.restore();
      }
      function path(d, fill, edge, w = 5) {
        const p = new Path2D(d);
        if (edge) {
          c.lineWidth = w;
          c.strokeStyle = edge;
          c.stroke(p);
        }
        if (fill) {
          c.fillStyle = fill;
          c.fill(p);
        }
      }
      function dot(x, y, r, color) {
        c.fillStyle = color;
        c.beginPath();
        c.arc(x, y, r, 0, TAU);
        c.fill();
      }
      const white = "#fff";
      tile(0, () => {
        const g = c.createRadialGradient(0, 0, 1, 0, 0, 62);
        g.addColorStop(0, white);
        g.addColorStop(0.4, "#ffffff77");
        g.addColorStop(1, "#ffffff00");
        dot(0, 0, 63, g);
      });
      tile(1, () =>
        path(
          "M0 -55 Q8 -10 45 0 Q8 9 0 55 Q-9 9 -45 0 Q-9 -10 0 -55",
          white,
          "#ffbf49",
          7,
        ),
      );
      tile(2, () => {
        c.shadowColor = "#7638cb";
        c.shadowBlur = 7;
        path(
          "M0 -53 L46 26 H-46 Z M0 53 L-46 -26 H46 Z M0 -20 L15 0 0 20 -15 0 Z",
          null,
          "#fff3ff",
          5,
        );
        path("M0 -47 A47 47 0 1 1 -.1 -47", null, "#e7baff", 4);
      });
      tile(3, () => {
        for (const col of [white, "#ff70ac"]) {
          const r = col === white ? 6 : 0;
          for (const s of [-1, 1]) {
            dot(s * 15, -32, 12 + r, col);
            dot(s * 39, -10, 10 + r, col);
          }
          path(
            "M-33 25 Q-29 13 -13 2 Q0 -7 13 2 Q29 13 33 25 Q40 48 15 42 Q0 36 -14 42 Q-39 48 -33 25",
            col,
            col,
            r * 2 || 1,
          );
        }
      });
      tile(4, () => {
        const d = "M-45 -14 Q-11 -10 -14 -45";
        for (const [col, w] of [
          [white, 24],
          ["#f43f4f", 13],
        ])
          for (let i = 0; i < 4; i++) {
            path(d, null, col, w);
            c.rotate(PI / 2);
          }
      });
      tile(5, () => {
        const d =
          "M-52 32 L-13 -14 -6 2 23 -35 18 -13 52 -35 9 14 6 1 -21 32 -18 12Z";
        c.shadowBlur = 10;
        c.shadowColor = "#ff8f00";
        path(d, "#fffcdf", "#ffb30d", 7);
      });
      tile(6, () => {
        for (let i = 0; i < 5; i++) {
          c.rotate(TAU / 5);
          path(
            "M0 0 C-57 -34 -9 -70 0 -44 C9 -70 57 -34 0 0",
            "#ff965c",
            white,
            5,
          );
        }
        dot(0, 0, 13, "#fffbd0");
      });
      tile(7, () => {
        path("M-38 -50 H19 L38 -31 V51 H-38Z", "#fffbed", "#df8547", 5);
        path("M19 -50 V-31 H38", "#ffd094", "#df8547", 4);
        path("M-24 -15 H18 M-24 0 H23 M-24 15 H4", null, "#e5a37b", 5);
        dot(20, 30, 9, "#fe8156");
      });
      tile(8, () => {
        const g = c.createLinearGradient(0, -50, 0, 50);
        g.addColorStop(0, "#74ecffb0");
        g.addColorStop(0.55, "#68cdff40");
        g.addColorStop(1, "#38b2ffed");
        dot(0, 0, 51, g);
        path("M0 -51 A51 51 0 1 1 -.1 -51", null, "#ceffff", 5);
        path("M-35 -16 Q-30 -31 -15 -35 M16 36 L25 31", null, white, 9);
        dot(-34, 2, 4, white);
      });
      tile(9, () => {
        path(
          "M-29 -25 Q-58 21 -20 43 C10 62 56 28 31 -7 L30 10 Q20 -36 -8 -55 Q-1 -31 -16 -9Z",
          "#ff852d",
          "#ffdead",
          5,
        );
        path("M0 42 Q-33 31 0 -17 Q37 36 0 42", "#fff487");
      });
      tile(10, () => {
        c.shadowBlur = 6;
        c.shadowColor = "#decdee";
        path(
          "M-41 21 C-69 5 -44 -20 -32 -18 C-34 -50 15 -57 23 -24 C56 -32 67 19 34 21 C31 48 -19 50 -20 31Q-40 39 -41 21",
          white,
          "#eee5f9",
          4,
        );
      });
      tile(11, () => {
        path(
          "M-56 -6 L-24 -19 -30 -52 -1 -30 27 -54 25 -20 55 -17 35 5 48 34 15 26 0 54 -14 27 -48 39 -34 10Z",
          "#ffbf25",
          white,
          6,
        );
        path("M0 -34 L7 -7 33 0 7 7 0 34 -7 7 -33 0 -7 -7Z", white);
      });
      tile(12, () => {
        c.fillStyle = white;
        c.fillRect(-61, -61, 122, 122);
      });
      tile(13, () =>
        path(
          "M0 46 C-100 -28 -25 -73 0 -27 C25 -73 100 -28 0 46",
          "#ff7a92",
          white,
          6,
        ),
      );
      tile(14, () =>
        path(
          "M0 -56 Q8 -10 49 0 Q8 9 0 56 Q-9 9 -49 0 Q-9 -10 0 -56",
          white,
          "#bb78ff",
          7,
        ),
      );
      tile(15, () =>
        path("M-8 49 C40 15 -46 -9 10 -53 C-18 -4 48 10 -8 49", white),
      );
      tile(16, () => {
        dot(0, 0, 57, white);
        dot(0, 0, 52, "#b95f25");
        dot(-1, -3, 48, "#f5ac4d");
        dot(-3, -8, 42, "#ffd478");
        for (const [x, y] of [
          [-18, -27],
          [16, -20],
          [-32, 0],
          [1, 3],
          [28, 11],
          [-12, 27],
        ]) {
          dot(x, y, 8, "#7b4028");
          dot(x - 2, y - 3, 3, "#b5794c");
        }
      });
      tile(17, () => {
        for (const [col, w] of [
          [white, 14],
          ["#64cbff", 7],
        ]) {
          for (let i = 0; i < 6; i++) {
            c.rotate(PI / 3);
            path("M0 0 V-51 M-13 -36 L0 -24 L13 -36", null, col, w);
          }
        }
      });
      tile(18, () => {
        const d = "M-30 -27 H29 L-28 30 H30";
        path(d, null, white, 28);
        path(d, null, "#9473e8", 15);
      });
    },
    512,
    640,
  );
}
function charmBatch() {
  const limit = 128,
    geo = new T.BufferGeometry(),
    index = [];
  function attr(name, n) {
    const a = new T.BufferAttribute(new Float32Array(limit * 4 * n), n);
    geo.setAttribute(name, a.setUsage(T.DynamicDrawUsage));
    return a;
  }
  const pos = attr("position", 3),
    uv = attr("uv", 2),
    ink = attr("color", 4);
  for (let i = 0; i < limit * 4; i += 4)
    index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  geo.setIndex(index);
  const mat = new T.MeshBasicMaterial({
    map: charmAtlas(),
    transparent: true,
    depthWrite: false,
    vertexColors: true,
    side: T.DoubleSide,
  });
  mat.forceSinglePass = true;
  const sheet = new T.Mesh(geo, mat);
  scene.add(sheet);
  sheet.frustumCulled = false;
  sheet.renderOrder = 4;
  const tint = new T.Color(),
    right = V(),
    up = V(),
    corner = V(),
    center = V();
  let n = 0;
  function begin() {
    n = 0;
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
  }
  function mark(
    tile,
    v,
    size,
    alpha = 1,
    angle = 0,
    color = 0xffffff,
    height = size,
  ) {
    if (alpha <= 0.01 || size <= 0 || n >= limit) return;
    const u = (tile % 4) * 0.25,
      w = 1 - Math.floor(tile / 4) * 0.2,
      c = cos(angle),
      s = sin(angle);
    tint.setHex(color);
    for (let j = 0; j < 4; j++) {
      const i = n * 4 + j,
        b = j === 1 || j === 2,
        h = j >= 2,
        x = (b ? 0.5 : -0.5) * size,
        y = (h ? 0.5 : -0.5) * height;
      corner
        .copy(v)
        .addScaledVector(right, x * c - y * s)
        .addScaledVector(up, x * s + y * c);
      pos.setXYZ(i, corner.x, corner.y, corner.z);
      ink.setXYZW(i, tint.r, tint.g, tint.b, sat(alpha));
      uv.setXY(i, u + (b ? 0.245 : 0.005), w - (h ? 0.004 : 0.196));
    }
    n++;
  }
  const a = V(),
    b = V();
  function link(v, q, width, alpha, color) {
    a.copy(v).project(camera);
    b.copy(q).project(camera);
    if (a.z > 1 || b.z > 1) return;
    const x = (b.x - a.x) * camera.aspect,
      y = b.y - a.y;
    center.lerpVectors(v, q, 0.5);
    const len =
      (hypot(x, y) *
        -a.copy(center).applyMatrix4(camera.matrixWorldInverse).z) /
      camera.projectionMatrix.elements[5];
    mark(12, center, len, alpha, atan2(y, x), color, width);
  }
  function finish() {
    sheet.visible = n > 0;
    if (!n) return;
    geo.setDrawRange(0, n * 6);
    for (const a of [pos, uv, ink]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * 4 * a.itemSize);
      a.needsUpdate = true;
    }
  }
  return { begin, mark, link, finish };
}
const charms = charmBatch();
// Reuse the apartment's whale ornament, baked into a single translucent draw.
function littleWhale() {
  const model = group(scene),
    verts = [],
    colors = [];
  whale(model, 0, -0.2, 0, 1);
  model.updateMatrixWorld();
  const v = V();
  model.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry,
      c = o.material.color;
    for (let i = 0; i < (g.index?.count ?? g.attributes.position.count); i++) {
      v.fromBufferAttribute(
        g.attributes.position,
        g.index ? g.index.getX(i) : i,
      ).applyMatrix4(o.matrixWorld);
      verts.push(v.x, v.y, v.z);
      colors.push(c.r, c.g, c.b);
    }
  });
  model.removeFromParent();
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(verts, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return put(
    scene,
    new T.Mesh(
      g,
      new T.MeshLambertMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
      }),
    ),
    0,
    0,
    0,
  );
}
const calf = littleWhale();
function glider() {
  const g = new T.BufferGeometry(),
    col = [],
    indices = [];
  for (let i = 0; i < 4; i++) {
    const c = new T.Color([0xfff8db, 0xf09966, 0xffb881, 0xffecd2][i]);
    for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
    indices.push(i * 3, i * 3 + 1, i * 3 + 2);
  }
  g.setAttribute("position", new T.BufferAttribute(new Float32Array(36), 3));
  g.setAttribute("color", new T.Float32BufferAttribute(col, 3));
  g.setIndex(indices);
  const sheet = new T.Mesh(
    g,
    new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }),
  );
  sheet.frustumCulled = false;
  scene.add(sheet);
  return sheet;
}
const plane = glider(),
  nose = V(),
  rim = V(),
  launch = V(),
  ahead = V(),
  trail = V(),
  prev = V();
let flight = null,
  nextScene = 13,
  show = null;
const envelope = (t, end, fade = 0.3) =>
  ramp(0, fade, t) * ramp(end, end - fade, t);
function sendPlane(gag) {
  const author = people[4];
  if (gag) {
    nextScene = time + 60;
  }
  author.rig.updateWorldMatrix(true, false);
  launch.set(0.2, 0.4, 0.21).applyMatrix4(author.rig.matrixWorld);
  flight = {
    at: time,
    gag,
    origin: launch.clone(),
    end: gag
      ? null
      : author.pos.clone().add(V(author.pos.x > 0 ? -1.65 : 1.65, 1.35, 0.54)),
  };
}
function flightPoint(v, u) {
  const arc = sin(PI * u);
  return v
    .lerpVectors(flight.origin, flight.end ?? rim, u)
    .addScaledVector(swoop, arc)
    .addScaledVector(curlPath, arc * sin(TAU * u));
}
const swoop = V(0, 1.29, 0.88),
  curlPath = V(0.2, 0.055, 0.08);
function drawFlight() {
  plane.visible = false;
  if (!flight) return;
  const age = time - flight.at,
    land = age - 2.65,
    fold = ramp(0, 0.45, age);
  const opacity = envelope(age, flight.gag ? 4.5 : 2.65, 0.35);

  if (opacity <= 0) return;
  const dragon = people[0];
  dragon.cup.updateWorldMatrix(true, false);
  rim.set(0, 0.073, 0.107).applyMatrix4(dragon.cup.matrixWorld);
  const u = sat((age - 0.45) / 2.2);
  flightPoint(nose, u);
  flightPoint(ahead, min(1, u + 0.012));
  if (u > 0.91)
    ahead.lerp(
      trail.copy(nose).add(V(0.006, -0.0125, -0.007)),
      ramp(0.91, 1, u),
    );
  plane.position.copy(nose);
  plane.lookAt(ahead);
  plane.rotateZ(0.43 * sin(9 * u) + 0.28);
  plane.visible = true;
  plane.scale.setScalar(opacity * (1 - 0.44 * ramp(0.78, 1, u)));
  // Fold a flat sheet along the centre crease and bank into the turn.
  const p = plane.geometry.attributes.position;
  for (let i = 0; i < 4; i++) {
    const s = i < 2 ? -1 : 1,
      outer = i === 0 || i === 3;
    p.setXYZ(i * 3, 0, 0, 0);
    p.setXYZ(i * 3 + 1, s * mix(0.115, 0.031, fold), 0.034 * fold, -0.39);
    p.setXYZ(
      i * 3 + 2,
      outer ? s * 0.245 : 0,
      outer ? 0.1 * fold : -0.074 * fold,
      outer ? -0.48 : -0.416,
    );
  }
  p.needsUpdate = true;
  for (let i = 0; i < 16; i++) {
    const k = (age - 0.45 - i * 0.037) / 2.2;
    if (k < 0 || k > 1) continue;
    flightPoint(trail, k);
    if (i > 0 && k + 0.017 <= 1)
      charms.link(prev, trail, 0.016, (1 - i / 16) * 0.93, 0xffda88);
    if (!(i % 4))
      charms.mark(1, trail, 0.099, (1 - i / 16) * opacity, time + i);
    prev.copy(trail);
  }
  if (flight.gag && land >= 0)
    for (let i = 0; i < 7; i++) {
      const k = sat(land / 0.63);
      trail.copy(rim);
      trail.x += cos(i * 2.4) * 0.31 * k;
      trail.z += sin(i * 2.4) * 0.19 * k;
      trail.y += 0.23 * sin(PI * k);
      charms.mark(1, trail, 0.14, 1 - k, i + k * 3);
    }
}
// A replay borrows the actors, never the path planner, turn queue or chat.
// Live reactions take priority. Preserve reservations even halfway up the stairs.
const places = [
  [1.24, 2.05],
  [0.02, 1.76],
  [-2.34, 2.47],
  [2.49, 1.94],
  [-1.24, 2.22],
];
// A short scene owns only its two performers. Ambient scenes use the real
// floor positions. Only a deliberate replay borrows the camera and blocking.
const plays = {
  cookie: {
    title: "最后一块",
    cast: ["grok", "fish"],
    lines: [
      [0, 0.15, 1.9, "这块饼干，谁要？"],
      [1, 2.12, 3.46, "我我我我我！"],
      [0, 4.56, 6.14, "你不是吃饱了吗？"],
      [1, 6.28, 8.12, "饼干有自己的胃。"],
    ],
  },
  tea: {
    title: "三分冰",
    cast: ["gpt", "fish"],
    lines: [
      [0, 0.12, 2.02, "有点烫。"],
      [1, 2.2, 3.45, "我吹吹！"],
      [0, 4.94, 6.47, "……整杯冻住了。"],
      [1, 6.64, 8.2, "那就当冰棍儿。"],
    ],
  },
  petals: {
    title: "借朵花",
    cast: ["claude", "gem"],
    lines: [
      [0, 0.1, 1.85, "耳朵借我一下。"],
      [1, 2.05, 3.34, "不许打蝴蝶结哦。"],
      [0, 4.6, 6.18, "好了，照照镜子？"],
      [1, 6.38, 8.16, "……另一边也要。"],
    ],
  },
  spark: {
    title: "静电",
    cast: ["gem", "grok"],
    lines: [
      [1, 0.14, 1.85, "来，击个掌！"],
      [0, 2.36, 3.46, "嘶！有电！"],
      [1, 4.74, 6.05, "再来一下？"],
      [0, 6.26, 8.1, "尾巴都炸了！！"],
    ],
  },
  bedtime: {
    title: "再讲一遍",
    cast: ["claude", "fish"],
    lines: [
      [0, 0.1, 1.93, "小鲸鱼游啊游……"],
      [0, 2.12, 3.57, "游进了火锅店。"],
      [1, 3.84, 5.65, "等一下，什么锅底？！"],
      [0, 6.18, 8.21, "你刚刚都打呼了。"],
    ],
  },
  plane: { title: "纸飞机", cast: ["claude", "gpt"] },
};
let duet = null;
const historyOfPlays = [];
function partOfDuet(p) {
  return duet && (duet.left === p || duet.right === p);
}
function pickPlay(live) {
  // Randomize independently from the navigation seed. Prefer the least
  // recently seen eligible pair. Wait if only recent scenes are possible.
  const candidates = Object.keys(plays).filter((key) => {
    if (historyOfPlays.slice(-2).includes(key)) return false;
    if (key === "plane" && !historyOfPlays.length) return false;
    if (!live) return true;
    const [a, b] = actors(key);
    return (
      !onSteps(a.pos) &&
      a.pos.y === b.pos.y &&
      a !== stairsOwner &&
      b !== stairsOwner &&
      a !== invited &&
      b !== invited &&
      a.sit < 0.02 &&
      b.sit < 0.02 &&
      a.pos.distanceTo(b.pos) < 4.1 &&
      clear(a.pos, b.pos)
    );
  });
  if (!candidates.length) return null;
  const fresh = candidates.filter((k) => !historyOfPlays.includes(k));
  if (fresh.length) return fresh[Math.floor(Math.random() * fresh.length)];
  // No unseen pair is nearby. Pick from the two oldest suitable scenes.
  const eligible = historyOfPlays.filter((k) => candidates.includes(k));
  return eligible[Math.floor(Math.random() * min(2, eligible.length))];
}
function actors(key) {
  return plays[key].cast.map((id) => people.find((p) => p.id === id));
}
function beginPlay(key, replay) {
  const i = historyOfPlays.indexOf(key);
  if (i >= 0) historyOfPlays.splice(i, 1);
  historyOfPlays.push(key);
  if (key === "plane") {
    if (!replay) sendPlane(true);
    return;
  }
  const [left, right] = actors(key);
  duet = { key, at: time, left, right };
  if (replay) {
    for (const p of people) {
      p.body.visible = partOfDuet(p);
      if (!p.body.visible) continue;
      p.pos.set(p === left ? -0.79 : 0.79, 0, 2.35);
      p.turn = p === left ? 0.18 : -0.18;
    }
  }
}
function stopPlay() {
  duet = null;
  flight = null;
  nextScene = time + 23 + Math.random() * 26;
}
function endShow() {
  if (!show) return;
  for (const [i, p] of people.entries()) {
    const saved = show.saved[i];
    p.body.visible = true;
    p.pos.copy(saved.pos);
    p.turn = saved.turn;
    p.walk = saved.walk;
    p.sit = saved.sit;
    p.rig.scale.setScalar(p.size);
  }
  show = null;
  stopPlay();
  $("show").classList.remove("on");
  $("show").setAttribute("aria-pressed", "false");
  requestDraw();
}
function playShow(key = pickPlay(false)) {
  if (!selected) return;
  if (show) {
    endShow();
    return;
  }
  pause(false);
  show = {
    key,
    at: time,
    saved: people.map((p) => ({
      pos: p.pos.clone(),
      turn: p.turn,
      walk: p.walk,
      sit: p.sit,
    })),
  };
  duet = null;
  flight = null;
  people.forEach((p, i) => {
    p.warpTo = null;
    p.pos.set(places[i][0], 0, places[i][1]);
    p.turn = -0.13 * p.pos.x;
    p.walk = p.sit = 0;
  });
  beginPlay(key, true);
  $("show").classList.add("on");
  $("show").setAttribute("aria-pressed", "true");
}
$("show").onclick = () => (show ? endShow() : playShow());
$("nextPlay").onclick = () => {
  endShow();
  playShow();
};
function directScene() {
  if (flight && time - flight.at > (flight.gag ? 11 : 2.65)) flight = null;
  if (show) {
    const t = time - show.at;
    if (t > (duet ? 8.6 : 14)) {
      endShow();
      return;
    }
    if (!duet && !flight && t >= 3 && !show.launched) {
      show.launched = true;
      sendPlane(true);
    }
  } else if (duet) {
    if (time - duet.at > 8.6) stopPlay();
  } else if (time >= nextScene && !flight) {
    nextScene = time + 3;
    if (people.some((p) => p.thinking || p.reaction || time - p.mark < 3))
      return;
    const key = pickPlay(true);
    if (key) beginPlay(key, false);
  }
}
function gagTime() {
  return flight?.gag ? time - flight.at : -10;
}
function watching(p) {
  const a = gagTime();
  return (
    a >= 0 && p.pos.y === people[0].pos.y && p.pos.distanceTo(people[0].pos) < 5
  );
}
function showLine(p) {
  const t = show ? time - show.at : -1,
    a = gagTime();
  if (duet) {
    if (!partOfDuet(p)) return "";
    const age = time - duet.at;
    for (const [index, start, end, line] of plays[duet.key].lines) {
      if (age >= start && age < end && p === (index ? duet.right : duet.left))
        return line;
    }
    return "";
  }
  if (show && t < 2.3 && p.id === "claude") return "我就顺手折了一下。";
  if (!watching(p) || (!show && (p.thinking || p.reaction || p.until > time)))
    return "";
  if (p.id === "gem" && a > 0.12 && a < 1.13) return "哎？哎哎哎！";
  if (p.id === "gpt" && a > 2.98 && a < 4.87) return "……我的茶。";
  if (p.id === "grok" && a > 4.92 && a < 6.95) return "哈哈哈，泡稿子喝啊？";
  if (p.id === "fish" && a > 7.6 && a < 10.55) return "呼……";
  return "";
}
// Times below use simulation seconds, including the delayed punchline.
function magicPose(p, dt) {
  const t = show ? time - show.at : -10,
    a = watching(p) ? gagTime() : -10;
  const age = p.reaction ? time - p.reaction.at : 10,
    touch = time - p.poked;
  const fx = p.fx;
  const thinking = show ? !duet && t < 2.7 : p.thinking && !p.reaction;
  fx.think = mix(fx.think, +thinking, 1 - Math.exp(-dt * 8));
  fx.reply = show ? -10 : p.reaction?.talking ? age : -10;
  fx.poke = show ? -10 : touch;
  const laugh = envelope(a - 3.3, 3.3),
    peek = envelope(a - 2.36, 2.8, 0.6);
  if (p.id === "gpt") {
    fx.puff = show ? a - 3.25 : p.streak > 1 ? touch : -10;
    fx.fire = show ? a - 6.55 : p.clicks % 5 === 0 ? touch : -10;
    if (show) fx.reply = a - 6.28;
    p.head.rotation.x += 0.149 * peek - 0.11 * envelope(fx.fire - 0.15, 0.9);
    p.head.rotation.y += 0.35 * envelope(fx.fire, 1.24);
    p.head.rotation.y -= 0.13 * peek;
    p.cup.position.y -= 0.006 * peek;
    p.expression.z = max(p.expression.z, envelope(fx.fire, 1.1));
  }
  if (p.id === "gem") {
    const look = envelope(a, 2.95, 0.48);
    const fish = people[2];
    const bubble = duet ? -10 : show ? a - 7.45 : time - fish.swam - 0.44;
    const nearby = p.pos.y === fish.pos.y && p.pos.distanceTo(fish.pos) < 3.25;
    fx.bubble = nearby ? bubble : -10;
    const following = envelope(fx.bubble, 2.64, 0.55);
    p.head.rotation.y += Math.sign(fish.pos.x - p.pos.x) * following * 0.39;
    p.head.rotation.x -= following * 0.16;
    if (nearby && bubble > 1.75 && bubble < 2.65) fx.poke = bubble - 1.75;
    p.head.rotation.y += 0.54 * look * sin(a * 1.59 - 1.9);
    p.head.rotation.x -= 0.19 * look;
    for (let i = 0; i < 2; i++)
      p.ears[i].rotation.z +=
        (i ? 1 : -1) *
        (0.33 * envelope(fx.poke, 1.28) +
          0.27 * (look + fx.think) * sin(time * 9 + i * 2));
    if (show) fx.reply = a - 0.07;
    p.eyeLight.value = envelope(fx.reply, 1, 0.24);
  }
  if (p.id === "grok") {
    const chuckle = max(
      laugh,
      envelope(fx.poke - 0.82, 1.78),
      p.reaction?.zone === "cheer" ? envelope(age, 2.35) : 0,
    );
    if (show) fx.reply = a - 3.34;
    p.head.rotation.z += chuckle * 0.117 * sin(13 * time);
    p.rig.rotation.x += 0.12 * chuckle;
    p.rig.position.y += 0.091 * abs(sin(time * 11)) * chuckle;
    if (chuckle > 0.05)
      setExpression(p, max(p.expression.x, chuckle), chuckle, chuckle);
    fx.warp = show ? a - 5.1 : time - p.warpAt;
    if (show && !duet)
      p.pos.x = places[p.index][0] + 0.43 * ramp(0.23, 0.36, fx.warp);
    p.rig.scale.setScalar(
      p.size * (1 - 0.96 * envelope(fx.warp - 0.08, 0.44, 0.15)),
    );
  }
  if (p.id === "fish") {
    const sleep =
      !show && (p.reaction || p.thinking || p.walk > 0.2)
        ? 0
        : envelope(a - 1.54, 9.22, 0.8);
    if (sleep > 0.01) {
      p.head.rotation.x += sleep * (0.13 + 0.06 * sin(time * 2.8));
      setExpression(p, max(sleep, p.expression.x), 0, 0);
    }
    fx.swim = duet ? -10 : show ? a - 7.05 : time - p.swam;
  }
  if (p.id === "claude") {
    const release = envelope(a + 0.15, 1.25);
    p.arms[1].rotation.x -= 0.94 * release;
    p.arms[1].rotation.z -= 0.36 * release;
    p.head.rotation.y += 0.33 * envelope(a, 3.9);
    p.head.rotation.z += 0.19 * peek;
    if (show) fx.poke = a - 3.94;
    const resting =
      !show &&
      !partOfDuet(p) &&
      !p.route.length &&
      !p.reaction &&
      !p.thinking &&
      p.wait > 0.65 &&
      time - p.restAt < 5;
    p.sit = mix(p.sit, +resting, 1 - Math.exp(-dt * 6));
    p.rig.position.y -= 0.2 * p.sit;
    for (const foot of p.feet) foot.rotation.x -= 1.16 * p.sit;
    p.head.rotation.x += 0.12 * p.sit;
  }
}
// Short, bone-driven beats, timed against the same clock as eyelids.
function duetPose(p) {
  const { key, left, right, at } = duet,
    t = time - at,
    r = p === right;
  const ease = envelope(t, 8.6, 0.48);
  const other = r ? left : right;
  const face = atan2(other.pos.x - p.pos.x, other.pos.z - p.pos.z);
  p.head.rotation.y +=
    ease * clamp(turnDelta(face - p.turn) * 0.23, -0.37, 0.37);
  const reach = (amount) => {
    const i = turnDelta(face - p.turn) > 0 ? 1 : 0;
    p.arms[i].rotation.x -= 0.8 * amount;
    p.arms[i].rotation.z += (i ? 1 : -1) * 0.57 * amount;
  };
  function hop(start, height = 0.23, duration = 0.58) {
    const u = sat((t - start) / duration);
    p.rig.position.y += 4 * height * u * (1 - u);
    p.trunk.scale.y -=
      0.055 * envelope(t - start - duration + 0.055, 0.21, 0.07);
  }
  function delight(start, duration) {
    const age = t - start,
      value = envelope(age, duration);
    p.mood.y = value;
    if (p.wideEyes) {
      p.wideEyes.value = value;
      p.mood.y *= ramp(0.49, 0.81, age);
    }
    p.expression.y = max(p.expression.y, value * 0.86);
    p.expression.z = max(p.expression.z, value * (0.64 + 0.32 * sin(11 * t)));
    if (p.id === "fish") {
      p.eyeLight.value = max(p.eyeLight.value, 1.31 * value);
      p.tail.rotation.y += value * 0.47 * sin(t * 13);
      p.tail.rotation.z += value * 0.25;
      for (const [i, arm] of p.arms.entries())
        arm.rotation.z += (i ? 1 : -1) * value * (0.61 + 0.31 * sin(t * 16));
    }
  }
  function wink(start) {
    p.mood.x = envelope(t - start, 0.83, 0.17);
    p.head.rotation.z += 0.16 * p.mood.x;
    p.expression.y = max(p.expression.y, p.mood.x);
  }
  function grin(amount) {
    if (amount > 0.01)
      setExpression(p, max(amount, p.expression.x), amount, 0.74 * amount);
  }
  const line = showLine(p);
  if (line) p.expression.z = max(p.expression.z, 0.29 + 0.26 * sin(16 * t));
  if (key === "cookie") {
    if (!r) {
      reach(envelope(t - 0.38, 3.92));
      p.head.rotation.z -= 0.19 * envelope(t - 3.85, 2.43);
      p.fx.think = envelope(t - 4, 1.31);
    } else {
      delight(1.38, 2.8);
      hop(1.68);
      hop(2.31);
      hop(3.42, 0.4, 0.72);
      p.head.rotation.x -= 0.22 * envelope(t - 2.78, 1.24);
      grin(envelope(t - 4.15, 1.62));
      wink(6.44);
      p.fx.swim = t - 5.18;
    }
  } else if (key === "tea") {
    if (!r) {
      p.cup.position.y += 0.021 * envelope(t - 0.2, 7.86);
      p.head.rotation.x += 0.18 * envelope(t - 3.32, 4.47);
      p.fx.puff = t - 4.02;
      p.head.rotation.z += 0.14 * envelope(t - 4.6, 1.6);
    } else {
      wink(2.14);
      reach(envelope(t - 2.56, 1.9));
      hop(2.52, 0.15);
      delight(3.58, 1.53);
      grin(envelope(t - 6.35, 1.82));
    }
  } else if (key === "petals") {
    if (!r) {
      reach(envelope(t - 0.57, 3.56));
      p.fx.poke = t - 1.18;
      wink(4.78);
    } else {
      p.head.rotation.z -= 0.22 * envelope(t - 1.57, 2.4);
      grin(envelope(t - 3.4, 0.94));
      delight(4.4, 2.2);
      p.head.rotation.z += 0.27 * envelope(t - 6.36, 1.86);
      for (const ear of p.ears) ear.rotation.z += 0.19 * ease * sin(10 * t);
    }
  } else if (key === "spark") {
    reach(envelope(t - 0.87, 1.45) + envelope(t - 4.71, 1.48));
    const zap = envelope(t - 2, 0.85, 0.09) + envelope(t - 5.7, 1.58, 0.09);
    p.rig.rotation.z += zap * 0.074 * sin(t * 38);
    p.curl.rotation.z += zap * 0.35 * sin(t * 26);
    if (!r) {
      hop(2, 0.27);
      hop(5.7, 0.38);
      p.tail.rotation.z += zap * 0.68;
      p.fx.poke = t - 5.86;
      grin(zap);
    } else {
      wink(0.52);
      grin(envelope(t - 2.6, 1.65));
      p.fx.reply = t - 5.7;
      p.fx.think = zap;
    }
  } else if (key === "bedtime") {
    if (!r) {
      p.fx.think = envelope(t, 3.47);
      p.head.rotation.z += 0.2 * envelope(t - 4.16, 3.76);
      grin(envelope(t - 6.38, 1.42));
    } else {
      const nap = envelope(t, 3.35, 0.4);
      if (nap > 0.01) setExpression(p, nap, 0, 0);
      p.head.rotation.x += nap * (0.21 + 0.06 * sin(t * 4));
      hop(3.22, 0.42, 0.72);
      hop(4.12);
      hop(4.86);
      delight(3.17, 3.17);
      wink(7.13);
    }
  }
}
const prop = V(),
  fromHand = V(),
  toHand = V(),
  dust = V();
function drawDuet() {
  const { left, right, at, key } = duet,
    t = time - at;
  left.rig.updateWorldMatrix(true, false);
  right.rig.updateWorldMatrix(true, false);
  const sign = left.pos.x <= right.pos.x ? 1 : -1;
  fromHand.set(sign * 0.185, 0.415, 0.18).applyMatrix4(left.rig.matrixWorld);
  toHand.set(-sign * 0.185, 0.415, 0.18).applyMatrix4(right.rig.matrixWorld);
  function arc(u, height) {
    prop.lerpVectors(fromHand, toHand, u);
    prop.y += 4 * u * (1 - u) * height;
    prop.z += 0.22 * sin(PI * u);
  }
  function burst(tile, start, span, radius, size, n) {
    for (let i = 0; i < n; i++) {
      const u = sat((t - start - 0.036 * i) / span),
        a = (i * TAU) / n;
      dust.copy(prop);
      dust.x += cos(a) * radius * u;
      dust.y += sin(a) * radius * u + 0.12 * u;
      dust.z += 0.025;
      charms.mark(tile, dust, size, envelope(u, 1, 0.21), u * 4 + i);
    }
  }
  if (key === "cookie") {
    right.head.updateWorldMatrix(true, false);
    toHand.set(0, 0.095, 0.296).applyMatrix4(right.head.matrixWorld);
    arc(sat((t - 2.8) / 1.01), 0.81);
    charms.mark(16, prop, 0.32, envelope(t - 0.28, 3.66, 0.19), t * 3);
    burst(1, 3.75, 0.66, 0.43, 0.17, 8);
  } else if (key === "tea") {
    left.cup.updateWorldMatrix(true, false);
    fromHand.set(0, 0.088, 0.11).applyMatrix4(left.cup.matrixWorld);
    charms.mark(15, fromHand, 0.29, envelope(t, 3.57), 0.15 * sin(t * 6));
    for (let i = 0; i < 8; i++) {
      const u = sat((t - 2.74 - 0.095 * i) / 0.86);
      arc(1 - u, 0.45 + 0.09 * sin(2 * i));
      charms.mark(8, prop, 0.14 + 0.08 * sin(i) ** 2, envelope(u, 1, 0.18));
    }
    prop.copy(fromHand);
    burst(17, 3.5, 1.2, 0.67, 0.2, 9);
    charms.mark(17, prop, 0.25, envelope(t - 3.52, 4.69), 0.28 * t);
  } else if (key === "petals") {
    right.head.updateWorldMatrix(true, false);
    for (let i = 0; i < 2; i++) {
      const a = t - (i ? 6.98 : 1.36),
        u = sat(a / (i ? 0.84 : 2.14));
      toHand
        .set(i ? 0.185 : -0.185, 0.325, 0.129)
        .applyMatrix4(right.head.matrixWorld);
      arc(u, 0.66);
      charms.mark(6, prop, 0.29, envelope(a, i ? 1.55 : 7.17), 4 * u);
      if (!i) burst(13, 3.42, 1.02, 0.42, 0.13, 6);
    }
  } else if (key === "spark") {
    for (const start of [2, 5.7]) {
      const a = t - start,
        k = envelope(a + 0.15, 1.08, 0.17);
      if (!k) continue;
      arc(0.5, 0.24);
      charms.mark(11, prop, 0.43 * k, k, t * 4);
      burst(5, start, 0.66, 0.71, 0.23, 8);
      for (const hand of [fromHand, toHand]) {
        dust.lerpVectors(prop, hand, 0.5);
        dust.y += 0.12 * sin(32 * t);
        charms.link(prop, dust, 0.036, k, 0xffca23);
        charms.link(dust, hand, 0.024, k, 0xffffc2);
      }
    }
  } else if (key === "bedtime") {
    for (let i = 0; i < 3; i++) {
      const u = (t * 0.7 + i / 3) % 1;
      dust.copy(right.pos);
      dust.x += 0.45 + 0.16 * u;
      dust.y += 1.1 + 0.64 * u;
      charms.mark(
        18,
        dust,
        0.18 + 0.11 * u,
        envelope(u, 1) * envelope(t, 3.23),
        -0.12,
      );
    }
    const u = sat((t - 3.37) / 2.96),
      k = envelope(u, 1, 0.21);
    if (k > 0.01) {
      arc(u, 0.94);
      calf.visible = true;
      calf.material.opacity = 0.91 * k;
      calf.position.copy(prop);
      calf.scale.setScalar(0.76 * k);
      calf.rotation.set(0.42 * (2 * u - 1), sign * 0.64, 0.24 * sin(7 * u));
      burst(8, 3.49, 1.79, 0.68, 0.19, 12);
    }
  }
}

const charmPoint = V(),
  starPrev = V(),
  starPath = [
    [-0.31, 0.91],
    [-0.16, 1.03],
    [0.03, 0.95],
    [0.19, 1.065],
    [0.31, 0.94],
  ];
function drawCharms() {
  charms.begin();
  calf.visible = false;
  for (const p of people) {
    if (!p.body.visible) continue;
    const { think, reply, poke, puff, fire, swim, warp } = p.fx;
    const t = time + p.offset,
      s = p.size,
      voice = envelope(reply, 2.65),
      pat = envelope(poke, 2.1);
    if (
      !voice &&
      !pat &&
      think <= 0.01 &&
      p.sit < 0.01 &&
      !p.chase &&
      !(p.fx.bubble > 0 && p.fx.bubble < 2.64) &&
      !(swim > 0 && swim < 3.67) &&
      !(warp > 0 && warp < 1.35) &&
      !(puff > 0 && puff < 1.2) &&
      !(fire > 0 && fire < 1.2)
    )
      continue;
    const near = charmPoint.copy(p.pos);
    near.y += 0.88;
    near.project(camera);
    if (abs(near.x) > 1.85 || abs(near.y) > 2.1 || near.z > 1) continue;
    p.rig.updateWorldMatrix(true, false);
    if (p.id === "gpt") {
      p.trunk.updateWorldMatrix(false, false);
      p.cup.updateWorldMatrix(false, false);
      p.head.updateWorldMatrix(false, false);
    }
    function putMark(
      tile,
      x,
      y,
      z,
      w,
      alpha,
      angle = 0,
      color = 0xffffff,
      bone = p.rig,
      h = w,
    ) {
      if (alpha <= 0.01) return;
      charmPoint.set(x, y, z).applyMatrix4(bone.matrixWorld);
      charms.mark(tile, charmPoint, w * s, alpha, angle, color, h * s);
    }
    if (p.id === "gpt") {
      if (!show && p.streak === 1)
        putMark(
          13,
          0.28,
          0.68 + 0.12 * sat(poke / 1.6),
          0.22,
          0.113,
          pat,
          -0.17,
        );
      for (const d of [-1, 1]) {
        putMark(
          0,
          0.153 * d,
          0.374,
          0.085,
          0.27,
          think * 0.82,
          0,
          0xc980ff,
          p.head,
        );
        putMark(
          15,
          0.025 * d + 0.016 * sin(4 * t),
          0.15 + 0.026 * sin(t * 4 + d),
          0.092,
          0.083,
          think * 0.7,
          0.22 * d,
          0xffffff,
          p.cup,
          0.18,
        );
        for (let i = 0; i < 3; i++) {
          const u = sat((puff - 0.13 * i) / 0.87);
          putMark(
            10,
            d * (0.036 + 0.28 * u),
            0.099 + 0.082 * u * u,
            0.27 + 0.21 * u,
            0.076 + 0.116 * u,
            0.84 * envelope(u, 1, 0.27),
            d * u * 2,
            0xffffff,
            p.head,
          );
        }
        putMark(
          2,
          0.38 * d,
          0.34 + 0.24 * sat(reply / 2.65) + 0.07 * d,
          0.15,
          0.22,
          voice,
          0.52 * d * t,
        );
        putMark(14, 0.3 * d, 0.67 + 0.05 * sin(t * 3), 0.22, 0.088, voice, t);
      }
      const f = envelope(fire - 0.1, 1.08);
      putMark(
        9,
        0,
        0.055 + 0.017 * f,
        0.31 + 0.22 * f,
        0.17 * f,
        f,
        0.15 * sin(t * 22),
        0xffffff,
        p.head,
        0.19 * f,
      );
      putMark(0, 0, 0.082, 0.3, 0.38, 0.54 * f, 0, 0xff982a, p.head);
    }
    if (p.id === "gem") {
      if (p.fx.bubble > 0 && p.fx.bubble < 2.64) {
        const u = sat(p.fx.bubble / 1.83),
          rise = sin(u * PI);
        charmPoint.lerpVectors(people[2].pos, p.pos, u);
        charmPoint.x += 0.39 * u;
        charmPoint.y += 1.04 + rise * 0.74 + 0.11 * u;
        charmPoint.z += 0.49;
        charms.mark(8, charmPoint, 0.3, envelope(p.fx.bubble, 1.88, 0.22));
        charms.mark(
          11,
          charmPoint,
          0.29,
          envelope(p.fx.bubble - 1.74, 0.41, 0.16),
          t,
        );
      }
      if (think > 0.01 || voice > 0) {
        for (let i = 0; i < 5; i++) {
          const [x, y] = starPath[i],
            k = ramp(0, 2.5, reply);
          const alpha = max(think * ramp(0, 0.32, think - 0.14 * i), voice);
          charmPoint
            .set(x * (1 + k * 0.4), y + 0.02 * sin(t * 3 + i) + 0.19 * k, 0.12)
            .applyMatrix4(p.rig.matrixWorld);
          if (i)
            charms.link(starPrev, charmPoint, 0.013, think * alpha, 0xffefff);
          starPrev.copy(charmPoint);
          charms.mark(0, charmPoint, 0.24, alpha * 0.65, 0, 0xbe82ff);
          charms.mark(
            i % 2 ? 1 : 14,
            charmPoint,
            0.15 + 0.04 * sin(t * 4 + i),
            alpha,
            t * 0.49,
          );
        }
      }
      putMark(3, 0.315, 0.72 + 0.12 * sat(poke / 1.7), 0.22, 0.196, pat, -0.32);
      if (!show && p.chase && p.route.length) {
        charmPoint.copy(p.pos).lerp(p.route[0], 0.48);
        charmPoint.y += 0.66 + 0.2 * sin(5 * t);
        charms.mark(1, charmPoint, 0.21, 0.96, t);
      }
    }
    if (p.id === "grok") {
      for (const d of [-1, 1]) {
        putMark(
          5,
          d * 0.365,
          0.67 + 0.027 * sin(15 * t + d),
          0.084,
          0.205,
          think * (0.78 + 0.2 * sin(12 * t + d)),
          d * 0.36 + 0.14 * sin(t * 15),
        );
        putMark(
          11,
          d * (0.36 + 0.047 * sin(t * 6)),
          0.71 + 0.09 * d,
          0.19,
          0.25,
          voice,
          0.18 * sin(t * 7),
        );
        putMark(1, d * 0.33, 0.43, 0.24, 0.135, voice, t);
        for (let i = 0; i < 3; i++) {
          const u = sat((warp - 0.12 * i) / 0.96);
          putMark(
            10,
            0.23 * d * u,
            0.13 + 0.38 * u,
            0.22,
            0.36,
            envelope(u, 1),
            d * 2 * u,
            0xffffff,
            p.body,
          );
        }
      }
      putMark(4, 0.223, 0.8, 0.266, 0.16, envelope(poke, 1.1), -0.23);
    }
    if (p.id === "claude") {
      for (let i = 0; i < 3; i++) {
        const a = t * 1.65 + (i * TAU) / 3;
        putMark(
          0,
          0.365 * cos(a),
          0.365 + 0.075 * sin(a),
          0.35 * sin(a),
          0.35,
          think * 0.68,
          0,
          0xffb337,
        );
        putMark(
          7,
          0.365 * cos(a),
          0.365 + 0.075 * sin(a),
          0.35 * sin(a),
          0.165 * (0.22 + 0.78 * abs(cos(a * 1.6))),
          max(think, p.sit * 0.85),
          0.3 * sin(a),
          0xffffff,
          p.rig,
          0.19,
        );
      }
      for (let i = 0; i < 6; i++) {
        const u = sat((poke - 0.095 * i) / 1.72),
          d = i % 2 ? 1 : -1;
        putMark(
          6,
          d * (0.2 + u * 0.23),
          0.38 + u * 0.53 + 0.04 * sin(t * 4 + i),
          0.25,
          0.128,
          envelope(u, 1, 0.21),
          d * 4 * u,
        );
      }
    }
    if (p.id === "fish") {
      const k = envelope(swim, 3.67, 0.55);
      if (k > 0.01) {
        const a = swim * 1.95;
        calf.visible = true;
        calf.scale.setScalar(0.52 * k);
        calf.material.opacity = 0.84 * k;
        calf.position
          .set(0.52 * cos(a), 0.35 + 0.114 * sin(a * 2), 0.48 * sin(a))
          .applyMatrix4(p.rig.matrixWorld);
        calf.rotation.set(0, p.turn - a, -0.18 * sin(2 * a));
        charms.mark(0, calf.position, 0.53, 0.46 * k, 0, 0x66edff);
      }
      const wet = max(think, voice, pat, k);
      if (wet > 0.01)
        for (let i = 0; i < 8; i++) {
          const u = (t * 0.59 + i * 0.371) % 1;
          putMark(
            8,
            (i % 2 ? 1 : -1) * (0.366 + 0.055 * sin(t * 3 + i)),
            0.16 + u * 0.85,
            0.12 + 0.18 * sin(i),
            0.055 + 0.052 * sin(i * 3.1 + 0.67) ** 2,
            wet * envelope(u, 1),
          );
        }
    }
  }
  if (duet) drawDuet();
  drawFlight();
  charms.finish();
}

function idleTricks(p) {
  if (show || onSteps(p.pos)) return;
  if (
    !p.reaction &&
    !p.thinking &&
    p.id === "fish" &&
    p.walk > 0.45 &&
    time - p.swam > 18
  )
    p.swam = time;
  if (!p.reaction && !p.thinking && p.id === "gem" && !p.route.length) {
    p.chase = false;
    if (time > p.huntAt && p.wait > 0.5) {
      p.huntAt = time + 29;
      const target = spots.find(
        (d) =>
          d.point.y === p.pos.y &&
          p.pos.distanceTo(d.point) > 1.35 &&
          p.pos.distanceTo(d.point) < 3 &&
          clear(p.pos, d.point) &&
          people.every(
            (q) => q === p || q.pos.distanceTo(d.point) > personalSpace,
          ),
      );
      if (target) p.chase = depart(p, target);
    }
  }
  if (
    !p.reaction &&
    !p.thinking &&
    p.id === "claude" &&
    !p.route.length &&
    time - p.restAt > 32 &&
    p.wait > 2.3
  ) {
    p.restAt = time;
    p.wait = 5.75;
  }
  if (
    p.id === "grok" &&
    time - p.warpAt > 0.26 &&
    time - p.warpAt < 0.42 &&
    p.warpTo
  ) {
    const point = p.warpTo;
    p.warpTo = null;
    if (
      people.every((q) => q === p || q.pos.distanceTo(point) > personalSpace)
    ) {
      if (stairsOwner === p) stairsOwner = null;
      p.pos.copy(point);
      p.dest = { point, name: "偷溜" };
      p.route = [];
      p.wait = 1.7;
    }
  }
}
// Gaze moves first. Ease back instead of snapping when a reply interrupts a look.
function faceAct(p, t, age, dt, thought, talk) {
  const beat = p.reaction ? age : t % 7.6;
  const glance = envelope(beat - 0.06, 1.53, 0.21);
  let x = 0,
    y = 0,
    accent = 0;
  if (p.id === "claude") {
    // A perfectly innocent side-eye, then one corner gives her away.
    x = -0.35 * glance;
    y = 0.06 * glance;
    accent = envelope(beat - 0.62, 1.57, 0.32);
    p.head.rotation.z -= 0.052 * accent;
  } else if (p.id === "grok") {
    accent = max(glance, p.mood.x);
    x = 0.21 * glance;
    y = 0.07 * accent;
    p.head.rotation.z += 0.06 * accent;
  } else if (p.id === "gem") {
    accent = max(glance, thought);
    x = (0.21 - 0.43 * envelope(beat - 0.65, 0.88, 0.18)) * glance;
    y = 0.13 * accent;
    p.head.rotation.z += 0.07 * accent;
  } else {
    accent = max(glance, thought);
    x = -0.09 * accent;
    y = -0.135 * accent;
    p.head.rotation.x += 0.047 * accent;
  }
  const ease = 1 - Math.exp(-dt * 14);
  p.gaze.x = mix(p.gaze.x, talk && p.id !== "claude" ? 0 : x, ease);
  p.gaze.y = mix(p.gaze.y, talk ? 0 : y, ease);
  p.accent.value = mix(p.accent.value, accent, ease);
}
function animate(p, dt) {
  if (p.reaction && time - p.reaction.at > 2.75) p.reaction = null;
  if (!partOfDuet(p) && (!watching(p) || gagTime() > 6.05)) idleTricks(p);
  if (
    !show &&
    !partOfDuet(p) &&
    !(watching(p) && !onSteps(p.pos) && gagTime() < 6.05 && !p.reaction)
  ) {
    travel(p, dt);
  } else if (!show) {
    p.walk *= Math.exp(-dt * 13);
    const face = atan2(
      camera.position.x - p.pos.x,
      camera.position.z - p.pos.z,
    );
    p.turn += turnDelta(face - p.turn) * (1 - Math.exp(-dt * 5));
  }

  const t = time + p.offset,
    age = p.reaction ? time - p.reaction.at : 0,
    zone = p.reaction?.zone;
  const w = p.walk,
    stepWave = sin(p.stride) * w,
    pulse = sin(PI * sat(age / 2.6)),
    talk = p.reaction?.talking;
  const excited = zone === "cheer" || zone === "hello" || zone === "tail";
  const jump = excited
    ? 0.217 * Math.pow(max(0, sin(PI * sat((age - 0.09) / 0.61))), 1.2)
    : 0;
  const cozy = zone === "cheek",
    thought = p.thinking && !p.reaction ? 1 : 0;
  const steps = onSteps(p.pos),
    u = sat((p.pos.x - slope0.x) / (slope1.x - slope0.x));
  const lift = steps
    ? (0.137 + 0.022 * cos(TAU * N * u)) * min(1, u * 27, (1 - u) * 27)
    : 0;
  const bob =
    0.026 * w * abs(sin(p.stride)) + 0.006 * (1 + sin(t * 2.64)) + jump;
  p.rig.position.y = 0.031 + lift + bob;
  p.rig.rotation.set(
    0.055 * w + 0.04 * sin(age * 9) * pulse,
    p.turn + (zone === "tail" ? 0.46 * pulse : 0),
    0.034 * stepWave + 0.013 * sin(t * 2) + 0.058 * sin(age * 7) * pulse,
  );
  p.trunk.scale.y =
    1 +
    0.009 * sin(2.64 * t) -
    0.034 * max(0, 1 - abs(age - 0.71) * 11) * Number(excited);
  p.head.rotation.set(
    0.026 * sin(t * 2.53) +
      (talk ? 0.105 * sin(age * 10) : 0.082) * pulse +
      0.024 * w,
    0.12 * sin(t * 1.02) + 0.072 * stepWave,
    0.04 * sin(t * 1.61) +
      0.074 * thought +
      (zone === "question" || cozy ? 0.168 : 0.085 * sin(age * 7)) * pulse,
  );
  p.curl.rotation.z =
    0.12 * sin(3.7 * t) + 0.14 * stepWave + 0.35 * pulse * sin(age * 15);
  p.tail.rotation.y = (0.21 + 0.25 * pulse) * sin(t * 4.73);
  p.tail.rotation.z = 0.086 * sin(t * 3.2) + 0.18 * pulse;
  p.cup.position.y = 0.08 + 0.009 * (1 + sin(2.08 * t)) + 0.026 * pulse;
  p.cup.rotation.x = -0.055 * pulse;
  for (let i = 0; i < 2; i++) {
    const sign = i ? 1 : -1,
      foot = p.feet[i],
      stroke = stepWave * sign;
    foot.rotation.x = -0.44 * stroke;
    foot.position.y = 0.198 - 0.29 + 0.052 * w * max(0, cos(p.stride) * sign);
    p.arms[i].rotation.x = 0.31 * stroke - 0.14 * pulse;
    p.arms[i].rotation.z =
      sign * (0.04 * sin(t * 2.8) + pulse * (0.23 + 0.13 * sin(age * 13)));
    p.ears[i].rotation.z =
      sign * 0.18 * (pulse + max(0, sin(3 * t + i) - 0.87) * 4) * sin(t * 13);
  }
  if (p.id === "fish") {
    // Ease between idle, thinking and speaking even when a reply arrives mid-blink.
    const intensity = 0.48 + 0.055 * sin(t * 2.15) + 0.97 * max(pulse, thought);
    p.eyeLight.value = mix(p.eyeLight.value, intensity, 1 - Math.exp(-dt * 9));
  }
  setExpression(
    p,
    blinkAmount(p, cozy, age),
    cozy ? pulse * (p.id === "claude" ? ramp(1, 1.42, age) : 1) : 0,
    talk ? pulse * abs(sin(age * 13)) : 0,
  );
  magicPose(p, dt);
  p.mood.set(0, 0);
  if (p.wideEyes) p.wideEyes.value = 0;
  if (partOfDuet(p)) duetPose(p);
  else if (!show) {
    if (zone === "cheer" || zone === "hello") p.mood.y = envelope(age, 1.66);
    if (zone === "horn" || zone === "tail")
      p.mood.x = envelope(age - 0.19, 0.86, 0.19);
    if (p.id === "fish" && zone === "cheer") {
      p.tail.rotation.y += 0.45 * sin(age * 16) * pulse;
      p.arms[0].rotation.z -= 0.51 * pulse;
      p.arms[1].rotation.z += 0.51 * pulse;
    }
  }
  if (p.wideEyes) {
    // Let the eyes open before the gold glint. A question or a poke can
    // show the whole blue iris without triggering the star expression.
    if (!show && !partOfDuet(p)) {
      const startled = zone === "question" || zone === "surprise";
      p.wideEyes.value = startled
        ? ramp(0, 0.145, age) * ramp(2.05, 1.55, age)
        : p.mood.y;
      if (startled)
        p.expression.y = max(p.expression.y, 0.33 * p.wideEyes.value);
      p.mood.y *= ramp(0.49, 0.81, age);
    }
    // Ease a short glance back to centre as she begins speaking.
    const look = ramp(0.63, 0.88, sin(t * 1.32)) * (1 - p.wideEyes.value);
    const ease = 1 - Math.exp(-dt * 12);
    p.gaze.x = mix(
      p.gaze.x,
      thought ? -0.12 : talk ? 0 : 0.11 * look * sin(t * 0.54),
      ease,
    );
    p.gaze.y = mix(p.gaze.y, thought ? 0.09 : -0.04 * look, ease);
    p.head.rotation.x -= 0.048 * p.wideEyes.value;
    p.eyeLight.value = max(p.eyeLight.value, p.wideEyes.value);
  } else faceAct(p, t, age, dt, thought, talk);
  if (p.mood.x > 0.01 && p.expression.x < 0.8 && p.lidBacking) {
    // Narrow the seam patch to the closed eye only.
    p.lidBacking.visible = p.mood.x > 0.8;
    p.lidBacking.scale.x = 0.057;
    p.lidBacking.position.x = -p.span;
  } else if (p.lidBacking) {
    p.lidBacking.scale.x = 0.122;
    p.lidBacking.position.x = 0;
  }
  p.shadow.position.y = steps
    ? Math.ceil(clamp((p.pos.x - A) / step, 0, N)) * high - p.pos.y + 0.012
    : 0.04;
  p.shadow.material.opacity = steps ? 0.19 : 0.51 - bob;
  p.marker.visible = !show && time - p.mark < 1.6;
  p.marker.scale.setScalar(0.9 + 0.22 * sin(time * 9));
}
function pause(on) {
  requestDraw();
  paused = on;
  $("pause").classList.toggle("on", on);
  $("pause").setAttribute("aria-pressed", String(on));
}
function choose(p, follow = false) {
  requestDraw();
  selected = p;
  for (const q of people) {
    q.button.classList.toggle("on", q === p);
    q.button.setAttribute("aria-pressed", String(q === p));
  }

  if (follow) view("follow");
}
function say(p, line, dur = 2.45) {
  p.line = line;
  p.until = time + dur;
}
function react(p, zone, line = "", talking = false) {
  p.reaction = { zone, at: time, talking };
  if (talking) {
    endShow();
    p.until = 0;
    p.warpTo = null;
    p.poked = -20;
    if (duet || flight?.gag) stopPlay();
    // A real reply may launch a little solo plane, never a scripted group skit.
    if (p.id === "claude" && !flight && time - p.lastPlane > 32) {
      sendPlane(false);
      p.lastPlane = time;
    }
  }
  if (line) say(p, line);
}
function touch(p, zone) {
  endShow();
  stopPlay();
  choose(p);
  pause(false);
  p.streak = time - p.poked < 2 ? p.streak + 1 : 1;
  p.poked = time;
  if (p.id === "fish") {
    p.swam = time;
    if (zone === "cheek" && p.clicks % 2 === 0) zone = "surprise";
  }
  if (
    p.id === "grok" &&
    p.clicks % 3 === 2 &&
    !onSteps(p.pos) &&
    stairsOwner !== p
  ) {
    const dest = spots.find(
      (d) =>
        d.point.y === p.pos.y &&
        p.pos.distanceTo(d.point) > 1.04 &&
        p.pos.distanceTo(d.point) < 2.4 &&
        clear(p.pos, d.point) &&
        people.every(
          (q) => q === p || q.pos.distanceTo(d.point) > personalSpace,
        ),
    );
    if (dest) {
      p.warpAt = time;
      p.warpTo = dest.point;
    }
  }
  react(p, zone, p.lines[p.clicks++ % p.lines.length]);
  if (port) port.postMessage({ chat: p.id });
}
function guide(d) {
  endShow();
  stopPlay();
  if (invited === selected) invited = null;
  if (
    d.point.y === H &&
    selected.pos.y === 0 &&
    ((stairsOwner && stairsOwner !== selected) ||
      people.some((q) => q !== selected && q.dest.point.y === H))
  ) {
    invited = selected;
    selected.wait = 0;
    pause(false);
    say(selected, "等楼梯空了我就上去～");
    for (const q of people) if (q.pos.y === H) q.wait = 0;
    return;
  }
  if (!depart(selected, d, true)) {
    if (d.point.y === H && selected.pos.y === 0) {
      invited = selected;
      selected.wait = 0;
      pause(false);
      say(selected, "等我绕一下～");
      return;
    }
    const alternatives = spots
      .filter((s) => s.point.y === d.point.y)
      .sort(
        (a, b) => a.point.distanceTo(d.point) - b.point.distanceTo(d.point),
      );
    for (const s of alternatives)
      if (depart(selected, { ...s, call: d.call }, true)) return;
    pause(false);
    say(selected, "借过一下，让我找找路～");
  }
}
function switchFloor() {
  if (invited === selected) {
    invited = null;
    requestDraw();
    return;
  }
  guide(selected.dest.point.y === 0 ? spots[1] : spots[0]);
}
const center = V(),
  offset = V();
function view(k) {
  endShow();
  requestDraw();
  mode = k;
  yaw = 0;
  pitch = 0;
  zoom = 1;
  for (const name of ["follow", "wide"])
    $(name).classList.toggle("on", k === name);
}
function frame(dt, snap) {
  if (show && duet) {
    const t = time - show.at;
    const close = envelope(t - 2.18, 4.96, 1.42);
    center.set(0.082 * sin(t), 1.06, 2.36);
    offset.set(
      0.16 * sin(t * 0.64),
      0.62,
      max(3.91, 5.12 / camera.aspect) * (1 - 0.045 * close),
    );
    camera.position.copy(center).add(offset);
    camera.lookAt(center);
    camera.updateMatrixWorld();
    return;
  }
  if (show) {
    const t = time - show.at,
      close = envelope(t - 4.57, 3.69, 0.96),
      angle = 0.11 * sin(0.5 * t);
    center.set(0.12 + close * 1.12, 1.04 - 0.14 * close, 1.96 + close * 0.16);
    offset.set(
      angle,
      1.13 - close * 0.54,
      max(5.15, 9.64 / camera.aspect) * (1 - 0.51 * close),
    );
    camera.position.copy(center).add(offset);
    camera.lookAt(center);
    camera.updateMatrixWorld();
    return;
  }
  const wide = mode === "wide",
    pos = selected.pos;
  const angle = yaw + (wide ? 0 : clamp(-pos.x * 0.124, -0.48, 0.48) - 0.062);
  const inc = clamp(
    (wide ? 0.182 : 0.224 + pos.y * 0.015 - pos.z * 0.033) + pitch,
    0.06,
    0.76,
  );
  const dist =
    (wide
      ? max(13.35, 19.1 / camera.aspect)
      : max(4.61, 3.35 / camera.aspect)) / zoom;
  const aim = wide ? V(0, 2.29, 0) : pos.clone().add(V(0, 0.738, 0));
  center.lerp(aim, snap ? 1 : 1 - Math.exp(-dt * 7.8));
  offset.lerp(
    V(sin(angle) * cos(inc), sin(inc), cos(angle) * cos(inc)).multiplyScalar(
      dist,
    ),
    snap ? 1 : 1 - Math.exp(-dt * 5.8),
  );
  camera.position.copy(center).add(offset);
  camera.lookAt(center);
  camera.updateMatrixWorld();
}
const ray = new T.Raycaster();
function tap(x, y) {
  ray.setFromCamera(
    new T.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2),
    camera,
  );
  let best = Infinity,
    who,
    zone;
  for (const p of people) {
    if (!p.body.visible) continue;
    const probe = ray.ray
      .clone()
      .applyMatrix4(p.rig.matrixWorld.clone().invert());
    for (const [key, c, r] of [
      ["cheek", V(p.center, 0.61, 0), 0.246],
      ["hello", V(0, 0.32, 0), 0.249],
      ["horn", V(0, 0.796, 0), 0.153],
      ["tail", V(p.id === "gpt" ? -0.28 : 0.26, 0.221, 0), 0.115],
    ]) {
      const hit = probe.intersectSphere(new T.Sphere(c, r), V());
      if (!hit) continue;
      const d = p.rig.localToWorld(hit).distanceTo(camera.position);
      if (d < best) {
        who = p;
        zone = key;
        best = d;
      }
    }
  }
  if (who) {
    touch(who, zone);
    return;
  }
  if (show) {
    endShow();
    return;
  }
  const r = ray.ray;
  if (r.direction.y >= -0.001) return;
  const project = (y) => r.at((y - r.origin.y) / r.direction.y, V());
  const up = project(H),
    down = project(0);
  if (
    camera.position.y > H &&
    up.x >= L &&
    up.x <= 5.8 &&
    up.z < 1.1 &&
    up.z >= -3.4
  ) {
    up.y = H;
    guide({ point: nearest(up), name: "卧室" });
    return;
  }
  const stair = r.intersectPlane(
    new T.Plane(V(-high / step, 1, 0), (A * high) / step),
    V(),
  );
  if (stair && stair.x > A && stair.x < L && abs(stair.z - Z) < 0.72) {
    switchFloor();
    return;
  }
  if (abs(down.x) < 5.8 && abs(down.z) < 3.48) {
    down.y = 0;
    guide({ point: nearest(down), name: "客厅" });
  }
}
$("reset").onclick = () => view(mode);
$("wide").onclick = () => view("wide");
$("follow").onclick = () => view("follow");
$("pause").onclick = () => pause(!paused);
$("floor").onclick = switchFloor;
$("call").onclick = () => {
  view("follow");
  guide({ ...spots[0], call: true });
};
$("light").onclick = () => {
  requestDraw();
  evening = !evening;
  $("light").classList.toggle("on", evening);
  if (paused) {
    dusk = Number(evening);
    lighting();
    seaUpdate();
  }
};
canvas.onpointerdown = (e) => {
  drag = { x: e.clientX, y: e.clientY, yaw, pitch, id: e.pointerId };
  canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove = (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x,
    dy = e.clientY - drag.y;
  requestDraw();
  if (hypot(dx, dy) > 6) endShow();
  yaw = clamp(drag.yaw - dx * 0.006, -1.05, 1.05);
  pitch = clamp(drag.pitch + dy * 0.004, -0.195, 0.43);
};
canvas.onpointerup = (e) => {
  if (
    drag &&
    e.pointerId === drag.id &&
    hypot(e.clientX - drag.x, e.clientY - drag.y) < 6
  )
    tap(e.clientX, e.clientY);
  drag = null;
};
canvas.onpointercancel = () => (drag = null);
canvas.onwheel = (e) => {
  endShow();
  e.preventDefault();
  requestDraw();
  zoom = clamp(
    zoom * Math.exp(-e.deltaY * 0.0012),
    0.69,
    mode === "follow" ? 1.91 : 2.46,
  );
};
addEventListener("keydown", (e) => {
  if (e.key === "Escape") view("wide");
  if (e.code === "Space" && e.target === document.body) {
    e.preventDefault();
    pause(!paused);
  }
});
function overlay() {
  const hint = $("hint");
  if (hint.hidden !== time > 4.4) hint.hidden = time > 4.4;
  const p = selected,
    level = onSteps(p.pos) ? "楼梯" : p.pos.y === H ? "二楼" : "一楼";
  const text = show
    ? "小剧场 · " + plays[show.key].title
    : p.label +
      " · " +
      (paused
        ? "休息中"
        : p.reaction?.talking
          ? "说话中"
          : p.thinking
            ? "思考中"
            : level);
  if ($("status").textContent !== text) $("status").textContent = text;
  const floor =
    invited === p ? "取消上楼" : p.dest.point.y === 0 ? "去楼上" : "去楼下";
  if ($("floor").lastElementChild.textContent !== floor)
    $("floor").lastElementChild.textContent = floor;
  for (const q of people) {
    const line =
      showLine(q) ||
      (show
        ? ""
        : q.until > time
          ? q.line
          : q.reaction?.talking
            ? q.label + "  ♪"
            : q.thinking
              ? "•••"
              : "");
    const state = q.reaction?.talking
      ? "speaking"
      : q.thinking
        ? "thinking"
        : "";
    if (q.button.dataset.state !== state) q.button.dataset.state = state;
    const el = q.bubble;
    if (!line) {
      if (!el.hidden) el.hidden = true;
      continue;
    }
    const v = q.pos
      .clone()
      .add(
        V(
          0,
          q.size +
            q.rig.position.y +
            (q.id === "gem" && q.thinking ? 0.26 : 0.055),
          0,
        ),
      )
      .project(camera);
    const hidden = abs(v.x) > 1 || v.z > 1 || v.z < -1 || v.y < -1;
    if (el.hidden !== hidden) el.hidden = hidden;
    if (hidden) continue;
    if (el.textContent !== line) el.textContent = line;
    el.style.left =
      clamp(((v.x + 1) * innerWidth) / 2, 97, innerWidth - 97) + "px";
    el.style.top = max(50, ((1 - v.y) * innerHeight) / 2) + "px";
  }
}
function tick(delta, snap = false, draw = true) {
  if (!paused) {
    let left = delta;
    do {
      const dt = min(0.033, left);
      time += dt;
      directScene();
      for (const p of people) animate(p, dt);
      left -= dt;
    } while (left > 0.00001);
    dusk = mix(dusk, Number(evening), 1 - Math.exp(-delta * 2.8));
    lighting();
    seaUpdate();
  }
  frame(delta, snap);
  if (draw) {
    drawCharms();
    overlay();
    R.render(scene, camera);
  }
}
function resident(g, c, i) {
  const body = group(scene),
    rig = group(body),
    dest = spots[i];
  const p = {
    ...c,
    ...bind(g.scene.children[0], c),
    index: i,
    body,
    rig,
    dest,
    pos: body.position,
    wait: [4.7, 2.1, 3.4, 0.72, 2.95][i],
    route: [],
    offset: i * 1.524,
    blinkAt: [1.26, 2.34, 0.68, 3.08, 1.83][i],
    turn: -dest.point.x * 0.078,
    walk: 0,
    stride: 0,
    thinking: false,
    lastPlane: -40,
    fx: { think: 0 },
    poked: -20,
    streak: 0,
    warpAt: -20,
    swam: -9,
    huntAt: 17,
    sit: 0,
    restAt: -12,
    clicks: 0,
    mark: -20,
    shadow: shade(body, 0, 0.04, 0, 1.56, 1.17, 0.52),
    marker: tor(scene, flat(c.color), 0, 0, 0, 0.28, 0.021),
  };
  p.pos.copy(dest.point);
  rig.scale.setScalar(c.size);
  rig.add(p.skin);
  face(p);
  p.bubble = document.createElement("div");
  p.bubble.className = "bubble glass";
  p.bubble.hidden = true;
  document.body.append(p.bubble);
  p.button = document.createElement("button");
  p.button.textContent = p.label;
  p.button.title = "跟拍" + p.label;
  p.button.onclick = () => choose(p, true);
  $("people").append(p.button);
  return p;
}
// The scene never receives prompts, message text, provider settings or credentials.
addEventListener("message", (event) => {
  if (
    parent === window ||
    event.source !== parent ||
    event.data !== "pub:room" ||
    port ||
    !event.ports[0]
  )
    return;
  port = event.ports[0];
  port.onmessage = ({ data }) => {
    requestDraw();
    if (data === "reset") {
      endShow();
      stopPlay();
      for (const p of people) {
        p.thinking = false;
        if (p.reaction?.talking) p.reaction = null;
      }
      return;
    }
    const p = people.find((q) => q.id === data?.id);
    if (!p) return;
    if (data.cue === "offline") say(p, "还没接入聊天，先陪我玩吧。");
    else if (data.cue === "thinking" || data.cue === "quiet") {
      p.thinking = data.cue === "thinking";
      if (p.thinking && !show && (duet || flight?.gag)) stopPlay();
    } else if (["reply", "cheer", "question"].includes(data.cue) && !paused)
      react(p, data.cue, "", true);
  };
  if (selected) port.postMessage("ready");
});
async function start() {
  const loader = new GLTFLoader(),
    payload = MODEL_B64;
  for (const [i, c] of cast.entries()) {
    $("load").textContent = "正在搬家 · " + (i + 1) + " / " + cast.length;
    const binary = atob(payload[i]),
      bytes = new Uint8Array(binary.length);
    for (let j = 0; j < bytes.length; j++) bytes[j] = binary.charCodeAt(j);
    payload[i] = null;
    const g = await loader.parseAsync(bytes.buffer, "");
    people.push(resident(g, c, i));
  }
  choose(people[0]);
  view("wide");
  tick(0.016, true);
  $("load").hidden = true;
  port?.postMessage("ready");
  lastFrame = performance.now();
  requestDraw();
}
start().catch((e) => {
  console.error(e);
  $("load").textContent = "模型加载失败，请检查公寓资源。";
  port?.postMessage("failed");
});
