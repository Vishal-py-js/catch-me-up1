// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HERO_INTERVAL_MS, HeroCarousel, type HeroItem } from "./HeroCarousel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// next/image needs project config that does not exist in tests; a plain <img> is enough to check what is rendered.
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) => <img src={src} alt={alt} className={className} />,
}));

const item = (n: number, mediaType: "movie" | "tv" = "movie"): HeroItem => ({
  key: `${mediaType}-${n}`, mediaType, id: n, title: `Title ${n}`, overview: `Overview ${n}`, backdrop: `https://img.test/${n}.jpg`, year: 2020 + n, rating: 7.5,
});
const items = [item(1), item(2, "tv"), item(3)];

function stubReducedMotion(reduce: boolean) {
  window.matchMedia = ((q: string) => ({ matches: reduce && q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
}

beforeEach(() => {
  vi.useFakeTimers();
  stubReducedMotion(false);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;

describe("HeroCarousel", () => {
  it("shows the first title with working Play and Details links", () => {
    render(<HeroCarousel items={items} />);
    expect(heading()).toBe("Title 1");
    expect(screen.getByRole("link", { name: /Play/ }).getAttribute("href")).toBe("/watch/1?type=movie");
    expect(screen.getByRole("link", { name: /Details/ }).getAttribute("href")).toBe("/movie/1");
    expect(screen.getByText("Overview 1")).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1); // only the active title is a heading
  });

  it("points series at their own pages", () => {
    render(<HeroCarousel items={[item(2, "tv")]} />);
    expect(screen.getByRole("link", { name: /Play/ }).getAttribute("href")).toBe("/watch/2?type=tv&s=1&e=1");
    expect(screen.getByRole("link", { name: /Details/ }).getAttribute("href")).toBe("/tv/2");
  });

  it("keeps every backdrop loaded but only the active one exposed to assistive technology", () => {
    const { container } = render(<HeroCarousel items={items} />);
    const slides = [...container.querySelectorAll("section > div[aria-hidden]")].filter((d) => d.querySelector("img"));
    expect(slides).toHaveLength(3);
    expect(slides.map((s) => s.getAttribute("aria-hidden"))).toEqual(["false", "true", "true"]);
    advance(HERO_INTERVAL_MS);
    expect(slides.map((s) => s.getAttribute("aria-hidden"))).toEqual(["true", "false", "true"]);
  });

  it("rotates on a timer and wraps around", () => {
    render(<HeroCarousel items={items} />);
    advance(HERO_INTERVAL_MS - 1);
    expect(heading()).toBe("Title 1");
    advance(1);
    expect(heading()).toBe("Title 2");
    advance(HERO_INTERVAL_MS);
    expect(heading()).toBe("Title 3");
    advance(HERO_INTERVAL_MS);
    expect(heading()).toBe("Title 1");
  });

  it("stands still while the pointer is over it, and restarts a full interval when it leaves", () => {
    const { container } = render(<HeroCarousel items={items} />);
    const section = container.querySelector("section")!;
    fireEvent.mouseEnter(section);
    advance(HERO_INTERVAL_MS * 5);
    expect(heading()).toBe("Title 1");
    fireEvent.mouseLeave(section);
    advance(HERO_INTERVAL_MS - 1);
    expect(heading()).toBe("Title 1");
    advance(1);
    expect(heading()).toBe("Title 2");
  });

  it("stands still while a control inside has keyboard focus", () => {
    render(<HeroCarousel items={items} />);
    const play = screen.getByRole("link", { name: /Play/ });
    fireEvent.focus(play);
    advance(HERO_INTERVAL_MS * 3);
    expect(heading()).toBe("Title 1");
    fireEvent.blur(play);
    advance(HERO_INTERVAL_MS);
    expect(heading()).toBe("Title 2");
  });

  it("lets the viewer pick a title with the indicators, and restarts the timer", () => {
    render(<HeroCarousel items={items} />);
    const dots = screen.getAllByRole("button", { name: /^Show / });
    expect(dots).toHaveLength(3);
    expect(dots[0].getAttribute("aria-current")).toBe("true");
    advance(HERO_INTERVAL_MS - 100);
    fireEvent.click(dots[2]);
    expect(heading()).toBe("Title 3");
    expect(screen.getByRole("button", { name: "Show Title 3" }).getAttribute("aria-current")).toBe("true");
    advance(HERO_INTERVAL_MS - 1); // the earlier, almost-expired timer must not fire
    expect(heading()).toBe("Title 3");
    advance(1);
    expect(heading()).toBe("Title 1");
  });

  it("never rotates by itself for people who prefer reduced motion, but can still be driven by hand", () => {
    stubReducedMotion(true);
    const { container } = render(<HeroCarousel items={items} />);
    advance(HERO_INTERVAL_MS * 10);
    expect(heading()).toBe("Title 1");
    expect(container.querySelector(".animate-kenburns")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show Title 2" }));
    expect(heading()).toBe("Title 2");
  });

  it("a single title has no controls and no timer", () => {
    render(<HeroCarousel items={[item(1)]} />);
    expect(screen.queryByRole("button", { name: /^Show / })).toBeNull();
    advance(HERO_INTERVAL_MS * 3);
    expect(heading()).toBe("Title 1");
  });

  it("renders nothing without titles", () => {
    const { container } = render(<HeroCarousel items={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("describes itself as a carousel", () => {
    const { container } = render(<HeroCarousel items={items} />);
    const section = container.querySelector("section")!;
    expect(section.getAttribute("aria-roledescription")).toBe("carousel");
    expect(section.getAttribute("aria-label")).toBe("Featured titles");
  });
});
