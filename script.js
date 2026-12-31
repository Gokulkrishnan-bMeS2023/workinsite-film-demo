// One 15-second AI video of the whole build, cut into pictures and moved by the scroll.
const phone = matchMedia('(max-width: 767px)').matches;
const KIND = phone ? 'mobile-' : 'desktop-';
const LIGHT = 'frames-hd/light-' + KIND; // small pictures, all loaded first
const HD = 'frames-hd/' + KIND; // full HD pictures, opened only near the scroll position
const FRAMES = 173; // 001.webp to 173.webp
const NEAR = 5; // how many HD pictures to keep open on each side (each uses up to 15 MB of memory)
const FAST = 78; // the digging moves quickly, so the first 78 are every video frame (24 a second); after that 8 a second
const PLAY_SECONDS = 22; // how long "Play video" takes from start to end
const SHAPE = phone ? 1080 / 1296 : 2560 / 1463; // width / height of the pictures

// Which second of the video shows at each point of the scroll (0 = top, 1 = end).
// The digging is very quick in the video, so it gets more scroll here.
const PACE = [[0, 0], [0.04, 0.3], [0.24, 3.2], [0.38, 5.4], [0.66, 10.7], [0.84, 13], [0.95, 14.6], [1, 15]];

const film = document.getElementById('film');
const canvas = document.getElementById('screen');
const ctx = canvas.getContext('2d');
const play = document.getElementById('play');
const loading = document.getElementById('loading');
const captions = [...document.querySelectorAll('.caption')];
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v) => Math.min(1, Math.max(0, v));

/* ---------- loading: a rough version of the whole video first, then every frame ---------- */
const number = (i) => String(i + 1).padStart(3, '0') + '.webp';
const frames = new Array(FRAMES);
const jobs = [0];
for (const gap of [16, 8, 4, 2, 1]) for (let i = gap === 16 ? 16 : 0; i < FRAMES; i += gap) {
  if (gap === 16 || i % (gap * 2)) jobs.push(i);
}
const all = jobs.length;
let finished = 0, dirty = true;
async function loadNext() {
  const i = jobs.shift();
  const src = LIGHT + number(i);
  const img = new Image();
  img.src = src;
  try { await img.decode(); frames[i] = img; dirty = true; } catch (e) { console.warn('Missing picture', src); }
  finished++;
  loading.textContent = 'Loading video ' + Math.round(finished / all * 100) + '%';
  if (finished === all) loading.hidden = true;
}
async function worker() { while (jobs.length) await loadNext(); }
loadNext().then(() => { for (let i = 0; i < 6; i++) worker(); });

/* ---------- full HD: open the pictures around the current one, close the rest ---------- */
const sharp = new Map(); // picture number -> opened HD picture
const failed = new Set();
let opening = 0, centre = 0, direction = 1;
const near = (i) => Math.abs(i - centre) <= NEAR;
function openHd() {
  if (finished < all && !frames[centre]) return; // the light picture comes first
  for (const [i, img] of sharp) if (!near(i)) { img.close(); sharp.delete(i); }
  // Current picture first, then the ones ahead, then the ones behind
  const wanted = [centre];
  for (let d = 1; d <= NEAR; d++) wanted.push(centre + d * direction);
  for (let d = 1; d <= NEAR; d++) wanted.push(centre - d * direction);
  for (const i of wanted) {
    if (opening >= 3) return;
    if (i < 0 || i >= FRAMES || sharp.has(i) || failed.has(i)) continue;
    opening++;
    sharp.set(i, { close() {} }); // reserved while it loads
    openOne(i, sharp.get(i));
  }
}
async function openOne(i, reserved) {
  try {
    const reply = await fetch(HD + number(i));
    if (!reply.ok) throw new Error(reply.status);
    const img = await createImageBitmap(await reply.blob());
    if (sharp.get(i) === reserved) { sharp.set(i, img); if (i === centre) dirty = true; } else img.close();
  } catch (e) {
    failed.add(i); // the light picture stays on screen
    if (sharp.get(i) === reserved) sharp.delete(i);
    console.warn('Missing HD picture', i + 1);
  }
  opening--;
  openHd();
}

