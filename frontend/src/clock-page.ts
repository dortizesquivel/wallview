import type { HomeAssistant } from "./hass";

const LEAVE_MS = 300;
const MESSAGE = "wallview-clock";
const READY = "wallview-clock-ready";

export const clockAddress = (value: unknown): URL | undefined => {
  if (typeof value !== "string") return undefined;
  const url = URL.canParse(value) ? new URL(value) : undefined;
  return url && /^https?:$/.test(url.protocol) && url.origin !== location.origin ? url : undefined;
};

export class ClockPage {
  #host: HTMLElement;
  #root: ShadowRoot;
  #url?: URL;
  #entities: string[] = [];
  #device?: string;
  #registry?: unknown;
  #screen?: string;
  #hass?: HomeAssistant;
  #wrap?: HTMLElement;
  #frame?: HTMLIFrameElement;
  #ready = false;
  #held = false;
  #leave = 0;

  constructor(host: HTMLElement, root: ShadowRoot) {
    this.#host = host;
    this.#root = root;
  }

  configure(page: unknown, entities: unknown, device: string | undefined): void {
    const url = clockAddress(page);
    if (url?.href !== this.#url?.href) this.stop();
    this.#url = url;
    this.#entities = Array.isArray(entities) ? entities.filter((id): id is string => typeof id === "string") : [];
    if (device !== this.#device) this.#registry = undefined;
    this.#device = device;
    this.#hass = undefined;
  }

  update(hass: HomeAssistant): void {
    if (!this.#url || !this.#device) return;
    if (this.#registry !== hass.entities) {
      this.#registry = hass.entities;
      this.#screen = Object.values(hass.entities).find((e) => e.device_id === this.#device && /^sensor\..*_screen$/.test(e.entity_id))?.entity_id;
    }
    const previous = this.#hass;
    this.#hass = hass;
    const asleep = !!this.#screen && hass.states[this.#screen]?.state === "screensaver";
    if (!asleep) return this.#close();
    if (!this.#frame) return this.#open();
    if (this.#ready && this.#entities.some((id) => previous?.states[id] !== hass.states[id])) this.#send();
  }

  stop(): void {
    window.clearTimeout(this.#leave);
    window.removeEventListener("message", this.#message);
    this.#wrap?.remove();
    this.#wrap = this.#frame = undefined;
    this.#ready = this.#held = false;
    this.#host.removeAttribute("clock");
  }

  #open(): void {
    this.stop();
    const wrap = (this.#wrap = document.createElement("div"));
    wrap.className = "clock";
    wrap.addEventListener("pointerdown", () => (this.#held = true));
    for (const type of ["pointerup", "pointercancel"]) {
      wrap.addEventListener(type, () => {
        this.#held = false;
        if (!this.#frame) this.#leaveSoon();
      });
    }
    const frame = (this.#frame = document.createElement("iframe"));
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
    frame.referrerPolicy = "no-referrer";
    frame.tabIndex = -1;
    frame.src = this.#url!.href;
    window.addEventListener("message", this.#message);
    wrap.append(frame);
    this.#root.append(wrap);
  }

  #message = (event: MessageEvent): void => {
    if (!this.#frame || event.source !== this.#frame.contentWindow || event.origin !== this.#url?.origin || event.data?.type !== READY) return;
    this.#ready = true;
    this.#send();
    this.#wrap?.classList.add("shown");
    this.#host.setAttribute("clock", "");
  };

  #send(): void {
    const states = Object.fromEntries(
      this.#entities.flatMap((id) => {
        const entity = this.#hass?.states[id];
        return entity ? [[id, { state: entity.state, attributes: entity.attributes }]] : [];
      }),
    );
    this.#frame?.contentWindow?.postMessage({ type: MESSAGE, states }, this.#url!.origin);
  }

  #close(): void {
    if (!this.#frame) return;
    this.#frame.remove();
    this.#frame = undefined;
    this.#ready = false;
    window.removeEventListener("message", this.#message);
    this.#host.removeAttribute("clock");
    this.#wrap?.classList.remove("shown");
    if (!this.#held) this.#leaveSoon();
  }

  #leaveSoon(): void {
    window.clearTimeout(this.#leave);
    this.#leave = window.setTimeout(() => this.stop(), LEAVE_MS);
  }
}
