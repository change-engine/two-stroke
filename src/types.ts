import type { Toucan } from "toucan-js";
import type { ZodObject, ZodType, z } from "zod/v4";

export type Route<A> =
  | {
      auth: (c: { req: Request; env: Env }) => Promise<A>;
      method: "GET" | "DELETE";
      path: string;
      matcher: RegExp;
      output: ZodType;
      // oxlint-disable-next-line typescript/no-explicit-any -- routes with different output types share one list
      handler: Handler<undefined, any, A, string>;
      params?: ZodObject;
    }
  | {
      auth: (c: { req: Request; env: Env }) => Promise<A>;
      method: "POST" | "PUT";
      path: string;
      matcher: RegExp;
      input: ZodType | undefined;
      output: ZodType;
      // oxlint-disable-next-line typescript/no-explicit-any -- routes with different body and output types share one list
      handler: Handler<any, any, A, string>;
      params?: ZodObject;
    };

type ExtractParameterNames<S extends string> = S extends `${string}{${infer Name}}${infer Rest}`
  ? Record<Name, string> & ExtractParameterNames<Rest>
  : Record<string, string>;

export type Handler<I extends ZodType | undefined, O extends ZodType, A, P extends string> = (c: {
  req: Request;
  env: Env;
  body: I extends ZodType ? z.infer<I> : undefined;
  params: ExtractParameterNames<P>;
  searchParams: URLSearchParams;
  claims: A;
  sentry: Toucan;
  waitUntil: (p: Promise<void>) => void;
}) => Promise<
  | {
      body: z.infer<O>;
      status?: 200;
      headers?: HeadersInit;
    }
  | {
      body: z.infer<O>;
      status: 301;
      headers?: HeadersInit;
    }
  | {
      body: z.infer<O>;
      status: 302;
      headers?: HeadersInit;
    }
  | {
      body?: { error: string };
      status: number;
      headers?: HeadersInit;
    }
>;
