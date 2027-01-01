// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePlayerStore } from "@/stores/playerStore";
import { useProgressStore } from "@/stores/progressStore";
import { resetMessageLog } from "@/lib/streaming";
import { WatchClient } from "./WatchClient";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VIDY = "https://vidy.st";
const meta = { mediaType: "movie", tmdbId: 7, season: null, episode: null, title: "A Movie", posterPath: null, backdropPath: null } as const;

beforeEach(async () => {
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
  localStorage.clear();
  usePlayerStore.getState().reset();
  resetMessageLog();
  await useProgressStore.persist.rehydrate();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const frame = () => document.querySelector("iframe") as HTMLIFrameElement;
const vidy = (payload: object) =>
  act(() => void window.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(payload), origin: VIDY, source: frame().contentWindow })));

function mockApi(status: number, json: unknown) {
  const calls: Record<string, unknown>[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_u, init) => {
    if (!init?.body) return new Response(JSON.stringify({ subtitles: { apiKeySet: false } }), { status: 200 }); // GET readiness
    calls.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify(json), { status });
  });
  return calls;
}

const mount = () =>
  render(<WatchClient target={{ type: "movie", tmdbId: 7 }} meta={meta} title="A Movie" persistence={{ mode: "local" }} />);

async function startPlaying(at = 2000) {
  await waitFor(() => expect(frame()).toBeTruthy());
  fireEvent.load(frame());
  vidy({ event: "play", currentTime: at, duration: 7200 });
  vidy({ event: "timeupdate", currentTime: at + 1, duration: 7200 });
}

