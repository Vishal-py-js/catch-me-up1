// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/", params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname, useSearchParams: () => nav.params }));

import { HeaderFrame } from "./HeaderFrame";
import { NavLinks } from "./NavLinks";
import { SearchBox } from "./SearchBox";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  nav.pathname = "/";
  nav.params = new URLSearchParams();
  Object.defineProperty(window, "scrollY", { value: 0, configurable: true, writable: true });
});
afterEach(cleanup);

const scrollTo = (y: number) =>
  act(() => {
    (window as { scrollY: number }).scrollY = y;
    window.dispatchEvent(new Event("scroll"));
  });

describe("HeaderFrame", () => {
  const solid = () => document.querySelector("header")!.getAttribute("data-solid");

  it("floats transparently over a banner at the top of the home page, then turns solid once scrolled", () => {
    render(<HeaderFrame>x</HeaderFrame>);
    expect(solid()).toBe("false");
    scrollTo(10);
    expect(solid()).toBe("false"); // under the threshold
    scrollTo(100);
    expect(solid()).toBe("true");
    scrollTo(0);
    expect(solid()).toBe("false");
  });

  it("is transparent over movie and series pages too, but solid everywhere else", () => {
    for (const [path, expected] of [["/movie/42", "false"], ["/tv/7", "false"], ["/explore", "true"], ["/watch/42", "true"], ["/watchlist", "true"], ["/login", "true"], ["/movie/42/extra", "true"]] as const) {
      nav.pathname = path;
      const { unmount } = render(<HeaderFrame>x</HeaderFrame>);
      expect([path, solid()]).toEqual([path, expected]);
      unmount();
    }
  });

  it("renders its content and stays fixed to the top", () => {
    render(<HeaderFrame><span>content</span></HeaderFrame>);
    expect(screen.getByText("content")).toBeTruthy();
    expect(document.querySelector("header")!.className).toMatch(/fixed/);
  });

  it("stops listening for scrolls when removed", () => {
    const spy = vi.spyOn(window, "removeEventListener");
    const { unmount } = render(<HeaderFrame>x</HeaderFrame>);
    unmount();
    expect(spy.mock.calls.some(([type]) => type === "scroll")).toBe(true);
  });
});

describe("NavLinks", () => {
  const current = () => screen.getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page").map((l) => l.textContent);

  it.each([
    ["/", "", ["Home"]],
    ["/explore", "", ["Explore"]],
    ["/explore", "type=movie", ["Movies"]],
    ["/explore", "type=tv&genre=18", ["Series"]],
    ["/explore", "q=dune", ["Explore"]],
    ["/movie/42", "", ["Movies"]],
    ["/tv/7", "", ["Series"]],
    ["/watchlist", "", []],
  ])("on %s?%s highlights %j", (path, query, expected) => {
    nav.pathname = path;
    nav.params = new URLSearchParams(query);
    render(<NavLinks />);
    expect(current()).toEqual(expected);
  });

  it("links to the right places", () => {
    render(<NavLinks />);
    const hrefs = Object.fromEntries(screen.getAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")]));
    expect(hrefs).toEqual({ Home: "/", Movies: "/explore?type=movie", Series: "/explore?type=tv", Explore: "/explore" });
  });
});

describe("SearchBox", () => {
  const box = () => screen.getByRole("searchbox") as HTMLInputElement;

  it("is a plain GET form to /explore with the query in `q`", () => {
    render(<SearchBox />);
    const form = box().closest("form")!;
    expect(form.getAttribute("action")).toBe("/explore");
    expect(form.getAttribute("role")).toBe("search");
    expect(box().name).toBe("q");
    expect(box().maxLength).toBe(100);
  });

  it("jumps to the search field when '/' is pressed", () => {
    render(<SearchBox />);
    fireEvent.keyDown(document.body, { key: "/" });
    expect(document.activeElement).toBe(box());
  });

  it("does not steal '/' while typing elsewhere, or with modifier keys", () => {
    render(
      <>
        <SearchBox />
        <textarea aria-label="notes" />
      </>,
    );
    const notes = screen.getByLabelText("notes");
    notes.focus();
    fireEvent.keyDown(notes, { key: "/" });
    expect(document.activeElement).toBe(notes);
    document.body.focus();
    fireEvent.keyDown(document.body, { key: "/", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "/", metaKey: true });
    expect(document.activeElement).not.toBe(box());
  });

  it("removes its key listener when unmounted", () => {
    const { unmount } = render(<SearchBox />);
    unmount();
    const other = document.createElement("input");
    document.body.append(other);
    fireEvent.keyDown(document.body, { key: "/" });
    expect(document.activeElement).not.toBe(other); // nothing throws and nothing is focused
  });
});
