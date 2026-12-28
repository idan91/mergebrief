import type { RefObject } from "react";
import type { PreviewReviewResponse } from "contract";
import { useTranslation } from "react-i18next";
import { AccessibleLink } from "@web/components/AccessibleLink";
import { Modal } from "@web/components/Modal";
import { Button } from "@web/components/Button";
import { buildGithubPullUrl } from "@web/utils/github-pull-url";
import { ReviewPublication } from "../../ReviewPublication";
import type { Receipt } from "../../../utils/receipt";
import type { SubmitAffordance, SubmitStatus } from "../types";
import { SubmitButton } from "../SubmitButton";
import { SubmitStatusLines } from "../SubmitStatusLines";
import styles from "../SubmitModal.module.scss";

export interface PreviewViewProps {
  headingRef: RefObject<HTMLHeadingElement | null>;
  close: () => void;
  back: () => void;
  preview: PreviewReviewResponse | undefined;
  status: SubmitStatus;
  staleWarning: string | undefined;
  submit: SubmitAffordance;
  receipt: Receipt;
}
export function PreviewView({
  headingRef,
  close,
  back,
  preview,
  status,
  staleWarning,
  submit,
  receipt,
}: PreviewViewProps) {
  const { t } = useTranslation();
  const failed = status.error !== null;
  const checkGithub = failed && preview !== undefined;
  const pending = !failed && !preview;
  const mayFold = Boolean(preview?.comments.length);
  const url = buildGithubPullUrl(receipt.subject.repo, receipt.subject.number);
  return (
    <>
      <Modal.Header
        headingRef={headingRef}
        close={close}
        id="submit-modal-heading"
        title={t("review.submit.previewHeading")}
        detail={t("review.submit.previewDetail")}
      />
      <div className={styles["receiptBody"]}>
        {pending ? (
          <p role="status">{t("review.submit.previewPending")}</p>
        ) : null}
        {preview ? <ReviewPublication review={preview} /> : null}
        {mayFold ? (
          <p className={styles["submitStatus"]}>
            {t("review.submit.foldNotice")}
          </p>
        ) : null}
        {checkGithub ? (
          <AccessibleLink
            className={styles["github"]}
            href={url}
            target="_blank"
          >
            {t("review.submit.checkGithub")}
          </AccessibleLink>
        ) : null}
      </div>
      <Modal.Footer
        reason={
          <SubmitStatusLines
            reasonShown
            staleWarning={staleWarning}
            status={status}
          />
        }
      >
        <Button disabled={submit.pending} onClick={back}>
          {t("review.submit.back")}
        </Button>
        {preview ? <SubmitButton submit={submit} /> : null}
      </Modal.Footer>
    </>
  );
}
