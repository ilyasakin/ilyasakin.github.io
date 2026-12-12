"use client";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { setConsoleFunction } from "three";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

// THREE r183 deprecated Clock in favor of Timer, but @react-three/fiber 9.6
// still instantiates Clock internally (events-*.esm.js). Register a console
// hook that swallows just that one deprecation and forwards everything else
// untouched. Idempotent under HMR — re-running just replaces the same function.
if (typeof window !== "undefined") {
  setConsoleFunction((type, message, ...params) => {
    if (
      type === "warn" &&
      typeof message === "string" &&
      message.startsWith("THREE.Clock: This module has been deprecated")
    ) {
      return;
    }
    if (type === "error") console.error(message, ...params);
    else if (type === "warn") console.warn(message, ...params);
    else console.log(message, ...params);
  });
}

function getIsWebGL2(): boolean {
  try {
    const canvas: HTMLCanvasElement = document.createElement("canvas");
    return !!(window.WebGL2RenderingContext && canvas.getContext("webgl2"));
  } catch (e) {
    return false;
  }
}

// 256×256 random noise texture, sampled with linear-filter wrap.
// Bilinear sampling gives "value noise" character for free; after 5-octave fBM
// + domain warp the origin texture grid is invisible. ~5–7× cheaper than snoise.
function makeNoiseTexture(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[i * 4 + 0] = Math.random() * 255;
    data[i * 4 + 1] = Math.random() * 255;
    data[i * 4 + 2] = Math.random() * 255;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float     uTime;
  uniform vec2      uResolution;
  uniform vec2      uMouse;
  uniform sampler2D uNoise;

  varying vec2 vUv;

  // Texture-baked value noise. One sample, bilinear-smoothed in hardware.
  // Replaces 30+ ALU procedural simplex noise — the big perf win.
  float noise(vec2 p) {
    return texture2D(uNoise, p * (1.0 / 256.0)).r * 2.0 - 1.0;
  }

  // 5-octave fBM with per-octave rotation (kills axis-aligned tiling)
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    const mat2 R = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = R * p * 2.0 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  // Inigo Quilez "domain warp": fbm of fbm — the signature organic-flow look
  float pattern(in vec2 p, in float t) {
    vec2 q = vec2(
      fbm(p + vec2(0.0, 0.0) + 0.35 * t),
      fbm(p + vec2(5.2, 1.3) + 0.27 * t)
    );
    return fbm(p + 3.4 * q);
  }

  // In-cloud lightning: light travels through uneven layers of vapor.
  float cloudLight(vec2 p, float aspect, float density) {
    float cycle = floor(uTime / 9.0);
    vec2 seed = fract(sin(vec2(cycle + 1.0, cycle + 3.0)) * 437.58);
    float age = mod(uTime, 9.0) - 1.5 - 3.5 * seed.x;
    if (age <= 0.0 || age >= 1.8) return 0.0;

    float side = mod(cycle, 2.0) * 2.0 - 1.0;
    vec2 uv = vec2(side * p.x / aspect, p.y);
    float bank = smoothstep(0.02, 0.32, uv.x - 0.24 * density);
    if (bank <= 0.0) return 0.0;

    // Sample the same turbulent volume at three depths along the light
    // direction. Occlusion leaves broken highlights on the cloud faces.
    vec2 ray = vec2(side, seed.y * 1.6 - 0.8);
    vec2 field = p * 5.0 + vec2(density, -density) * 0.85 + seed * 19.0;
    float front = fbm(field);
    float middle = fbm(field + ray * 0.17);
    float back = fbm(field + ray * 0.48);
    float scatter = smoothstep(-0.24, 0.24, front);
    float gaps = exp(-4.0 * max(0.0, middle + 0.45 * back + 0.12));
    float edges = smoothstep(0.03, 0.42, front - middle);
    float faces = scatter * gaps * (0.32 + 0.68 * edges);

    // A short discharge travels across the bank. The deeper layer
    // catches a weaker echo after the foreground has started to dim.
    float path = 0.5 - uv.x + (seed.y - 0.5) * uv.y + density * 0.4;
    float elapsed = age - clamp(path, 0.0, 1.0) * 0.42;
    float flash = smoothstep(0.0, 0.065, elapsed) * exp(-8.0 * max(0.0, elapsed - 0.065));
    float echo = smoothstep(0.19, 0.29, elapsed) * exp(-4.8 * max(0.0, elapsed - 0.29));
    float depth = smoothstep(0.0, 0.42, middle - back) * (1.0 - scatter);
    return bank * (0.29 * faces * flash + 0.14 * depth * echo)
           * (1.0 - smoothstep(1.3, 1.8, age));
  }

  void main() {
    vec2 uv = vUv;
    float aspect = uResolution.x / max(uResolution.y, 1.0);

    vec2 p = uv - 0.5;
    p.x *= aspect;

    float t = uTime * 0.045;

    // Subtle mouse warp
    p += uMouse * 0.04;

    // Flowing field
    float n = pattern(p * 1.25 + vec2(t * 0.32, t * 0.11), t);

    // Broad graphite shadows with a narrow silver reflection on each fold.
    float body = smoothstep(-0.28, 0.48, n);
    float fold = abs(n - 0.23);
    float sheen = 1.0 - smoothstep(0.0, 0.17, fold);
    float rim = 1.0 - smoothstep(0.0, 0.028, fold);
    float light = 0.012 + 0.12 * body + 0.105 * sheen + 0.105 * rim;

    // Keep the center quiet behind the introduction.
    light *= mix(0.55, 1.0, smoothstep(0.08, 0.48, length(p)));
    light *= 1.0 - smoothstep(0.48, 1.38, length(p));
    vec3 color = light * mix(vec3(0.91, 0.94, 1.0), vec3(0.68, 0.86, 1.0), sheen);

    float shadow = 1.0 - smoothstep(0.04, 0.14, light);
    color += vec3(0.51, 0.72, 1.0) * shadow * cloudLight(p, aspect, n);

    // Faint scan lines follow the display rather than the fluid.
    color *= 0.97 + 0.03 * cos(gl_FragCoord.y * 2.094395);

    // Film grain in shader space
    float grain = fract(sin(dot(uv * vec2(421.0, 711.0) + t * 23.0,
                                vec2(12.9898, 78.233))) * 43758.5453);
    color += (grain - 0.5) * 0.018;

    gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
  }
`;

function FlowField({
  mouseRef,
  reducedMotion,
}: {
  mouseRef: React.MutableRefObject<{ x: number; y: number }>;
  reducedMotion: boolean;
}) {
  const { size, invalidate } = useThree();
  const meshRef =
    useRef<THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>>(null);

  const noiseTex = useMemo(() => makeNoiseTexture(), []);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uResolution: { value: new THREE.Vector2(1, 1) },
          uMouse: { value: new THREE.Vector2(0, 0) },
          uNoise: { value: noiseTex },
        },
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        depthTest: false,
        depthWrite: false,
      }),
    [noiseTex],
  );

  useEffect(() => {
    material.uniforms.uResolution.value.set(size.width, size.height);
    invalidate();
  }, [size.width, size.height, material, invalidate]);

  const slowFrames = useRef(0);
  useFrame(({ clock, viewport, setDpr }, delta) => {
    const frameMaterial = meshRef.current?.material;
    if (!frameMaterial) return;
    if (reducedMotion) {
      frameMaterial.uniforms.uTime.value = 0;
      return;
    }
    // Reduce only the background resolution on consistently slow GPUs.
    // Ignore isolated stalls while loading or returning from a hidden tab.
    if (viewport.dpr > 0.5) {
      slowFrames.current = delta > 1 / 30 ? slowFrames.current + 1 : 0;
      if (slowFrames.current >= 8) {
        setDpr(0.5);
        slowFrames.current = 0;
      }
    }
    // Modulo time so float precision stays sharp forever — no drift after long sessions
    frameMaterial.uniforms.uTime.value = clock.getElapsedTime() % 10000;
    const target = mouseRef.current;
    const m = frameMaterial.uniforms.uMouse.value as THREE.Vector2;
    m.x += (target.x - m.x) * 0.04;
    m.y += (target.y - m.y) * 0.04;
  });

  useEffect(
    () => () => {
      material.dispose();
      noiseTex.dispose();
    },
    [material, noiseTex],
  );

  return (
    <mesh ref={meshRef} material={material} frustumCulled={false}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";
const getServerSnapshot = () => false;
const subscribeToStaticCapability = () => () => {};
const getIsMobile = () => /Android|iPhone|iPad/i.test(navigator.userAgent);
const getReducedMotion = () => window.matchMedia(reducedMotionQuery).matches;
const subscribeToReducedMotion = (onChange: () => void) => {
  const mediaQuery = window.matchMedia(reducedMotionQuery);
  mediaQuery.addEventListener("change", onChange);
  return () => mediaQuery.removeEventListener("change", onChange);
};

// Browser support is stable; avoid allocating a test context on every snapshot.
let webGL2Supported: boolean | undefined;
const getWebGL2Snapshot = () => (webGL2Supported ??= getIsWebGL2());

export default function BackgroundController() {
  const shouldReduceMotion = useSyncExternalStore(
    subscribeToReducedMotion,
    getReducedMotion,
    getServerSnapshot,
  );
  const isWebGL2 = useSyncExternalStore(
    subscribeToStaticCapability,
    getWebGL2Snapshot,
    getServerSnapshot,
  );
  const isMobile = useSyncExternalStore(
    subscribeToStaticCapability,
    getIsMobile,
    getServerSnapshot,
  );
  const mouseRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    if (!isMobile) return;
    const target = { x: 0, y: 0 };
    const id = window.setInterval(() => {
      target.x = Math.random() * 2 - 1;
      target.y = Math.random() * 2 - 1;
    }, 2800);
    let raf = 0;
    const tick = () => {
      mouseRef.current.x += (target.x - mouseRef.current.x) * 0.02;
      mouseRef.current.y += (target.y - mouseRef.current.y) * 0.02;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      window.clearInterval(id);
      cancelAnimationFrame(raf);
    };
  }, [isMobile]);

  useEffect(() => {
    if (isMobile) return;
    const onPointerMove = (e: PointerEvent) => {
      mouseRef.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      mouseRef.current.y = -((e.clientY / window.innerHeight) * 2 - 1);
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    return () => window.removeEventListener("pointermove", onPointerMove);
  }, [isMobile]);

  if (!isWebGL2) return null;

  return (
    <div
      id="fancy-background"
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        width: "100vw",
        height: "100vh",
        zIndex: -1,
        pointerEvents: "none",
        touchAction: "none",
        backgroundColor: "#000000",
        overflow: "hidden",
      }}
    >
      <Canvas
        camera={{ position: [0, 0, 1] }}
        // dpr 1.0 desktop (was 1.5) — field is low-frequency, retina upscale is invisible
        dpr={1}
        frameloop={shouldReduceMotion ? "demand" : "always"}
        gl={{
          antialias: false,
          alpha: false,
          // Shader doesn't depth- or stencil-test → skip those framebuffer attachments.
          // Saves memory bandwidth and shrinks the framebuffer/viewport mismatch surface
          // that causes Firefox's "destination rect smaller than viewport" warning at first draw.
          depth: false,
          stencil: false,
          powerPreference: "high-performance",
          preserveDrawingBuffer: false,
        }}
        onCreated={({ gl, size }) => {
          gl.setClearColor(0x000000, 1);
          // R3F's first rAF render can fire before ResizeObserver settles — the renderer's
          // default 300×150 backing buffer then drives a draw with a viewport set for the
          // real size, and Firefox latches the "viewport > destination" warning permanently.
          // Force-sync size + pixel ratio here (runs before the first render) to close the gap.
          gl.setPixelRatio(1);
          gl.setSize(size.width, size.height, false);
        }}
      >
        <FlowField mouseRef={mouseRef} reducedMotion={shouldReduceMotion} />
      </Canvas>

      <div
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          background:
            "radial-gradient(ellipse 110% 80% at 50% 50%, transparent 35%, rgba(0, 0, 0, 0.55) 100%), linear-gradient(180deg, rgba(0, 0, 0, 0.5) 0%, transparent 18%, transparent 82%, rgba(0, 0, 0, 0.55) 100%)",
        }}
      />
    </div>
  );
}
