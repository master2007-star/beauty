import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useReducedMotion } from 'framer-motion';

export function VeluneBottleScene() {
  const host = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const element = host.current;
    if (!element) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    element.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 60);
    scene.add(new THREE.HemisphereLight(0xfff3ea, 0xbd8f80, 0.9));
    const key = new THREE.DirectionalLight(0xffffff, 2.3);
    key.position.set(-5.5, 7, 4.5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.radius = 6;
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xffe2d2, 1.3);
    rim.position.set(5, 3.5, -4);
    scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffffff, 0.5);
    fill.position.set(-3, 1, 6);
    scene.add(fill);

    const world = new THREE.Group();
    scene.add(world);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.2 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -2.17;
    ground.receiveShadow = true;
    world.add(ground);

    const bottle = new THREE.Group();
    world.add(bottle);
    const lathe = (points: number[][], segments: number) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), segments);
    const glass = new THREE.Mesh(
      lathe([[0,-2.15],[.62,-2.15],[.75,-2.06],[.79,-1.82],[.79,.62],[.77,.9],[.68,1.16],[.52,1.34],[.38,1.44],[.35,1.58],[.35,1.66]], 72),
      new THREE.MeshPhysicalMaterial({ color: 0xf3d9d0, roughness: 0.46, metalness: 0, transparent: true, opacity: 0.9, clearcoat: 0.35, clearcoatRoughness: 0.5 }),
    );
    glass.castShadow = true;
    bottle.add(glass);
    bottle.add(new THREE.Mesh(
      lathe([[0,-2.06],[.58,-2.06],[.69,-1.94],[.71,-1.6],[.71,-.1],[0,-.1]], 56),
      new THREE.MeshStandardMaterial({ color: 0xf0d2c6, roughness: 0.5, transparent: true, opacity: 0.65 }),
    ));
    const labelCanvas = document.createElement('canvas');
    labelCanvas.width = 720;
    labelCanvas.height = 640;
    const context = labelCanvas.getContext('2d');
    if (context) {
      context.textAlign = 'center';
      context.fillStyle = '#2a1218';
      context.font = '500 88px Georgia, serif';
      context.fillText('P R I C E W I S E', 360, 250);
      context.fillStyle = '#5d4046';
      context.font = '600 30px sans-serif';
      context.fillText('V I T A M I N   C', 360, 330);
      context.fillStyle = '#8a6a6e';
      context.font = '500 21px sans-serif';
      context.fillText('HYALURONIC ACID 2% · B5', 360, 378);
      context.font = '500 20px sans-serif';
      context.fillText('30 ml e 1.0 fl oz', 360, 560);
    }
    const labelTexture = new THREE.CanvasTexture(labelCanvas);
    labelTexture.anisotropy = 8;
    const label = new THREE.Mesh(
      new THREE.CylinderGeometry(.798, .798, 1.7, 72, 1, true, -1.05, 2.1),
      new THREE.MeshStandardMaterial({ map: labelTexture, transparent: true, roughness: 0.6, side: THREE.DoubleSide, depthWrite: false }),
    );
    label.position.y = -.78;
    bottle.add(label);

    const gold = new THREE.MeshStandardMaterial({ color: 0xc9a45f, roughness: 0.3, metalness: 0.9 });
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(.4, .42, .14, 56), gold);
    collar.position.y = 1.6;
    bottle.add(collar);
    const dropper = new THREE.Group();
    const capY = 2.06;
    dropper.position.y = capY;
    world.add(dropper);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(.52, .53, .88, 64), gold);
    cap.castShadow = true;
    dropper.add(cap);
    for (let i = 0; i < 72; i += 1) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(.02, .86, .02), gold);
      const angle = (i / 72) * Math.PI * 2;
      rib.position.set(Math.cos(angle) * .532, 0, Math.sin(angle) * .532);
      dropper.add(rib);
    }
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
    bulb.castShadow = true;
    dropper.add(bulb);
    dropper.add(new THREE.Mesh(
      lathe([[.125,-.4],[.118,-1.5],[.1,-2.5],[.065,-3.1],[.024,-3.42],[0,-3.48]], 40),
      new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.08, transparent: true, opacity: 0.38, clearcoat: 1 }),
    ));
    dropper.add(new THREE.Mesh(
      lathe([[.078,-.55],[.074,-1.8],[.06,-2.7],[.034,-3.2],[0,-3.36]], 32),
      new THREE.MeshStandardMaterial({ color: 0xf3cfae, roughness: 0.3, transparent: true, opacity: 0.85 }),
    ));

    let frame = 0;
    const started = performance.now();
    const resize = () => {
      const width = Math.max(1, element.clientWidth);
      const height = Math.max(1, element.clientHeight);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    const animate = (now: number) => {
      const rect = element.getBoundingClientRect();
      const progress = reduced ? 0 : THREE.MathUtils.clamp(-rect.top / Math.max(1, window.innerHeight), 0, 1);
      const lift = THREE.MathUtils.smoothstep(progress, 0.03, 0.27);
      const macro = THREE.MathUtils.smoothstep(progress, 0.27, 0.5);
      const settle = THREE.MathUtils.smoothstep(progress, 0.84, 1);
      const mobile = window.innerWidth < 820;
      const idle = reduced ? 0 : Math.sin((now - started) * 0.00105) * 0.07;
      world.position.set(mobile ? 0 : 0.35, idle + (mobile ? 0.95 : -0.1) - macro * (mobile ? 0.7 : 0.55) + settle * (mobile ? 0.7 : 0.55), 0);
      world.scale.setScalar((mobile ? 0.58 : 0.9) * (1 + macro * 0.12 - settle * 0.12));
      bottle.position.y = -macro * 1.2 + settle * 1.2;
      bottle.rotation.y = Math.sin(progress * Math.PI) * 0.5 + (reduced ? 0 : Math.sin(progress * Math.PI * 2) * 0.12);
      dropper.position.y = capY + lift * 1.55 * (1 - THREE.MathUtils.smoothstep(progress, 0.88, 1));
      dropper.rotation.y = lift * 0.6 + (reduced ? 0 : Math.sin((now - started) * 0.0006) * 0.05);
      camera.position.set(0, 0.2, (mobile ? 9.8 : 8.2) - macro * (mobile ? 2.5 : 1.8) + settle * (mobile ? 2.5 : 1.8));
      camera.lookAt(0, 0, 0);
      renderer.render(scene, camera);
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      scene.traverse(object => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach(material => material.dispose());
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [reduced]);

  return <div className="velune-three-scene" ref={host} />;
}
