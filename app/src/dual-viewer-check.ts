// THROWAWAY dev-only driver for explore/dual-viewer-check.html (issue #33).
// Delete once #34 wires the dual viewer into a real page.
//   ?t=0..1    morph progress for both frames
//   ?probe=1   also fire synthetic pointer events and log what each frame did
//   ?idle=ms   how long the probe lets the renderer settle first (default
//              8000: under software GL the first seconds are shader warm-up,
//              and async picking cannot resolve until frames flow again)
import { Vec2 } from 'molstar/lib/mol-math/linear-algebra';
import { createDualViewer, type Slot } from './dual-viewer';

const log = (s: string) => { document.getElementById('log')!.textContent += s + '\n'; };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const params = new URLSearchParams(location.search);
const t = Number(params.get('t') ?? '0');
window.addEventListener('error', e => log(`error: ${e.message}`));
window.addEventListener('unhandledrejection', e => log(`rejection: ${e.reason}`));

const host = document.getElementById('host')!;
const viewer = await createDualViewer(host);
// In parallel: headless virtual time may screenshot before a serial second load lands.
await Promise.all([
  viewer.load('top', { morphUrl: '../structures/AF-P68871-F1-E6V-morph.pdb', frames: 9, pos: 7 }),
  viewer.load('bottom', { morphUrl: '../structures/AF-P68871-F1-E6K-morph.pdb', frames: 9, pos: 7 }),
]);
await viewer.setProgress(t);
viewer.focusSites();
// Headless virtual time can leave a stale frame: force both to draw.
for (const p of Object.values(viewer.plugins)) { p.canvas3d!.commit(true); p.canvas3d!.requestDraw(); }
for (const [slot, p] of Object.entries(viewer.plugins)) {
  const c = p.canvas3d!.camera;
  const dist = Math.hypot(...[0, 1, 2].map(i => c.state.position[i] - c.state.target[i]));
  log(`${slot} camera: radius=${c.state.radius.toFixed(1)} radiusMax=${c.state.radiusMax.toFixed(1)} distance=${dist.toFixed(1)} viewport=${JSON.stringify(c.viewport)}`);
}
log(`loaded t=${t}`);

if (params.get('probe') === '1') await probe();
log('done');

async function probe() {
  await wait(Number(params.get('idle') ?? '8000'));
  const canvas = host.querySelector('canvas')!;
  const r = canvas.getBoundingClientRect();
  const at = (fx: number, fy: number) => ({ clientX: r.left + r.width * fx, clientY: r.top + r.height * fy, bubbles: true });

  // Every hover kind each frame reported while the pointer rested at a point.
  const hovered: Record<Slot, Set<string>> = { top: new Set(), bottom: new Set() };
  for (const slot of ['top', 'bottom'] as const) {
    viewer.plugins[slot].behaviors.interaction.hover.subscribe(e => { hovered[slot].add(e.current.loci.kind); });
  }
  const kinds = (s: Set<string>) => [...s].join('|') || 'none';
  const picked = (slot: Slot, fx: number, fy: number) => {
    const c3d = viewer.plugins[slot].canvas3d!;
    const id = c3d.identify(Vec2.create(r.width * fx, r.height * fy)); // input coords: CSS px
    return id ? c3d.getLoci(id.id).loci.kind : 'nothing';
  };

  // Points on the protein's cartoon in each frame (read off the t=1 screenshot).
  for (const [name, fx, fy] of (params.get('order') === 'b' ? [['bottom protein', 0.62, 0.77], ['top protein', 0.62, 0.31], ['top protein again', 0.63, 0.31]] as const : [['top protein', 0.62, 0.31], ['bottom protein', 0.62, 0.77], ['top protein again', 0.63, 0.31]] as const)) {
    hovered.top.clear(); hovered.bottom.clear();
    canvas.dispatchEvent(new MouseEvent('mousemove', at(fx, fy)));
    await wait(1500);
    log(`pointer on ${name} (frameAt=${viewer.frameAt(r.width * fx, r.height * fy)}): `
      + `hover top=${kinds(hovered.top)} bottom=${kinds(hovered.bottom)}; `
      + `identify top=${picked('top', fx, fy)} bottom=${picked('bottom', fx, fy)}`);
  }

  // Drag in the top frame only; both cameras should end on the same pose.
  const pos = (slot: Slot) => Array.from(viewer.plugins[slot].canvas3d!.camera.state.position).map(v => v.toFixed(2)).join(',');
  log(`cameras before drag: top=${pos('top')} bottom=${pos('bottom')}`);
  canvas.dispatchEvent(new MouseEvent('mousedown', { ...at(0.5, 0.25), button: 0, buttons: 1 }));
  for (let i = 1; i <= 10; i++) {
    window.dispatchEvent(new MouseEvent('mousemove', { ...at(0.5 + i * 0.02, 0.25), buttons: 1 }));
    await wait(50);
  }
  window.dispatchEvent(new MouseEvent('mouseup', { ...at(0.7, 0.25), button: 0, buttons: 0 }));
  await wait(1500);
  log(`cameras after drag in top: top=${pos('top')} bottom=${pos('bottom')}`);

  // Resize the host; both frames should follow (viewports are drawing-buffer px, y up).
  host.style.width = '600px'; host.style.height = '400px';
  await wait(2000);
  for (const slot of ['top', 'bottom'] as const) log(`after resize to 600x400, ${slot} viewport=${JSON.stringify(viewer.plugins[slot].canvas3d!.camera.viewport)}`);
}
