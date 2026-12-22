import { useEffect, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import type { BottlePose } from '../hooks/useDiscoveryMotion';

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
    if (!window.WebGL2RenderingContext) return;
    let renderer: THREE.WebGLRenderer;
    try {
      const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
      if (!context) return;
      renderer = new THREE.WebGLRenderer({ canvas, context });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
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

    // The lathed body, ribbed collar, bulb and glass pipette use the profiles in public/velune.html.
    const bottle = new THREE.Group();
    world.add(bottle);
    const lathe = (points: number[][], segments: number) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), segments);
    const glass = new THREE.Mesh(
      lathe([[0,-2.15],[.62,-2.15],[.70,-2.12],[.75,-2.06],[.78,-1.96],[.79,-1.82],[.79,.62],[.785,.76],[.77,.9],[.73,1.04],[.68,1.16],[.61,1.26],[.52,1.34],[.44,1.39],[.38,1.44],[.36,1.51],[.35,1.58],[.35,1.66]], 72),
      new THREE.MeshPhysicalMaterial({ color: 0xf3d9d0, roughness: .43, transmission: .30, thickness: .32, ior: 1.46, clearcoat: .35, clearcoatRoughness: .5 }),
    );
    bottle.add(glass);
    bottle.add(new THREE.Mesh(
      lathe([[0,-2.06],[.58,-2.06],[.69,-1.94],[.71,-1.6],[.71,-.1],[0,-.1]], 56),
      new THREE.MeshStandardMaterial({ color: 0xe1b7a4, roughness: .56 }),
    ));
    const labelCanvas = document.createElement('canvas');
    labelCanvas.width = 720;
    labelCanvas.height = 640;
    const context = labelCanvas.getContext('2d');
    if (context) {
      context.textAlign = 'center';
      context.fillStyle = '#2a1218';
      context.font = '500 72px Georgia, serif';
      context.fillText('P R I C E W I S E', 360, 250);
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

    const tipOffset = -3.48;
    const surfaceY = -2.14;
    const dropRadius = .25;
    const drop = new THREE.Mesh(
      lathe([[0, -1], [.48, -.89], [.82, -.65], [1, -.30], [.96, .04], [.74, .41], [.38, .75], [.11, .96], [0, 1.06]], 48),
      new THREE.MeshPhysicalMaterial({
        color: 0xedbc99, roughness: .09, transmission: .25, thickness: .3, ior: 1.4,
        clearcoat: 1, transparent: true,
      }),
    );
    world.add(drop);

    const pool = new THREE.Mesh(
      new THREE.SphereGeometry(1, 48, 24),
      new THREE.MeshPhysicalMaterial({
        color: 0xdca895, roughness: .22, clearcoat: 1, transparent: true, depthWrite: false,
      }),
    );
    pool.position.y = surfaceY;
    world.add(pool);

    const rippleGeometry = new THREE.RingGeometry(.973, 1, 96);
    const ripples = Array.from({ length: 3 }, () => {
      const ring = new THREE.Mesh(rippleGeometry, new THREE.MeshBasicMaterial({
        color: 0xfff0e8, transparent: true, depthWrite: false, side: THREE.DoubleSide,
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
      ground.position.x = .4 + bottle.position.x;
      dropper.position.y = capY + lift * 4.55;
      dropper.rotation.y = lift * .65;
      const tip = dropper.position.y + tipOffset;

      const stretch = smoothstep(gather, .6, 1) * (1 - smoothstep(fall, 0, .35));
      const spread = smoothstep(ripple, 0, .36);
      const size = dropRadius * gather;
      const dropHeight = size * (1 + stretch * .54 + fall * .18) * (1 - spread * .77);
      drop.position.y = lerp(tip - dropHeight, surfaceY + dropHeight, fall);
      drop.visible = gather > .001 && spread < 1;
      drop.material.opacity = 1 - spread;
      drop.scale.set(size * (1 - stretch * .2 + spread * .75), dropHeight, size * (1 - stretch * .2 + spread * .75));
      pool.visible = ripple > 0;
      pool.scale.set(.18 + spread * .62, .07 - spread * .046, .18 + spread * .62);
      pool.material.opacity = spread * (1 - ripple * .7);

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

    const lost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      cancelAnimationFrame(frame);
      frame = 0;
      delete element.dataset.ready;
      onReady(false);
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
      delete pose.draw;
      onReady(false);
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
  }, [poseRef, onReady]);

  return <div className="velune-three-scene" ref={host} />;
}
