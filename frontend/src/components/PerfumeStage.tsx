import { lazy, Suspense, useEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
const PerfumeCanvas = lazy(() => import('./PerfumeCanvas'));
export function PerfumeFallback() {
  return <div className="pw-bottle-still" aria-hidden="true"><div className="pw-bottle-cap" /><div className="pw-bottle-neck" /><div className="pw-bottle-glass"><div className="pw-bottle-label"><span>PRICEWISE</span><i>Rose</i><small>EAU DE BEAUTÉ<br />50 ML · THE EDIT</small></div></div><div className="pw-bottle-shadow" /></div>;
}
export function PerfumeStage({ progress = 0 }: { progress?: number }) {
  const reduced = useReducedMotion();
  const [desktop, setDesktop] = useState(false);
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const query = matchMedia('(min-width: 900px) and (pointer: fine)');
    const update = () => setDesktop(query.matches);
    update(); query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return <div className={`pw-perfume-stage ${paused ? 'is-paused' : ''}`} role="group" aria-label="Frosted rose perfume bottle with a sculpted rose-gold cap">
    <div className="pw-orbit pw-orbit-one" /><div className="pw-orbit pw-orbit-two" /><PerfumeFallback />
    {desktop && !reduced && !failed && <Suspense fallback={null}><PerfumeCanvas progress={progress} paused={paused} onUnavailable={() => setFailed(true)} /></Suspense>}
    <span className="pw-petal pw-petal-one" /><span className="pw-petal pw-petal-two" /><span className="pw-petal pw-petal-three" />
    {desktop && !reduced && !failed && <button className="pw-motion-toggle" onClick={() => setPaused(!paused)} aria-pressed={paused}>{paused ? 'Play motion' : 'Pause motion'}</button>}
  </div>;
}
