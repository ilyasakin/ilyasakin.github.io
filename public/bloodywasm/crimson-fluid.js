/**
 * Reusable WebGL2 raymarched viscous dark-crimson fluid hero backdrop.
 * Zero dependencies, 60 FPS, mouse-reactive Fresnel subsurface crimson liquid
 * on matte obsidian (#070608) — drop into blooddoom / bloodkit / bloodywasm web demos.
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

export function mountCrimsonFluid(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
  if (!gl) return () => {};

  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(s));
    }
    return s;
  };

  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a_pos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const uRes = gl.getUniformLocation(prog, 'u_res');
  const uTime = gl.getUniformLocation(prog, 'u_time');
  const uMouse = gl.getUniformLocation(prog, 'u_mouse');

  let mx = 0.5, my = 0.5, tx = 0.5, ty = 0.5;
  const onMove = (e) => {
    tx = e.clientX / window.innerWidth;
    ty = 1.0 - e.clientY / window.innerHeight;
  };
  window.addEventListener('pointermove', onMove, { passive: true });

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    canvas.height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  resize();
  window.addEventListener('resize', resize);

  let raf = 0;
  const t0 = performance.now();
  const loop = (now) => {
    mx += (tx - mx) * 0.08;
    my += (ty - my) * 0.08;
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform1f(uTime, (now - t0) * 0.001);
    gl.uniform2f(uMouse, mx, my);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);

  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('resize', resize);
  };
}
