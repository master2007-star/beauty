const steps = [
  ['Find the exact product', 'Search by product, brand or ingredient. Pick the size or shade you’re looking for.'],
  ['Compare retailer offers', 'See prices side by side, along with stock, price source and last-checked time.'],
  ['Check the retailer', 'Confirm delivery and the final checkout price on the retailer’s product page.'],
];

export function BeautyStory() {
  return (
    <section id="about" className="pw-section how-it-works" aria-labelledby="how-title">
      <div className="pw-section-heading" data-scroll-reveal>
        <h2 id="how-title">What makes a Best Price?</h2>
        <p>Only the lowest verified, in-stock offer for the exact variant earns the Best Price label.</p>
      </div>
      <ol data-scroll-reveal>{steps.map(([name, copy], i) => <li key={name}><span aria-hidden="true">0{i + 1}</span><h3>{name}</h3><p>{copy}</p></li>)}</ol>
    </section>
  );
}
