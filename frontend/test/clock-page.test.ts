import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClockPage, clockAddress } from "../src/clock-page";
import type { HomeAssistant } from "../src/hass";
import { fakeHass } from "./fake-hass";

const PAGE = "https://clock.example/face.html";

const at = (screen: string, weather = "sunny"): HomeAssistant =>
  fakeHass({
    areas: [],
    entities: [
      { id: "sensor.other_screen", device: "other", state: "screensaver" },
      { id: "sensor.panel_screen", device: "panel", state: screen },
      { id: "weather.home", state: weather, attributes: { temperature: 7 } },
      { id: "lock.door", state: "locked" },
    ],
  });

describe("clock page", () => {
  let host: HTMLElement;
  let root: ShadowRoot;
  let clock: ClockPage;
  let sent: { data: unknown; origin: string }[];

  const wrap = () => root.querySelector<HTMLElement>(".clock");
  const frame = () => root.querySelector("iframe");
  const ready = (origin = "https://clock.example", source?: unknown) => {
    const event = new MessageEvent("message", { data: { type: "wallview-clock-ready" }, origin });
    Object.defineProperty(event, "source", { value: source ?? frame()!.contentWindow });
    window.dispatchEvent(event);
  };
  const sleep = (hass = at("screensaver")) => {
    clock.update(hass);
    const element = frame()!;
    Object.defineProperty(element, "contentWindow", { value: { postMessage: (data: unknown, origin: string) => sent.push({ data, origin }) } });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    sent = [];
    host = document.createElement("div");
    root = host.attachShadow({ mode: "open" });
    document.body.append(host);
    clock = new ClockPage(host, root);
    clock.configure(PAGE, ["weather.home", "sensor.missing"], "panel");
  });

  afterEach(() => {
    clock.stop();
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it("accepts only a web page on another origin", () => {
    expect(clockAddress(PAGE)?.href).toBe(PAGE);
    for (const value of [undefined, 3, "", "face.html", "javascript:alert(1)", "data:text/html,x", `${location.origin}/face.html`]) expect(clockAddress(value)).toBeUndefined();
  });

  it("shows the page only while this panel sleeps with the clock", () => {
    clock.update(at("dashboard"));
    expect(frame()).toBeNull();
    sleep();
    expect(frame()!.src).toBe(PAGE);
    expect(frame()!.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin");
    expect(host.hasAttribute("clock")).toBe(false);
    ready();
    expect(host.hasAttribute("clock")).toBe(true);
    expect(wrap()!.classList.contains("shown")).toBe(true);
    clock.update(at("dashboard"));
    expect(frame()).toBeNull();
    expect(host.hasAttribute("clock")).toBe(false);
    vi.advanceTimersByTime(400);
    expect(wrap()).toBeNull();
  });

  it("sends the listed entities when ready and when they change", () => {
    sleep();
    const first = at("screensaver");
    clock.update(first);
    expect(sent).toHaveLength(0);
    ready();
    expect(sent).toEqual([{ data: { type: "wallview-clock", states: { "weather.home": { state: "sunny", attributes: { friendly_name: "weather.home", temperature: 7 } } } }, origin: "https://clock.example" }]);
    clock.update({ ...first });
    expect(sent).toHaveLength(1);
    clock.update(at("screensaver", "rainy"));
    expect(sent).toHaveLength(2);
  });

  it("ignores messages from anywhere else", () => {
    sleep();
    ready("https://evil.example");
    ready("https://clock.example", {});
    expect(sent).toHaveLength(0);
    expect(host.hasAttribute("clock")).toBe(false);
  });

  it("keeps the waking touch away from the dashboard until it is over", () => {
    sleep();
    ready();
    wrap()!.dispatchEvent(new Event("pointerdown"));
    clock.update(at("dashboard"));
    vi.advanceTimersByTime(5000);
    expect(wrap()).not.toBeNull();
    wrap()!.dispatchEvent(new Event("pointerup"));
    vi.advanceTimersByTime(400);
    expect(wrap()).toBeNull();
  });

  it("goes back to sleep at once and starts over with another page", () => {
    sleep();
    clock.update(at("dashboard"));
    sleep();
    vi.advanceTimersByTime(1000);
    expect(root.querySelectorAll(".clock")).toHaveLength(1);
    expect(frame()).not.toBeNull();
    clock.configure("https://clock.example/other.html", [], "panel");
    expect(wrap()).toBeNull();
    sleep();
    expect(frame()!.src).toBe("https://clock.example/other.html");
    clock.configure(undefined, [], "panel");
    clock.update(at("screensaver"));
    expect(wrap()).toBeNull();
  });
});
