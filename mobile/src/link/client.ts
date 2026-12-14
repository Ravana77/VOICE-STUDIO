// Talks to Voice Studio on the linked computer through the encrypted phone link.
// Every request and answer is sealed with this phone's own key; the network only sees ciphertext.
import { describeDetail } from "../../../shared/src/format";
import { LINK_PROTOCOL, type RequestHeader, type ResponseHeader } from "../../../shared/src/link";
import { openSealed, randomId, seal } from "./crypto";

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: Uint8Array; signal?: AbortSignal }) =>
  Promise<{ status: number; arrayBuffer(): Promise<ArrayBuffer> }>;

export class LinkError extends Error {
  constructor(public kind: "unreachable" | "refused" | "clock" | "api" | "bad-answer", message: string, public status = 0) {
    super(message);
  }
}

export interface LinkTarget { deviceId: string; key: Uint8Array; hosts: string[]; port: number; lastHost?: string | null }

export interface LinkResponse { status: number; contentType: string; body: Uint8Array; host: string }

export interface Multipart { fields: Record<string, string>; fileField: string; filename: string; mime: string; data: Uint8Array }

const enc = new TextEncoder();
const dec = new TextDecoder();

export class LinkClient {
  constructor(private target: LinkTarget, private fetchImpl: FetchLike, private nowMs: () => number = Date.now) {}

  private order(): string[] {
    const { hosts, lastHost } = this.target;
    return lastHost && hosts.includes(lastHost) ? [lastHost, ...hosts.filter((h) => h !== lastHost)] : [...hosts];
  }

  /** One request. Tries each of the computer's addresses until one answers. */
  async request(method: string, path: string, opts: { json?: unknown; multipart?: Multipart; timeoutMs?: number } = {}): Promise<LinkResponse> {
    const header: RequestHeader = { v: LINK_PROTOCOL, ts: this.nowMs() / 1000, id: randomId(), method, path };
    let body: Uint8Array | undefined;
    if (opts.json !== undefined) {
      header.content_type = "application/json";
      body = enc.encode(JSON.stringify(opts.json));
    } else if (opts.multipart) {
      const m = opts.multipart;
      header.multipart = { fields: m.fields, file_field: m.fileField, filename: m.filename, mime: m.mime };
      body = m.data;
    }
    const sealed = seal(this.target.key, header, body);
    for (const host of this.order()) {
      const url = `http://${host.includes(":") ? `[${host}]` : host}:${this.target.port}/link/v1`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 15000);
      let res;
      try {
        res = await this.fetchImpl(url, {
          method: "POST",
          headers: { "content-type": "application/octet-stream", "x-vs-device": this.target.deviceId },
          body: sealed,
          signal: ctrl.signal,
        });
      } catch {
        continue; // not reachable at this address; try the next one
      } finally {
        clearTimeout(timer);
      }
      const raw = new Uint8Array(await res.arrayBuffer());
      if (res.status === 401) {
        throw new LinkError("refused", "Your computer didn't accept this phone. The link may be turned off there, or this phone was unlinked. Pair it again in Settings.", 401);
      }
      if (res.status !== 200) {
        continue; // something else is listening on that address
      }
      let opened;
      try {
        opened = openSealed<ResponseHeader>(this.target.key, raw);
      } catch {
        throw new LinkError("bad-answer", "The computer's answer couldn't be read. Pair this phone again.");
      }
      if (opened.header.id !== header.id) throw new LinkError("bad-answer", "The computer's answer didn't match the request.");
      if (opened.header.status === 425) {
        throw new LinkError("clock", "The phone's clock and the computer's clock differ by more than 5 minutes. Set both to the correct time.", 425);
      }
      this.target.lastHost = host;
      return { status: opened.header.status, contentType: opened.header.content_type ?? "", body: opened.body, host };
    }
    throw new LinkError("unreachable", `Can't reach your computer. Make sure Voice Studio is running there with the phone link on, and that both are on the same Wi-Fi.`);
  }

  /** JSON API call; non-2xx answers become an "api" LinkError with the computer's own message. */
  async json<T>(method: string, path: string, body?: unknown, multipart?: Multipart, timeoutMs?: number): Promise<T> {
    const res = await this.request(method, path, { json: body, multipart, timeoutMs });
    const text = dec.decode(res.body);
    let parsed: unknown = undefined;
    try {
      parsed = text ? JSON.parse(text) : undefined;
    } catch {
      parsed = undefined;
    }
    if (res.status >= 400) {
      throw new LinkError("api", describeDetail((parsed as { detail?: unknown } | undefined)?.detail ?? text), res.status);
    }
    return parsed as T;
  }

  async bytes(path: string, timeoutMs = 120000): Promise<{ data: Uint8Array; contentType: string }> {
    const res = await this.request("GET", path, { timeoutMs });
    if (res.status >= 400) {
      let detail: unknown = "";
      try {
        detail = JSON.parse(dec.decode(res.body)).detail;
      } catch {
        detail = "";
      }
      throw new LinkError("api", describeDetail(detail) || `The computer answered ${res.status}.`, res.status);
    }
    return { data: res.body, contentType: res.contentType };
  }

  get lastHost() {
    return this.target.lastHost ?? null;
  }
}
