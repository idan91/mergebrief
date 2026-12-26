// The per-PR subtree (`/:repoId/pulls/:prNumber`), composition only: the
// repos router's one gate already covers every request under the prefix, and
// the per-PR access step behind it loads the row an operation requires.
import { createPullRequestAccessLayer } from "../../../access/pull-request";
import type {
  InstallationBindingDeps,
  PullRequestEnv,
} from "../../../access/types";
import {
  productRouter,
  type ProductRouter,
} from "../../../product-operations/product-router";
import { explanationRoutes, createExplanationContext } from "./explanation";
import type { ExplanationRouteDeps } from "./explanation/types";
import { commentWriteRoutes } from "./comments";
import { conversationRoute, type ConversationRoutes } from "./conversation";
import { archivePullRoutes } from "./archive";
import {
  attachmentsRoute,
  committedFileRoute,
  createSharedMediaStreams,
  createRenderedSourcesStore,
  videoAssetsRoute,
} from "./attachments";
import type { AttachmentsRouteDeps } from "./attachments/types";
import { deletePullRoute } from "./delete";
import { generateEveryPushRoutes } from "./generate-every-push";
import { readsRoutes } from "./reads";
import type { ReadsRouteDeps } from "./reads/types";
import { markReadyRoute } from "./ready";
import type { InstanceAccessCheck } from "../../../access/instance-access";
import { regenerateRoute } from "./regenerate";
import { reviewSubmitRoute } from "./review";
import { sessionRoutes } from "./session";

export function prRoutes(
  deps: InstallationBindingDeps &
    AttachmentsRouteDeps &
    ReadsRouteDeps &
    ExplanationRouteDeps,
  instanceAccess: InstanceAccessCheck,
): ProductRouter<PullRequestEnv> {
  const app = productRouter<PullRequestEnv>();
  app.use(createPullRequestAccessLayer(deps));

  // Conversation built first: it owns the conversation cache, and the write
  // routes evict a PR's entry on their success paths.
  const conversation = conversationRoute(deps);
  const evictConversation: ConversationRoutes["evictConversation"] = (
    ctx,
    repoId,
    prNumber,
  ) => conversation.evictConversation(ctx, repoId, prNumber);
  // Rooted, not prefixed: the reads leaf's paths share no common prefix.
  app.route("/", readsRoutes(deps));
  app.route("/", deletePullRoute(deps));
  app.route("/", archivePullRoutes(deps));
  const explanation = createExplanationContext(deps);
  app.route("/explanation", explanationRoutes(explanation, instanceAccess));
  app.route("/session", sessionRoutes(deps, explanation));
  app.route("/", reviewSubmitRoute(deps, evictConversation));
  app.route("/ready", markReadyRoute(deps));
  app.route("/regenerate", regenerateRoute(deps, instanceAccess));
  app.route(
    "/generate-every-push",
    generateEveryPushRoutes(deps, instanceAccess),
  );
  const mediaStreams = createSharedMediaStreams();
  const renderedSources = createRenderedSourcesStore();
  app.route(
    "/attachments",
    attachmentsRoute(deps, mediaStreams, renderedSources),
  );
  app.route("/committed-file", committedFileRoute(deps, mediaStreams));
  app.route("/video-assets", videoAssetsRoute(deps, renderedSources));
  app.route("/comments", commentWriteRoutes(deps, evictConversation));
  app.route("/conversation", conversation.router);
  return app;
}
