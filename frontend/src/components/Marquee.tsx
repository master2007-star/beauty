export function Marquee({ dark = false, scrollDriven = false }: { dark?: boolean; scrollDriven?: boolean }) {
  const words = dark
    ? ['your shade', 'your size', 'your price']
    : ['exact variants', 'clear prices', 'direct to store'];
  return (
    <div className={`marquee ${dark ? 'marquee-dark' : ''}`} data-scroll-marquee={scrollDriven || undefined}>
      <span className="sr-only">{words.join(', ')}</span>
      <div className="marquee-track" aria-hidden="true">
        {[0, 1].map(copy => <div className="marquee-group" key={copy}>
          {[...words, ...words, ...words].map((word, i) => <span key={i}>{word}<i>✳</i></span>)}
        </div>)}
      </div>
    </div>
  );
}
