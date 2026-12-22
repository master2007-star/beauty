import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import Lenis from 'lenis';

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  gsap.registerPlugin(ScrollTrigger, useGSAP);
}

export function VeluneBottleScene() {
  const host = useRef<HTMLDivElement>(null);
  const motion = useRef({ draw: () => {} });
  const poseRef = useRef({ lift: 0, pullback: 0, turn: 0, gather: 0, fall: 0 });

  useEffect(() => {
    const element = host.current;
    if (!element) return;

    const canvas = document.createElement('canvas');
    if (!window.WebGL2RenderingContext) return;
    let renderer: THREE.WebGLRenderer;
    try {
      const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
      if (!context) return;
      renderer = new THREE.WebGLRenderer({ canvas, context });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.transmissionResolutionScale = .5;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    element.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    // Broad studio panels give the brushed collar and frosted shoulders real reflections.
    const studio = new THREE.Scene();
    studio.background = new THREE.Color(0x9c7a72);
    const panelGeometry = new THREE.PlaneGeometry(1, 1);
    const panelMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.5, 3.15, 2.9), side: THREE.DoubleSide });
    for (const [x, y, z, width, height] of [[-4, 3, 4, 2.6, 9], [4, 1, 1, 1.2, 7], [0, 6, -3, 7, 3]]) {
      const panel = new THREE.Mesh(panelGeometry, panelMaterial);
      panel.position.set(x, y, z);
      panel.scale.set(width, height, 1);
      panel.lookAt(0, 0, 0);
      studio.add(panel);
    }
    const pmrem = new THREE.PMREMGenerator(renderer);
    const environment = pmrem.fromScene(studio);
    scene.environment = environment.texture;
    scene.environmentIntensity = .85;
    pmrem.dispose();
    panelGeometry.dispose();
    panelMaterial.dispose();

    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 60);
    scene.add(new THREE.HemisphereLight(0xfff3ea, 0xbd8f80, 0.65));
    const key = new THREE.DirectionalLight(0xffffff, 2);
    key.position.set(-5.5, 7, 4.5);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xffe2d2, 1.3);
    rim.position.set(5, 3.5, -4);
    scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffffff, 0.5);
    fill.position.set(-3, 1, 6);
    scene.add(fill);

    const world = new THREE.Group();
    scene.add(world);
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = shadowCanvas.height = 128;
    const shadowContext = shadowCanvas.getContext('2d')!;
    const gradient = shadowContext.createRadialGradient(64, 64, 3, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(84, 42, 43, .48)');
    gradient.addColorStop(.43, 'rgba(84, 42, 43, .21)');
    gradient.addColorStop(1, 'rgba(84, 42, 43, 0)');
    shadowContext.fillStyle = gradient;
    shadowContext.fillRect(0, 0, 128, 128);
    const shadowTexture = new THREE.CanvasTexture(shadowCanvas);
    shadowTexture.colorSpace = THREE.SRGBColorSpace;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 3.9),
      new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false, toneMapped: false }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(.4, -2.17, -.2);
    world.add(ground);

    const bottle = new THREE.Group();
    world.add(bottle);
    const lathe = (points: number[][], segments: number) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), segments);
    const glass = new THREE.Mesh(
      lathe([[0,-2.15],[.62,-2.15],[.70,-2.12],[.75,-2.06],[.78,-1.96],[.79,-1.82],[.79,.62],[.785,.76],[.77,.9],[.73,1.04],[.68,1.16],[.61,1.26],[.52,1.34],[.44,1.39],[.38,1.44],[.36,1.51],[.35,1.58],[.35,1.66]], 72),
      new THREE.MeshPhysicalMaterial({ color: 0xe9b4ab, roughness: .36, transmission: .38, thickness: .32, ior: 1.46, clearcoat: .29, clearcoatRoughness: .35 }),
    );
    bottle.add(glass);
    bottle.add(new THREE.Mesh(
      lathe([[0,-2.06],[.58,-2.06],[.69,-1.94],[.71,-1.6],[.71,-.1],[0,-.1]], 56),
      new THREE.MeshStandardMaterial({ color: 0xe1a899, roughness: .56 }),
    ));
    const labelCanvas = document.createElement('canvas');
    labelCanvas.width = 720;
    labelCanvas.height = 640;
    const context = labelCanvas.getContext('2d');
    if (context) {
      context.textAlign = 'center';
      context.fillStyle = '#2a1218';
      context.font = '500 90px Georgia, serif';
      context.fillText('PriceWise', 360, 250);
      context.fillStyle = '#5d4046';
      context.font = '600 30px sans-serif';
      context.fillText('V E L U N E', 360, 323);
      context.font = '500 27px sans-serif';
      context.fillText('Serum study', 360, 372);
      context.fillRect(308, 435, 104, 2);
      context.fillText('30 ml', 360, 514);
    }
    const labelTexture = new THREE.CanvasTexture(labelCanvas);
    labelTexture.colorSpace = THREE.SRGBColorSpace;
    labelTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const label = new THREE.Mesh(
      new THREE.CylinderGeometry(.798, .798, 1.7, 72, 1, true, -1.05, 2.1),
      new THREE.MeshBasicMaterial({ map: labelTexture, alphaTest: .12, transparent: true, depthWrite: false, toneMapped: false }),
    );
    label.position.y = -.78;
    bottle.add(label);

    const gold = new THREE.MeshStandardMaterial({ color: 0xc9a45f, roughness: 0.3, metalness: 0.9 });
    const collar = new THREE.Mesh(lathe([[.36,1.53],[.42,1.55],[.42,1.66],[.39,1.7],[.29,1.7],[.275,1.67],[.275,1.55]], 56), gold);
    bottle.add(collar);
    const opening = new THREE.Mesh(new THREE.CircleGeometry(.276, 48), new THREE.MeshBasicMaterial({ color: 0x6b4238 }));
    opening.rotation.x = -Math.PI / 2;
    opening.position.y = 1.55;
    bottle.add(opening);
    const dropper = new THREE.Group();
    const capY = 2.06;
    dropper.position.y = capY;
    world.add(dropper);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(.52, .53, .88, 64), gold);
    dropper.add(cap);
    const ribs = new THREE.InstancedMesh(new THREE.BoxGeometry(.019, .84, .024), gold, 72);
    const rib = new THREE.Object3D();
    for (let i = 0; i < ribs.count; i += 1) {
      const angle = (i / ribs.count) * Math.PI * 2;
      rib.position.set(Math.cos(angle) * .526, 0, Math.sin(angle) * .526);
      rib.rotation.y = -angle;
      rib.updateMatrix();
      ribs.setMatrixAt(i, rib.matrix);
    }
    dropper.add(ribs);
    [-.44, .44].forEach(y => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(.525, .028, 12, 64), gold);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      dropper.add(ring);
    });
    const bulb = new THREE.Mesh(
      lathe([[0,.4],[.36,.42],[.47,.62],[.5,.95],[.46,1.28],[.34,1.54],[.16,1.68],[0,1.72]], 48),
      new THREE.MeshStandardMaterial({ color: 0xfcf7f2, roughness: 0.48 }),
    );
    dropper.add(bulb);
    dropper.add(new THREE.Mesh(
      lathe([[.125,-.4],[.118,-1.5],[.1,-2.5],[.065,-3.1],[.024,-3.42],[0,-3.48]], 40),
      new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.08, transparent: true, opacity: 0.38, clearcoat: 1 }),
    ));
    dropper.add(new THREE.Mesh(
      lathe([[.078,-.55],[.074,-1.8],[.06,-2.7],[.034,-3.2],[0,-3.36]], 32),
      new THREE.MeshStandardMaterial({ color: 0xf3cfae, roughness: 0.3, transparent: true, opacity: 0.85 }),
    ));

    const drop = new THREE.Mesh(
      new THREE.SphereGeometry(.13, 24, 16),
      new THREE.MeshPhysicalMaterial({ color: 0xe6ad82, roughness: .09, metalness: .13, clearcoat: 1 }),
    );
    world.add(drop);

    let frame = 0;
    let contextLost = false;
    const pose = poseRef.current;
    const render = () => {
      frame = 0;
      // Pull back as the pipette clears the neck to keep the full silhouette in frame.
      const target = .85 + pose.pullback * 2.05;
      camera.position.set(0, target + 1.28, (13.2 + pose.pullback * 5.9) * Math.max(1, .62 / camera.aspect));
      camera.lookAt(0, target, 0);
      bottle.rotation.y = -.12 + pose.turn * .46;
      dropper.rotation.y = pose.turn * .65;
      dropper.position.y = capY + pose.lift * 4.18;
      const tip = dropper.position.y - 3.48;
      drop.position.y = THREE.MathUtils.lerp(tip - .13 * pose.gather, 1.56, pose.fall);
      const size = pose.gather * (1 - THREE.MathUtils.smoothstep(pose.fall, .8, 1));
      drop.visible = size > .001;
      drop.scale.set(size * .84, size * (1 + pose.fall * .48), size * .84);
      renderer.render(scene, camera);
      element.dataset.ready = 'true';
    };
    const draw = () => {
      if (!frame && !contextLost) frame = requestAnimationFrame(render);
    };
    motion.current = { draw };

    const lost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      cancelAnimationFrame(frame);
      frame = 0;
      delete element.dataset.ready;
    };
    const restored = () => {
      contextLost = false;
      draw();
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    const resize = () => {
      const width = Math.max(1, element.clientWidth);
      const height = Math.max(1, element.clientHeight);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      draw();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
      delete element.dataset.ready;
      motion.current = { draw: () => {} };
      scene.traverse(object => {
        if (object instanceof THREE.Mesh) {
          if (object instanceof THREE.InstancedMesh) object.dispose();
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach(material => material.dispose());
        }
      });
      labelTexture.dispose();
      shadowTexture.dispose();
      environment.dispose();
      renderer.dispose();
      canvas.remove();
    };
  }, []);

  useGSAP(() => {
    const element = host.current;
    const section = element?.closest('.pw-hero');
    if (!element || !section || typeof window.matchMedia !== 'function') return;
    const pose = poseRef.current;
    const media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      const lenis = new Lenis({ autoRaf: false, anchors: true, stopInertiaOnNavigate: true });
      const unsubscribe = lenis.on('scroll', ScrollTrigger.update);
      const tick = (time: number) => lenis.raf(time * 1000);
      gsap.ticker.add(tick);
      gsap.ticker.lagSmoothing(0);

      gsap.timeline({
        onUpdate: () => motion.current.draw(),
        defaults: { ease: 'sine.inOut' },
        scrollTrigger: {
          trigger: section,
          start: 'top top',
          end: () => `+=${Math.round(element.clientHeight * .72)}`,
          scrub: true,
        },
      })
        .to(pose, { lift: 1, pullback: 1, turn: 1, duration: .38 })
        .to(pose, { gather: 1, duration: .22 })
        .to(pose, { fall: 1, duration: .16, ease: 'power2.in' })
        .to(pose, { lift: 0, pullback: 0, turn: 0, duration: .24 });

      return () => {
        gsap.ticker.remove(tick);
        gsap.ticker.lagSmoothing(500, 33);
        unsubscribe();
        lenis.destroy();
        motion.current.draw();
      };
    });
    return () => media.revert();
  }, { scope: host });

  return <div className="velune-three-scene" ref={host} />;
}
