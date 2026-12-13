import { useEffect, useRef } from 'react';

// Pinned optional enhancement: CDN/WebGL failure leaves the lightweight bottle intact.
const THREE_URL = 'https://esm.sh/three@0.170.0';
export default function PerfumeCanvas({ progress, paused, onUnavailable }: { progress: number; paused: boolean; onUnavailable: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const input = useRef({ progress, paused });
  input.current = { progress, paused };
  const failure = useRef(onUnavailable); failure.current = onUnavailable;
  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    void import(/* @vite-ignore */ THREE_URL).then(T => {
      if (disposed || !host.current) return;
      const element = host.current;
      const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
      renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
      renderer.toneMapping = T.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.4;
      element.appendChild(renderer.domElement);
      const scene = new T.Scene();
      const camera = new T.PerspectiveCamera(36, 1, .1, 40); camera.position.set(0, .5, 8.5);
      scene.add(new T.HemisphereLight('#fff8ef', '#b76e79', 3));
      const key = new T.DirectionalLight('#fff5e8', 5); key.position.set(3, 5, 4); scene.add(key);
      const rim = new T.DirectionalLight('#e8b4b8', 4); rim.position.set(-4, 2, -2); scene.add(rim);
      const bottle = new T.Group(); scene.add(bottle);
      const glass = new T.MeshPhysicalMaterial({ color: '#efd4c9', metalness: .12, roughness: .19, transparent: true, opacity: .77, clearcoat: 1, side: T.DoubleSide });
      const gold = new T.MeshStandardMaterial({ color: '#b76e79', metalness: .85, roughness: .24 });
      const shape = new T.Shape(); const w = .94, h = 1.2, r = .22;
      shape.moveTo(-w+r,-h); shape.lineTo(w-r,-h); shape.quadraticCurveTo(w,-h,w,-h+r); shape.lineTo(w,h-r); shape.quadraticCurveTo(w,h,w-r,h); shape.lineTo(-w+r,h); shape.quadraticCurveTo(-w,h,-w,h-r); shape.lineTo(-w,-h+r); shape.quadraticCurveTo(-w,-h,-w+r,-h);
      const body = new T.Mesh(new T.ExtrudeGeometry(shape, { depth: .72, bevelEnabled: true, bevelSegments: 3, steps: 1, bevelSize: .08, bevelThickness: .08 }), glass);
      body.position.z = -.36; bottle.add(body);
      const neck = new T.Mesh(new T.CylinderGeometry(.29,.29,.32,32), gold); neck.position.y=1.4; bottle.add(neck);
      const cap = new T.Mesh(new T.CylinderGeometry(.49,.49,.67,48),gold); cap.position.y=1.88; bottle.add(cap);
      for(let i=0;i<24;i++) { const flute = new T.Mesh(new T.CylinderGeometry(.012,.012,.61,4),gold); const angle=i*Math.PI/12; flute.position.set(Math.cos(angle)*.495,1.88,Math.sin(angle)*.495); bottle.add(flute); }
      const labelCanvas=document.createElement('canvas'); labelCanvas.width=512; labelCanvas.height=512;
      const ctx=labelCanvas.getContext('2d');
      if(ctx) { ctx.fillStyle='#fbf3ec'; ctx.fillRect(0,0,512,512); ctx.strokeStyle='#b76e79'; ctx.lineWidth=3; ctx.strokeRect(18,18,476,476); ctx.fillStyle='#3b2a26'; ctx.textAlign='center'; ctx.font='28px Georgia'; ctx.fillText('P R I C E W I S E',256,110); ctx.font='italic 100px Georgia'; ctx.fillText('Rose',256,270); ctx.font='20px sans-serif'; ctx.fillText('EAU DE BEAUTÉ',256,373); ctx.fillText('50 ML · THE EDIT',256,415); }
      const texture = new T.CanvasTexture(labelCanvas);
      const label = new T.Mesh(new T.PlaneGeometry(1.35,1.35),new T.MeshBasicMaterial({map:texture})); label.position.set(0,-.04,.455); bottle.add(label);
      const petals = new T.Group(); scene.add(petals);
      const petalShape=new T.Shape(); petalShape.moveTo(0,0); petalShape.bezierCurveTo(.3,.3,.35,.55,0,.65); petalShape.bezierCurveTo(-.35,.4,-.2,.1,0,0);
      const petalGeometry=new T.ShapeGeometry(petalShape,8);
      const petalMaterial=new T.MeshStandardMaterial({color:'#b76e79',roughness:.7,side:T.DoubleSide});
      for(let i=0;i<9;i++) { const p=new T.Mesh(petalGeometry,petalMaterial); p.position.set(Math.sin(i*8)*2.4,(i%5)-2,-.5); p.rotation.set(i,i*.4,i); petals.add(p); }
      let visible=true, mouseX=0, mouseY=0, elapsed=0, last=0, frame=0;
      const observer=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;}); observer.observe(element);
      const resize=new ResizeObserver(()=>{const {width,height}=element.getBoundingClientRect(); renderer.setSize(width,height); camera.aspect=width/height; camera.updateProjectionMatrix();}); resize.observe(element);
      const move=(event:PointerEvent)=>{const rect=element.getBoundingClientRect(); mouseX=(event.clientX-rect.left)/rect.width-.5; mouseY=(event.clientY-rect.top)/rect.height-.5;};
      element.addEventListener('pointermove',move);
      const lost=(event:Event)=>{event.preventDefault(); failure.current();}; renderer.domElement.addEventListener('webglcontextlost',lost);
      const render=(now:number)=>{
        frame=requestAnimationFrame(render);
        const delta=Math.min((now-last)/1000,.05); last=now;
        if(!visible || document.hidden) return;
        if(!input.current.paused) {
          elapsed+=delta; bottle.rotation.y=Math.sin(elapsed*.55)*.48+mouseX*.9+input.current.progress*Math.PI*2;
          bottle.rotation.z=Math.sin(elapsed*.65)*.08-mouseX*.18; bottle.rotation.x=mouseY*.2; bottle.position.y=Math.sin(elapsed*1.2)*.13;
          petals.children.forEach((p: {position:{y:number};rotation:{z:number}},i:number)=>{p.position.y=2.7-((elapsed*.24+i*.7)%5.4);p.rotation.z=elapsed*.3+i;});
        }
        renderer.render(scene,camera); element.classList.add('is-rendered');
      }; frame=requestAnimationFrame(render);
      cleanup=()=>{cancelAnimationFrame(frame);observer.disconnect();resize.disconnect();element.removeEventListener('pointermove',move);renderer.domElement.removeEventListener('webglcontextlost',lost);scene.traverse((object: {geometry?: {dispose:()=>void};material?: {dispose:()=>void}})=>{object.geometry?.dispose();object.material?.dispose();});texture.dispose();renderer.dispose();renderer.domElement.remove();};
    }).catch(()=>failure.current());
    return ()=>{disposed=true;cleanup();};
  },[]);
  return <div ref={host} className="pw-webgl" aria-hidden="true" />;
}
