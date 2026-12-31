/** Fireworks made of bytebeat characters, on a transparent canvas laid over the page. */

interface Rocket {
  x: number;
  y: number;
  vy: number;
  targetY: number;
  /** Height of the last character left behind. */
  trailY: number;
  hue: number;
  text?: string;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  drag: number;
  gravity: number;
  age: number;
  life: number;
  size: number;
  char: string;
  color: string;
}

const MAX_SPARKS = 800;
const MAX_PIXEL_RATIO = 2;
const ROCKET_GRAVITY = 420;
/** Seconds between two rockets that write the text. */
const TEXT_INTERVAL = 14;

const FONT_FAMILY = "'Inconsolata', monospace";
/** What bytebeat expressions are made of, with `t` more often than the rest. */
const CHARS = [...'tttt0123456789&|^~*/%+-<>()?:'];

const DIGITS: Record<string, string[]> = {
  '0': ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['10010', '10010', '10010', '11111', '00010', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
};

const random = (min: number, max: number) => min + Math.random() * (max - min);
const randomChar = () => CHARS[Math.floor(Math.random() * CHARS.length)];

function isDarkPage(): boolean {
  const [r, g, b] = (getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g) ?? []).map(
    Number,
  );
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

/** Cells of the text as offsets from its center, one unit apart. */
function textOffsets(text: string): { x: number; y: number; char: string }[] {
  const width = text.length * 6 - 1;
  return [...text].flatMap((char, i) =>
    (DIGITS[char] ?? []).flatMap((row, y) =>
      [...row].flatMap((cell, x) =>
        cell === '1' ? [{ x: i * 6 + x - (width - 1) / 2, y: y - 3, char }] : [],
      ),
    ),
  );
}

/**
 * Starts the show and returns a function that stops it. When the system asks for reduced motion,
 * a single still picture is drawn.
 */
export function startFireworks(canvas: HTMLCanvasElement, text: string): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let width = 0;
  let height = 0;
  let rockets: Rocket[] = [];
  let sparks: Spark[] = [];
  let nextRocketIn = 0;
  let nextTextIn = 2;
  let dark = false;
  let frame = 0;
  let previousTime = 0;

  const colorOf = (hue: number) => (dark ? `hsl(${hue} 100% 66%)` : `hsl(${hue} 90% 46%)`);

  const addSpark = (spark: Partial<Spark> & Pick<Spark, 'x' | 'y' | 'color'>) => {
    if (sparks.length >= MAX_SPARKS) return;
    sparks.push({
      vx: 0,
      vy: 0,
      drag: 2.2,
      gravity: 70,
      age: 0,
      life: 1.6,
      size: 21,
      char: randomChar(),
      ...spark,
    });
  };

  const explode = (x: number, y: number, hue: number) => {
    const radius = Math.min(width, height) * random(0.16, 0.28);
    const color = colorOf(hue);
    const secondColor = colorOf(hue + random(60, 180));
    const kind = Math.random();

    if (kind < 0.25) {
      // Willow: slow golden sparks that fall for a long time.
      for (let i = 0; i < 60; i++) {
        const angle = random(0, Math.PI * 2);
        const speed = radius * 1.7 * Math.sqrt(Math.random());
        addSpark({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          drag: 1.6,
          gravity: 95,
          life: random(2, 2.8),
          color: colorOf(random(36, 50)),
        });
      }
      return;
    }

    const ring = kind < 0.5;
    const count = ring ? 36 : 75;
    for (let i = 0; i < count; i++) {
      const angle = ring ? (i / count) * Math.PI * 2 : random(0, Math.PI * 2);
      const speed = radius * 2.2 * (ring ? 1 : Math.sqrt(Math.random()));
      addSpark({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: random(1.2, 1.9),
        color: i % 3 === 0 ? secondColor : color,
      });
    }
  };

  const explodeText = (x: number, y: number, hue: number, value: string) => {
    const cell = Math.min(width / (value.length * 6 + 4), 22);
    const drag = 4;
    textOffsets(value).forEach((offset) =>
      addSpark({
        x,
        y,
        // With drag, a spark travels vx / drag in total: exactly to its cell.
        vx: offset.x * cell * drag,
        vy: offset.y * cell * drag,
        drag,
        gravity: 14,
        life: 3.2,
        size: cell * 1.5,
        char: offset.char,
        color: colorOf(hue + offset.x * 6),
      }),
    );
  };

  const launch = (value?: string) => {
    // Read for each rocket, since the theme can change during the show.
    dark = isDarkPage();
    const targetY = height * random(0.14, 0.45);
    rockets.push({
      x: value ? width / 2 : width * random(0.1, 0.9),
      y: height,
      vy: -Math.sqrt(2 * ROCKET_GRAVITY * (height - targetY)),
      targetY,
      trailY: height,
      hue: random(0, 360),
      text: value,
    });
  };

  const update = (dt: number) => {
    nextRocketIn -= dt;
    nextTextIn -= dt;
    if (nextTextIn <= 0) {
      launch(text);
      nextTextIn = TEXT_INTERVAL;
      nextRocketIn = 1.5;
    } else if (nextRocketIn <= 0) {
      launch();
      nextRocketIn = random(0.45, 1.2);
    }

    rockets = rockets.filter((rocket) => {
      rocket.y += rocket.vy * dt;
      rocket.vy += ROCKET_GRAVITY * dt;
      if (rocket.vy < -40 && rocket.y > rocket.targetY) {
        if (rocket.trailY - rocket.y < 14) return true;
        rocket.trailY = rocket.y;
        addSpark({
          x: rocket.x,
          y: rocket.y,
          vx: random(-14, 14),
          vy: random(10, 50),
          life: 0.45,
          size: 14,
          color: colorOf(42),
        });
        return true;
      }
      if (rocket.text) explodeText(rocket.x, rocket.y, rocket.hue, rocket.text);
      else explode(rocket.x, rocket.y, rocket.hue);
      return false;
    });

    sparks = sparks.filter((spark) => {
      const slowdown = Math.exp(-spark.drag * dt);
      // Exact integration of drag, so that the text keeps its shape at any frame rate.
      spark.x += (spark.vx * (1 - slowdown)) / spark.drag;
      spark.y += (spark.vy * (1 - slowdown)) / spark.drag + spark.gravity * spark.age * dt;
      spark.vx *= slowdown;
      spark.vy *= slowdown;
      spark.age += dt;
      return spark.age < spark.life;
    });
  };

  const draw = () => {
    ctx.clearRect(0, 0, width, height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let size = 0;
    const drawChar = (char: string, x: number, y: number, charSize: number) => {
      // Setting the font is slow, so only do it when the size changes.
      if (charSize !== size) {
        size = charSize;
        ctx.font = `bold ${size}px ${FONT_FAMILY}`;
      }
      ctx.fillText(char, x, y);
    };
    for (const spark of sparks) {
      const remaining = 1 - spark.age / spark.life;
      ctx.globalAlpha = Math.min(1, remaining * 1.8);
      ctx.fillStyle = spark.color;
      drawChar(spark.char, spark.x, spark.y, spark.size);
    }
    ctx.globalAlpha = 1;
    for (const rocket of rockets) {
      ctx.fillStyle = colorOf(rocket.hue);
      drawChar('t', rocket.x, rocket.y, 24);
    }
  };

  const drawStill = () => {
    dark = isDarkPage();
    rockets = [];
    sparks = [];
    explodeText(width / 2, height * 0.3, 0, text);
    explode(width * 0.2, height * 0.55, 330);
    explode(width * 0.8, height * 0.6, 200);
    nextRocketIn = nextTextIn = Infinity;
    for (let i = 0; i < 40; i++) update(0.02);
    draw();
  };

  const tick = (time: number) => {
    // After a pause (hidden tab), carry on from where the show was.
    const dt = Math.min((time - previousTime) / 1000, 0.05);
    previousTime = time;
    update(dt);
    draw();
    frame = requestAnimationFrame(tick);
  };

  const start = () => {
    cancelAnimationFrame(frame);
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    if (reducedMotion.matches) {
      drawStill();
      return;
    }
    if (nextTextIn === Infinity) nextRocketIn = nextTextIn = 0;
    previousTime = performance.now();
    frame = requestAnimationFrame(tick);
  };

  start();
  window.addEventListener('resize', start);
  reducedMotion.addEventListener('change', start);

  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', start);
    reducedMotion.removeEventListener('change', start);
  };
}
