import { AttachmentSourceKinds } from "contract";
import type { Mutable, Result } from "types/utils";
import type { RepoAccess } from "../../../../access/types";
import { parseOwnerAndName } from "../../utils";
import {
  fetchAttachmentBytes,
  readBranchAttachment,
} from "./logic/fetch-attachment";
import {
  buildRenderedSourcesRequest,
  resolveRenderedSource,
} from "./logic/rendered-sources";
import { wrapBytesFailure, wrapDenial } from "./logic/read-failures";
import {
  ReadAttachmentFailureKinds,
  type AssetReadInput,
  type AssetRef,
  type AttachmentBytes,
  type ReadAttachmentDeps,
  type ReadAttachmentFailure,
  type ReadAttachmentInput,
  type RenderedSourcesStore,
  type UpstreamBytesRequest,
} from "./types";

type ReadResult = Result<AttachmentBytes, ReadAttachmentFailure>;

const ASSET_ABSENT = {
  ok: false,
  error: { kind: ReadAttachmentFailureKinds.ASSET_ABSENT },
} as const;

/** The signed URL GitHub rendered for the asset on this pull request, read on the viewer's own access: finding one proves they may see the image. */
export async function resolveAssetSource(
  sources: RenderedSourcesStore,
  access: RepoAccess,
  { prNumber, assetId }: AssetRef,
): Promise<Result<string, ReadAttachmentFailure>> {
  const repo = parseOwnerAndName(access.repoFullName);
  if (repo === undefined) {
    return ASSET_ABSENT;
  }
  const request = buildRenderedSourcesRequest(access, repo, prNumber);
  return resolveRenderedSource(sources, { ...request, assetId });
}

/**
 * The bytes come from a URL GitHub already signed, so that fetch carries no
 * credential. The asset's type is unknown until upstream answers, so only a
 * client's own `Range` is forwarded; a video asked for whole is cut to its
 * first piece by the route.
 */
async function readAsset(
  deps: ReadAttachmentDeps,
  access: RepoAccess,
  { bytes, ...asset }: AssetReadInput,
): Promise<ReadResult> {
  const source = await resolveAssetSource(deps.sources, access, asset);
  if (!source.ok) {
    return source;
  }

  const upstream: Mutable<UpstreamBytesRequest> = { signal: bytes.signal };
  if (bytes.rangeRequested) {
    upstream.range = bytes.upstreamRange;
  }
  const fetched = await fetchAttachmentBytes(
    deps.fetch,
    source.value,
    upstream,
  );
  return wrapBytesFailure(fetched);
}

/**
 * The attachment a comment shows, streamed. The rendered sources read on
 * `access.github`, whose operator rung covers only the granted PR; a branch
 * file needs no source, so a file still in a draft serves the same way.
 */
export async function readAttachment(
  deps: ReadAttachmentDeps,
  access: RepoAccess,
  input: ReadAttachmentInput,
): Promise<ReadResult> {
  const { target } = input;
  if (target.kind === AttachmentSourceKinds.BRANCH) {
    const repo = parseOwnerAndName(access.repoFullName);
    if (repo === undefined) {
      return ASSET_ABSENT;
    }
    const file = { ...repo, file: target.file };
    const fetched = await readBranchAttachment(
      deps.fetch,
      access.credential,
      file,
      input.bytes.signal,
    );
    return wrapDenial(fetched);
  }
  const asset = {
    prNumber: input.prNumber,
    assetId: target.assetId,
    bytes: input.bytes,
  };
  return readAsset(deps, access, asset);
}
