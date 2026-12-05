/** The API's answer for a diff GitHub did not render in time: the read offers a retry. */
export function answerDiffTimeout(): Response {
  return new Response(
    JSON.stringify({
      error: "github did not render the diff in time",
      code: "diff-fetch-timeout",
    }),
    { status: 504, headers: { "content-type": "application/json" } },
  );
}

/** The API's answer for a diff that will not come: the read offers no retry. */
export function answerDiffUnavailable(): Response {
  return new Response(
    JSON.stringify({
      error: "github unavailable",
      code: "github-unavailable",
    }),
    { status: 502, headers: { "content-type": "application/json" } },
  );
}
