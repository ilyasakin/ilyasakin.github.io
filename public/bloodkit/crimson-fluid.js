/**
 * Reusable WebGL2 raymarched viscous dark-crimson fluid hero backdrop.
 * Zero dependencies, 60 FPS, mouse-reactive Fresnel subsurface crimson liquid
 * on matte obsidian (#070608) — adapted for bloodkit playground header with
 * prefers-reduced-motion support, pause/resume control, visibility throttling,
 * and silent fallback when WebGL2 is unavailable.
 */
const VERT = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;

uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
        mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
        mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
    f.z);
}

float map(vec3 p) {
  float t = u_time * 0.65;
  vec2 m = (u_mouse - 0.5) * vec2(2.6, 1.6);

  // Sculptural metaball core + flowing crimson drops
  float d = 1e5;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    vec3 c = vec3(
      sin(t * (0.7 + fi * 0.13) + fi * 1.9) * 1.15,
      cos(t * (0.55 + fi * 0.11) + fi * 2.4) * 0.65,
      sin(t * (0.45 + fi * 0.17) + fi * 1.1) * 0.55
    );
    float r = 0.42 + 0.14 * sin(t + fi * 2.1);
    d = smin(d, length(p - c) - r, 0.55);
  }
  // Mouse-pulled droplet
  d = smin(d, length(p - vec3(m.x, m.y, 0.25)) - 0.36, 0.55);

  // Viscous surface ripples
  float n = noise(p * 2.4 + vec3(0.0, t * 0.5, t * 0.35));
  float n2 = noise(p * 5.2 - vec3(t * 0.4, 0.0, t * 0.2));
  d += (n * 0.11 + n2 * 0.035) - 0.06;
  return d;
}

