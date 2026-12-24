import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

interface FloatingAccessories3DProps {
  className?: string;
}

// Reusable scratch math objects to prevent GC churn inside the render loop
const _targetPos = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function FloatingAccessories3D({ className = '' }: FloatingAccessories3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const mount = containerRef.current;
    if (!mount) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const isSoftwareGl = detectSoftwareGl();

    const width = Math.max(mount.clientWidth, 120);
    const height = Math.max(mount.clientHeight, 120);

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xfcf9f7, 7, 16);

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 40);
    camera.position.set(0, 0.2, 6.2);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    mount.appendChild(renderer.domElement);

    // Studio reflection environment for brushed champagne gold & pearl luster
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmremGenerator.dispose();

    // Warm key + cool blush fill + delicate rim lighting
    const hemiLight = new THREE.HemisphereLight(0xfef2f5, 0xe8d9cf, 1.35);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff6e8, 2.2);
    keyLight.position.set(4, 5, 5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xf2cfd8, 1.4);
    rimLight.position.set(-4, -2, 3);
    scene.add(rimLight);

    // Physically calibrated boutique materials (varied roughness/metalness)
    const brushedGoldMat = new THREE.MeshPhysicalMaterial({
      color: 0xd9b97e,
      metalness: 0.94,
      roughness: 0.22,
      clearcoat: 0.35,
    });

    const roseGoldMat = new THREE.MeshPhysicalMaterial({
      color: 0xd49c96,
      metalness: 0.92,
      roughness: 0.26,
    });

    const pearlMat = new THREE.MeshPhysicalMaterial({
      color: 0xfff8f2,
      metalness: 0.05,
      roughness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      iridescence: 0.65,
      iridescenceIOR: 1.35,
    });

    const blushRibbonMat = new THREE.MeshPhysicalMaterial({
      color: 0xeebec9,
      metalness: 0.02,
      roughness: 0.62,
      sheen: 0.8,
      sheenRoughness: 0.45,
      sheenColor: new THREE.Color(0xfff0f3),
    });

    const geometries: THREE.BufferGeometry[] = [];
    const registerGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };

    // Composite Accessory 1: Pearl Drop Hoop Earring (5 distinct parts)
    const earringGroup = new THREE.Group();
    const hoop = new THREE.Mesh(registerGeo(new THREE.TorusGeometry(0.56, 0.065, 20, 48)), brushedGoldMat);
    const claspRing = new THREE.Mesh(registerGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.14, 16)), roseGoldMat);
    claspRing.position.set(0, 0.56, 0);
    claspRing.rotation.z = Math.PI / 2;
    const bail = new THREE.Mesh(registerGeo(new THREE.TorusGeometry(0.09, 0.022, 12, 24)), brushedGoldMat);
    bail.position.set(0, -0.62, 0);
    const pearlCap = new THREE.Mesh(registerGeo(new THREE.ConeGeometry(0.11, 0.12, 16)), brushedGoldMat);
    pearlCap.position.set(0, -0.74, 0);
    const pearlDrop = new THREE.Mesh(registerGeo(new THREE.SphereGeometry(0.24, 28, 28)), pearlMat);
    pearlDrop.scale.set(0.92, 1.15, 0.92);
    pearlDrop.position.set(0, -0.95, 0);
    earringGroup.add(hoop, claspRing, bail, pearlCap, pearlDrop);
    earringGroup.position.set(-1.35, 0.35, 0.2);
    earringGroup.rotation.set(0.15, 0.45, -0.18);
    scene.add(earringGroup);

    // Composite Accessory 2: Sculpted Satin Bow Charm (5 distinct parts)
    const bowGroup = new THREE.Group();
    const loopGeo = registerGeo(new THREE.TorusGeometry(0.36, 0.11, 18, 36));
    const leftLoop = new THREE.Mesh(loopGeo, blushRibbonMat);
    leftLoop.scale.set(1.25, 0.72, 0.52);
    leftLoop.position.set(-0.42, 0.06, 0);
    leftLoop.rotation.z = 0.2;
    const rightLoop = new THREE.Mesh(loopGeo, blushRibbonMat);
    rightLoop.scale.set(1.25, 0.72, 0.52);
    rightLoop.position.set(0.42, 0.06, 0);
    rightLoop.rotation.z = -0.2;
    const knot = new THREE.Mesh(registerGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.22, 18)), brushedGoldMat);
    knot.rotation.z = Math.PI / 2;
    knot.scale.set(1, 0.85, 0.9);
    const tailGeo = registerGeo(new THREE.BoxGeometry(0.16, 0.62, 0.04));
    const leftTail = new THREE.Mesh(tailGeo, blushRibbonMat);
    leftTail.position.set(-0.22, -0.34, -0.02);
    leftTail.rotation.z = -0.28;
    const rightTail = new THREE.Mesh(tailGeo, blushRibbonMat);
    rightTail.position.set(0.22, -0.34, 0.02);
    rightTail.rotation.z = 0.28;
    bowGroup.add(leftLoop, rightLoop, knot, leftTail, rightTail);
    bowGroup.position.set(1.3, 0.55, -0.3);
    bowGroup.rotation.set(0.12, -0.45, 0.16);
    scene.add(bowGroup);

    // Composite Accessory 3: Pearl Trio Hairpin Accent (4 distinct parts)
    const pinGroup = new THREE.Group();
    const pinStem = new THREE.Mesh(registerGeo(new THREE.CylinderGeometry(0.028, 0.028, 1.35, 12)), roseGoldMat);
    pinStem.rotation.z = Math.PI / 2;
    const p1 = new THREE.Mesh(registerGeo(new THREE.SphereGeometry(0.13, 20, 20)), pearlMat);
    p1.position.set(-0.24, 0.09, 0);
    const p2 = new THREE.Mesh(registerGeo(new THREE.SphereGeometry(0.165, 22, 22)), pearlMat);
    p2.position.set(0.08, 0.12, 0);
    const p3 = new THREE.Mesh(registerGeo(new THREE.SphereGeometry(0.11, 18, 18)), pearlMat);
    p3.position.set(0.35, 0.07, 0);
    pinGroup.add(pinStem, p1, p2, p3);
    pinGroup.position.set(0.1, -0.95, 0.4);
    pinGroup.rotation.set(0.2, 0.35, 0.12);
    scene.add(pinGroup);

    // Pre-compile shaders on hardware GPUs
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let pointerX = 0;
    let pointerY = 0;
    const handlePointerMove = (e: PointerEvent) => {
      pointerX = (e.clientX / window.innerWidth - 0.5) * 0.45;
      pointerY = (e.clientY / window.innerHeight - 0.5) * 0.35;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const handleResize = () => {
      if (!containerRef.current) return;
      const w = Math.max(containerRef.current.clientWidth, 120);
      const h = Math.max(containerRef.current.clientHeight, 120);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    let disposed = false;
    let frameId = 0;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function renderFrame() {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.getElapsedTime();

      if (!prefersReduced) {
        earringGroup.position.y = 0.35 + Math.sin(t * 0.85) * 0.14;
        earringGroup.rotation.y = 0.45 + Math.sin(t * 0.45) * 0.25;

        bowGroup.position.y = 0.55 + Math.cos(t * 0.72) * 0.16;
        bowGroup.rotation.y = -0.45 + Math.cos(t * 0.38) * 0.22;

        pinGroup.position.y = -0.95 + Math.sin(t * 0.9 + 1.2) * 0.11;
        pinGroup.rotation.z = 0.12 + Math.sin(t * 0.5) * 0.09;
      }

      _targetPos.set(pointerX * 0.85, 0.2 - pointerY * 0.6, 6.2);
      camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetPos.x, 3.2, dt || 0.016);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetPos.y, 3.2, dt || 0.016);
      camera.lookAt(0, -0.05, 0);

      renderer.render(scene, camera);

      if (prefersReduced) return;
      if (isSoftwareGl) {
        afterDraw(renderFrame);
      } else {
        frameId = requestAnimationFrame(renderFrame);
      }
    }

    renderFrame();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('resize', handleResize);
      geometries.forEach((g) => g.dispose());
      brushedGoldMat.dispose();
      roseGoldMat.dispose();
      pearlMat.dispose();
      blushRibbonMat.dispose();
      envTexture.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`pointer-events-none select-none ${className}`}
    />
  );
}
