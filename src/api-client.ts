/*
 * Adapted from openapi-fetch 0.17 and openapi-typescript-helpers 0.1, which are no longer
 * maintained. Copyright (c) 2023 Drew Powers, used under the MIT License:
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
 * associated documentation files (the "Software"), to deal in the Software without restriction,
 * including without limitation the rights to use, copy, modify, merge, publish, distribute,
 * sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or
 * substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
 * NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
 * NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
 * DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT
 * OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */

/**
 * A typed `fetch` client for the `paths` types `api-types` writes: each call's path, params, body
 * and results are checked against the engine's OpenAPI document. It keeps openapi-fetch's call
 * shape and results for what it covers: `params.path` and `params.query`, a JSON `body`, `headers`
 * and the rest of `RequestInit`, and `{ data, error, response }`. It has no middleware,
 * serializers, `parseAs` or non-JSON bodies. Runs in Workers and browsers.
 */

type HttpMethod = "get" | "put" | "post" | "delete" | "patch";
type MediaType = `${string}/${string}`;
type OkStatus = 200 | 201 | 202 | 203 | 204 | 206 | 207 | "2XX";

type FilterKeys<Obj, Matchers> = Obj[keyof Obj & Matchers];
type RequiredKeysOfHelper<T> = { [K in keyof T]: {} extends Pick<T, K> ? never : K }[keyof T];
type RequiredKeysOf<T> =
  RequiredKeysOfHelper<T> extends undefined ? never : RequiredKeysOfHelper<T>;

type PathsWithMethod<Paths, Method extends HttpMethod> = {
  [Path in keyof Paths]: Paths[Path] extends { [M in Method]: unknown } ? Path : never;
}[keyof Paths];

type ParamsOption<Op> = Op extends { parameters: unknown }
  ? RequiredKeysOf<Op["parameters"]> extends never
    ? { params?: Op["parameters"] }
    : { params: Op["parameters"] }
  : { params?: { query?: Record<string, unknown> } };

type ContentOf<T> = T extends { content: unknown } ? T["content"] : unknown;
type RequestBody<Op> = "requestBody" extends keyof Op ? Op["requestBody"] : never;
type IsBodyOptional<Op> =
  RequiredKeysOf<"requestBody" extends keyof Op ? Pick<Op, "requestBody"> : never> extends never
    ? true
    : false;
type BodyMedia<Op> =
  IsBodyOptional<Op> extends true
    ? ContentOf<NonNullable<RequestBody<Op>>> | undefined
    : ContentOf<RequestBody<Op>>;
type BodyContent<Op> =
  FilterKeys<BodyMedia<Op>, MediaType> extends never
    ? FilterKeys<NonNullable<BodyMedia<Op>>, MediaType> | undefined
    : FilterKeys<BodyMedia<Op>, MediaType>;
type BodyOption<Op> =
  BodyContent<Op> extends never
    ? { body?: never }
    : IsBodyOptional<Op> extends true
      ? { body?: BodyContent<Op> }
      : { body: BodyContent<Op> };

type Responses<Op> = Op extends { responses: unknown } ? Op["responses"] : {};
type ResponseBody<R, Status> = {
  [S in keyof R & Status]: R[S] extends { content: object }
    ? FilterKeys<R[S]["content"], MediaType> extends never
      ? R[S]["content"]
      : FilterKeys<R[S]["content"], MediaType>
    : R[S] extends { content?: infer C }
      ? C
      : never;
}[keyof R & Status];

export type FetchOptions<Op> = ParamsOption<Op> &
  BodyOption<Op> & { headers?: HeadersInit } & Omit<RequestInit, "body" | "headers" | "method">;

export type FetchResponse<Op> =
  | { data: ResponseBody<Responses<Op>, OkStatus>; error?: never; response: Response }
  | {
      data?: never;
      error: ResponseBody<Responses<Op>, Exclude<keyof Responses<Op>, OkStatus>>;
      response: Response;
    };

