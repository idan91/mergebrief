// The GitHub stub, running in the TEST process so a suite keeps writing its
// responses as plain functions over a URL and keeps counting calls in its own
// closures. The API process reaches it because `github-preload.mjs` rewrites
// `api.github.com` to this server's origin.
import { createServer, type Server } from "node:http";

/** What a suite supplies: a URL in, a Response out, or undefined to leave the answer to the stub. */
export type GitHubHandler = (url: string) => Response | undefined;

export interface GitHubStub {
  readonly origin: string;
  /** Install the responses for the test about to run. */
  serve(handler: GitHubHandler): void;
  /** Every path the API asked for, in order, for a call-shape assertion. */
  readonly requested: string[];
  close(): Promise<void>;
}

/** The one installation every suite's rows live in. */
export const STUB_INSTALLATION_ID = 987654;
/** The one repository that installation holds, `octo/hello`. */
export const STUB_REPO_ID = 42001;

/**
 * The reads that open every gated request: the installations the viewer
 * reaches, the repositories in one, and the repository by its id.
 */
function answerGateRead(url: string): Response | undefined {
  const { pathname } = new URL(url);
  if (pathname === "/user/installations") {
    return Response.json({
      total_count: 1,
      installations: [{ id: STUB_INSTALLATION_ID, account: { login: "octo" } }],
    });
  }

  const repository = { id: STUB_REPO_ID, full_name: "octo/hello" };
  if (/^\/user\/installations\/\d+\/repositories$/.test(pathname)) {
    return Response.json({ total_count: 1, repositories: [repository] });
  }
  if (pathname === `/repositories/${STUB_REPO_ID}`) {
    return Response.json({ ...repository, private: true });
  }
  return undefined;
}

function unexpected(url: string): Response {
  const message = `unexpected github endpoint: ${url}`;
  return Response.json({ message }, { status: 404 });
}

/**
 * A stub bound to an ephemeral port. It refuses whatever neither the suite nor
 * the gate reads answer, so a forgotten endpoint fails loudly rather than
 * reaching the network.
 */
export async function startGitHubStub(): Promise<GitHubStub> {
  const requested: string[] = [];
  let handler: GitHubHandler = () => undefined;
  const server: Server = createServer((request, response) => {
    void (async () => {
      const url = `https://api.github.com${request.url ?? ""}`;
      requested.push(request.url ?? "");
      const answer = handler(url) ?? answerGateRead(url) ?? unexpected(url);
      response.writeHead(answer.status, Object.fromEntries(answer.headers));
      response.end(Buffer.from(await answer.arrayBuffer()));
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port =
    address !== null && typeof address === "object" ? address.port : 0;
  return {
    origin: `http://127.0.0.1:${String(port)}`,
    serve: (next) => {
      handler = next;
    },
    requested,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}
