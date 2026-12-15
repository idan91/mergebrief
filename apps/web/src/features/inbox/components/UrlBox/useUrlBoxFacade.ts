import { useNavigate } from "@tanstack/react-router";
import { RequestBounds } from "contract";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { useTranslation } from "react-i18next";

import { useToast } from "@web/components/Toast/useToast";
import { generateBriefViaApi } from "../../../brief/queries";
import { briefErrorDetail } from "../../../brief/model";
import { useFocusOnKey } from "../../hooks/useFocusOnKey";

const FOCUS_KEY = "u";

/** The paste flow: the value, the submitting state, the curated error, and the focus shortcut. */
export function useUrlBoxFacade() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [url, setUrl] = useState("");
  // Pending until the brief page has replaced this one, or the refusal shows.
  const [submitting, startSubmit] = useTransition();
  const [error, setError] = useState<string | null>(null);

  useFocusOnKey(FOCUS_KEY, () => {
    const trigger = triggerRef.current;
    if (trigger?.ariaExpanded === "false") {
      trigger.click();
      return;
    }
    inputRef.current?.focus();
  });

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (submitting || url.trim() === "") {
      return;
    }
    if (url.length > RequestBounds.GENERATE_URL_LENGTH) {
      setError(t("home.urlBox.tooLong"));
      inputRef.current?.focus();
      return;
    }

    setError(null);
    startSubmit(async () => {
      try {
        const accepted = await generateBriefViaApi(url);
        await navigate({
          to: "/repos/$repoId/pulls/$prNumber",
          params: {
            repoId: accepted.repoId,
            prNumber: String(accepted.prNumber),
          },
        });
      } catch (caught) {
        const detail = briefErrorDetail(t, caught);
        setError(detail);
        if (triggerRef.current?.ariaExpanded === "false") {
          toast.show(detail);
        } else {
          inputRef.current?.focus();
        }
      }
    });
  }

  return {
    inputRef,
    triggerRef,
    toast,
    url,
    setUrl,
    submitting,
    error,
    submit,
  };
}
