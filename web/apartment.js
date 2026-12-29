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
let dirty = true;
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
  dirty = true;
  R.setPixelRatio(
    min(devicePixelRatio, 1.5, Math.sqrt(2350000 / (innerWidth * innerHeight))),
  );
  R.setSize(innerWidth, innerHeight);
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
const cast = [
  {
    id: "gpt",
    label: "龙娘",
    color: 0xc9a9eb,
    size: 1.62,
    center: 0.029,
    eye: 0.611,
    span: 0.083,
    pace: 1.02,
    lines: ["……你也要喝？", "别晃。满的。", "我在听。杯子也是。"],
  },
  {
    id: "gem",
    label: "Gemini",
    color: 0xa88bef,
    size: 1.56,
    center: -0.006,
    eye: 0.627,
    span: 0.071,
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
    span: 0.076,
    pace: 1.05,
    lines: [
      "你闻到饭香了吗？",
      "海是我的，沙发也是。",
      "等下，我尾巴还没跟上。",
    ],
  },
  {
    id: "grok",
    label: "Grok",
    color: 0xffbd79,
    size: 1.58,
    center: -0.01,
    eye: 0.598,
    span: 0.071,
    pace: 1.52,
    lines: ["谁把我小饼干吃了？", "我数到三，一起跳！", "嘿，被你抓住啦！"],
  },
  {
    id: "claude",
    label: "Claude",
    color: 0xff926a,
    size: 1.57,
    center: 0.004,
    eye: 0.67,
    span: 0.084,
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
  skin.frustumCulled = false;
  return { skin, trunk, head, curl, tail, cup, feet, arms, ears };
}
function face(p) {
  const m = p.skin.material,
    emote = { value: new T.Vector3() },
    eyes = { value: V(p.center, p.eye, p.span) };
  p.expression = emote.value;
  m.onBeforeCompile = (s) => {
    s.uniforms.expression = emote;
    s.uniforms.eyes = eyes;
    s.uniforms.tint = { value: new T.Color(p.color) };
    s.vertexShader =
      "varying vec3 rest;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nrest=position;",
      );
    s.fragmentShader =
      "varying vec3 rest; uniform vec3 eyes,expression,tint;\n" +
      s.fragmentShader
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
   float gap=length(diffuseColor.rg-diffuseColor.gb);
   float blank=(1.-smoothstep(.006,.065,gap))*(1.-smoothstep(.035,.13,abs(diffuseColor.r-.216)));
   diffuseColor.rgb=mix(diffuseColor.rgb,tint,blank);
  `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
   outgoingLight=mix(outgoingLight,diffuseColor.rgb,.43);
   float a=abs(rest.x-eyes.x);
   float side=(a-eyes.z)/.068;
   float h=rest.y-eyes.y;
   float front=smoothstep(.07,.14,rest.z);
   float skin=front*(1.-smoothstep(.78,1.06,length(vec2(side,h/.052))));
   float lash=(1.-smoothstep(.002,.004,abs(h-.005+.014*side*side)))*(1.-smoothstep(.59,.83,abs(side)));
   outgoingLight=mix(outgoingLight,mix(vec3(.98,.733,.706),vec3(.072,.025,.097),lash),skin*expression.x);
   outgoingLight=mix(outgoingLight,vec3(1.,.18,.25),.51*expression.y*front*(1.-smoothstep(.005,.036,length(vec2(a-.099,h+.052)))));
   float lip=length(vec2((rest.x-eyes.x)*1.18,h+.058));
   outgoingLight=mix(outgoingLight,vec3(.52,.11,.13),expression.z*front*(1.-smoothstep(.011,.016,lip)));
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
function animate(p, dt) {
  if (p.reaction && time - p.reaction.at > 2.75) p.reaction = null;
  travel(p, dt);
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
  const blink =
    1 - ramp(0.038, 0.123, abs(((t + 0.1) % (3.1 + 0.18 * p.index)) - 1.45));
  p.expression.set(
    max(blink, cozy ? ramp(0.15, 0.38, pulse) : 0),
    cozy ? pulse : 0,
    talk ? pulse * abs(sin(age * 13)) : 0,
  );
  p.shadow.position.y = steps
    ? Math.ceil(clamp((p.pos.x - A) / step, 0, N)) * high - p.pos.y + 0.012
    : 0.04;
  p.shadow.material.opacity = steps ? 0.19 : 0.51 - bob;
  p.marker.visible = time - p.mark < 1.6;
  p.marker.scale.setScalar(0.9 + 0.22 * sin(time * 9));
}
function pause(on) {
  dirty = true;
  paused = on;
  $("pause").classList.toggle("on", on);
  $("pause").setAttribute("aria-pressed", String(on));
}
function choose(p, follow = false) {
  dirty = true;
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
  if (talking) p.until = 0;
  if (line) say(p, line);
}
function touch(p, zone) {
  choose(p);
  pause(false);
  react(p, zone, p.lines[p.clicks++ % p.lines.length]);
  if (port) port.postMessage({ chat: p.id });
}
function guide(d) {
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
    dirty = true;
    return;
  }
  guide(selected.dest.point.y === 0 ? spots[1] : spots[0]);
}
const center = V(),
  offset = V();
function view(k) {
  dirty = true;
  mode = k;
  yaw = 0;
  pitch = 0;
  zoom = 1;
  for (const name of ["follow", "wide"])
    $(name).classList.toggle("on", k === name);
}
function frame(dt, snap) {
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
  dirty = true;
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
  dirty = true;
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
  e.preventDefault();
  dirty = true;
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
  $("hint").hidden = time > 4.4;
  const p = selected,
    level = onSteps(p.pos) ? "楼梯" : p.pos.y === H ? "二楼" : "一楼";
  const text =
    p.label +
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
      q.until > time
        ? q.line
        : q.reaction?.talking
          ? q.label + "  ♪"
          : q.thinking
            ? "•••"
            : "";
    const state = q.reaction?.talking
      ? "speaking"
      : q.thinking
        ? "thinking"
        : "";
    if (q.button.dataset.state !== state) q.button.dataset.state = state;
    const el = q.bubble;
    if (!line) {
      el.hidden = true;
      continue;
    }
    const v = q.pos
      .clone()
      .add(V(0, q.size + q.rig.position.y + 0.055, 0))
      .project(camera);
    el.hidden = abs(v.x) > 1 || v.z > 1 || v.z < -1 || v.y < -1;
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
      for (const p of people) animate(p, dt);
      left -= dt;
    } while (left > 0.00001);
    dusk = mix(dusk, Number(evening), 1 - Math.exp(-delta * 2.8));
    lighting();
    seaUpdate();
  }
  frame(delta, snap);
  if (draw) {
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
    turn: -dest.point.x * 0.078,
    walk: 0,
    stride: 0,
    thinking: false,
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
    dirty = true;
    if (data === "reset") {
      for (const p of people) {
        p.thinking = false;
        if (p.reaction?.talking) p.reaction = null;
      }
      return;
    }
    const p = people.find((q) => q.id === data?.id);
    if (!p) return;
    if (data.cue === "offline") say(p, "还没接入聊天，先陪我玩吧。");
    else if (data.cue === "thinking" || data.cue === "quiet")
      p.thinking = data.cue === "thinking";
    else if (["reply", "cheer", "question"].includes(data.cue) && !paused)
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
  let last = performance.now();
  function loop(stamp) {
    if (!document.hidden && (!paused || dirty) && stamp - last >= 1000 / 32) {
      tick(clamp((stamp - last) / 1000, 0, 0.115), paused);
      last = stamp;
      dirty = false;
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}
start().catch((e) => {
  console.error(e);
  $("load").textContent = "模型加载失败，请检查公寓资源。";
  port?.postMessage("failed");
});