/* ---------- step buttons, made from the captions ---------- */
const steps = captions.map((c) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('aria-label', 'Go to ' + c.dataset.step);
  b.innerHTML = `<i><b></b></i><span>${c.dataset.step}</span>`;
  b.onclick = () => {
    stop();
    const from = +c.dataset.from, to = +c.dataset.to;
    const p = from === 0 ? 0 : to === 1 ? 1 : (from + to) / 2;
    scrollTo({ top: film.offsetTop + p * distance(), behavior: calm ? 'auto' : 'smooth' });
  };
  document.getElementById('steps').append(b);
  return b;
});

/* ---------- drawing ---------- */
function resize() {
  const ratio = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(canvas.clientWidth * ratio);
  canvas.height = Math.round(canvas.clientHeight * ratio);
  ctx.imageSmoothingQuality = 'high';
  dirty = true;
}
function paint(img) {
  // Fill the screen with the picture, keeping its shape
  const h = Math.max(canvas.width / SHAPE, canvas.height), w = h * SHAPE;
  ctx.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) * 0.8, w, h);
}
function frameAt(p) {
  let i = 1;
  while (i < PACE.length - 1 && p > PACE[i][0]) i++;
  const [p0, s0] = PACE[i - 1], [p1, s1] = PACE[i];
  const shot = (s0 + (s1 - s0) * (p - p0) / (p1 - p0)) * 24; // which frame of the video
  return Math.min(FRAMES - 1, shot < FAST ? shot : FAST + (shot - FAST) / 3);
}
let painted;
function draw(p) {
  // Show the nearest frame that has loaded. No blending: it would show the crane twice.
  let i = Math.round(frameAt(p));
  if (i !== centre) { direction = i > centre ? 1 : -1; centre = i; }
  openHd();
  const hd = sharp.get(i);
  while (i > 0 && !frames[i]) i--;
  const img = hd && hd.width ? hd : frames[i];
  if (img && (img !== painted || dirty)) { paint(img); painted = img; }

  captions.forEach((c, i) => {
    const from = +c.dataset.from, to = +c.dataset.to;
    const fadeIn = from === 0 ? 1 : clamp((p - from) / 0.025);
    const fadeOut = to === 1 ? 1 : clamp((to - p) / 0.025);
    const o = Math.min(fadeIn, fadeOut);
    c.style.opacity = o;
    c.style.visibility = o > 0.02 ? 'visible' : 'hidden';
    c.style.transform = `translateY(${(1 - fadeIn) * 24 - (1 - fadeOut) * 24}px)`;
    steps[i].querySelector('b').style.transform = `scaleX(${clamp((p - from) / (to - from))})`;
    if (p >= from && (p < to || to === 1)) steps[i].setAttribute('aria-current', 'step'); else steps[i].removeAttribute('aria-current');
  });
}

/* ---------- scroll and play ---------- */
const distance = () => film.offsetHeight - innerHeight;
const goal = () => clamp((scrollY - film.offsetTop) / distance());
let shown = goal(), last = performance.now(), playing = false, playAt = 0;

function stop() { playing = false; play.textContent = 'Play video'; }
play.onclick = () => {
  if (playing) return stop();
  playing = true; playAt = goal() > 0.98 ? 0 : goal(); play.textContent = 'Pause';
};
for (const type of ['wheel', 'touchmove', 'keydown']) addEventListener(type, (e) => { if (playing && e.target !== play) stop(); }, { passive: true });

function tick(now) {
  const passed = (now - last) / 1000, dt = Math.min(0.25, passed); last = now;
  if (playing) {
    playAt = Math.min(1, playAt + Math.min(2, passed) / PLAY_SECONDS); // real time, even on a slow phone
    scrollTo({ top: film.offsetTop + playAt * distance(), behavior: 'instant' });
    if (playAt === 1) stop();
  }
  const target = goal(), before = shown;
  shown = calm || Math.abs(target - shown) < 0.0002 ? target : shown + (target - shown) * (1 - Math.exp(-dt * 7));
  if (dirty || shown !== before) { draw(shown); dirty = false; }
  requestAnimationFrame(tick);
}
addEventListener('resize', resize);
resize();
requestAnimationFrame(tick);
