declare module 'express' {
  import type { IncomingMessage, ServerResponse } from 'node:http';

  export interface Request extends IncomingMessage {
    params: Record<string, string>;
    query: Record<string, string | string[] | undefined>;
    body: unknown;
    ip?: string;
    path: string;
    method: string;
    headers: Record<string, string | string[] | undefined>;
    header(name: string): string | undefined;
    get(name: string): string | undefined;
  }

  export interface Response extends ServerResponse {
    status(code: number): this;
    json(body: unknown): this;
    send(body?: unknown): this;
    setHeader(name: string, value: string | number | readonly string[]): this;
    type(type: string): this;
  }

  export type NextFunction = (err?: unknown) => void;
  export type RequestHandler = (req: Request, res: Response, next: NextFunction) => void | Promise<void>;
  export type ErrorRequestHandler = (err: unknown, req: Request, res: Response, next: NextFunction) => void | Promise<void>;

  export interface IRouter {
    use(handler: RequestHandler): this;
    use(handler: ErrorRequestHandler): this;
    use(handler: IRouter): this;
    use(path: string, ...handlers: Array<RequestHandler | ErrorRequestHandler | IRouter>): this;
    get(path: string, ...handlers: Array<RequestHandler | IRouter>): this;
    post(path: string, ...handlers: Array<RequestHandler | IRouter>): this;
    put(path: string, ...handlers: Array<RequestHandler | IRouter>): this;
    delete(path: string, ...handlers: Array<RequestHandler | IRouter>): this;
    all(path: string, ...handlers: Array<RequestHandler | IRouter>): this;
  }

  export interface Express extends IRouter {
    set(setting: string, val: unknown): this;
    listen(port: number, hostname?: string, callback?: () => void): import('node:http').Server;
  }

  interface ExpressFactory {
    (): Express;
    Router(): IRouter;
    json(options?: { limit?: string | number }): RequestHandler;
    urlencoded(options?: { extended?: boolean; limit?: string | number }): RequestHandler;
    static(root: string): RequestHandler;
  }

  const express: ExpressFactory;
  export default express;
}

declare module 'supertest' {
  import type { IncomingMessage, Server } from 'node:http';
  import type { Express } from 'express';

  interface TestResponse {
    status: number;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    body: any;
    text: string;
    headers: Record<string, string>;
  }

  interface SupertestRequest extends PromiseLike<TestResponse> {
    set(field: string, val: string): this;
    set(headers: Record<string, string>): this;
    send(data?: string | Record<string, unknown> | unknown[]): this;
    query(val: Record<string, string>): this;
  }

  interface SupertestAgent {
    get(url: string): SupertestRequest;
    post(url: string): SupertestRequest;
    put(url: string): SupertestRequest;
    delete(url: string): SupertestRequest;
  }

  function request(app: string | Express | Server | ((req: IncomingMessage, res: unknown) => void)): SupertestAgent;
  export default request;
}
