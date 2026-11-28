import * as THREE from 'three';

/** Add a slow surface shimmer to interactive toon materials, without a texture. */
export function createMaterialShimmer(scene) {
  const entries = new Map();
  scene.traverse(object => {
    if (!object.isMesh) return;
    let parent = object;
    while (parent && !parent.userData.hotspot) parent = parent.parent;
    const hotspot = parent?.userData.hotspot;
    if (!hotspot) return;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      // Shared neutral trim is intentionally unaffected by a neighboring station.
      if (!material?.isMeshToonMaterial || material.userData.hotspot !== hotspot) continue;
      if (entries.has(material)) { entries.get(material).ids.add(hotspot); continue; }
      // Keep uniform objects stable across direct/postprocessed shader variants.
      // Their values are also ready before a material's very first compilation.
      const entry = {
        ids: new Set([hotspot]),
        hover: 0,
        uniforms: {
          uSceneTime: { value: 0 },
          uSceneHover: { value: 0 },
          uSceneGlow: { value: new THREE.Color('#e7f3aa') },
        },
      };
      const previous = material.onBeforeCompile;
      material.onBeforeCompile = (shader, renderer) => {
        previous?.call(material, shader, renderer);
        Object.assign(shader.uniforms, entry.uniforms);
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vScenePosition;');
        shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvScenePosition = position;');
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vScenePosition;\nuniform float uSceneTime;\nuniform float uSceneHover;\nuniform vec3 uSceneGlow;');
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
          float band = pow(max(0.0, 1.0 - abs(fract(vScenePosition.y * 0.21 - uSceneTime * 0.17) - 0.5) * 2.0), 12.0);
          float enamel = 0.35 + 0.65 * pow(max(0.0, normal.z), 3.0);
          outgoingLight += uSceneGlow * uSceneHover * (0.08 + band * 0.75) * enamel;
          #include <opaque_fragment>
        `);
      };
      material.customProgramCacheKey = () => 'unc-interactive-enamel-v2';
      entries.set(material, entry);
    }
  });
  return {
    update(time, hovered, palette, reducedMotion, dt) {
      for (const entry of entries.values()) {
        const target = entry.ids.has(hovered) ? 1 : 0;
        entry.hover = reducedMotion ? target : THREE.MathUtils.damp(entry.hover, target, 10, dt || 0.016);
        entry.uniforms.uSceneTime.value = reducedMotion ? 0.9 : time;
        entry.uniforms.uSceneHover.value = entry.hover;
        entry.uniforms.uSceneGlow.value.set(palette.glow || palette.accent || '#e7f3aa');
      }
    },
    dispose() { entries.clear(); }
  };
}

const vertexShader = `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
const fragmentShader = `
  uniform sampler2D tScene;
  uniform vec2 uResolution;
  uniform vec2 uHoverPoint;
  uniform vec3 uAccent;
  uniform float uHover;
  uniform float uTime;
  varying vec2 vUv;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  void main() {
    vec2 texel = 1.0 / uResolution;
    vec3 color = texture2D(tScene, vUv).rgb;
    float edge = abs(luma(color) - luma(texture2D(tScene, vUv + vec2(texel.x,0.0)).rgb));
    edge += abs(luma(color) - luma(texture2D(tScene, vUv + vec2(0.0,texel.y)).rgb));
    color *= 1.0 - min(0.15, edge * 0.35);
    // Fixed print grain and shadow stippling do not flicker from frame to frame.
    float paper = hash(floor(gl_FragCoord.xy * 0.6)) - 0.5;
    vec2 cell = fract(gl_FragCoord.xy / 4.0) - 0.5;
    float dotInk = 1.0 - smoothstep(0.10, 0.23, length(cell));
    float dark = 1.0 - smoothstep(0.12, 0.6, luma(color));
    color += paper * 0.012;
    color *= 1.0 - dotInk * dark * 0.065;
    // The hover halo follows the raycast station. Its surface band lives in 3-D.
    vec2 hoverDelta = (vUv - uHoverPoint) * vec2(uResolution.x/uResolution.y, 1.0);
    float halo = exp(-dot(hoverDelta, hoverDelta) * 180.0) * uHover;
    color += uAccent * halo * 0.035;
    float vignette = 1.0 - smoothstep(0.12, 0.8, length((vUv - 0.5) * vec2(1.0,0.8)));
    color *= 0.94 + vignette * 0.06;
    gl_FragColor = vec4(max(color,vec3(0.0)), 1.0);
    #include <colorspace_fragment>
  }
`;

/** One modest full-screen pass supplies the printed, lightly inked finish. */
export function createPostprocess(renderer) {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    depthBuffer: true, stencilBuffer: false, type: THREE.UnsignedByteType,
    // Default-framebuffer antialiasing does not reach an offscreen scene pass.
    samples: Math.min(2, renderer.capabilities.maxSamples),
  });
  target.texture.colorSpace = THREE.LinearSRGBColorSpace;
  const material = new THREE.ShaderMaterial({
    vertexShader, fragmentShader,
    uniforms: {
      tScene: { value: target.texture },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uHoverPoint: { value: new THREE.Vector2(-2, -2) },
      uAccent: { value: new THREE.Color('#e7f3aa') },
      uHover: { value: 0 }, uTime: { value: 0 }
    },
    depthWrite: false, depthTest: false
  });
  const scene = new THREE.Scene();
  const geometry = new THREE.PlaneGeometry(2, 2);
  scene.add(new THREE.Mesh(geometry, material));
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return {
    setSize(width, height) {
      target.setSize(width, height);
      material.uniforms.uResolution.value.set(width, height);
    },
    render(world, worldCamera, { time = 0, hovered = false, hoverPoint, palette }) {
      material.uniforms.uTime.value = time;
      material.uniforms.uHover.value = hovered ? 1 : 0;
      if (hoverPoint) material.uniforms.uHoverPoint.value.copy(hoverPoint);
      material.uniforms.uAccent.value.set(palette.glow || palette.accent || '#e7f3aa');
      renderer.setRenderTarget(target);
      renderer.render(world, worldCamera);
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
    },
    dispose() { target.dispose(); geometry.dispose(); material.dispose(); }
  };
}
