export function Marquee({ dark = false }: { dark?: boolean }) {
  const words = dark
    ? ['your shade', 'your size', 'your price']
    : ['exact variants', 'clear prices', 'direct to store'];
  return (
    <div className={`marquee ${dark ? 'marquee-dark' : ''}`}>
      <span className="sr-only">{words.join(', ')}</span>
      <div className="marquee-track" aria-hidden="true">
        {[0, 1].map(copy => <div className="marquee-group" key={copy}>
          {[...words, ...words, ...words].map((word, i) => <span key={i}>{word}<i>✳</i></span>)}
        </div>)}
      </div>
    </div>
  );
}
