import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Moon, Plus, Sun, Trash2 } from 'lucide-react';
import { useCatalogue } from '../hooks/useCatalogue';
import { buildRoutine, findRoutineConflicts, type RoutineConcern, type RoutinePhase, type RoutineSkinType } from '../lib/routineBuilder';

const STORAGE_KEY = 'pricewise-saved-routine';
const concerns: RoutineConcern[] = ['acne', 'dryness', 'uneven tone', 'texture'];
const skinTypes: RoutineSkinType[] = ['oily', 'dry', 'combination', 'normal', 'sensitive'];

export const RoutinesPage: React.FC = () => {
  const { products } = useCatalogue();
  const [skinType, setSkinType] = useState<RoutineSkinType>('combination');
  const [selectedConcerns, setSelectedConcerns] = useState<RoutineConcern[]>(['dryness']);
  const [budget, setBudget] = useState(2500);
  const [phase, setPhase] = useState<RoutinePhase>('AM');
  const [routine, setRoutine] = useState(() => buildRoutine([], { skinType: 'combination', concerns: ['dryness'], budget: 2500, phase: 'AM' }));
  const [saved, setSaved] = useState(false);

  useEffect(() => { setRoutine(buildRoutine(products, { skinType, concerns: selectedConcerns, budget, phase })); }, [products, skinType, selectedConcerns, budget, phase]);
  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) { setRoutine(JSON.parse(stored)); setSaved(true); }
    } catch { /* Ignore malformed local data and allow a fresh build. */ }
  }, []);

  const swapStep = (stepId: string) => setRoutine((current) => {
    const step = current.steps.find((item) => item.id === stepId);
    if (!step) return current;
    const excluded = new Set(current.steps.filter((item) => item.product).map((item) => item.product?.id));
    const matches = (product: import('../types').Product) => stepId === 'cleanser'
      ? product.subcategory === 'Face Wash' || product.subcategory === 'Makeup Remover'
      : stepId === 'treatment' ? product.subcategory === 'Serums' || product.subcategory === 'Toners'
        : stepId === 'moisturiser' ? product.subcategory === 'Moisturiser' : product.subcategory === 'Sunscreen';
    const alternative = products.find((product) => product.id !== step.product?.id && !excluded.has(product.id) && matches(product) && current.estimatedTotal - (step.product?.price ?? 0) + product.price <= budget);
    if (!alternative) return current;
    const steps = current.steps.map((item) => item.id === stepId ? { ...item, product: alternative } : item);
    return { ...current, steps, warnings: findRoutineConflicts(steps.flatMap((item) => item.product ? [item.product] : [])), estimatedTotal: steps.reduce((sum, item) => sum + (item.product?.price ?? 0), 0) };
  });
  const removeStep = (stepId: string) => setRoutine((current) => {
    const steps = current.steps.filter((item) => item.id !== stepId);
    return { ...current, steps, warnings: findRoutineConflicts(steps.flatMap((item) => item.product ? [item.product] : [])), estimatedTotal: steps.reduce((sum, item) => sum + (item.product?.price ?? 0), 0) };
  });

  return <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
    <p className="pw-eyebrow">routine planner</p>
    <h1 className="font-editorial text-4xl text-espresso-900">build your routine.</h1>
    <p className="mt-2 max-w-2xl text-sm text-espresso-600">A practical order of use, matched to your preferences using products in our catalogue. Prices below are catalogue baseline estimates, not live-verified offers.</p>
    <section className="mt-7 grid gap-5 rounded-3xl border border-rose-100 bg-white/80 p-5 sm:grid-cols-2">
      <label className="text-sm font-semibold">Skin type<select className="mt-2 block w-full rounded-xl border border-rose-200 p-3" value={skinType} onChange={(e) => setSkinType(e.target.value as RoutineSkinType)}>{skinTypes.map((type) => <option key={type} value={type}>{type}</option>)}</select></label>
      <label className="text-sm font-semibold">Maximum routine budget (₹)<input aria-label="Maximum routine budget" className="mt-2 block w-full rounded-xl border border-rose-200 p-3" type="number" min="0" step="100" value={budget} onChange={(e) => setBudget(Math.max(0, Number(e.target.value)))} /></label>
      <fieldset className="sm:col-span-2"><legend className="text-sm font-semibold">Main concerns</legend><div className="mt-2 flex flex-wrap gap-2">{concerns.map((concern) => <button type="button" key={concern} aria-pressed={selectedConcerns.includes(concern)} onClick={() => setSelectedConcerns((current) => current.includes(concern) ? current.filter((item) => item !== concern) : [...current, concern])} className={`rounded-full border px-3 py-2 text-xs capitalize ${selectedConcerns.includes(concern) ? 'border-rose-500 bg-rose-100 text-rose-900' : 'border-rose-200'}`}>{concern}</button>)}</div></fieldset>
      <div className="flex gap-2 sm:col-span-2"><button type="button" onClick={() => setPhase('AM')} className={`flex-1 rounded-xl border p-3 ${phase === 'AM' ? 'bg-amber-100' : ''}`}><Sun className="mr-2 inline h-4 w-4" />Morning (AM)</button><button type="button" onClick={() => setPhase('PM')} className={`flex-1 rounded-xl border p-3 ${phase === 'PM' ? 'bg-indigo-100' : ''}`}><Moon className="mr-2 inline h-4 w-4" />Evening (PM)</button></div>
    </section>
    <section className="mt-8">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="font-editorial text-2xl">{phase} routine</h2><p className="text-xs text-espresso-600">Estimated catalogue baseline total: ₹{routine.estimatedTotal.toLocaleString('en-IN')}</p></div><button onClick={() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(routine)); setSaved(true); }} className="rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-semibold text-white">Save routine locally</button></div>
      {products.length === 0 && <div className="mt-4 rounded-2xl border border-rose-200 bg-white p-5 text-sm text-espresso-700">
        <p>Our catalogue is unavailable right now, so we can’t build a routine yet.</p>
        <Link className="mt-2 inline-block font-semibold text-rose-700 underline" to="/search">Search products</Link>
      </div>}
      {saved && <p role="status" className="mt-2 text-xs text-olive-700">Routine saved on this device.</p>}
      {routine.warnings.map((warning) => <p key={warning} className="mt-3 flex gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm"><AlertTriangle className="h-4 w-4 shrink-0" />{warning}</p>)}
      <ol className="mt-4 space-y-3">{routine.steps.map((step, index) => <li key={step.id} className="rounded-2xl border border-rose-100 bg-white p-4">
        <div className="flex items-start gap-3"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-rose-100 font-bold">{index + 1}</span><div className="min-w-0 flex-1"><h3 className="font-semibold capitalize">{step.label}</h3>
          {step.product ? <><Link className="mt-1 block font-medium text-rose-700 underline" to={`/product/${step.product.slug || step.product.id}`}>{step.product.brand} — {step.product.name}</Link><p className="mt-1 text-xs text-espresso-600">{step.reason}</p><p className="mt-1 text-xs">Catalogue baseline estimate: ₹{step.product.price.toLocaleString('en-IN')} <span className="text-espresso-500">(not a live-verified price)</span></p></> : <p className="mt-1 text-sm text-espresso-600">{step.emptyReason || 'No product selected for this step.'}</p>}
        </div>{step.product && <div className="flex gap-1"><button aria-label={`Swap ${step.label}`} onClick={() => swapStep(step.id)} className="rounded-lg border p-2"><Plus className="h-4 w-4" /></button><button aria-label={`Remove ${step.label}`} onClick={() => removeStep(step.id)} className="rounded-lg border p-2"><Trash2 className="h-4 w-4" /></button></div>}</div>
      </li>)}</ol>
    </section>
    <p className="mt-8 text-xs text-espresso-600">Cosmetic discovery only, not medical advice. Introduce active ingredients gradually and patch test. Ingredient warnings are limited to combinations explicitly represented in our local rules.</p>
  </main>;
};
