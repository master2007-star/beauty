import { useEffect, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import type { BottlePose } from '../hooks/useDiscoveryMotion';
import { makeSerumBottle } from './serumBottle';
import { mountVeluneCanvasFallback } from './veluneCanvasFallback';

export function VeluneBottleScene({ poseRef, onReady }: {
  poseRef: RefObject<BottlePose>;
  onReady: (ready: boolean) => void;
}) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const pose = poseRef.current;

    const canvas = document.createElement('canvas');
    let renderer: THREE.WebGLRenderer;
    try {
      // Some GPUs can render WebGL2 but reject an antialiased drawing buffer.
      const context = canvas.getContext('webgl2', { alpha: true, antialias: true })
        ?? canvas.getContext('webgl2', { alpha: true, antialias: false });
      if (!context) return mountVeluneCanvasFallback(element, pose, onReady);
      renderer = new THREE.WebGLRenderer({ canvas, context });
    } catch {
      return mountVeluneCanvasFallback(element, pose, onReady);
    }
    // Keep the refraction buffer at the same resolution as the antialiased canvas.
    renderer.transmissionResolutionScale = 1;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = .98;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    element.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    // Alternating softboxes and dark flags define the edges of the glass and metal.
    const studio = new THREE.Scene();
    studio.background = new THREE.Color(0x77716b);
    const panelGeometry = new THREE.PlaneGeometry(1, 1);
    const softbox = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.1, 2.95, 2.75), side: THREE.DoubleSide });
    const flag = new THREE.MeshBasicMaterial({ color: 0x221f1e, side: THREE.DoubleSide });
    const panels = [
      [-4, 2, 4, 2.3, 11], [-4.5, 1, 1.7, .8, 9], [4, 1, -.7, 1.25, 9],
      [4.7, 1, 1.6, 1.1, 8], [0, 6, -3, 7, 4],
    ];
    for (const [index, [x, y, z, width, height]] of panels.entries()) {
      const panel = new THREE.Mesh(panelGeometry, index % 2 === 0 ? softbox : flag);
      panel.position.set(x, y, z);
      panel.scale.set(width, height, 1);
      panel.lookAt(0, 0, 0);
      studio.add(panel);
    }
    const makeEnvironment = () => {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const environment = pmrem.fromScene(studio);
      pmrem.dispose();
      scene.environment = environment.texture;
      return environment;
    };
    let environment = makeEnvironment();

    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 60);
    scene.add(new THREE.HemisphereLight(0xfffcf6, 0xc7b6a2, .56));
    const key = new THREE.DirectionalLight(0xfffaf2, 1.35);
    key.position.set(-5.5, 7, 4.5);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xffeedb, 1.1);
    rim.position.set(5, 3.5, -4);
    scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffffff, .32);
    fill.position.set(-3, 1, 6);
    scene.add(fill);

    const world = new THREE.Group();
    scene.add(world);
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = shadowCanvas.height = 128;
    const shadowContext = shadowCanvas.getContext('2d')!;
    const gradient = shadowContext.createRadialGradient(64, 64, 3, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(70, 51, 37, .36)');
    gradient.addColorStop(.38, 'rgba(85, 65, 47, .19)');
    gradient.addColorStop(1, 'rgba(96, 76, 62, 0)');
    shadowContext.fillStyle = gradient;
    shadowContext.fillRect(0, 0, 128, 128);
    const shadowTexture = new THREE.CanvasTexture(shadowCanvas);
    shadowTexture.colorSpace = THREE.SRGBColorSpace;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 3.65),
      new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false, toneMapped: false }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(.85, -2.17, -.2);
    world.add(ground);
    const { bottle, dropper, labelTexture } = makeSerumBottle(renderer);
    const contact = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.18), ground.material.clone());
    contact.rotation.x = ground.rotation.x;
    contact.position.y = -2.16;
    contact.material.opacity = .8;
    bottle.add(contact);
    const capY = 2.06;
    world.add(bottle, dropper);

    const tipOffset = -3.48;
    const surfaceY = -2.14;
    const dropRadius = .25;
    const dropProfile = new THREE.Path();
    dropProfile.moveTo(0, -1);
    dropProfile.bezierCurveTo(.62, -1, 1.02, -.66, 1, -.25);
    dropProfile.bezierCurveTo(.99, .14, .74, .48, .39, .76);
    dropProfile.bezierCurveTo(.23, .89, .09, .98, 0, 1);
    const drop = new THREE.Mesh(
      new THREE.LatheGeometry(dropProfile.getPoints(24), 160),
      new THREE.MeshPhysicalMaterial({
        color: 0xf1c68c, roughness: .065, transmission: .92, thickness: 1.5, ior: 1.44,
        attenuationColor: 0xc98135, attenuationDistance: .54, premultipliedAlpha: true,
      }),
    );
    world.add(drop);

    const pool = new THREE.Mesh(
      new THREE.SphereGeometry(1, 96, 48),
      new THREE.MeshPhysicalMaterial({
        color: 0xb98553, roughness: .18, clearcoat: 1, clearcoatRoughness: .10,
        transparent: true, depthWrite: false,
      }),
    );
    pool.position.y = surfaceY;
    world.add(pool);

    const rippleGeometry = new THREE.RingGeometry(.973, 1, 96);
    const ripples = Array.from({ length: 3 }, () => {
      const ring = new THREE.Mesh(rippleGeometry, new THREE.MeshBasicMaterial({
        color: 0xb39070, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = surfaceY;
      world.add(ring);
      return ring;
    });

    let frame = 0;
    let contextLost = false;
    const render = () => {
      frame = 0;
      const { lift, macro, gather, fall, ripple } = pose;
      const { lerp, smoothstep } = THREE.MathUtils;
      const portrait = 1 - smoothstep(camera.aspect, .68, 1.12);
      const narrow = Math.max(1, .42 / camera.aspect);
      bottle.rotation.y = -.10 + lift * .52;
      bottle.position.set(-macro * 2.1, -macro * .64, -macro * .35);
      ground.position.x = .85 + bottle.position.x;
      dropper.position.y = capY + lift * 4.55;
      dropper.rotation.y = lift * .65;
      const tip = dropper.position.y + tipOffset;

      const stretch = smoothstep(gather, .6, 1) * (1 - smoothstep(fall, 0, .35));
      const spread = smoothstep(ripple, 0, .36);
      const size = dropRadius * gather;
      const dropHeight = size * (1 + stretch * .54 + fall * .18) * (1 - spread);
      drop.position.y = lerp(tip - dropHeight, surfaceY + dropHeight, fall);
      drop.visible = gather > .001 && spread < 1;
      drop.scale.set(size * (1 - stretch * .2 + spread * .75), dropHeight, size * (1 - stretch * .2 + spread * .75));
      pool.visible = ripple > 0;
      pool.scale.set(.18 + spread * .62, .07 - spread * .046, .18 + spread * .62);
      pool.material.opacity = spread * (1 - ripple * .7) * .68;

      ripples.forEach((ring, index) => {
        const wave = Math.max(0, ripple - index * .12);
        ring.visible = wave > 0;
        ring.scale.setScalar(.23 + wave * 3.2);
        ring.material.opacity = .84 * (1 - wave) * smoothstep(wave, 0, .09);
      });

      // Fit the full pipette during the lift, then track the drop down to the lit surface.
      const wideTarget = lerp(.65 + portrait * .96, 3.04, lift);
      const followDrop = lerp(tip - .26, surfaceY, fall) + Math.sin(fall * Math.PI) * 1.36;
      const target = lerp(wideTarget, followDrop, macro);
      const distance = lerp(12.3 + portrait * 2.7, 19.7, lift);
      const macroDistance = lerp(6.3 + portrait * 1.15, 5.5 + portrait, fall);
      const elevation = lerp(.94, lerp(.28, 3.55, fall), macro);
      camera.position.set(0, target + elevation, lerp(distance, macroDistance, macro) * narrow);
      camera.lookAt(0, target, 0);
      renderer.render(scene, camera);
      if (!element.dataset.ready) {
        element.dataset.ready = 'true';
        onReady(true);
      }
    };
    const draw = () => {
      if (!frame && !contextLost) frame = requestAnimationFrame(render);
    };
    pose.draw = draw;

    const disposeSceneResources = () => {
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
      panelGeometry.dispose();
      softbox.dispose();
      flag.dispose();
    };
    const lost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      cancelAnimationFrame(frame);
      frame = 0;
      // Release old GPU registrations before Three.js initializes the restored context.
      disposeSceneResources();
      delete element.dataset.ready;
      onReady(false);
    };
    const restored = () => {
      environment = makeEnvironment();
      contextLost = false;
      draw();
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    const resize = () => {
      const width = Math.max(1, element.clientWidth);
      const height = Math.max(1, element.clientHeight);
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      if (renderer.getPixelRatio() !== pixelRatio) renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      draw();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    window.addEventListener('resize', resize);
    resize();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
      delete element.dataset.ready;
      delete pose.draw;
      onReady(false);
      disposeSceneResources();
      renderer.dispose();
      canvas.remove();
    };
  }, [poseRef, onReady]);

  return <div className="velune-three-scene" ref={host} />;
}