describe("Catch me up, through the real watch page wiring", () => {
  it("opens a panel over the video and asks the server about the viewer's position", async () => {
    const calls = mockApi(503, { error: "subtitles_unavailable", message: "Subtitles can't be fetched right now, so a recap can't be made. Try again later." });
    mount();
    await startPlaying(2000);
    fireEvent.click(screen.getByRole("button", { name: /Catch me up/ }));

    expect(await screen.findByRole("dialog", { name: "Catch me up" })).toBeTruthy();
    expect((await screen.findByRole("alert")).textContent).toContain("Subtitles can't be fetched right now");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ mediaType: "movie", tmdbId: 7, mode: "quick", duration: 7200 });
    expect(calls[0].position).toBeGreaterThan(2000);
  });

  it("the panel sits inside the video area, above the player", async () => {
    mockApi(503, { error: "subtitles_unavailable", message: "x" });
    mount();
    await startPlaying();
    fireEvent.click(screen.getByRole("button", { name: /Catch me up/ }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.parentElement?.contains(frame())).toBe(true);
  });

  it("works before playback starts: the button is usable and explains what to do", async () => {
    const calls = mockApi(200, {});
    mount();
    await waitFor(() => expect(frame()).toBeTruthy());
    const button = screen.getByRole("button", { name: /Catch me up/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect((await screen.findByRole("status")).textContent).toMatch(/press play/i);
    expect(calls).toHaveLength(0); // nothing to recap, so no request is made
  });

  it("after playback starts, 'check again' makes the real request", async () => {
    const calls = mockApi(200, { mode: "quick", summary: "- They talk.", coverage: { requestedSeconds: 2001, coveredUpToSeconds: 1920, windowStartSeconds: null }, source: { provider: "x", release: null }, cached: false, warnings: [] });
    mount();
    await waitFor(() => expect(frame()).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Catch me up/ }));
    await screen.findByRole("status");
    await startPlaying(2000);
    fireEvent.click(screen.getByRole("button", { name: /Check again/ }));
    await screen.findByText("They talk.");
    expect(calls).toHaveLength(1);
  });

  it("shows a setup hint from the server during development", async () => {
    mockApi(503, { error: "subtitles_unavailable", message: "Subtitles can't be fetched right now.", hint: "OPENSUBTITLES_API_KEY is not set. Add it to .env.local and restart." });
    mount();
    await startPlaying();
    fireEvent.click(screen.getByRole("button", { name: /Catch me up/ }));
    expect((await screen.findByText(/OPENSUBTITLES_API_KEY is not set/)).textContent).toContain(".env.local");
  });

  it("closes again", async () => {
    mockApi(503, { error: "subtitles_unavailable", message: "x" });
    mount();
    await startPlaying();
    fireEvent.click(screen.getByRole("button", { name: /Catch me up/ }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Close recap" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("works when the player wraps its events as { type: 'PLAYER_EVENT', data: { ... } }", async () => {
    const calls = mockApi(503, { error: "subtitles_unavailable", message: "Subtitles can't be fetched right now." });
    mount();
    await waitFor(() => expect(frame()).toBeTruthy());
    fireEvent.load(frame());
    const wrapped = (data: object) => vidy({ type: "PLAYER_EVENT", data });
    wrapped({ event: "play", currentTime: 3000, duration: 7200, id: "7", mediaType: "movie" });
    wrapped({ event: "timeupdate", currentTime: 3001, duration: 7200, progress: 41.6 });

    fireEvent.click(screen.getByRole("button", { name: /Catch me up/ }));
    await screen.findByRole("alert");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ duration: 7200 });
    expect(calls[0].position).toBeGreaterThan(3000);
    expect(usePlayerStore.getState().status).toBe("playing");
  });

  it("works when the player posts from a frame nested inside its page", async () => {
    const calls = mockApi(503, { error: "subtitles_unavailable", message: "x" });
    mount();
    await waitFor(() => expect(frame()).toBeTruthy());
    fireEvent.load(frame());
    const nested = (payload: object) => act(() => void window.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(payload), origin: VIDY, source: window })));
    nested({ event: "play", currentTime: 500, duration: 7200 });
    nested({ event: "timeupdate", currentTime: 501, duration: 7200 });
    fireEvent.click(screen.getByRole("button", { name: /Catch me up/ }));
    await screen.findByRole("alert");
    expect(calls[0].position).toBeGreaterThan(500);
  });

  it("the diagnostics report shows exactly what the player sent", async () => {
    mockApi(503, { error: "subtitles_unavailable", message: "x", hint: "OPENSUBTITLES_API_KEY is not set." });
    mount();
    await startPlaying(2000);
    vidy({ type: "SOMETHING_NEW", data: { hello: "world" } }); // a message shape we do not understand
    fireEvent.click(screen.getByRole("button", { name: /Catch me up/ }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: /Copy diagnostics/ }));
    const report = JSON.parse(((await screen.findByLabelText("Diagnostics report")) as HTMLTextAreaElement).value);
    expect(report.playerMessages.accepted).toMatchObject({ play: 1, timeupdate: 1 });
    expect(report.playerMessages.rejected).toEqual({ unrecognized_message: 1 });
    expect(report.playerMessages.samples.find((m: { outcome: string }) => m.outcome.includes("unrecognized"))).toMatchObject({
      origin: "https://vidy.st",
      preview: expect.stringContaining("SOMETHING_NEW"),
    });
    expect(report.player.positionSeconds).toBeGreaterThan(2000);
  });
});

const BINGE = "https://bingeapi.st";
const binge = (payload: object) =>
  act(() => void window.dispatchEvent(new MessageEvent("message", { data: payload, origin: BINGE, source: frame().contentWindow })));
const radio = (name: RegExp) => screen.getByRole("radio", { name }) as HTMLButtonElement;

