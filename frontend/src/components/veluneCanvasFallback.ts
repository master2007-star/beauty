import type { BottlePose } from '../hooks/useDiscoveryMotion';

const frameWidth = 300;
const frameHeight = 640;
const columns = 8;
const framesPerSheet = 32;

// These transparent sheets sample the live Velune scene at 64 evenly spaced
// points on the 375×800 hero timeline, including the lift, fall and ripple.
export function mountVeluneCanvasFallback(
  host: HTMLDivElement,
  pose: BottlePose,
  onReady: (ready: boolean) => void,
) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return;

  const sheets = [new Image(), new Image()];
  let frame = 0;

  const paint = () => {
    const sheet = sheets[Math.floor(frame / framesPerSheet)];
    if (!sheet.naturalWidth) return;
    const cell = frame % framesPerSheet;
    const width = canvas.height * frameWidth / frameHeight;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(
      sheet,
      (cell % columns) * frameWidth, Math.floor(cell / columns) * frameHeight,
      frameWidth, frameHeight,
      (canvas.width - width) / 2, 0, width, canvas.height,
    );
    if (!host.dataset.ready) {
      host.dataset.ready = 'true';
      onReady(true);
    }
  };

  const draw = (progress: number) => {
    const nextFrame = Math.round(progress * (sheets.length * framesPerSheet - 1));
    if (nextFrame === frame) return;
    frame = nextFrame;
    paint();
  };

  const resize = () => {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(host.clientWidth * ratio));
    canvas.height = Math.max(1, Math.round(host.clientHeight * ratio));
    paint();
  };

  host.appendChild(canvas);
  pose.draw = draw;
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();
  sheets.forEach((sheet, index) => {
    sheet.onload = paint;
    sheet.src = `${import.meta.env.BASE_URL}images/velune-frames-${index + 1}.webp`;
  });

  return () => {
    observer.disconnect();
    sheets.forEach(sheet => { sheet.onload = null; });
    delete pose.draw;
    delete host.dataset.ready;
    onReady(false);
    canvas.remove();
  };
}
