// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePlayerStore } from "@/stores/playerStore";
import { CatchMeUpPanel } from "./CatchMeUpPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom lacks matchMedia, which the animation library probes for reduced-motion.
beforeEach(() => {
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
  usePlayerStore.getState().reset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const target = { mediaType: "movie", tmdbId: 7, season: null, episode: null } as const;
const snapshot = { id: 1, position: 1930, duration: 7200 };

const okBody = (summary: string, extra: object = {}) => ({
  mode: "quick",
  summary,
  coverage: { requestedSeconds: 1930, coveredUpToSeconds: 1860, windowStartSeconds: null },
  source: { provider: "opensubtitles", release: null },
  cached: false,
  warnings: [],
  ...extra,
});

const READINESS = { accounts: { configured: true, signedIn: true }, subtitles: { apiKeySet: false, loginSet: false }, ai: { provider: "gemini", keySet: true } };

function mockFetch(handler: (body: Record<string, unknown>) => { status?: number; json: unknown; headers?: Record<string, string> }) {
  const calls: Record<string, unknown>[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    if (!init?.body) return new Response(JSON.stringify(READINESS), { status: 200 }); // GET /api/catch-up (readiness)
    const body = JSON.parse(String(init?.body));
    calls.push(body);
    const { status = 200, json, headers } = handler(body);
    return new Response(JSON.stringify(json), { status, headers });
  });
  return calls;
}

const renderPanel = (props: Partial<React.ComponentProps<typeof CatchMeUpPanel>> = {}) =>
  render(<CatchMeUpPanel target={target} snapshot={snapshot} returnTo="/watch/7?type=movie" onClose={() => undefined} onRefresh={() => undefined} {...props} />);

describe("CatchMeUpPanel", () => {
  it("asks for the position the viewer was at, then shows the recap and what it covers", async () => {
    const calls = mockFetch(() => ({ json: okBody("- **Rae** looks for Sam.\n- They argue about the plan.") }));
    renderPanel();
    expect(screen.getByLabelText("Writing your recap")).toBeTruthy();
    await screen.findByText(/looks for Sam/);
    expect(calls[0]).toMatchObject({ mediaType: "movie", tmdbId: 7, position: 1930, duration: 7200, mode: "quick", language: "en" });
    expect(screen.getByText(/You were at 32:10/)).toBeTruthy();
    expect(screen.getByText(/Covers everything up to 31:00/)).toBeTruthy();
    expect(screen.getByText(/so nothing gets spoiled/)).toBeTruthy();
    expect(screen.getByText("Rae").tagName).toBe("STRONG");
  });

  it("switches modes with a new request for the same moment", async () => {
    const calls = mockFetch((b) => ({ json: okBody(`- recap for ${b.mode}`, { mode: b.mode }) }));
    renderPanel();
    await screen.findByText("- recap for quick".replace("- ", ""));
    fireEvent.click(screen.getByRole("radio", { name: "Characters" }));
    await screen.findByText("recap for characters");
    expect(calls.map((c) => [c.mode, c.position])).toEqual([["quick", 1930], ["characters", 1930]]);
    expect(screen.getByRole("radio", { name: "Characters" }).getAttribute("aria-checked")).toBe("true");
    // going back reuses the result already fetched
    fireEvent.click(screen.getByRole("radio", { name: "Quick recap" }));
    await screen.findByText("recap for quick");
    expect(calls).toHaveLength(2);
  });

  it("shows the window for recent modes", async () => {
    mockFetch(() => ({ json: okBody("- stuff", { coverage: { requestedSeconds: 1930, coveredUpToSeconds: 1860, windowStartSeconds: 1560 } }) }));
    renderPanel();
    await screen.findByText(/Covers 26:00 to 31:00/);
  });

  it("renders model output as text, never as HTML", async () => {
    mockFetch(() => ({ json: okBody('- <img src=x onerror="alert(1)"> and <script>alert(2)</script> **bold**') }));
    const { container } = renderPanel();
    await screen.findByText(/and/);
    expect(container.querySelector("img, script")).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror="alert(1)">');
  });

  it("explains when there are no subtitles, without offering a pointless retry", async () => {
    mockFetch(() => ({ status: 404, json: { error: "no_subtitles", message: "No subtitles are available for this title." } }));
    renderPanel();
    expect((await screen.findByRole("alert")).textContent).toContain("No subtitles are available");
    expect(screen.queryByRole("button", { name: /Try again/ })).toBeNull();
  });

  it("explains blocked content without offering a retry that cannot help", async () => {
    mockFetch(() => ({ status: 422, json: { error: "ai_blocked", message: "A recap can't be written for this part of the title." } }));
    renderPanel();
    expect((await screen.findByRole("alert")).textContent).toContain("can't be written for this part");
    expect(screen.queryByRole("button", { name: /Try again/ })).toBeNull();
  });

  it("offers sign-in when required, returning to the watch page", async () => {
    mockFetch(() => ({ status: 401, json: { error: "sign_in_required", message: "Sign in to use Catch Me Up." } }));
    renderPanel();
    const link = await screen.findByRole("link", { name: "Sign in" });
    expect(link.getAttribute("href")).toBe("/login?next=%2Fwatch%2F7%3Ftype%3Dmovie");
  });

  it("shows the wait on rate limits and lets the viewer retry transient failures", async () => {
    let n = 0;
    const calls = mockFetch(() =>
      ++n === 1 ? { status: 503, json: { error: "ai_unavailable", message: "The recap service is busy." } } : { json: okBody("- recovered") },
    );
    renderPanel();
    await screen.findByText("The recap service is busy.");
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await screen.findByText("recovered");
    expect(calls).toHaveLength(2);
  });

  it("handles a network failure", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));
    renderPanel();
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't reach the server");
  });

  it("flags recaps whose names could not be verified", async () => {
    mockFetch(() => ({ json: okBody("- x", { warnings: ["unverified_names"] }) }));
    renderPanel();
    expect((await screen.findByRole("note")).textContent).toContain("may not come straight from the dialogue");
  });

  it("offers to update once the viewer has watched on, and closes on Escape and the close button", async () => {
    mockFetch(() => ({ json: okBody("- fine") }));
    const onRefresh = vi.fn();
    const onClose = vi.fn();
    renderPanel({ onRefresh, onClose });
    await screen.findByText("fine");
    expect(screen.queryByRole("button", { name: /Update to/ })).toBeNull();
    act(() => usePlayerStore.setState({ currentTime: 2200 }));
    fireEvent.click(screen.getByRole("button", { name: /Update to 36:40/ }));
    expect(onRefresh).toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Close recap" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("does not show a stale answer after the snapshot changes", async () => {
    mockFetch((b) => ({ json: okBody(`- at ${b.position}`) }));
    const { rerender } = renderPanel();
    await screen.findByText("at 1930");
    rerender(<CatchMeUpPanel target={target} snapshot={{ id: 2, position: 2500, duration: 7200 }} returnTo="/" onClose={() => undefined} onRefresh={() => undefined} />);
    await waitFor(() => expect(screen.getByText("at 2500")).toBeTruthy());
  });

  describe("diagnostics (development only)", () => {
    afterEach(() => vi.unstubAllEnvs());

    it("collects player state, the last answer and the server's readiness into one copyable report", async () => {
      mockFetch(() => ({ status: 503, json: { error: "subtitles_unavailable", message: "Subtitles can't be fetched right now.", hint: "OPENSUBTITLES_API_KEY is not set." } }));
      const writeText = vi.fn(async () => undefined);
      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
      act(() => usePlayerStore.getState().applyEvent({ kind: "player", event: "timeupdate", currentTime: 1930, duration: 7200 }));

      renderPanel();
      await screen.findByText("Subtitles can't be fetched right now.");
      fireEvent.click(screen.getByRole("button", { name: /Copy diagnostics/ }));

      const box = (await screen.findByLabelText("Diagnostics report")) as HTMLTextAreaElement;
      const report = JSON.parse(box.value);
      expect(report.player).toMatchObject({ status: "playing", positionSeconds: 1930, durationSeconds: 7200 });
      expect(report.catchUpRequest).toMatchObject({ httpStatus: 503, error: "subtitles_unavailable", hint: "OPENSUBTITLES_API_KEY is not set." });
      expect(report.server.subtitles).toEqual({ apiKeySet: false, loginSet: false });
      expect(writeText).toHaveBeenCalledWith(box.value);
      expect((await screen.findByText(/Copied to your clipboard/)).textContent).toBeTruthy();
    });

    it("falls back to select-and-copy when the browser blocks the clipboard", async () => {
      mockFetch(() => ({ json: okBody("- fine") }));
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new Error("denied"); } }, configurable: true });
      renderPanel();
      await screen.findByText("fine");
      fireEvent.click(screen.getByRole("button", { name: /Copy diagnostics/ }));
      expect((await screen.findByText(/browser blocked copying/)).textContent).toBeTruthy();
      expect(screen.getByLabelText("Diagnostics report")).toBeTruthy();
    });

    it("is absent in production", async () => {
      vi.stubEnv("NODE_ENV", "production");
      mockFetch(() => ({ json: okBody("- fine") }));
      renderPanel();
      await screen.findByText("fine");
      expect(screen.queryByText(/Diagnostics \(development only\)/)).toBeNull();
      expect(screen.queryByRole("button", { name: /Copy diagnostics/ })).toBeNull();
    });
  });
});