vec3 calcNormal(vec3 p) {
  vec2 e = vec2(0.0025, 0.0);
  return normalize(vec3(
    map(p + e.xyy) - map(p - e.xyy),
    map(p + e.yxy) - map(p - e.yxy),
    map(p + e.yyx) - map(p - e.yyx)
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_res) / min(u_res.x, u_res.y);
  vec3 ro = vec3(0.0, 0.0, 3.2);
  vec3 rd = normalize(vec3(uv, -1.65));

  // Matte obsidian backdrop with subtle radial crimson ambient glow
  vec3 bg = vec3(0.027, 0.022, 0.028) + vec3(0.09, 0.006, 0.012) * exp(-length(uv) * 2.1);

  float t = 0.0;
  float hit = -1.0;
  for (int i = 0; i < 72; i++) {
    vec3 p = ro + rd * t;
    float d = map(p);
    if (d < 0.002) { hit = t; break; }
    if (t > 7.0) break;
    t += d * 0.85;
  }

  vec3 col = bg;
  if (hit > 0.0) {
    vec3 p = ro + rd * hit;
    vec3 n = calcNormal(p);
    vec3 v = -rd;

    // Two studio key lights + crimson rim light
    vec3 l1 = normalize(vec3(1.8, 2.2, 2.0));
    vec3 l2 = normalize(vec3(-2.4, -0.8, 1.4));
    vec3 l3 = normalize(vec3(0.2, 2.6, -1.8));

    float diff1 = max(dot(n, l1), 0.0);
    float diff2 = max(dot(n, l2), 0.0);
    float spec1 = pow(max(dot(reflect(-l1, n), v), 0.0), 96.0);
    float spec2 = pow(max(dot(reflect(-l2, n), v), 0.0), 40.0);
    float fresnel = pow(1.0 - max(dot(n, v), 0.0), 3.6);

    // Subsurface scattering approximation (thin edges glow vivid crimson)
    float sss = clamp(map(p + l1 * 0.25) / 0.25, 0.0, 1.0);
    float rim = pow(1.0 - max(dot(n, v), 0.0), 2.2) * max(dot(n, l3) * 0.5 + 0.5, 0.0);

    vec3 deepCrimson = vec3(0.11, 0.004, 0.008);
    vec3 vividCrimson = vec3(0.78, 0.025, 0.055);
    vec3 hotSpec = vec3(1.0, 0.84, 0.82);

    col = deepCrimson * (0.35 + diff1 * 0.8 + diff2 * 0.25);
    col += vividCrimson * (sss * 0.55 + fresnel * 0.95 + rim * 0.6);
    col += hotSpec * (spec1 * 1.45 + spec2 * 0.35);

    // Soft distance blend into obsidian
    float fog = smoothstep(5.5, 2.4, hit);
    col = mix(bg, col, fog);
  }

  // Subtle filmic tone mapping (ACES-like) & vignette
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  col *= 1.0 - 0.32 * dot(uv, uv);
  col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
  outColor = vec4(col, 1.0);
}`;

function createNoopHandle() {
  const destroy = () => {};
  destroy.supported = false;
  destroy.isPaused = () => true;
  destroy.pause = () => {};
  destroy.resume = () => {};
  destroy.destroy = destroy;
  return destroy;
}

export function mountCrimsonFluid(canvas, options = {}) {
  if (!canvas || typeof canvas.getContext !== 'function') {
    return createNoopHandle();
  }

  let gl = null;
  try {
    gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
    });
  } catch {
    gl = null;
  }
  if (!gl) {
    return createNoopHandle();
  }

  const compile = (type, src) => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      gl.deleteShader(s);
      return null;
    }
    return s;
  };

  const vs = compile(gl.VERTEX_SHADER, VERT);
  const fs = compile(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return createNoopHandle();
  }

  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return createNoopHandle();
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return createNoopHandle();
  }
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a_pos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const uRes = gl.getUniformLocation(prog, 'u_res');
  const uTime = gl.getUniformLocation(prog, 'u_time');
  const uMouse = gl.getUniformLocation(prog, 'u_mouse');

  const speed = typeof options.speed === 'number' ? options.speed : 0.45;
  const maxDpr = typeof options.maxDpr === 'number' ? options.maxDpr : 1.25;
  const reducedMotionQuery =
    options.respectReducedMotion !== false && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

  let mx = 0.5;
  let my = 0.5;
  let tx = 0.5;
  let ty = 0.5;
  let elapsed = typeof options.initialTime === 'number' ? options.initialTime : 2.4;
  let lastNow = performance.now();
  let raf = 0;
  let destroyed = false;
  let paused = Boolean(options.paused || reducedMotionQuery?.matches);

  const onMove = (e) => {
    if (paused) return;
    tx = e.clientX / Math.max(1, window.innerWidth);
    ty = 1.0 - e.clientY / Math.max(1, window.innerHeight);
  };
  window.addEventListener('pointermove', onMove, { passive: true });

  const renderFrame = () => {
    if (destroyed || canvas.width <= 0 || canvas.height <= 0) return;
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform1f(uTime, elapsed);
    gl.uniform2f(uMouse, mx, my);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const resize = () => {
    if (destroyed) return;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
    if (paused) renderFrame();
  };
  resize();
  window.addEventListener('resize', resize);

  const loop = (now) => {
    if (destroyed || paused) {
      raf = 0;
      return;
    }
    const dt = Math.min(0.1, Math.max(0, (now - lastNow) * 0.001));
    lastNow = now;
    elapsed += dt * speed;
    mx += (tx - mx) * 0.06;
    my += (ty - my) * 0.06;
    renderFrame();
    raf = requestAnimationFrame(loop);
  };

  const startLoop = () => {
    if (destroyed || paused || document.hidden || raf) return;
    lastNow = performance.now();
    raf = requestAnimationFrame(loop);
  };

  const stopLoop = () => {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };

  const onVisibility = () => {
    if (document.hidden) stopLoop();
    else if (!paused) startLoop();
  };
  document.addEventListener('visibilitychange', onVisibility);

  const onReducedMotionChange = (e) => {
    if (e.matches) {
      paused = true;
      stopLoop();
      renderFrame();
    }
  };
  if (reducedMotionQuery?.addEventListener) {
    reducedMotionQuery.addEventListener('change', onReducedMotionChange);
  }

  // Always render one calm initial frame so even paused/reduced-motion shows the subtle backdrop
  renderFrame();
  if (!paused) {
    startLoop();
  }

  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    stopLoop();
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', onVisibility);
    if (reducedMotionQuery?.removeEventListener) {
      reducedMotionQuery.removeEventListener('change', onReducedMotionChange);
    }
    gl.deleteBuffer(buf);
    gl.deleteProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
  };

  destroy.supported = true;
  destroy.isPaused = () => paused;
  destroy.pause = () => {
    paused = true;
    stopLoop();
    renderFrame();
  };
  destroy.resume = () => {
    paused = false;
    startLoop();
  };
  destroy.destroy = destroy;
  return destroy;
}
