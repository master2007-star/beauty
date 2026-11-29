import { useEffect, useRef, useState } from 'react';
import {
  AmbientLight,
  type BufferGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  type Material,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  Scene,
  WebGLRenderer,
} from 'three';
import { useReducedMotion } from '@/hooks/useReducedMotion';

interface HeroSkincareSceneProps {
  fallbackImage?: string;
  fallbackAlt?: string;
}

function canUseWebGL(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext('webgl2') || canvas.getContext('webgl'))
    );
  } catch {
    return false;
  }
}

function StaticFallback({ image, alt }: { image?: string; alt?: string }) {
  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-[28px] bg-[#E5D7D3]/55 p-8">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_25%,rgba(255,252,250,0.9),transparent_65%)]" />
      {image ? (
        <img
          src={image}
          alt={alt ?? 'Featured skincare bottle'}
          className="relative z-10 h-4/5 w-4/5 object-contain drop-shadow-[0_24px_36px_rgba(36,33,36,0.12)]"
          loading="eager"
        />
      ) : (
        <div className="relative z-10 flex h-56 w-36 flex-col items-center justify-end rounded-t-full rounded-b-3xl border border-[#49353D]/15 bg-[#FFFCFA]/90 p-5 shadow-lg">
          <div className="mb-3 h-10 w-10 rounded-full bg-[#49353D]" />
          <span className="font-editorial text-lg text-[#242124]">PriceWise</span>
          <span className="text-[10px] tracking-[0.2em] text-[#49353D] uppercase">Editorial</span>
        </div>
      )}
    </div>
  );
}

export default function HeroSkincareScene({
  fallbackImage,
  fallbackAlt,
}: HeroSkincareSceneProps) {
  const reducedMotion = useReducedMotion();
  const [webglReady, setWebglReady] = useState<boolean>(() => canUseWebGL());
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !webglReady) return;

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
    } catch {
      queueMicrotask(() => setWebglReady(false));
      return;
    }

    const width = container.clientWidth || 480;
    const height = container.clientHeight || 420;
    const maxDpr = width < 768 ? 1.25 : 1.5;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.setSize(width, height);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const scene = new Scene();
    const camera = new PerspectiveCamera(36, width / height, 0.1, 50);
    camera.position.set(0, 0.2, 4.3);

    // Porcelain & Plum studio lighting
    scene.add(new AmbientLight('#FFFCFA', 1.25));
    const keyLight = new DirectionalLight('#FFFCFA', 1.75);
    keyLight.position.set(4, 6, 5);
    scene.add(keyLight);

    const fillLight = new DirectionalLight('#E5D7D3', 0.9);
    fillLight.position.set(-4, 2, -3);
    scene.add(fillLight);

    const rimLight = new PointLight('#49353D', 0.75);
    rimLight.position.set(0, -2.5, 3);
    scene.add(rimLight);

    // Procedural serum bottle (6 meshes, shared glass material)
    const bottle = new Group();
    bottle.position.set(0, -0.1, 0);
    bottle.rotation.set(0, 0.25, 0);

    const glassMat = new MeshPhysicalMaterial({
      color: '#F5F0EB',
      roughness: 0.2,
      metalness: 0.02,
      clearcoat: 0.88,
      clearcoatRoughness: 0.14,
      transparent: true,
      opacity: 0.88,
    });
    const coreMat = new MeshStandardMaterial({
      color: '#E5D7D3',
      roughness: 0.38,
      metalness: 0.05,
    });
    const labelMat = new MeshStandardMaterial({
      color: '#FFFCFA',
      roughness: 0.65,
      side: DoubleSide,
    });
    const collarMat = new MeshStandardMaterial({
      color: '#49353D',
      roughness: 0.32,
      metalness: 0.25,
    });
    const bulbMat = new MeshStandardMaterial({
      color: '#242124',
      roughness: 0.55,
      metalness: 0.08,
    });

    const geometries: BufferGeometry[] = [];
    const addMesh = (geo: BufferGeometry, mat: Material, y: number) => {
      geometries.push(geo);
      const mesh = new Mesh(geo, mat);
      mesh.position.y = y;
      bottle.add(mesh);
    };

    addMesh(new CylinderGeometry(0.72, 0.76, 1.85, 32), glassMat, -0.25);
    addMesh(new CylinderGeometry(0.6, 0.63, 1.48, 24), coreMat, -0.32);
    addMesh(
      new CylinderGeometry(0.735, 0.745, 0.92, 32, 1, true, -1.35, 2.7),
      labelMat,
      -0.28
    );
    addMesh(new CylinderGeometry(0.28, 0.72, 0.22, 32), glassMat, 0.75);
    addMesh(new CylinderGeometry(0.31, 0.31, 0.32, 24), collarMat, 1.0);
    addMesh(new CapsuleGeometry(0.19, 0.36, 8, 16), bulbMat, 1.38);

    scene.add(bottle);

    // Immediate first frame
    renderer.render(scene, camera);

    let pointerX = 0;
    let pointerY = 0;
    let isVisible = true;
    let isTabActive = !document.hidden;
    let rafId = 0;
    const startTime = performance.now();

    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      pointerX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerY = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    };
    container.addEventListener('pointermove', onPointerMove, { passive: true });

    const onVisibilityChange = () => {
      isTabActive = !document.hidden;
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const onResize = () => {
      const w = container.clientWidth || 480;
      const h = container.clientHeight || 420;
      const dprCap = w < 768 ? 1.25 : 1.5;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.render(scene, camera);
    };
    window.addEventListener('resize', onResize, { passive: true });

    const observer =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            ([entry]) => {
              isVisible = entry.isIntersecting;
            },
            { threshold: 0.05 }
          )
        : null;
    observer?.observe(container);

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      if (!isVisible || !isTabActive || reducedMotion) return;
      const t = (performance.now() - startTime) * 0.001;
      bottle.position.y = -0.1 + Math.sin(t * 1.4) * 0.08;
      bottle.rotation.y = 0.2 + Math.sin(t * 0.45) * 0.3 + pointerX * 0.25;
      bottle.rotation.x = pointerY * 0.1;
      renderer.render(scene, camera);
    };

    if (!reducedMotion) {
      rafId = requestAnimationFrame(animate);
    }

    return () => {
      cancelAnimationFrame(rafId);
      observer?.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      container.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      geometries.forEach((g) => g.dispose());
      [glassMat, coreMat, labelMat, collarMat, bulbMat].forEach((m) => m.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [webglReady, reducedMotion]);

  if (!webglReady) {
    return <StaticFallback image={fallbackImage} alt={fallbackAlt} />;
  }

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden rounded-[28px] bg-gradient-to-b from-[#FFFCFA] via-[#F5F0EB] to-[#E5D7D3]/60"
      aria-label="Interactive 3D skincare serum bottle"
    >
      <div className="pointer-events-none absolute top-4 left-4 z-10 rounded-full border border-[#49353D]/15 bg-[#FFFCFA]/85 px-3 py-1 text-[11px] font-medium tracking-wide text-[#49353D] backdrop-blur-sm">
        Interactive 3D · Move pointer
      </div>
    </div>
  );
}