describe("choosing the video source", () => {
  it("offers Vidy and BingeAPI as tabs beside Catch me up, with Vidy selected first", async () => {
    mockApi(200, {});
    mount();
    await waitFor(() => expect(frame()).toBeTruthy());
    expect(screen.getByRole("radiogroup", { name: "Video source" })).toBeTruthy();
    expect(radio(/Vidy/).getAttribute("aria-checked")).toBe("true");
    expect(radio(/BingeAPI/).getAttribute("aria-checked")).toBe("false");
    expect(frame().src).toContain("https://vidy.st/movie/7");
    expect(screen.getByRole("button", { name: /Catch me up/ })).toBeTruthy();
  });

  it("switches only when the viewer picks a tab, and picking the current one changes nothing", async () => {
    mockApi(200, {});
    mount();
    await startPlaying(3000);
    const vidyFrame = frame();
    fireEvent.click(radio(/Vidy/));
    expect(frame()).toBe(vidyFrame);

    fireEvent.click(radio(/BingeAPI/));
    expect(frame()).not.toBe(vidyFrame);
    expect(frame().src.startsWith("https://bingeapi.st/embed/movie/7")).toBe(true);
    expect(radio(/BingeAPI/).getAttribute("aria-checked")).toBe("true");
    expect(radio(/Vidy/).getAttribute("aria-checked")).toBe("false");

    fireEvent.click(radio(/Vidy/)); // and back again
    expect(frame().src).toContain("https://vidy.st/movie/7");
  });

  it("resumes a few seconds before where the viewer was: by URL on Vidy, by a seek command on BingeAPI", async () => {
    mockApi(200, {});
    mount();
    await startPlaying(3000); // Vidy reports 3001 s
    fireEvent.click(radio(/BingeAPI/));
    fireEvent.load(frame());
    const send = vi.spyOn(frame().contentWindow!, "postMessage");
    binge({ source: "bingeapi_player", event: "duration", info: 9948 });
    expect(send).toHaveBeenCalledWith({ source: "bingeapi_player_command", command: "seek", value: 2998 }, BINGE);

    binge({ source: "bingeapi_player", event: "time", info: 2998 });
    fireEvent.click(radio(/Vidy/));
    expect(frame().src).toContain("progress=2995"); // Vidy takes the position in its URL (2998 - 3 s)
  });

  it("Catch me up keeps working on the other source: its position feeds the recap", async () => {
    const calls = mockApi(503, { error: "subtitles_unavailable", message: "x" });
    mount();
    await startPlaying(100);
    fireEvent.click(radio(/BingeAPI/));
    fireEvent.load(frame());
    binge({ source: "bingeapi_player", event: "duration", info: 9948 });
    binge({ source: "bingeapi_player", event: "play", info: null });
    binge({ source: "bingeapi_player", event: "time", info: 3500 });
    fireEvent.click(screen.getByRole("button", { name: /Catch me up/ }));
    await screen.findByRole("alert");
    expect(calls[0]).toMatchObject({ position: 3500, duration: 9948 });
  });

  it("remembers the choice on this device", async () => {
    mockApi(200, {});
    const first = mount();
    await waitFor(() => expect(frame()).toBeTruthy());
    fireEvent.click(radio(/BingeAPI/));
    first.unmount();

    mount();
    await waitFor(() => expect(frame()).toBeTruthy());
    expect(radio(/BingeAPI/).getAttribute("aria-checked")).toBe("true");
    expect(frame().src.startsWith("https://bingeapi.st/")).toBe(true);
  });

  it("disables a source that cannot play the title (BingeAPI has no specials) and ignores a saved choice it cannot honour", async () => {
    localStorage.setItem("lumen:source:v1", "bingeapi");
    mockApi(200, {});
    render(
      <WatchClient
        target={{ type: "tv", tmdbId: 7, season: 0, episode: 1 }}
        meta={{ ...meta, mediaType: "tv", season: 0, episode: 1 }}
        title="Special"
        persistence={{ mode: "local" }}
      />,
    );
    await waitFor(() => expect(frame()).toBeTruthy());
    expect(radio(/BingeAPI/).disabled).toBe(true);
    expect(radio(/Vidy/).getAttribute("aria-checked")).toBe("true");
    expect(frame().src).toContain("https://vidy.st/tv/7/0/1");
  });

  it("does not switch by itself, however long the video takes to load", async () => {
    mockApi(200, {});
    mount();
    await waitFor(() => expect(frame()).toBeTruthy());
    const first = frame();
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
    expect(frame()).toBe(first);
    expect(radio(/Vidy/).getAttribute("aria-checked")).toBe("true");
  });
});