// `Init` is inferred from the call, as openapi-fetch does, so keys the document does not list are
// not excess-property errors; the init is optional when nothing in it is required.
type MaybeOptionalInit<Op> =
  RequiredKeysOf<FetchOptions<Op>> extends never ? FetchOptions<Op> | undefined : FetchOptions<Op>;
type InitArgs<Init> = RequiredKeysOf<Init> extends never ? [init?: Init] : [init: Init];

type ClientMethod<Paths, Method extends HttpMethod> = <
  Path extends PathsWithMethod<Paths, Method>,
  Init extends MaybeOptionalInit<FilterKeys<Paths[Path], Method>>,
>(
  url: Path,
  ...init: InitArgs<Init>
) => Promise<FetchResponse<FilterKeys<Paths[Path], Method>>>;

export interface Client<Paths extends {}> {
  GET: ClientMethod<Paths, "get">;
  PUT: ClientMethod<Paths, "put">;
  POST: ClientMethod<Paths, "post">;
  DELETE: ClientMethod<Paths, "delete">;
  PATCH: ClientMethod<Paths, "patch">;
}

export interface ClientOptions extends Omit<RequestInit, "headers"> {
  /** Prefixed to every path; a trailing slash is dropped. */
  baseUrl?: string;
  /** Sent with every request; a request's own headers win. */
  headers?: HeadersInit;
  /** Sends the request: `globalThis.fetch` at call time unless given, such as a service binding's. */
  fetch?: (request: Request) => Promise<Response>;
}

interface AnyInit extends Omit<RequestInit, "body" | "headers" | "method"> {
  params?: { path?: Record<string, unknown>; query?: Record<string, unknown> };
  body?: unknown;
  headers?: HeadersInit;
}

const present = (value: unknown): boolean => value !== undefined && value !== null;

export default function createClient<Paths extends {}>({
  baseUrl = "",
  headers: clientHeaders,
  fetch: send = (request) => globalThis.fetch(request),
  ...clientInit
}: ClientOptions = {}): Client<Paths> {
  const root = baseUrl.replace(/\/$/, "");

  const call = async (method: string, path: string, init: AnyInit = {}) => {
    const { params, body, headers, ...requestInit } = init;
    const pathname = path.replace(/\{([^{}]+)\}/g, (placeholder, name: string) => {
      const value = params?.path?.[name];
      return present(value) ? encodeURIComponent(String(value)) : placeholder;
    });
    const search = Object.entries(params?.query ?? {})
      .flatMap(([name, value]) =>
        (Array.isArray(value) ? value : [value])
          .filter(present)
          .map((v) => `${name}=${encodeURIComponent(String(v))}`),
      )
      .join("&");
    const merged = new Headers(
      body === undefined ? undefined : { "Content-Type": "application/json" },
    );
    for (const extra of [clientHeaders, headers]) {
      new Headers(extra).forEach((value, name) => merged.set(name, value));
    }

    const response = await send(
      new Request(`${root}${pathname}${search ? `?${search}` : ""}`, {
        ...clientInit,
        ...requestInit,
        method,
        headers: merged,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );

    // As openapi-fetch: a 204 or `Content-Length: 0` is `undefined` either way; otherwise an empty
    // success is `undefined` and an empty error is "".
    const length = response.headers.get("Content-Length");
    const chunked = response.headers.get("Transfer-Encoding")?.includes("chunked");
    if (response.status === 204 || (length === "0" && !chunked)) {
      return response.ok ? { data: undefined, response } : { error: undefined, response };
    }
    const text = await response.text();
    if (response.ok) return { data: text ? JSON.parse(text) : undefined, response };
    try {
      return { error: JSON.parse(text), response };
    } catch {
      return { error: text, response };
    }
  };

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the paths' types are checked at each call, not here
  return {
    GET: (url: string, init?: AnyInit) => call("GET", url, init),
    PUT: (url: string, init?: AnyInit) => call("PUT", url, init),
    POST: (url: string, init?: AnyInit) => call("POST", url, init),
    DELETE: (url: string, init?: AnyInit) => call("DELETE", url, init),
    PATCH: (url: string, init?: AnyInit) => call("PATCH", url, init),
  } as unknown as Client<Paths>;
}
