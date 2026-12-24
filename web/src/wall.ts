/** A wall of flip shutters: yellow on one side, black on the other. Each tile is a small spring. */
import { BoxGeometry, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, PerspectiveCamera, Scene, ShaderMaterial, WebGLRenderer } from "three";

type Draw = (c: CanvasRenderingContext2D) => void;
/** Glyphs are drawn in a 100x100 box. `dark` scenes start from a black wall and draw in yellow. */
const SCENES: { dark: boolean; draw: Draw }[] = [
  { dark: false, draw: (c) => zMark(c, 50, 50, 1.12) },
  { dark: false, draw: (c) => { disc(c, 50, 50, 50); cut(c, () => { ring(c, 50, 50, 43, 2.6); zMark(c, 50, 50, .62); }); } },
  { dark: true, draw: (c) => {
    round(c, 2, 20, 96, 64, 9);
    cut(c, () => { c.fillRect(2, 32, 82, 3.4); round(c, 62, 45, 40, 19, 6); });
    disc(c, 74, 54.5, 4.6);
  } },
  { dark: true, draw: (c) => {
    [[12, .42], [42, .7], [72, .26]].forEach(([y, v]) => {
      c.fillRect(0, y + 6, 100, 4); round(c, 0, y, 100 * v, 16, 2); c.fillRect(100 * v + 3, y - 7, 5, 30);
    });
  } },
  { dark: true, draw: (c) => {
    disc(c, 50, 50, 50);
    cut(c, () => { c.lineWidth = 13; c.lineJoin = "miter"; c.beginPath(); c.moveTo(24, 52); c.lineTo(43, 70); c.lineTo(77, 33); c.stroke(); });
  } },
];
function disc(c: CanvasRenderingContext2D, x: number, y: number, r: number) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
function ring(c: CanvasRenderingContext2D, x: number, y: number, r: number, w: number) { c.lineWidth = w; c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); }
function round(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  // Not c.roundRect: Safari only has it from iOS 16.
  c.beginPath(); c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r);
  c.closePath(); c.fill();
}
function cut(c: CanvasRenderingContext2D, f: () => void) { c.globalCompositeOperation = "destination-out"; f(); c.globalCompositeOperation = "source-over"; }
function zMark(c: CanvasRenderingContext2D, x: number, y: number, s: number) {
  c.save(); c.translate(x, y); c.scale(s, s);
  c.beginPath();
  [[-27, -33], [27, -33], [27, -20], [-7, 20], [27, 20], [27, 33], [-27, 33], [-27, 20], [7, -20], [-27, -20]].forEach(([a, b], i) => (i ? c.lineTo(a, b) : c.moveTo(a, b)));
  c.fill(); c.fillRect(-6, -46, 12, 14); c.fillRect(-6, 32, 12, 14); c.restore();
}

const vertexShader = `
attribute float flip; varying vec3 vN; varying float vSide; varying vec2 vUv2;
void main(){
  float c=cos(flip), s=sin(flip); mat3 r=mat3(1.,0.,0., 0.,c,s, 0.,-s,c);
  vN=r*normal; vSide=normal.z; vUv2=uv;
  vec4 p=instanceMatrix*vec4(0.,0.,0.,1.);
  gl_Position=projectionMatrix*viewMatrix*vec4(p.xyz+r*(position*vec3(instanceMatrix[0][0],instanceMatrix[1][1],instanceMatrix[2][2])),1.);
}`;
const fragmentShader = `
uniform vec3 yellow, black; varying vec3 vN; varying float vSide; varying vec2 vUv2;
void main(){
  vec3 n=normalize(vN);
  bool front=vSide>.5, back=vSide<-.5;
  vec3 base=front?yellow:(back?black:yellow*.42);
  float tilt=1.-abs(n.z), up=n.y*sign(n.z);
  vec3 col=base*(1.+up*(front?.42:.2));
  float glint=pow(max(0.,dot(n,normalize(vec3(-.25,.62,.72)))),26.)*smoothstep(.03,.3,tilt);
  col+=(front?vec3(1.,.9,.62)*.5:vec3(1.,.74,.2)*.6)*glint;
  gl_FragColor=vec4(col,1.);
  #include <colorspace_fragment>
}`;

