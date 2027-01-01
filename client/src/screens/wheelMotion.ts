const turnMs = 690;

export function spinWheel(rotor: HTMLElement, count: number, preview: (i: number) => void,
  picked: (i: number) => void) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const angle = 360 / count;
  const transform = (steps: number) => "rotate(" + (-angle * steps) + "deg)";
  let from = Math.floor(Math.random() * count);
  let target = from + count;
  let duration = turnMs;
  let start = performance.now();
  let animation: Animation | undefined;
  let frame = 0;
  let timer = 0;
  let previous = -1;
  let stopping = false;
  let disposed = false;

  function position() {
    const elapsed = animation ? Number(animation.currentTime ?? 0) : performance.now() - start;
    if (reduced) return from + Math.round(elapsed / 700);
    if (!stopping) return from + (elapsed % turnMs) * count / turnMs;
    const remaining = Math.max(0, 1 - elapsed / duration);
    return target - (target - from) * remaining ** 2;
  }

  function updateLabel(steps: number) {
    const index = Math.round(steps) % count;
    if (index !== previous) preview(index);
    previous = index;
  }

  function clear() {
    window.clearTimeout(timer);
    cancelAnimationFrame(frame);
    if (animation) {
      animation.onfinish = null;
      animation.cancel();
      animation = undefined;
    }
  }

  function finish() {
    if (disposed) return;
    disposed = true;
    rotor.style.transform = transform(target);
    clear();
    updateLabel(target);
    picked(target % count);
  }

  function sample() {
    const steps = position();
    updateLabel(steps);
    if (reduced) rotor.style.transform = transform(steps);
    timer = window.setTimeout(sample, reduced ? 700 : 65);
  }

  // Older browsers without Web Animations still advance by elapsed time.
  function draw() {
    const steps = position();
    if (stopping && steps >= target) return finish();
    rotor.style.transform = transform(steps);
    frame = requestAnimationFrame(draw);
  }

  function play() {
    start = performance.now();
    if (!reduced && typeof rotor.animate === "function") {
      animation = rotor.animate([{transform: transform(from)}, {transform: transform(target)}], {
        duration, iterations: stopping ? 1 : Infinity,
        // Quadratic deceleration with the same initial velocity as the looping rotation.
        easing: stopping ? "cubic-bezier(0.333333,0.666667,0.666667,1)" : "linear",
        fill: "both",
      });
      if (stopping) animation.onfinish = finish;
    } else if (!reduced) draw();
    sample();
  }

  play();
  return {
    stop() {
      if (stopping || disposed) return;
      // In reduced motion the last discrete preview is the visible selection.
      const atClick = reduced ? previous : position();
      clear();
      stopping = true;
      from = atClick;
      target = Math.round(from) + (reduced ? 0 : count);
      if (reduced) return finish();
      duration = 2 * (target - from) * turnMs / count;
      play();
    },
    dispose() {
      disposed = true;
      clear();
    },
  };
}
