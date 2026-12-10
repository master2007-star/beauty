import { useEffect, useRef, useState } from 'react';
import { useReducedMotion, motion } from 'framer-motion';
import { PerfumeStage } from './PerfumeStage';

const steps = [
  ['Search', 'Your next obsession starts here.', 'A daily SPF. A signature scent. Search the beauty you love, across brands and retailers.'],
  ['Compare', 'One favourite. Every possibility.', 'Compare the same size and shade. Selling price, availability and last checked time, side by side.'],
  ['Best Price', 'Beautiful things. Better decisions.', 'Only the lowest verified, in-stock offer earns our Best Price badge. Unknown prices stay unknown.'],
  ['Buy', 'Make it part of your ritual.', 'Go directly to the retailer’s product page. Confirm delivery and your final total before checkout.'],
];
export function BeautyStory() {
  const root = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const [progress,setProgress]=useState(0);
  useEffect(()=>{
    if(reduced || !matchMedia('(min-width: 900px)').matches) return;
    let disposed=false; let destroy=()=>{};
    const urls=['https://esm.sh/gsap@3.12.5','https://esm.sh/gsap@3.12.5/ScrollTrigger','https://esm.sh/lenis@1.1.18'];
    void Promise.all(urls.map(url=>import(/* @vite-ignore */ url))).then(([g,s,l])=>{
      if(disposed || !root.current) return;
      const gsap=g.gsap || g.default; const ScrollTrigger=s.ScrollTrigger || s.default; gsap.registerPlugin(ScrollTrigger);
      const lenis=new l.default({duration:1.05, smoothWheel:true, prevent:(node:HTMLElement)=>Boolean(node.closest('[role="dialog"], [data-lenis-prevent]'))});
      const tick=(time:number)=>lenis.raf(time*1000); gsap.ticker.add(tick); lenis.on('scroll',ScrollTrigger.update);
      const trigger=ScrollTrigger.create({trigger:root.current,start:'top top',end:'bottom bottom',onUpdate:(self:{progress:number})=>setProgress(self.progress)});
      destroy=()=>{trigger.kill();gsap.ticker.remove(tick);lenis.destroy();};
    }).catch(()=>{ /* Native sticky story remains readable without optional animation modules. */ });
    return ()=>{disposed=true;destroy();};
  },[reduced]);
  const active=Math.min(3,Math.floor(progress*4));
  return <section ref={root} className="pw-story" id="about">
    <div className="pw-story-sticky">
      <div className="pw-story-intro"><p className="pw-eyebrow">A MORE CONSIDERED WAY TO SHOP</p><h2>Beauty is personal.<br /><em>Overpaying isn’t.</em></h2><a href="#catalog" className="pw-text-link">Skip to the beauty edit ↗</a></div>
      <div className="pw-story-bottle"><PerfumeStage progress={progress} /></div>
      <div className="pw-story-steps">{steps.map(([label,title,description],i)=><motion.article key={label} className={i===active?'is-active':''} animate={{opacity:reduced?1:i===active?1:.45}}><span className="pw-step-number">0{i+1}</span><div><p className="pw-eyebrow">{label}</p><h3>{title}</h3><p>{description}</p></div></motion.article>)}<div className="pw-story-progress"><span style={{transform:`scaleX(${progress})`}} /></div></div>
    </div>
  </section>;
}