export function startWall(stage: HTMLElement, canvas: HTMLCanvasElement) {
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  const scene = new Scene(), camera = new PerspectiveCamera(32, 1, 10, 6000);
  const light = new Color("#cf9612"), dark = new Color("#000000"), ground = light.clone();
  scene.background = ground;
  const material = new ShaderMaterial({ vertexShader, fragmentShader, uniforms: { yellow: { value: new Color("#f4b728") }, black: { value: new Color("#0e0c08") } } });
  let mesh: InstancedMesh | undefined, flips: InstancedBufferAttribute;
  let cols = 0, rows = 0, size = 0, W = 0, H = 0, current = 0, frame = 0, last = 0, clock = 0, visible = true;
  let pos = new Float32Array(), vel = new Float32Array(), aim = new Float32Array(), due = new Float32Array(), show = new Float32Array();
  let masks: Uint8Array[] = [], centre = [0, 0];
  const pointer = { x: -1e4, y: -1e4, tx: 0, ty: 0, cx: 0, cy: 0 };

  function mask(s: (typeof SCENES)[number]) {
    const k = 4, el = document.createElement("canvas"); el.width = cols * k; el.height = rows * k;
    const c = el.getContext("2d", { willReadFrequently: true })!;
    const portrait = W < 821, box = portrait ? Math.min(W * .74, H * .37) : Math.min(W * .4, H * .7);
    const cx = portrait ? W * .5 : W * .74, cy = portrait ? H * .29 : H * .52;
    centre = [cx / size, cy / size];
    c.setTransform(k / size * box / 100, 0, 0, k / size * box / 100, (cx - box / 2) / size * k, (cy - box / 2) / size * k);
    s.draw(c);
    const d = c.getImageData(0, 0, el.width, el.height).data, out = new Uint8Array(cols * rows);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      let a = 0;
      for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) a += d[((y * k + j) * el.width + x * k + i) * 4 + 3];
      const on = a > k * k * 127;
      out[y * cols + x] = on !== s.dark ? 1 : 0; // 1 is black
    }
    return out;
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h || (w === W && h === H)) return;
    // Phone toolbars sliding in and out change the height. Rebuilding then would cut a flip short.
    if (w === W && w < 821 && Math.abs(h - H) < 160) return;
    W = w; H = h;
    size = Math.max(W < 821 ? 9 : 13, Math.sqrt((W * H) / 7200));
    cols = Math.ceil(W / size) + 4; rows = Math.ceil(H / size) + 4;
    const n = cols * rows;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(W, H, false);
    camera.aspect = W / H; camera.updateProjectionMatrix();
    masks = SCENES.map(mask);
    pos = new Float32Array(n); vel = new Float32Array(n); aim = new Float32Array(n); due = new Float32Array(n); show = new Float32Array(n);
    for (let i = 0; i < n; i++) pos[i] = aim[i] = masks[current][i] * Math.PI;
    if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); mesh.dispose(); }
    const geo = new BoxGeometry(1, 1, 1);
    flips = new InstancedBufferAttribute(show, 1).setUsage(DynamicDrawUsage); geo.setAttribute("flip", flips);
    mesh = new InstancedMesh(geo, material, n); mesh.frustumCulled = false;
    const m = new Matrix4();
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      m.makeScale(size * .955, size * .955, size * .12).setPosition((x + .5) * size - W / 2, H / 2 - (y + .5) * size, 0);
      mesh.setMatrixAt(y * cols + x, m);
    }
    scene.add(mesh); draw(0);
  }

  function setScene(i: number) {
    if (i === current) return;
    if (!cols) { current = i; return; }
    if (still.matches) { fadeTo(i); return; }
    current = i;
    const max = Math.hypot(cols, rows);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const n = y * cols + x;
      due[n] = clock + (Math.hypot(x - centre[0], y - centre[1]) / max) * .75 + Math.random() * .07;
    }
  }

  /** Reduce Motion: no flipping, but still a soft cross-fade from the old picture to the new one. */
  const old = document.createElement("canvas");
  old.style.cssText = "position:absolute;inset:0;opacity:0;pointer-events:none";
  canvas.after(old);
  function fadeTo(i: number) {
    draw(0);
    old.width = canvas.width; old.height = canvas.height;
    old.getContext("2d")!.drawImage(canvas, 0, 0);
    old.getAnimations?.().forEach((a) => a.cancel());
    old.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 700, easing: "ease-in-out" });
    current = i;
    for (let n = 0; n < pos.length; n++) { pos[n] = aim[n] = masks[i][n] * Math.PI; vel[n] = 0; }
    draw(0);
  }

  function draw(dt: number) {
    const target = SCENES[current].dark ? dark : light;
    ground.lerp(target, still.matches ? 1 : 1 - Math.exp(-dt * 5));
    pointer.cx += (pointer.tx - pointer.cx) * Math.min(1, dt * 3); pointer.cy += (pointer.ty - pointer.cy) * Math.min(1, dt * 3);
    const dist = H / 2 / Math.tan((camera.fov * Math.PI) / 360);
    camera.position.set(pointer.cx * W * .035, pointer.cy * H * .035, dist * .985); camera.lookAt(0, 0, 0);
    const reach = Math.min(150, W * .16), steps = Math.max(1, Math.ceil(dt / .017)), h = dt / steps;
    for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < cols; x++, i++) {
      if (clock >= due[i]) aim[i] = masks[current][i] * Math.PI;
      for (let s = 0; s < steps; s++) { vel[i] += ((aim[i] - pos[i]) * 95 - vel[i] * 13) * h; pos[i] += vel[i] * h; }
      let tilt = 0;
      if (!still.matches) {
        const px = (x + .5) * size - pointer.x, py = (y + .5) * size - pointer.y, q = px * px + py * py;
        if (q < reach * reach) { const f = 1 - Math.sqrt(q) / reach; tilt = f * f * (3 - 2 * f) * 1.05; }
        const wave = Math.sin(x * .085 + y * .05 - clock * .75); if (wave > .93) tilt += (wave - .93) * 3.2;
      }
      show[i] = pos[i] - tilt;
    }
    if (flips) flips.needsUpdate = true;
    renderer.render(scene, camera);
  }

  function tick(now: number) {
    frame = 0; const dt = Math.min(.1, (now - last) / 1000 || .016); last = now; clock += dt;
    draw(dt); run();
  }
  function run() { if (!frame && visible && !document.hidden && !still.matches) frame = requestAnimationFrame(tick); }

  new ResizeObserver(() => { resize(); run(); }).observe(canvas);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; run(); }).observe(stage);
  document.addEventListener("visibilitychange", run); canvas.addEventListener("webglcontextrestored", () => { draw(0); run(); }); still.addEventListener("change", run);
  stage.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    const b = canvas.getBoundingClientRect(); pointer.x = e.clientX - b.left; pointer.y = e.clientY - b.top;
    pointer.tx = pointer.x / b.width - .5; pointer.ty = .5 - pointer.y / b.height;
  });
  stage.addEventListener("pointerleave", () => { pointer.x = pointer.y = -1e4; pointer.tx = pointer.ty = 0; });
  resize(); run();
  return { setScene, isDark: (i: number) => SCENES[i].dark };
}
export const darkScenes = SCENES.map((s) => s.dark);
