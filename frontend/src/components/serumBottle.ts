import * as THREE from 'three';

function lathe(profile: [number, number][], segments: number) {
  return new THREE.LatheGeometry(profile.map(([radius, y]) => new THREE.Vector2(radius, y)), segments);
}

function makeLabel(renderer: THREE.WebGLRenderer) {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 2048;
  const ink = canvas.getContext('2d')!;
  ink.scale(canvas.width / 768, canvas.height / 896);
  ink.translate(384, 0);

  // A die-cut, warm porcelain stock with two foil rules and a small drop hallmark.
  const paper = ink.createLinearGradient(-384, 0, 384, 896);
  paper.addColorStop(0, '#f5eee0');
  paper.addColorStop(.45, '#fffaf0');
  paper.addColorStop(1, '#e9dbc4');
  ink.beginPath();
  ink.roundRect(-378, 6, 756, 884, 24);
  ink.fillStyle = paper;
  ink.fill();
  ink.strokeStyle = '#896b43';
  ink.lineWidth = 3;
  ink.strokeRect(-347, 38, 694, 820);
  ink.lineWidth = 1;
  ink.strokeRect(-335, 50, 670, 796);

  ink.beginPath();
  ink.moveTo(0, 104);
  ink.bezierCurveTo(-18, 137, -39, 156, -39, 181);
  ink.bezierCurveTo(-39, 232, 39, 232, 39, 181);
  ink.bezierCurveTo(39, 156, 18, 137, 0, 104);
  ink.strokeStyle = '#785935';
  ink.lineWidth = 4;
  ink.stroke();
  ink.beginPath();
  ink.moveTo(-19, 177);
  ink.quadraticCurveTo(-22, 197, -4, 202);
  ink.stroke();

  ink.textAlign = 'center';
  ink.fillStyle = '#332a21';
  ink.font = '46px Georgia, serif';
  ink.fillText('P R I C E W I S E', 0, 297);
  ink.fillStyle = '#795c38';
  ink.fillRect(-65, 338, 130, 3);
  ink.fillStyle = '#332a21';
  ink.font = 'italic 124px Georgia, serif';
  ink.fillText('First Light', 0, 507, 615);
  ink.font = '500 37px Arial, sans-serif';
  ink.fillText('S E R U M   S T U D Y', 0, 602);
  ink.fillStyle = '#795c38';
  ink.fillRect(-278, 678, 556, 2);
  ink.font = '500 32px Arial, sans-serif';
  ink.fillText('E D I T I O N   0 1', 0, 752);
  ink.font = '30px Georgia, serif';
  ink.fillText('30 mL / 1.0 fl oz', 0, 808);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return texture;
}

