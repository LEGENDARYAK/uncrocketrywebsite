import * as THREE from 'three';

const lightDirection = new THREE.Vector3(-0.45, 0.9, 0.65).normalize();
const defaultInk = new THREE.Color('#544063');

/**
 * A deliberately small, reduced-detail renderer for devices without WebGL.
 * It projects the actual scene geometry through the actual Three.js camera;
 * there is no poster image, AI artwork, or alternate illustrated landscape.
 * Depth-sorted faces, soft shadow meshes, and drawn edges retain the 3-D scene.
 */
export function createSoftwareRenderer(canvas) {
  const context = canvas.getContext('2d', { alpha: false, desynchronized: true });
  if (!context) throw new Error('A canvas renderer is unavailable.');
  const geometryCache = new WeakMap();
  const colorCache = new Map();
  const normalMatrix = new THREE.Matrix3();
  const projection = new THREE.Matrix4();
  const viewProjection = new THREE.Matrix4();
  const worldNormal = new THREE.Vector3();
  const color = new THREE.Color();
  let width = 1;
  let height = 1;
  let pixelRatio = 1;
  let disposed = false;
  let lastStats = { triangles: 0, lines: 0 };

  /** Cache topology while allowing world transforms and colors to change freely. */
  function geometryData(geometry) {
    const positions = geometry.attributes.position;
    if (!positions) return null;
    let data = geometryCache.get(geometry);
    if (data && data.version === positions.version) return data;
    const vertices = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) {
      vertices[i * 3] = positions.getX(i);
      vertices[i * 3 + 1] = positions.getY(i);
      vertices[i * 3 + 2] = positions.getZ(i);
    }
    const indices = geometry.index?.array || Array.from({ length: positions.count }, (_, i) => i);
    const normals = new Float32Array(Math.floor(indices.length / 3) * 3);
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
      const abx = vertices[b] - vertices[a], aby = vertices[b + 1] - vertices[a + 1], abz = vertices[b + 2] - vertices[a + 2];
      const acx = vertices[c] - vertices[a], acy = vertices[c + 1] - vertices[a + 1], acz = vertices[c + 2] - vertices[a + 2];
      const nx = aby * acz - abz * acy, ny = abz * acx - abx * acz, nz = abx * acy - aby * acx;
      const length = Math.hypot(nx, ny, nz) || 1;
      normals[i] = nx / length; normals[i + 1] = ny / length; normals[i + 2] = nz / length;
    }
    data = { vertices, indices, normals, version: positions.version, projected: new Float32Array(positions.count * 3) };
    geometryCache.set(geometry, data);
    return data;
  }

  function cssColor(material, brightness = 1, emissive = true) {
    const base = material.color || defaultInk;
    const glow = emissive && material.emissive ? material.emissive : null;
    const intensity = glow ? (material.emissiveIntensity ?? 1) : 0;
    const key = `${base.r.toFixed(3)},${base.g.toFixed(3)},${base.b.toFixed(3)},${brightness.toFixed(2)},${glow?.r.toFixed(2)},${glow?.g.toFixed(2)},${glow?.b.toFixed(2)},${intensity.toFixed(2)}`;
    if (colorCache.has(key)) return colorCache.get(key);
    color.copy(base).multiplyScalar(brightness);
    if (glow) {
      color.r += glow.r * intensity * 0.5;
      color.g += glow.g * intensity * 0.5;
      color.b += glow.b * intensity * 0.5;
    }
    color.convertLinearToSRGB();
    const value = `rgb(${Math.round(Math.min(1, color.r) * 255)},${Math.round(Math.min(1, color.g) * 255)},${Math.round(Math.min(1, color.b) * 255)})`;
    if (colorCache.size > 4000) colorCache.clear();
    colorCache.set(key, value);
    return value;
  }

  function projectVertices(data, matrix) {
    const m = matrix.elements, vertices = data.vertices, projected = data.projected;
    for (let i = 0; i < vertices.length; i += 3) {
      const x = vertices[i], y = vertices[i + 1], z = vertices[i + 2];
      const w = 1 / (m[3] * x + m[7] * y + m[11] * z + m[15]);
      projected[i] = ((m[0] * x + m[4] * y + m[8] * z + m[12]) * w * 0.5 + 0.5) * width;
      projected[i + 1] = (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) * w * 0.5) * height;
      projected[i + 2] = (m[2] * x + m[6] * y + m[10] * z + m[14]) * w;
    }
    return projected;
  }

  function materialAt(object, offset) {
    if (!Array.isArray(object.material)) return object.material;
    const group = object.geometry.groups.find(item => offset >= item.start && offset < item.start + item.count);
    return object.material[group?.materialIndex || 0];
  }

  function pushMesh(object, commands) {
    const data = geometryData(object.geometry);
    if (!data) return;
    projection.multiplyMatrices(viewProjection, object.matrixWorld);
    const points = projectVertices(data, projection);
    normalMatrix.getNormalMatrix(object.matrixWorld);
    const start = Math.max(0, object.geometry.drawRange.start || 0);
    const end = Math.min(data.indices.length, start + object.geometry.drawRange.count);
    for (let i = start; i + 2 < end; i += 3) {
      const material = materialAt(object, i);
      if (!material || material.visible === false || material.opacity <= 0.001) continue;
      const a = data.indices[i] * 3, b = data.indices[i + 1] * 3, c = data.indices[i + 2] * 3;
      const ax = points[a], ay = points[a + 1], bx = points[b], by = points[b + 1], cx = points[c], cy = points[c + 1];
      if (Math.max(ax, bx, cx) < -2 || Math.min(ax, bx, cx) > width + 2 || Math.max(ay, by, cy) < -2 || Math.min(ay, by, cy) > height + 2) continue;
      if (Math.min(points[a + 2], points[b + 2], points[c + 2]) > 1 || Math.max(points[a + 2], points[b + 2], points[c + 2]) < -1) continue;
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 0.015) continue;
      if (material.side !== THREE.DoubleSide && ((material.side === THREE.BackSide && area < 0) || (material.side !== THREE.BackSide && area > 0))) continue;
      let shade = 1;
      if (!material.isMeshBasicMaterial && !object.userData.unlit) {
        worldNormal.set(data.normals[i], data.normals[i + 1], data.normals[i + 2]).applyMatrix3(normalMatrix).normalize();
        if (material.side === THREE.DoubleSide && area > 0) worldNormal.negate();
        const lambert = worldNormal.dot(lightDirection);
        shade = lambert > 0.55 ? 1.12 : lambert > -0.12 ? 0.89 : 0.66;
      }
      commands.push({ type: 0, x: [ax, bx, cx], y: [ay, by, cy], depth: (points[a + 2] + points[b + 2] + points[c + 2]) / 3 - (object.renderOrder || 0) * 0.000008,
        color: cssColor(material, shade), opacity: material.transparent ? material.opacity : 1 });
    }
  }

  function pushLines(object, commands) {
    const data = geometryData(object.geometry);
    const material = object.material;
    if (!data || !material || material.visible === false || material.opacity <= 0.001) return;
    projection.multiplyMatrices(viewProjection, object.matrixWorld);
    const points = projectVertices(data, projection), indices = data.indices;
    const step = object.isLineSegments ? 2 : 1;
    const start = object.geometry.drawRange.start || 0;
    const end = Math.min(indices.length, start + object.geometry.drawRange.count);
    const limit = object.isLineLoop ? end : end - 1;
    for (let i = start; i < limit; i += step) {
      const a = indices[i] * 3, b = indices[i + 1 < end ? i + 1 : start] * 3;
      if (Math.max(points[a], points[b]) < 0 || Math.min(points[a], points[b]) > width || Math.max(points[a + 1], points[b + 1]) < 0 || Math.min(points[a + 1], points[b + 1]) > height) continue;
      if (Math.min(points[a + 2], points[b + 2]) > 1 || Math.max(points[a + 2], points[b + 2]) < -1) continue;
      commands.push({ type: 1, x: [points[a], points[b]], y: [points[a + 1], points[b + 1]], depth: (points[a + 2] + points[b + 2]) / 2 - 0.00006,
        color: cssColor(material, 1, false), opacity: material.opacity ?? 1, width: Math.min(1.3, material.linewidth || 0.7), dashed: material.isLineDashedMaterial });
    }
  }

  function pushPoints(object, commands) {
    const data = geometryData(object.geometry);
    if (!data) return;
    projection.multiplyMatrices(viewProjection, object.matrixWorld);
    const points = projectVertices(data, projection), material = object.material;
    for (let i = 0; i < points.length; i += 3) {
      if (points[i] < 0 || points[i] > width || points[i + 1] < 0 || points[i + 1] > height || Math.abs(points[i + 2]) > 1) continue;
      commands.push({ type: 2, x: points[i], y: points[i + 1], depth: points[i + 2], color: cssColor(material, 1, false), opacity: material.opacity ?? 1, size: Math.min(3, Math.max(0.8, material.size * 8)) });
    }
  }

  function render(scene, camera) {
    if (disposed) return;
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.globalAlpha = 1;
    context.fillStyle = scene.background?.isColor ? scene.background.getStyle() : '#d9a0bb';
    context.fillRect(0, 0, width, height);
    const commands = [];
    scene.traverseVisible(object => {
      if (object.userData.softwareSkip || object.parent?.userData.softwareSkip) return;
      if (object.isMesh && !object.isInstancedMesh) pushMesh(object, commands);
      else if (object.isLine) pushLines(object, commands);
      else if (object.isPoints) pushPoints(object, commands);
    });
    commands.sort((a, b) => b.depth - a.depth);
    let triangles = 0, lines = 0, dashed = false;
    context.setLineDash([]);
    context.lineJoin = 'round'; context.lineCap = 'round';
    for (const command of commands) {
      context.globalAlpha = command.opacity;
      if (command.type === 0) {
        if (dashed) { context.setLineDash([]); dashed = false; }
        context.beginPath(); context.moveTo(command.x[0], command.y[0]);
        context.lineTo(command.x[1], command.y[1]); context.lineTo(command.x[2], command.y[2]); context.closePath();
        context.fillStyle = command.color; context.fill();
        // A same-color seam closes anti-aliased cracks without a wireframe look.
        if (command.opacity > 0.98) { context.strokeStyle = command.color; context.lineWidth = 0.45; context.stroke(); }
        triangles++;
      } else if (command.type === 1) {
        context.strokeStyle = command.color; context.lineWidth = command.width;
        if (Boolean(command.dashed) !== dashed) {
          dashed = Boolean(command.dashed);
          context.setLineDash(dashed ? [3, 5] : []);
        }
        context.beginPath(); context.moveTo(command.x[0], command.y[0]); context.lineTo(command.x[1], command.y[1]); context.stroke(); lines++;
      } else {
        context.fillStyle = command.color; context.beginPath(); context.arc(command.x, command.y, command.size, 0, Math.PI * 2); context.fill();
      }
    }
    context.setLineDash([]); context.globalAlpha = 1;
    lastStats = { triangles, lines };
  }

  return {
    render,
    setSize(cssWidth, cssHeight, dpr = 1) {
      width = Math.max(1, cssWidth); height = Math.max(1, cssHeight); pixelRatio = Math.min(1, dpr);
      canvas.width = Math.round(width * pixelRatio); canvas.height = Math.round(height * pixelRatio);
      canvas.style.width = `${width}px`; canvas.style.height = `${height}px`;
    },
    getStats() { return { ...lastStats }; },
    dispose() { disposed = true; colorCache.clear(); }
  };
}
