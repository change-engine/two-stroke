import { exports } from "cloudflare:workers";
import createClient from "../src/api-client";

import type { paths } from "./api";

type Echo = paths["/echo"]["post"]["responses"];

// Any path and method, so the request and response cases need no document of their own.
interface AnyOperation {
  parameters: { path?: Record<string, string>; query?: Record<string, unknown> };
  requestBody?: { content: { "application/json": unknown } };
  responses: {
    200: { content: { "application/json": unknown } };
    400: { content: { "application/json": unknown } };
  };
}
type AnyPaths = Record<string, { get: AnyOperation; post: AnyOperation; delete: AnyOperation }>;

/** A client whose requests are kept in `sent`, each answered by `respond`. */
const recording = (respond: () => Response = () => Response.json({})) => {
  const sent: Request[] = [];
  const client = createClient<AnyPaths>({
    baseUrl: "https://engine.example/",
    headers: { "Content-Type": "application/json", Authorization: "Bearer client" },
    fetch: async (request) => {
      sent.push(request);
      return respond();
    },
  });
  return { client, sent };
};

describe("createClient", () => {
  const api = createClient<paths>({
    baseUrl: "https://example.com/",
    fetch: (request) => exports.default.fetch(request),
  });

  it("calls a Worker through the fetch it is given", async () => {
    const hello = await api.GET("/hello/{name}", { params: { path: { name: "a b" } } });

    expect(hello.data).toEqual({ hello: "a b" });

    expectTypeOf(hello.data).toEqualTypeOf<{ hello: string } | undefined>();
  });

  it("types the data and the error from the document", async () => {
    const echoed = await api.POST("/echo", { body: { message: "hi" } });
    // @ts-expect-error the document's message is a string
    const invalid = await api.POST("/echo", { body: { message: 1 } });

    expect(echoed.data).toEqual({ message: "hi" });
    expect(invalid.response.status).toBe(400);
    expect(invalid.error).toMatchObject({ error: expect.any(String) });

    expectTypeOf(echoed.data).toEqualTypeOf<Echo[200]["content"]["application/json"] | undefined>();
    expectTypeOf(echoed.error).toEqualTypeOf<
      Echo[400 | 500]["content"]["application/json"] | undefined
    >();
  });

  it("checks paths, params and bodies against the document", () => {
    // Only type-checked: never called.
    const misuses = () => [
      // @ts-expect-error not a path in the document
      api.GET("/nope"),
      // @ts-expect-error /echo has no GET
      api.GET("/echo"),
      // @ts-expect-error the path param is required
      api.GET("/hello/{name}"),
      // @ts-expect-error the path param is required
      api.GET("/hello/{name}", { params: { path: {} } }),
      // @ts-expect-error the body is required
      api.POST("/echo"),
      // @ts-expect-error the body is required
      api.POST("/echo", {}),
    ];

    expect(misuses).toBeTypeOf("function");
  });

  it("fills path params and the query, encoded", async () => {
    const { client, sent } = recording();

    await client.GET("/features/{key}/{missing}", {
      params: {
        path: { key: "a b/c?" },
        query: { q: "red & blue", n: 3, skipped: undefined, none: null, tag: ["x y", "z"] },
      },
    });

    expect(sent[0]?.url).toBe(
      "https://engine.example/features/a%20b%2Fc%3F/%7Bmissing%7D?q=red%20%26%20blue&n=3&tag=x%20y&tag=z",
    );
  });

  it("keeps a query written into the path", async () => {
    const { client, sent } = recording();

    await client.GET("/rewards?limit=25&cursor=abc");

    expect(sent[0]?.url).toBe("https://engine.example/rewards?limit=25&cursor=abc");
  });

  it("sends a JSON body, with the request's headers over the client's", async () => {
    const { client, sent } = recording();
    const controller = new AbortController();
    controller.abort();

    await client.POST("/echo", {
      body: { message: "hi" },
      headers: { Authorization: "Bearer request", "X-Extra": "1" },
      signal: controller.signal,
    });

    const [request] = sent;

    expect(request?.method).toBe("POST");
    expect(Object.fromEntries(request?.headers ?? [])).toEqual({
      authorization: "Bearer request",
      "content-type": "application/json",
      "x-extra": "1",
    });
    await expect(request?.text()).resolves.toBe('{"message":"hi"}');
    expect(request?.signal.aborted).toBe(true);
  });

  it("sets no Content-Type of its own without a body", async () => {
    const sent: Request[] = [];
    const client = createClient<AnyPaths>({
      baseUrl: "https://engine.example",
      fetch: async (request) => {
        sent.push(request);
        return new Response(null, { status: 204 });
      },
    });

    await client.DELETE("/connection/{id}", { params: { path: { id: "42" } } });

    expect(sent[0]?.url).toBe("https://engine.example/connection/42");
    expect(sent[0]?.method).toBe("DELETE");
    expect(sent[0]?.headers.has("Content-Type")).toBe(false);
    await expect(sent[0]?.text()).resolves.toBe("");
  });

  it.each([
    ["a JSON success", () => Response.json({ a: [1, 2] }), { data: { a: [1, 2] } }],
    ["an empty success", () => new Response(""), { data: undefined }],
    ["a 204", () => new Response(null, { status: 204 }), { data: undefined }],
    [
      "a JSON error",
      () => Response.json({ error: "bad" }, { status: 400 }),
      { error: { error: "bad" } },
    ],
    [
      "a text error",
      () => new Response("upstream down", { status: 500 }),
      { error: "upstream down" },
    ],
    [
      "an empty error of no stated length",
      () => new Response(new Blob([]).stream(), { status: 400 }),
      { error: "" },
    ],
    [
      "an error of length 0",
      () => new Response("", { status: 400, headers: { "Content-Length": "0" } }),
      { error: undefined },
    ],
  ])("reads %s as openapi-fetch does", async (_, respond, expected) => {
    const { client } = recording(respond);

    const { response, ...result } = await client.GET("/anything");

    expect(result).toStrictEqual(expected);
    expect(response).toBeInstanceOf(Response);
  });

  it("rejects a success that is not JSON", async () => {
    const { client } = recording(() => new Response("<html>"));

    await expect(client.GET("/anything")).rejects.toThrow(SyntaxError);
  });
});