export function makeSerumBottle(renderer: THREE.WebGLRenderer) {
  const bottle = new THREE.Group();
  const dropper = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({ color: 0xc3975e, roughness: .29, metalness: 1 });
  const polishedBrass = new THREE.MeshStandardMaterial({ color: 0xdfb984, roughness: .18, metalness: 1 });

  // Return down the inner wall to model a hollow neck, heavy heel, and recessed punt.
  const glass = lathe([
    [0, -2.06], [.45, -2.06], [.62, -2.14], [.74, -2.14], [.82, -2.1],
    [.87, -2.02], [.89, -1.9], [.89, .68], [.88, .8], [.85, .92],
    [.79, 1.02], [.68, 1.11], [.53, 1.18], [.42, 1.24], [.37, 1.32],
    [.35, 1.41], [.35, 1.62], [.34, 1.67], [.285, 1.67], [.269, 1.63],
    [.269, 1.37], [.3, 1.26], [.36, 1.17], [.49, 1.1], [.65, 1.02],
    [.75, .93], [.79, .81], [.80, .67], [.80, -1.71], [.78, -1.79],
    [.69, -1.86], [0, -1.86],
  ], 192);
  bottle.add(new THREE.Mesh(glass, new THREE.MeshPhysicalMaterial({
    color: 0xfffbf4, roughness: .075, transmission: 1, thickness: .15,
    ior: 1.49, attenuationColor: 0xe5c59b, attenuationDistance: 1.1,
    premultipliedAlpha: true,
  })));

  // Keep the serum volume in the opaque pass so the glass can refract its meniscus.
  bottle.add(new THREE.Mesh(lathe([
    [0, -1.85], [.66, -1.85], [.75, -1.79], [.793, -1.68],
    [.793, .51], [.79, .565], [.772, .576], [.742, .539], [.68, .517], [0, .513],
  ], 160), new THREE.MeshPhysicalMaterial({
    color: 0xad672d, roughness: .33, clearcoat: .42, clearcoatRoughness: .22,
  })));

  const labelTexture = makeLabel(renderer);
  // The sticker sits outside the glass and should not appear in its refraction buffer.
  const label = new THREE.Mesh(
    new THREE.CylinderGeometry(.896, .896, 1.59, 128, 1, true, -.82, 1.64),
    new THREE.MeshStandardMaterial({
      map: labelTexture, transparent: true, alphaTest: .5, alphaToCoverage: true, roughness: .86,
    }),
  );
  label.position.y = -.68;
  bottle.add(label);

  bottle.add(new THREE.Mesh(lathe([
    [.345, 1.44], [.39, 1.44], [.433, 1.48], [.449, 1.526], [.449, 1.591],
    [.411, 1.616], [.37, 1.616], [.37, 1.66], [.35, 1.679], [.286, 1.679],
    [.269, 1.655], [.269, 1.54],
  ], 128), polishedBrass));
  const opening = new THREE.Mesh(new THREE.CircleGeometry(.27, 96), new THREE.MeshBasicMaterial({ color: 0x362821 }));
  opening.rotation.x = -Math.PI / 2;
  opening.position.y = 1.46;
  bottle.add(opening);

  dropper.add(new THREE.Mesh(lathe([
    [0, -.457], [.459, -.457], [.505, -.443], [.531, -.414], [.531, -.34],
    [.505, -.311], [.497, -.265], [.492, .29], [.501, .343],
    [.523, .368], [.523, .414], [.488, .448], [.4, .454], [0, .454],
  ], 160), brass));

  // Rounded vertical flutes share a single draw call. The bright turned rings frame them.
  const ribs = new THREE.InstancedMesh(new THREE.CylinderGeometry(.014, .014, .617, 16), brass, 88);
  const rib = new THREE.Object3D();
  for (let i = 0; i < ribs.count; i += 1) {
    const angle = (i / ribs.count) * Math.PI * 2;
    rib.position.set(Math.sin(angle) * .497, .017, Math.cos(angle) * .497);
    rib.updateMatrix();
    ribs.setMatrixAt(i, rib.matrix);
  }
  dropper.add(ribs);
  for (const [y, radius] of [[-.401, .526], [-.345, .523], [.379, .521], [.424, .501]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, .012, 12, 128), polishedBrass);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y;
    dropper.add(ring);
  }

  const bulbProfile = new THREE.Path();
  bulbProfile.moveTo(0, .416);
  bulbProfile.lineTo(.352, .416);
  bulbProfile.bezierCurveTo(.48, .424, .471, .521, .411, .547);
  bulbProfile.bezierCurveTo(.36, .572, .418, .707, .442, .882);
  bulbProfile.bezierCurveTo(.502, 1.327, .303, 1.709, 0, 1.709);
  dropper.add(new THREE.Mesh(new THREE.LatheGeometry(bulbProfile.getPoints(20), 160), new THREE.MeshPhysicalMaterial({
    color: 0x282421, roughness: .48, sheen: .32, sheenColor: 0x87796c,
    sheenRoughness: .65, clearcoat: .12, clearcoatRoughness: .44,
  })));

  dropper.add(new THREE.Mesh(lathe([
    [.01, -3.4], [.013, -3.48], [.022, -3.48], [.026, -3.4],
    [.065, -3.10], [.10, -2.5], [.118, -1.5], [.125, -.4],
  ], 128), new THREE.MeshPhysicalMaterial({
    color: 0xfff9ef, roughness: .065, transmission: 1, thickness: .035, ior: 1.46,
    premultipliedAlpha: true,
  })));
  dropper.add(new THREE.Mesh(lathe([
    [0, -3.46], [.015, -3.46], [.024, -3.35], [.046, -3.08], [.069, -2.7], [.076, -2.32],
    [.072, -2.25], [0, -2.28],
  ], 96), new THREE.MeshPhysicalMaterial({ color: 0xb77936, roughness: .24, clearcoat: .65 })));

  return { bottle, dropper, labelTexture };
}
