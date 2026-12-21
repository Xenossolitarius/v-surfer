/**
 * Under `virtual` a timed move commits the target translate at once while the strip animates
 * there from where it was. With a live-position reader (EngineDeps.liveTranslate) the render
 * window follows the strip, so the slides it passes are drawn; without one the window moves to
 * the target at once, as frozen's does.
 */
import { describe, it, expect } from 'vitest';
import { createEngine } from '../../src/headless/engine';

// 100 slides of 100px in a 300px container: slide i sits at translate -i * 100.
function make(opts: { reader?: boolean; params?: Record<string, unknown> } = {}) {
  let live: number | undefined = 0;
  const frames: (() => void)[] = [];
  const e = createEngine<number>(
    { slidesPerView: 3, spaceBetween: 0, speed: 300, virtual: true, ...opts.params },
    {
      scheduler: (fn) => fn(),
      frame: (fn) => frames.push(fn),
      ...(opts.reader === false ? {} : { liveTranslate: () => live }),
    },
  );
  e.setSlides(Array.from({ length: 100 }, (_, i) => ({ data: i })));
  e.setGeometry({ containerSize: 300 });
  return {
    e,
    frames,
    /** Run the frame callbacks due now, with the strip at `at`. */
    frame(at: number | undefined): void {
      live = at;
      for (const f of frames.splice(0)) f();
    },
    setLive(at: number | undefined): void {
      live = at;
    },
  };
}

type Made = ReturnType<typeof make>;
const covers = ({ e }: Made, ...indexes: number[]): boolean => {
  const v = e.state.virtual!;
  return indexes.every((i) => v.from <= i && i <= v.to);
};

describe('virtual: the window during a timed move', () => {
  it('without a reader, moves to the target at once', () => {
    const m = make({ reader: false });
    m.e.slideTo(50);
    expect(covers(m, 50, 51, 52)).toBe(true);
    expect(covers(m, 0)).toBe(false);
    expect(m.frames).toHaveLength(0);
  });

  it('with a reader, starts where the strip is and follows it frame by frame', () => {
    const m = make();
    m.e.slideTo(50);
    expect(m.e.state.activeIndex).toBe(50);
    expect(covers(m, 0, 1, 2)).toBe(true);
    m.frame(-2500);
    expect(covers(m, 25, 26, 27)).toBe(true);
    m.frame(-4720);
    expect(covers(m, 47, 48, 49, 50)).toBe(true);
    // Landed: back on the active slide, and no more frames are asked for.
    m.frame(-5000);
    expect(covers(m, 50, 51, 52)).toBe(true);
    expect(m.frames).toHaveLength(0);
  });

  it('lands on the same window as without a reader', () => {
    const followed = make();
    const plain = make({ reader: false });
    followed.e.slideTo(50);
    plain.e.slideTo(50);
    followed.frame(-2500);
    followed.e.onTransitionEnd();
    plain.e.onTransitionEnd();
    expect(followed.e.state.virtual).toEqual(plain.e.state.virtual);
    followed.frame(-5000);
    expect(followed.frames).toHaveLength(0);
  });

  it('a short move keeps the target window, as without a reader, and reads nothing per frame', () => {
    const m = make();
    const plain = make({ reader: false });
    m.e.slideNext();
    plain.e.slideNext();
    expect(m.e.state.virtual).toEqual(plain.e.state.virtual);
    expect(m.frames).toHaveLength(0);
  });

  it('mid-flight, also holds up to a container further toward the target', () => {
    const m = make();
    m.e.slideTo(50);
    m.frame(-1500); // a container (300px) on toward -5000 is -1800
    expect(covers(m, 15, 16, 17, 18, 19, 20)).toBe(true);
    const v = m.e.state.virtual!;
    expect(v.to - v.from).toBeLessThanOrEqual(8);
    m.frame(-4900); // 100px from the target: no further than that
    expect(covers(m, 49, 50, 51, 52)).toBe(true);
    expect(m.e.state.virtual!.to).toBeLessThanOrEqual(53);
  });

  it('keeps the window it shows while that still holds the strip', () => {
    const m = make();
    m.e.slideTo(50);
    m.frame(-2500);
    const shown = m.e.state;
    m.frame(-2510); // 10px on: still inside the window shown
    expect(m.e.state).toBe(shown);
  });

  it('a move that starts mid-flight keeps following from where the strip is', () => {
    const m = make();
    m.e.slideTo(50);
    m.frame(-2500);
    m.e.slideTo(80);
    expect(covers(m, 25, 26, 27)).toBe(true);
    m.frame(-6000);
    expect(covers(m, 60, 61, 62)).toBe(true);
  });

  it('a grab mid-flight puts the window on the grabbed position', () => {
    const m = make();
    m.e.slideTo(50);
    m.frame(-2500);
    m.e.pointerStart({ x: 0, y: 0, time: 0 }, { liveTranslate: -3000 });
    expect(covers(m, 30, 31, 32)).toBe(true);
    m.frame(-3000);
    expect(m.frames).toHaveLength(0);
  });

  it('does not follow when the reader cannot tell where the strip is', () => {
    const m = make();
    m.setLive(undefined);
    m.e.slideTo(50);
    expect(covers(m, 50, 51, 52)).toBe(true);
    expect(m.frames).toHaveLength(0);
  });

  it('does not follow an instant move, or a strip that is not virtual', () => {
    const instant = make();
    instant.e.slideTo(50, { speed: 0 });
    expect(covers(instant, 50)).toBe(true);
    expect(instant.frames).toHaveLength(0);
    const plain = make({ params: { virtual: false } });
    plain.e.slideTo(50);
    expect(plain.frames).toHaveLength(0);
  });

  it('follows a freeMode momentum glide', () => {
    const m = make();
    m.e.setTranslate(-4000, { speed: 600 });
    expect(covers(m, 0, 1, 2)).toBe(true);
    m.frame(-2000);
    expect(covers(m, 20, 21, 22)).toBe(true);
  });

  it('frame steps change only the window: no events', () => {
    const m = make();
    m.e.slideTo(50);
    const events: string[] = [];
    m.e.onEvent((name) => events.push(name));
    m.frame(-1000);
    m.frame(-2500);
    m.frame(-4000);
    expect(events).toEqual([]);
    expect(m.e.state.activeIndex).toBe(50);
    expect(m.e.state.translate).toBe(-5000);
  });

  it('centered: the window holds the slide the strip shows', () => {
    const m = make({ params: { centeredSlides: true } });
    const shownAt = (t: number): number =>
      m.e.state.slidesGrid.findIndex((g) => Math.abs(-t - g) < 1);
    const start = m.e.state.translate;
    m.e.slideTo(40);
    const end = m.e.state.translate;
    expect(covers(m, shownAt(start))).toBe(true);
    const mid = start + (end - start) / 2;
    m.frame(mid);
    expect(shownAt(mid)).toBe(20);
    expect(covers(m, 19, 20, 21)).toBe(true);
  });
});
