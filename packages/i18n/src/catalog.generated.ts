// Generated from src/locales/en.json. Run pnpm generate:types after catalog changes.
import type en from "./locales/en.json";

export type Catalog = typeof en & {
  explanation: (typeof en)["explanation"] & {
    page: (typeof en)["explanation"]["page"] & {
      omitted_one: "{{count}} more change could not be tied to the code, so it is not shown.";
      omitted_other: "{{count}} more changes could not be tied to the code, so they are not shown.";
      unexplained_one: "{{count}} change group could not be explained";
      unexplained_other: "{{count}} change groups could not be explained";
      shortened_one: "{{count}} file was not read";
      shortened_other: "{{count}} files were not read";
      groups_one: "{{count}} change group";
      groups_other: "{{count}} change groups";
      chunks_one: "{{count}} chunk";
      chunks_other: "{{count}} chunks";
      goalsMet_one: "{{count}} stated goal is met.";
      goalsMet_other: "All {{count}} stated goals are met.";
      goalsPartlyMet_one: "{{met}} of {{count}} stated goal is met.";
      goalsPartlyMet_other: "{{met}} of {{count}} stated goals are met.";
      unstated_one: "{{count}} change wasn’t mentioned in the description.";
      unstated_other: "{{count}} changes weren’t mentioned in the description.";
    };
    stage: (typeof en)["explanation"]["stage"] & {
      seconds: "{{seconds}} s so far. You can keep reviewing.";
      minutes: "{{minutes}} min {{seconds}} s so far. You can keep reviewing.";
    };
  };
  entryComment: (typeof en)["entryComment"] & {
    capped: (typeof en)["entryComment"]["capped"] & {
      heading: "No brief for {{shortSha}}: this instance reached its daily generation cap.";
      needsHeading_one: "No brief for {{shortSha}}: this pull request needs {{count}} more run to be briefed in parts, and this instance had {{left}} left today.";
      needsHeading_other: "No brief for {{shortSha}}: this pull request needs {{count}} more runs to be briefed in parts, and this instance had {{left}} left today.";
      overCapHeading_one: "No brief for {{shortSha}}: this pull request needs {{count}} more run to be briefed in parts, and this instance's daily cap of {{cap}} cannot fit that in one day.";
      overCapHeading_other: "No brief for {{shortSha}}: this pull request needs {{count}} more runs to be briefed in parts, and this instance's daily cap of {{cap}} cannot fit that in one day.";
      body: "Generation resumes at {{resetsAt}}. The next push after that is briefed as usual.";
    };
    closed: (typeof en)["entryComment"]["closed"] & {
      heading: "No brief for {{shortSha}}: this pull request is no longer open.";
    };
    failed: (typeof en)["entryComment"]["failed"] & {
      heading: "No brief for {{shortSha}}: generation failed.";
    };
    generating: (typeof en)["entryComment"]["generating"] & {
      largeParts_one: "A large pull request: this brief is generated in {{count}} part.";
      largeParts_other: "A large pull request: this brief is generated in {{count}} parts.";
      largeEstimate: "Expect it in about {{minutes}} minutes.";
    };
    held: (typeof en)["entryComment"]["held"] & {
      heading: "No brief for {{shortSha}}.";
      previousLink: "Brief for {{shortSha}}";
    };
  };
  triggerCondition: (typeof en)["triggerCondition"] & {
    condition: "{{reason}} ({{setBy}})";
    quotedName: "“{{name}}”";
    joinedReasons: "{{first}} and {{second}}";
    moreChecks_one: "{{names}} and {{count}} more check";
    moreChecks_other: "{{names}} and {{count}} more checks";
    reason: (typeof en)["triggerCondition"]["reason"] & {
      sizeMax: "{{actual}} {{measure}}, over the {{limit}} maximum";
      sizeMin: "{{actual}} {{measure}}, under the {{limit}} minimum";
      labels_one: "Needs the label {{labels}}";
      labels_other: "Needs one of the labels {{labels}}";
      "title-keywords_one": "Needs the word {{keywords}} in the title";
      "title-keywords_other": "Needs one of these words in the title: {{keywords}}";
      "base-branches_one": "Targets {{base}}, not {{branches}}";
      "base-branches_other": "Targets {{base}}, not one of {{branches}}";
      baseUnnamed_one: "Needs {{branches}} as the base branch, and GitHub named none";
      baseUnnamed_other: "Needs one of {{branches}} as the base branch, and GitHub named none";
      paths_one: "Found no changed file matching {{paths}}";
      paths_other: "Found no changed file matching one of {{paths}}";
      "excluded-labels_one": "Has the excluded label {{labels}}";
      "excluded-labels_other": "Has the excluded labels {{labels}}";
      "excluded-title-keywords_one": "Has the excluded word {{keywords}} in the title";
      "excluded-title-keywords_other": "Has these excluded words in the title: {{keywords}}";
      "excluded-base-branch": "Targets {{base}}, which is excluded";
      excludedBaseUnnamed_one: "Must not target {{branches}}, and GitHub named no base branch";
      excludedBaseUnnamed_other: "Must not target any of {{branches}}, and GitHub named no base branch";
      "excluded-paths": "Found no changed file outside {{paths}}";
      excludedPathsWithInclude_one: "Found no changed file that matches {{include}} and is outside {{paths}}";
      excludedPathsWithInclude_other: "Found no changed file that matches one of {{include}} and is outside {{paths}}";
      bots: (typeof en)["triggerCondition"]["reason"]["bots"] & {
        "not-started": "Waiting for {{bot}} to start on this push";
        running: "Waiting for {{bot}} to finish";
        "not-approved": "{{bot}} finished without approving";
        issues_one: "{{bot}} found {{count}} issue";
        issues_other: "{{bot}} found {{count}} issues";
        "no-verdict": "{{bot}} gave no verdict on this push";
        "permission-missing": "Can't check {{bot}} until this installation accepts MergeBrief's Checks and Commit statuses permissions";
      };
      ciFailed: "CI failed: {{checks}}";
      ciRunning: "Waiting for CI: {{checks}} still running";
      ciMissing_one: "Waiting for CI: {{checks}} has not reported on this push";
      ciMissing_other: "Waiting for CI: {{checks}} have not reported on this push";
    };
  };
  generationError: (typeof en)["generationError"] & {
    "generation-config": "Generator configuration is invalid: {{detail}}";
    "diff-too-large": "The diff is too large to summarize. MergeBrief briefs a pull request only when it changes up to {{maxFiles, number}} files and GitHub serves its whole diff.";
    unknown: "Generation failed: {{detail}}";
  };
  pulls: (typeof en)["pulls"] & {
    wait: (typeof en)["pulls"]["wait"] & {
      partsPlanned_one: "Generating in {{count}} part.";
      partsPlanned_other: "Generating in {{count}} parts.";
      partsDone: "Part {{done}} of {{total}} done.";
      startedAt: "Started {{time}}.";
      prRef: "{{repo}} #{{number}}";
      track: (typeof en)["pulls"]["wait"]["track"] & {
        stepState: "{{step}}, {{state}}";
      };
      plannedGroups: (typeof en)["pulls"]["wait"]["plannedGroups"] & {
        show_one: "Show {{count}} group";
        show_other: "Show {{count}} groups";
      };
      files: (typeof en)["pulls"]["wait"]["files"] & {
        count_one: "{{count}} file";
        count_other: "{{count}} files";
        countOf_one: "{{shown}} of {{count}} file";
        countOf_other: "{{shown}} of {{count}} files";
        noMatchFor: "No file matches “{{query}}”.";
      };
    };
    capped: (typeof en)["pulls"]["capped"] & {
      resumes: "Daily generation cap reached. Resumes {{resetsAt, datetime(dateStyle: medium; timeStyle: short)}}";
      unitsShortResumes: "Too few runs were left to brief this pull request. Resumes {{resetsAt, datetime(dateStyle: medium; timeStyle: short)}}";
      needsUnits_one: "This pull request needs {{count}} more run to be briefed in parts, and this instance had {{left}} left today.";
      needsUnits_other: "This pull request needs {{count}} more runs to be briefed in parts, and this instance had {{left}} left today.";
      overCapUnits_one: "This pull request needs {{count}} more run to be briefed in parts, and this instance's daily cap of {{cap}} cannot fit that in one day.";
      overCapUnits_other: "This pull request needs {{count}} more runs to be briefed in parts, and this instance's daily cap of {{cap}} cannot fit that in one day.";
    };
    held: (typeof en)["pulls"]["held"] & {
      identity: "{{repo}} #{{number}}";
      identityNumber: "#{{number}}";
    };
    failed: (typeof en)["pulls"]["failed"] & {
      attempts_one: "{{count}} attempt so far.";
      attempts_other: "{{count}} attempts so far.";
    };
    announce: (typeof en)["pulls"]["announce"] & {
      viewingRevision: "Viewing revision {{index}} of {{total}}.";
      viewingRevisionReadOnly: "Viewing revision {{index}} of {{total}}. Read-only.";
    };
    markReadyModal: (typeof en)["pulls"]["markReadyModal"] & {
      statedAsks_one: "{{count}} stated ask not found in the diff";
      statedAsks_other: "{{count}} stated asks not found in the diff";
      intentTensions_one: "{{count}} intent tension flagged";
      intentTensions_other: "{{count}} intent tensions flagged";
      unpostedDrafts_one: "You have {{count}} unposted draft comment.";
      unpostedDrafts_other: "You have {{count}} unposted draft comments.";
      postDrafts_one: "Post my {{count}} draft comment before marking ready";
      postDrafts_other: "Post my {{count}} draft comments before marking ready";
    };
    ownDraft: (typeof en)["pulls"]["ownDraft"] & {
      damped: "Draft mode: the brief can take up to {{window}} to refresh after the last push.";
      windowMinutes_one: "about {{count}} minute";
      windowMinutes_other: "about {{count}} minutes";
    };
    latestPush: (typeof en)["pulls"]["latestPush"] & {
      capped: (typeof en)["pulls"]["latestPush"]["capped"] & {
        resumes: "Generation resumes {{resetsAt, datetime(dateStyle: medium; timeStyle: short)}}.";
        needsUnits_one: "This push needs {{count}} more run to be briefed in parts, and this instance had {{left}} left today.";
        needsUnits_other: "This push needs {{count}} more runs to be briefed in parts, and this instance had {{left}} left today.";
        overCapUnits_one: "This push needs {{count}} more run to be briefed in parts, and this instance's daily cap of {{cap}} cannot fit that in one day.";
        overCapUnits_other: "This push needs {{count}} more runs to be briefed in parts, and this instance's daily cap of {{cap}} cannot fit that in one day.";
      };
    };
    newerCommits: (typeof en)["pulls"]["newerCommits"] & {
      status: (typeof en)["pulls"]["newerCommits"]["status"] & {
        generatingParts_one: "Generating: {{done}} of {{count}} part";
        generatingParts_other: "Generating: {{done}} of {{count}} parts";
      };
    };
  };
  brief: (typeof en)["brief"] & {
    outcome: (typeof en)["brief"]["outcome"] & {
      snippetOf: "Snippet from {{path}}";
    };
    header: (typeof en)["brief"]["header"] & {
      ariaLabelSubmitReview_one: "Submit review, {{count}} draft comment";
      ariaLabelSubmitReview_other: "Submit review, {{count}} draft comments";
      repoConfigChipAt: "Repo config @ {{sha}}";
      branchPairAria: "{{head}} into {{base}}";
      stackIndexAria: "Pull request {{index}} of {{total}} in the stack";
      stackMember: "#{{number}} {{title}}";
      stackMemberBranch: "#{{number}} · <0/>";
      stackMemberDetail: "{{member}}, {{detail}}";
      stackAsOf: "As of {{date}}";
      stackPrevious: "Previous PR in stack, #{{number}}: {{title}}";
      stackNext: "Next PR in stack, #{{number}}: {{title}}";
    };
    details: (typeof en)["brief"]["details"] & {
      copySha: "Copy full SHA {{sha}}";
      commits_one: "{{count}} commit";
      commits_other: "{{count}} commits";
      warnings_one: "{{count}} generation warning";
      warnings_other: "{{count}} generation warnings";
      collisionsLine_one: "Built-in wins over custom name: {{names}}";
      collisionsLine_other: "Built-in wins over custom names: {{names}}";
      bytesUsed: "{{used}} of {{budget}} bytes";
    };
    intent: (typeof en)["brief"]["intent"] & {
      checkedCount_one: "{{count}} checks out";
      checkedCount_other: "{{count}} check out";
      pendingCount_one: "{{count}} needs a look";
      pendingCount_other: "{{count}} need a look";
      showAll: "Show all {{count}}";
      unavailable: "Intent check unavailable: {{reason}}";
      ticketUnread: "{{key}} could not be read.";
      reason: (typeof en)["brief"]["intent"]["reason"] & {
        "not-found": "{{tracker}} returned not found. The ticket was moved or deleted, or this deployment's credential cannot see it";
        "no-credential": "{{tracker}} refused the read: this deployment has no credential for it, or the credential lacks permission";
        timeout: "{{tracker}} did not answer in time";
        "rate-limited": "{{tracker}} rate-limited the read";
        unsupported: "No {{tracker}} reader is configured on this deployment";
        unsupported_inline: "no {{tracker}} reader is configured on this deployment";
      };
    };
    productDiff: (typeof en)["brief"]["productDiff"] & {
      summary_one: "{{count}} product change";
      summary_other: "{{count}} product changes";
      summaryMore_one: "{{count}} product change*";
      summaryMore_other: "{{count}} product changes*";
    };
    toolbar: (typeof en)["brief"]["toolbar"] & {
      groupCount: "Group {{current}}/{{total}}";
      changes_one: "{{count}} change";
      changes_other: "{{count}} changes";
      threadsHiddenInDiff_one: "{{count}} thread hidden in the diff";
      threadsHiddenInDiff_other: "{{count}} threads hidden in the diff";
      filterVerdicts_one: "{{count}} verdict";
      filterVerdicts_other: "{{count}} verdicts";
      filterReviewers_one: "{{count}} reviewer";
      filterReviewers_other: "{{count}} reviewers";
      filterHidden: "{{count}} hidden";
      srJumpToCarryingGroup: ", jump to carrying group {{position}} of {{total}} in story order";
    };
    group: (typeof en)["brief"]["group"] & {
      ariaLabelGroupRiskSurface: "Risk surface of {{title}}";
      groupOf: "Group {{index}} of {{total}}";
      position: "{{index}}/{{total}}";
      chunkCounts: "{{core}} core · {{supporting}} supporting";
      selectedFlags_one: "{{count}} selected flag";
      selectedFlags_other: "{{count}} selected flags";
      ariaLabelReopen: "Reopen the {{attr}} risk on {{file}}";
      filesCount_one: "{{count}} file";
      filesCount_other: "{{count}} files";
      flagsCount_one: "{{count}} flag";
      flagsCount_other: "{{count}} flags";
      notesToggle: "Risk notes for {{file}}";
      resolved_one: "{{count}} resolved";
      resolved_other: "{{count}} resolved";
      selectFile: "Select flags on {{file}}";
      coreChunkCount: "{{core}} core";
    };
    story: (typeof en)["brief"]["story"] & {
      stepOf: "Step {{step}} of {{total}}";
      groupOf: "Change-group {{index}} of {{total}}";
      dominantAnnounce: "Dominant category set to {{category}}, recorded on the receipt.";
      splitterValueText: "Change-group column {{width}} pixels wide";
    };
    changes: (typeof en)["brief"]["changes"] & {
      commitRange: "Commit {{from}} → brief {{to}}";
      briefIndex: "Brief {{index}}";
      briefRange: "Brief {{from}} → {{to}}";
      showInFullAria: "Show in Full brief, {{file}}";
      removedLines_one: "−{{count}} line removed";
      removedLines_other: "−{{count}} lines removed";
      linesNotShown_one: "{{count}} line not shown";
      linesNotShown_other: "{{count}} lines not shown";
    };
    diff: (typeof en)["brief"]["diff"] & {
      caption: "Diff for {{file}}";
      calloutIn: "In: {{group}}";
      copyLineLink: "Copy link to line {{line}}";
      copyLinesLink: "Copy link to lines {{start}} to {{end}}";
      railNew_one: "New this revision. {{count}} line.";
      railNew_other: "New this revision. {{count}} lines.";
      railRemoved_one: "Removed this revision. {{count}} line.";
      railRemoved_other: "Removed this revision. {{count}} lines.";
      expandUp: "Show {{count}} more lines above";
      expandDown: "Show {{count}} more lines below";
      expandAllUp_one: "Show the {{count}} hidden line above";
      expandAllUp_other: "Show all {{count}} hidden lines above";
      expandAllDown_one: "Show the {{count}} hidden line below";
      expandAllDown_other: "Show all {{count}} hidden lines below";
      expandShown_one: "{{count}} line shown";
      expandShown_other: "{{count}} lines shown";
      expandHiddenThreads_one: "{{count}} comment in the hidden lines";
      expandHiddenThreads_other: "{{count}} comments in the hidden lines";
      siblingSpanRange: "{{from}} to {{to}}";
      siblingSpanGroup_one: "Line {{lines}} belongs to <0/> (group {{index}} of {{total}})";
      siblingSpanGroup_other: "Lines {{lines}} belong to <0/> (group {{index}} of {{total}})";
      siblingSpanGroupRemoved_one: "Removed line {{lines}} belongs to <0/> (group {{index}} of {{total}})";
      siblingSpanGroupRemoved_other: "Removed lines {{lines}} belong to <0/> (group {{index}} of {{total}})";
      siblingSpanJumpGroup: "Go to chunk in {{group}}";
    };
    masthead: (typeof en)["brief"]["masthead"] & {
      openFlags_one: "{{count}} open flag";
      openFlags_other: "{{count}} open flags";
      coverage_one: "Covers <0/>..<1/> · {{count}} commit";
      coverage_other: "Covers <0/>..<1/> · {{count}} commits";
    };
    media: (typeof en)["brief"]["media"] & {
      imageCount_one: "{{count}} image";
      imageCount_other: "{{count}} images";
      videoCount_one: "{{count}} video";
      videoCount_other: "{{count}} videos";
      diagramCount_one: "{{count}} diagram";
      diagramCount_other: "{{count}} diagrams";
      openImage: "Open image: {{caption}}";
      openVideo: "Open video: {{caption}}";
      openDiagram: "Open diagram: {{caption}}";
      position: "{{position}} of {{count}}";
      status: "{{caption}}, {{position}} of {{count}}";
      pointer: "{{label}}, in Media below";
      foldedPointer: "{{label}}, in Media";
    };
    markReadyBatch: (typeof en)["brief"]["markReadyBatch"] & {
      counts: "Posted {{posted}} of {{total}}.";
      busyLabel: "Posting {{current}} of {{total}}…";
    };
    riskBadge: (typeof en)["brief"]["riskBadge"] & {
      repoPolicyWithImplication: "Defined by repo policy: {{implication}}";
      srRepoPolicyWithImplication: ", defined by repo policy. {{implication}}";
    };
    timeline: (typeof en)["brief"]["timeline"] & {
      viewingBrief: "Viewing brief {{index}} of {{total}}.";
    };
    chunk: (typeof en)["brief"]["chunk"] & {
      cardFailed: "{{file}} could not be shown";
      largeDiffHidden_one: "{{count, number}} changed line hidden";
      largeDiffHidden_other: "{{count, number}} changed lines hidden";
      drafts_one: "{{count}} draft";
      drafts_other: "{{count}} drafts";
      addressedCount: "{{count}} addressed";
      reviewCount_one: "{{count}} review comment";
      reviewCount_other: "{{count}} review comments";
      ariaLabelAddFileComment: "Add a comment on {{file}}";
    };
    focusPanel: (typeof en)["brief"]["focusPanel"] & {
      show: "{{label}}: show context (S)";
      groupLabel: "Group {{index}}";
    };
    chunkStrip: (typeof en)["brief"]["chunkStrip"] & {
      markName: "{{file}} line {{line}}, chunk {{index}} of {{total}}";
      markNameNoLine: "{{file}}, chunk {{index}} of {{total}}";
      position: "{{index}} of {{total}}";
      count_one: "{{count}} chunk";
      count_other: "{{count}} chunks";
    };
    toc: (typeof en)["brief"]["toc"] & {
      groupLabel: "Group {{index}}";
      srThreads_one: ", {{count}} thread";
      srThreads_other: ", {{count}} threads";
      threadCount_one: "{{count}} thread";
      threadCount_other: "{{count}} threads";
    };
    sidebar: (typeof en)["brief"]["sidebar"] & {
      revisions: (typeof en)["brief"]["sidebar"]["revisions"] & {
        title: "Revision {{index}}";
      };
    };
    progress: (typeof en)["brief"]["progress"] & {
      segmentLabel: "Group {{index}} of {{total}}: {{title}}";
    };
    sinceMarker: (typeof en)["brief"]["sinceMarker"] & {
      changed_one: "{{count}} file changed since {{sha}}";
      changed_other: "{{count}} files changed since {{sha}}";
    };
    inventory: (typeof en)["brief"]["inventory"] & {
      renamed: "Renamed from {{path}}";
      copied: "Copied from {{path}}";
      openGroup: "Change group {{index}}: {{title}}";
      matches_one: "{{count}} result";
      matches_other: "{{count}} results";
      noMatch: "Nothing matches “{{query}}”";
      capped: "Showing the first {{count}} files. Type more of the name to narrow the list.";
    };
    carryOver: (typeof en)["brief"]["carryOver"] & {
      receipt_one: "Your review carried forward · {{count}} item · {{span}} · {{verdict}}";
      receipt_other: "Your review carried forward · {{count}} items · {{span}} · {{verdict}}";
      span: "{{from}} → {{to}}";
      spanRevisions_one: "{{from}} → {{to}} · {{count}} revision";
      spanRevisions_other: "{{from}} → {{to}} · {{count}} revisions";
      pending_one: "{{count}} item from your last review needs a re-look";
      pending_other: "{{count}} items from your last review need a re-look";
    };
    jumpToGroup: "Go to change-group {{groupId}}";
    jumpToGroupTitled: "Go to change-group {{groupId}}: {{title}}";
    mobile: (typeof en)["brief"]["mobile"] & {
      viewedSummary: "{{viewed}} of {{total}} viewed";
      chunkPosition: "Chunk {{current}} of {{total}}";
      chunkTotal_one: "{{count}} chunk";
      chunkTotal_other: "{{count}} chunks";
    };
  };
  review: (typeof en)["review"] & {
    saved: (typeof en)["review"]["saved"] & {
      saveNamed: "Save “{{title}}” for later";
      isSavedNamed: "Saved for later: {{title}}";
      removeNamed: "Remove “{{title}}”";
      groupFacts_one: "Change group · {{count}} chunk";
      groupFacts_other: "Change group · {{count}} chunks";
      open_one: "Saved for later, {{count}} change";
      open_other: "Saved for later, {{count}} changes";
      reminder_one: "{{count}} change saved for later.";
      reminder_other: "{{count}} changes saved for later.";
    };
    summary: (typeof en)["review"]["summary"] & {
      shortenedFilesPackages_one: "{{count}} file as package changes";
      shortenedFilesPackages_other: "{{count}} files as package changes";
      shortenedFilesCounts_one: "{{count}} file as counts only";
      shortenedFilesCounts_other: "{{count}} files as counts only";
      evidenceLinkedComment: "Linked comment {{location}}";
      evidenceLinkedComment_inline: "linked comment {{location}}";
      evidenceChunkReviewed: "Reviewed related chunk {{file}}";
      evidenceChunkReviewed_inline: "reviewed related chunk {{file}}";
      evidenceManualWithNote: "Manually verified: {{note}}";
      evidenceManualWithNote_inline: "manually verified: {{note}}";
    };
    submit: (typeof en)["review"]["submit"] & {
      chunkLocation: "{{path}} · Chunk {{number}}";
      reviewLink: "GitHub review #{{id}}";
    };
    comment: (typeof en)["review"]["comment"] & {
      anchorCross: "{{start}} → {{end}}";
      addressesComments: "Addresses comments {{ids}}";
      replyTo: "Reply to {{id}}";
      lines_one: "{{count}} line";
      lines_other: "{{count}} lines";
      tooLongToPost: "This comment is longer than GitHub's {{max, number}}-character limit. Shorten it to post.";
      tooLongToSave: "This comment is longer than the {{max, number}}-character limit. Shorten it to save.";
    };
    announce: (typeof en)["review"]["announce"] & {
      lineSelected: "Line {{line}} selected.";
      linesSelected: "Lines {{start}} to {{end}} selected.";
      flagsDismissed_one: "{{count}} flag dismissed. Reason recorded verbatim on the receipt.";
      flagsDismissed_other: "{{count}} flags dismissed. Reason recorded verbatim on the receipt.";
      risksAddressed_one: "{{count}} risk marked addressed with evidence.";
      risksAddressed_other: "{{count}} risks marked addressed with evidence.";
    };
    submitResult: (typeof en)["review"]["submitResult"] & {
      postedDegraded: "Review posted. GitHub couldn't anchor {{folded}} of {{total}} comments to the diff, so they were folded into the review body. Nothing was dropped.";
      anchorsFolded: "{{folded}} of {{total}} comments couldn't be anchored on GitHub's side and were folded into the review body. Nothing was dropped.";
      postedDegradedEvery: "Review posted. GitHub couldn't anchor any of your {{total}} comments to the diff, so they were folded into the review body. Nothing was dropped.";
      anchorsFoldedEvery: "None of your {{total}} comments could be anchored on GitHub's side, so all of them were folded into the review body. Nothing was dropped.";
    };
  };
  conversation: (typeof en)["conversation"] & {
    jumpToRevision: "Jump to revision {{sha}}";
    ariaLabelComment: "Comment by {{login}}";
    ariaLabelQuoteReply: "Quote reply to @{{login}}";
    replyTooLong: "This reply is longer than GitHub allows ({{max, number}} characters). Shorten it to post.";
    threadLine: "Line {{line}}";
    linkedReview: "Review by @{{login}}";
    comments_one: "{{count}} comment";
    comments_other: "{{count}} comments";
    atRevision: "at {{label}}";
    botCount: "{{count}} bot";
    openThreads_one: "{{count}} open thread";
    openThreads_other: "{{count}} open threads";
    showMore_one: "Show {{count}} more";
    showMore_other: "Show {{count}} more";
    srFacetSummary: ", {{humanCount}} from people, {{botCount}} from bots; filters the conversation";
    summaryThreads_one: "{{count}} thread · {{open}} open";
    summaryThreads_other: "{{count}} threads · {{open}} open";
  };
  tokens: (typeof en)["tokens"] & {
    ariaLabelRevoke: "Revoke {{name}}";
    nameTooLong: "Token names are capped at {{max}} characters.";
    rowRevoked: "Revoked {{when}}";
    rowActive: "Expires {{expires}} · last used {{lastUsed}}";
    revokedAnnouncement: "{{name}} revoked";
  };
  instance: (typeof en)["instance"] & {
    sections: (typeof en)["instance"]["sections"] & {
      failing_one: "{{count}} failing";
      failing_other: "{{count}} failing";
    };
    explanation: (typeof en)["instance"]["explanation"] & {
      removeRepository: "Remove {{name}}";
      repo: "Repository {{id}}";
      picker: (typeof en)["instance"]["explanation"]["picker"] & {
        matches_one: "{{count}} matching repository.";
        matches_other: "{{count}} matching repositories.";
        more: "Showing the first {{limit}} matches. Type more to narrow the list.";
      };
      model: (typeof en)["instance"]["explanation"]["model"] & {
        brief: "Same provider and model as briefs: {{choice}}.";
      };
      summary: "High-level explanations from {{from}} to {{to}}";
      describe: (typeof en)["instance"]["explanation"]["describe"] & {
        onDemand: "on demand for {{repositories}} with {{recipient}}";
        automatic: "automatic for {{repositories}} with {{recipient}}";
        repositories_one: "{{count}} repository";
        repositories_other: "{{count}} repositories";
      };
    };
    leftovers: (typeof en)["instance"]["leftovers"] & {
      lead_one: "Remove {{count}} obsolete config line";
      lead_other: "Remove {{count}} obsolete config lines";
      variablesLead_one: "{{count}} environment variable is no longer read";
      variablesLead_other: "{{count}} environment variables are no longer read";
      mixedLead: "Remove {{total}} obsolete settings";
    };
    signIn: (typeof en)["instance"]["signIn"] & {
      detail: "Saving a setting needs a GitHub sign-in from the last {{minutes}} minutes. You signed in {{age}}.";
      detailNoAge: "Saving a setting needs a GitHub sign-in from the last {{minutes}} minutes.";
    };
    allowed: (typeof en)["instance"]["allowed"] & {
      removeLabel: "Remove {{name}}";
      problem: (typeof en)["instance"]["allowed"]["problem"] & {
        alreadyListed: "{{login}} is already on the list.";
        alreadyRemoved: "{{name}} was already removed.";
        passphraseLocked: "Too many wrong passphrases, so nothing was saved. Adding is locked for up to {{minutes}} minutes. Removing still works.";
      };
    };
    valueSave: (typeof en)["instance"]["valueSave"] & {
      stale: (typeof en)["instance"]["valueSave"]["stale"] & {
        copy: "The saved value is now {{theirs}}. The field still holds {{mine}}.";
        keep: "Keep {{value}}";
        review: "Review my {{value}}";
      };
    };
    dailyCap: (typeof en)["instance"]["dailyCap"] & {
      summary: "Daily cap from {{from}} to {{to}}";
      problem: (typeof en)["instance"]["dailyCap"]["problem"] & {
        passphraseLocked: "Too many wrong passphrases, so nothing was saved. Raising the cap is locked for up to {{minutes}} minutes. Lowering it still works.";
      };
    };
    draftWait: (typeof en)["instance"]["draftWait"] & {
      summary: "Draft wait from {{from}} to {{to}}";
      seconds_one: "{{count}} second";
      seconds_other: "{{count}} seconds";
    };
    triggerConditions: (typeof en)["instance"]["triggerConditions"] & {
      line: (typeof en)["instance"]["triggerConditions"]["line"] & {
        ciNamed_one: "The check {{names}} has passed";
        ciNamed_other: "The checks {{names}} have passed";
        labels_one: "It has the label {{names}}";
        labels_other: "It has one of the labels {{names}}";
        labelsExcluded_one: "It does not have the label {{names}}";
        labelsExcluded_other: "It has none of the labels {{names}}";
        titleKeywords_one: "Its title has the word {{names}}";
        titleKeywords_other: "Its title has one of the words {{names}}";
        titleKeywordsExcluded_one: "Its title does not have the word {{names}}";
        titleKeywordsExcluded_other: "Its title has none of the words {{names}}";
        baseBranches_one: "It targets {{names}}";
        baseBranches_other: "It targets one of {{names}}";
        baseBranchesExcluded_one: "It does not target {{names}}";
        baseBranchesExcluded_other: "It targets none of {{names}}";
        butNot_one: "{{line}}, but not {{names}}";
        butNot_other: "{{line}}, but none of {{names}}";
        size: "It has {{bounds}}";
      };
      bot: (typeof en)["instance"]["triggerConditions"]["bot"] & {
        finished: "{{bot}} has finished";
        approved: "{{bot}} has approved";
        clean: "{{bot}} reports clean";
      };
      bound: (typeof en)["instance"]["triggerConditions"]["bound"] & {
        atMost: "at most {{max}} {{measure}}";
        atLeast: "at least {{min}} {{measure}}";
        between: "{{min}} to {{max}} {{measure}}";
      };
      value: (typeof en)["instance"]["triggerConditions"]["value"] & {
        excluded_one: "not {{names}}";
        excluded_other: "none of {{names}}";
        both: "{{included}}, but {{excluded}}";
      };
      editor: (typeof en)["instance"]["triggerConditions"]["editor"] & {
        botNeverApproves: "{{bot}} never approves a pull request.";
        botOnlyClean: "Only {{bot}} reports clean.";
      };
      token: (typeof en)["instance"]["triggerConditions"]["token"] & {
        listed: "{{name}} is already listed.";
        full: "A list holds at most {{max}} entries.";
        remove: "Remove {{name}}";
      };
      note: (typeof en)["instance"]["triggerConditions"]["note"] & {
        merge: "These apply to every repository. A repository can replace any one of them, or switch it off, in its own {{path}}. Conditions on file paths are set there only.";
      };
      try: (typeof en)["instance"]["triggerConditions"]["try"] & {
        pull: "#{{number}}";
        pullIn: "{{repo}} #{{number}}";
        trying: "Trying {{pull}}…";
        failure: (typeof en)["instance"]["triggerConditions"]["try"]["failure"] & {
          gone: "{{pull}} is no longer open, so it cannot be tried.";
          other: "{{pull}} could not be tried. Nothing has changed. Press it again to try once more.";
        };
        changed: "The conditions changed after {{pull}} was tried. Press it again to try them.";
        mark: (typeof en)["instance"]["triggerConditions"]["try"]["mark"] & {
          met: "Met on {{pull}}";
          held: "Not met on {{pull}}";
        };
      };
      flow: (typeof en)["instance"]["triggerConditions"]["flow"] & {
        remove: "Remove {{name}}";
        placement: "Where {{name}} sits";
      };
      editLabel: "Edit {{name}}";
      short: (typeof en)["instance"]["triggerConditions"]["short"] & {
        conditions_one: "{{count}} condition";
        conditions_other: "{{count}} conditions";
      };
    };
    generator: (typeof en)["instance"]["generator"] & {
      noKeyDetail: "{{name}} has no key in use. Save its key on Connections first.";
      modelTypedRequired: "Type the model's id. {{name}} needs one.";
      modelRequired: "{{name}} needs a model. Pick one before saving.";
      refreshLabel: "Refresh the {{name}} model list";
      refreshedAt: "List refreshed {{when}}";
      refreshWaiting: "Asking {{name}} for its models";
      refreshSlow: "{{name}} has not answered yet. The list updates the next time this page reads it.";
      summary: "Generator from {{from}} to {{to}}";
      summaryOverUnreadable: "Generator set to {{to}}, over a saved setting that could not be read";
      problem: (typeof en)["instance"]["generator"]["problem"] & {
        passphraseLocked: "Too many wrong passphrases, so nothing was saved. Changing the provider or model is locked for up to {{minutes}} minutes. Changing the effort alone still works.";
      };
      choice: "{{provider}}, {{model}}, {{effort}} effort";
    };
    knobs: (typeof en)["instance"]["knobs"] & {
      summary: "{{label}} from {{from}} to {{to}}";
      useDefaultFor: "Use the default for {{label}}";
      seconds_one: "{{count}} second";
      seconds_other: "{{count}} seconds";
      timerRule: "Enter seconds above 0 and up to {{max}}, to the millisecond at most, or leave it empty for the default.";
      detailConcurrency: (typeof en)["instance"]["knobs"]["detailConcurrency"] & {
        rule: "Enter a whole number of {{min}} or more, or leave it empty for the default.";
      };
      hugeSpanRatio: (typeof en)["instance"]["knobs"]["hugeSpanRatio"] & {
        rule: "Enter a number above {{above}} and at most {{max}}, or leave it empty for the default.";
      };
      advanced: (typeof en)["instance"]["knobs"]["advanced"] & {
        show_one: "Show {{count}} advanced setting";
        show_other: "Show {{count}} advanced settings";
      };
    };
    jiraLinkHosts: (typeof en)["instance"]["jiraLinkHosts"] & {
      hostLabel: "Link host {{number}}";
      removeHost: "Remove link host {{number}}";
      summary: "Jira link hosts from {{from}} to {{to}}";
      describe_one: "{{count}} host";
      describe_other: "{{count}} hosts";
      problem: (typeof en)["instance"]["jiraLinkHosts"]["problem"] & {
        tooManyHosts: "A Jira site takes at most {{max}} link hosts.";
      };
    };
    people: (typeof en)["instance"]["people"] & {
      entryId: "GitHub user id {{id}}";
      removeSummary: "Remove {{name}} from the people who may sign in";
      removed: "{{name}} was removed. They cannot sign in again or start a brief. A session they already have can keep reading until it is next renewed.";
      found: "Found {{login}}. Confirm the account to add it.";
      foundId: "GitHub user id {{id}}. MergeBrief stores the id, so a renamed account keeps its access.";
      add: "Add {{login}}";
      addSummary: "Let {{login}} sign in";
      added: "{{login}} may now sign in.";
      problem: (typeof en)["instance"]["people"]["problem"] & {
        listFull: "The list holds {{max}} people at most. Remove someone to add another.";
        notFound: "No person on GitHub has the login {{login}}. An organization or a bot cannot be added here.";
        moved: "GitHub no longer shows that account at {{login}}. Nothing was saved. Look the login up again.";
      };
    };
    accounts: (typeof en)["instance"]["accounts"] & {
      entryId: "GitHub account id {{id}}";
      removeSummary: "Remove {{name}} from the accounts whose installations count";
      removed: "{{name}} was removed. People it let in cannot sign in again or start a brief unless another entry still names them. A session they already have can keep reading until it is next renewed.";
      addLabel: "Add {{login}}";
      addSummary: "Let anyone in an installation on {{login}} sign in";
      added: "Anyone in an installation on {{login}} may now sign in.";
      problem: (typeof en)["instance"]["accounts"]["problem"] & {
        listFull: "The list holds {{max}} accounts at most. Remove one to add another.";
        notCandidate: "MergeBrief's GitHub App is no longer installed on {{login}}. Nothing was saved.";
      };
    };
    connections: (typeof en)["instance"]["connections"] & {
      notice: (typeof en)["instance"]["connections"]["notice"] & {
        one: (typeof en)["instance"]["connections"]["notice"]["one"] & {
          lead: "The {{name}} key is failing.";
          detail: "{{name}} refused it at the last check.";
        };
        several: (typeof en)["instance"]["connections"]["notice"]["several"] & {
          lead_one: "{{count}} provider key is failing.";
          lead_other: "{{count}} provider keys are failing.";
        };
      };
      detail: (typeof en)["instance"]["connections"]["detail"] & {
        checking: "Checking the key with {{name}}.";
        checkingNew: "Checking the new key with {{name}}. The key ending {{lastFour}} stays in use until it passes.";
        checkingNewNoFour: "Checking the new key with {{name}}. The current key stays in use until it passes.";
        refused: "{{name}} refused this key.";
        newKeyRefused: "{{name}} refused the new key. The key ending {{lastFour}} is still in use.";
        newKeyRefusedNoFour: "{{name}} refused the new key. The current key is still in use.";
        replaced: "Ends in {{lastFour}}, set {{date}}. The previous key is deleted after {{when}}.";
        replacedNoFour: "Set {{date}}. The previous key is deleted after {{when}}.";
        removed: "Removed. The key is deleted after {{when}}.";
        deletionTime: "{{day}} at {{time}}";
        readOnce: "If {{name}} is selected, the worker reads {{variable}} once at next startup.";
        readOnceCode: "If {{name}} is selected, the worker reads <0/> once at next startup.";
        keyLine: (typeof en)["instance"]["connections"]["detail"]["keyLine"] & {
          withFour: (typeof en)["instance"]["connections"]["detail"]["keyLine"]["withFour"] & {
            byYou: (typeof en)["instance"]["connections"]["detail"]["keyLine"]["withFour"]["byYou"] & {
              checked: "Ends in {{lastFour}}, set {{date}} by you, checked {{checked}}";
              unchecked: "Ends in {{lastFour}}, set {{date}} by you";
            };
            byOther: (typeof en)["instance"]["connections"]["detail"]["keyLine"]["withFour"]["byOther"] & {
              checked: "Ends in {{lastFour}}, set {{date}}, checked {{checked}}";
              unchecked: "Ends in {{lastFour}}, set {{date}}";
            };
          };
          noFour: (typeof en)["instance"]["connections"]["detail"]["keyLine"]["noFour"] & {
            byYou: (typeof en)["instance"]["connections"]["detail"]["keyLine"]["noFour"]["byYou"] & {
              checked: "Set {{date}} by you, checked {{checked}}";
              unchecked: "Set {{date}} by you";
            };
            byOther: (typeof en)["instance"]["connections"]["detail"]["keyLine"]["noFour"]["byOther"] & {
              checked: "Set {{date}}, checked {{checked}}";
              unchecked: "Set {{date}}";
            };
          };
        };
      };
      refusedAgo: "{{name}} refused this key {{ago}}";
      action: (typeof en)["instance"]["connections"]["action"] & {
        connectNamed: "Connect {{name}}";
        replaceNamed: "Replace the {{name}} key";
      };
      form: (typeof en)["instance"]["connections"]["form"] & {
        adviceConnect: "Use a key made for this instance alone, with a spend limit set at {{name}}. It is checked before any run uses it.";
        adviceReplace: "Use a key made for this instance alone, with a spend limit set at {{name}}. It is checked before it replaces the one in use.";
        confirmRemove: "Remove the {{name}} key?";
      };
      summary: (typeof en)["instance"]["connections"]["summary"] & {
        connect: "Connect {{name}}";
        replace: "Replace the {{name}} key";
        remove: "Remove the {{name}} key";
      };
      outcome: (typeof en)["instance"]["connections"]["outcome"] & {
        saved: "Key saved. Checking it with {{name}}.";
        removed: "The {{name}} key is removed.";
        alreadyRemoved: "The {{name}} key was already removed.";
        connected: "The {{name}} key is connected.";
        refused: "{{name}} refused the key.";
      };
      problem: (typeof en)["instance"]["connections"]["problem"] & {
        secretInvalid: "A key is {{min}} to {{max}} characters, with no spaces or line breaks.";
        passphraseLocked: "Too many wrong passphrases, so nothing was saved. Saving is locked for up to {{minutes}} minutes.";
      };
      token: (typeof en)["instance"]["connections"]["token"] & {
        detail: (typeof en)["instance"]["connections"]["token"]["detail"] & {
          checking: "Checking the token with {{name}}.";
          checkingNew: "Checking the new token with {{name}}. The token ending {{lastFour}} stays in use until it passes.";
          checkingNewNoFour: "Checking the new token with {{name}}. The current token stays in use until it passes.";
          refused: "{{name}} refused this token.";
          newRefused: "{{name}} refused the new token. The token ending {{lastFour}} is still in use.";
          newRefusedNoFour: "{{name}} refused the new token. The current token is still in use.";
          replaced: "Ends in {{lastFour}}, set {{date}}. The previous token is deleted after {{when}}.";
          replacedNoFour: "Set {{date}}. The previous token is deleted after {{when}}.";
          removed: "Removed. The token is deleted after {{when}}.";
          readOnce: "On next startup the worker reads {{variable}} once.";
        };
        refusedAgo: "{{name}} refused this token {{ago}}";
        replaceNamed: "Replace the {{name}} token";
        form: (typeof en)["instance"]["connections"]["token"]["form"] & {
          confirmRemove: "Remove the {{name}} token?";
        };
        summary: (typeof en)["instance"]["connections"]["token"]["summary"] & {
          replace: "Replace the {{name}} token";
          remove: "Remove the {{name}} token";
        };
        outcome: (typeof en)["instance"]["connections"]["token"]["outcome"] & {
          saved: "Token saved. Checking it with {{name}}.";
          removed: "The {{name}} token is removed.";
          alreadyRemoved: "The {{name}} token was already removed.";
          connected: "The {{name}} token is connected.";
          refused: "{{name}} refused the token.";
        };
        problem: (typeof en)["instance"]["connections"]["token"]["problem"] & {
          secretInvalid: "A token is {{min}} to {{max}} characters, with no spaces or line breaks.";
        };
      };
    };
    trackers: (typeof en)["instance"]["trackers"] & {
      full_one: "An instance holds {{count}} tracker at most. Remove one to add another.";
      full_other: "An instance holds {{count}} trackers at most. Remove one to add another.";
      editLabel: "Edit {{name}}";
      removeLabel: "Remove {{name}}";
      form: (typeof en)["instance"]["trackers"]["form"] & {
        add: "New {{tracker}} tracker";
        edit: "Change {{tracker}}";
      };
      problem: (typeof en)["instance"]["trackers"]["problem"] & {
        passphraseLocked: "Too many wrong passphrases, so nothing was saved. Adding or changing a tracker is locked for up to {{minutes}} minutes. Removing still works.";
      };
      summary: (typeof en)["instance"]["trackers"]["summary"] & {
        add: "Add the {{tracker}} tracker";
        change: "Save the {{tracker}} tracker";
        remove: "Remove the {{tracker}} tracker";
      };
      added: "{{tracker}} tracker added.";
      changed: "{{tracker}} tracker saved.";
      removed: "{{tracker}} tracker removed.";
      copyId: "Copy the {{board}} board's database ID";
      listMore_one: "{{list}} and {{count}} more";
      listMore_other: "{{list}} and {{count}} more";
      service: (typeof en)["instance"]["trackers"]["service"] & {
        manageLabel: "Manage {{name}}";
        notion: (typeof en)["instance"]["trackers"]["service"]["notion"] & {
          one: "Reads tickets from the {{board}} board.";
          many_one: "Reads tickets from {{count}} board: {{boards}}.";
          many_other: "Reads tickets from {{count}} boards: {{boards}}.";
          inactive_one: "{{count}} saved board stays inactive until Notion is connected.";
          inactive_other: "{{count}} saved boards stay inactive until Notion is connected.";
        };
        jira: (typeof en)["instance"]["trackers"]["service"]["jira"] & {
          project: "Reads tickets from the {{project}} project.";
          many_one: "Reads tickets from {{count}} project: {{projects}}.";
          many_other: "Reads tickets from {{count}} projects: {{projects}}.";
        };
        github: (typeof en)["instance"]["trackers"]["service"]["github"] & {
          repo: "Reads issues from {{repo}}.";
        };
      };
    };
    linkFetch: (typeof en)["instance"]["linkFetch"] & {
      hostLabel: "Host {{number}}";
      removeHost: "Remove host {{number}}";
      summary: "Link fetching from {{from}} to {{to}}";
      readBack: (typeof en)["instance"]["linkFetch"]["readBack"] & {
        budget: "Linked text per brief: {{from, number}} to {{to, number}} characters";
      };
      describe: (typeof en)["instance"]["linkFetch"]["describe"] & {
        allowlist_one: "allowlist ({{count}} host)";
        allowlist_other: "allowlist ({{count}} hosts)";
      };
      problem: (typeof en)["instance"]["linkFetch"]["problem"] & {
        tooManyHosts: "An allowlist holds at most {{count}} hosts.";
        passphraseLocked: "Too many wrong passphrases, so nothing was saved. Widening link fetching is locked for up to {{minutes}} minutes. Narrowing it still works.";
      };
    };
    attachments: (typeof en)["instance"]["attachments"] & {
      invalid: "Enter a whole number, {{minimum}} or more.";
      describe: "{{files}} files and {{megabytes}} MB per {{minutes}} minutes, media up to {{media}} MB";
      summary: "Attachment limits from {{from}} to {{to}}";
    };
    retention: (typeof en)["instance"]["retention"] & {
      pullRequests: (typeof en)["instance"]["retention"]["pullRequests"] & {
        erases_one: "The next nightly purge permanently deletes local records and briefs for PRs closed over {{count}} day ago.";
        erases_other: "The next nightly purge permanently deletes local records and briefs for PRs closed over {{count}} days ago.";
      };
      audit: (typeof en)["instance"]["retention"]["audit"] & {
        erases_one: "The next nightly purge permanently deletes audit entries older than {{count}} day.";
        erases_other: "The next nightly purge permanently deletes audit entries older than {{count}} days.";
      };
      days_one: "{{count}} day";
      days_other: "{{count}} days";
      summary: "{{setting}} from {{from}} to {{to}}";
      confirm: (typeof en)["instance"]["retention"]["confirm"] & {
        heading: "Shorten to {{window}}?";
        prompt: "Type <0>{{phrase}}</0> to confirm";
        action: "Shorten to {{window}}";
      };
      problem: (typeof en)["instance"]["retention"]["problem"] & {
        passphraseLocked: "Too many wrong passphrases, so nothing was saved. Shortening a window is locked for up to {{minutes}} minutes. Lengthening it still works.";
      };
    };
    updateCheck: (typeof en)["instance"]["updateCheck"] & {
      summary: "Version check from {{from}} to {{to}}";
    };
    removal: (typeof en)["instance"]["removal"] & {
      notion: (typeof en)["instance"]["removal"]["notion"] & {
        title: "Remove the {{board}} board?";
      };
      jira: (typeof en)["instance"]["removal"]["jira"] & {
        body: "MergeBrief will stop reading tickets from {{projects}}. The projects stay in Jira and your connection stays active.";
      };
      person: (typeof en)["instance"]["removal"]["person"] & {
        title: "Remove {{name}} from the access list?";
      };
      account: (typeof en)["instance"]["removal"]["account"] & {
        title: "Remove {{name}} from the access list?";
      };
    };
  };
  spend: (typeof en)["spend"] & {
    usedOfCap_one: "{{started}} of {{count}} run";
    usedOfCap_other: "{{started}} of {{count}} runs";
    remaining: "{{runs}} remaining";
    pastCap: "{{runs}} over the cap";
    startedRuns_one: "{{count}} run";
    startedRuns_other: "{{count}} runs";
    largeBreakdown_one: "{{count}} run briefed in parts took {{units}} of them.";
    largeBreakdown_other: "{{count}} runs briefed in parts took {{units}} of them.";
    resetsLocal: "The count resets at {{local}} your time ({{utc}} UTC), {{relative}}.";
    resetsUtc: "The count resets at {{utc}} UTC, {{relative}}.";
    ticksLabel_one: "{{started}} of {{count}} run started today";
    ticksLabel_other: "{{started}} of {{count}} runs started today";
    stale: "The latest refresh failed. This count was read at {{time}}.";
  };
  shell: (typeof en)["shell"] & {
    versionNotice: (typeof en)["shell"]["versionNotice"] & {
      available: "MergeBrief <0>{{latest}}</0> is available.";
      security: "MergeBrief <0>{{latest}}</0> fixes a security issue.";
      running: "This instance runs {{current}}.";
      menuAvailable: "MergeBrief {{latest}} is available";
    };
    media: (typeof en)["shell"]["media"] & {
      imageOutside: "Image on {{host}}, not loaded";
      imageOutsideNamed: "{{alt}}: image on {{host}}, not loaded";
      enlargeNamedImage: "Enlarge {{alt}}";
      openDiagram: "Open diagram: {{type}}";
    };
    pageTitle: (typeof en)["shell"]["pageTitle"] & {
      prNumber: "#{{number}}";
    };
    accountMenu: (typeof en)["shell"]["accountMenu"] & {
      ariaLabelTriggerSignedIn: "Account menu for {{login}}";
      signedInAs: "Signed in as {{login}}";
    };
    dropdownSearch: (typeof en)["shell"]["dropdownSearch"] & {
      loaded_one: "{{count}} result loaded";
      loaded_other: "{{count}} results loaded";
      matches_one: "{{count}} result matches “{{text}}”";
      matches_other: "{{count}} results match “{{text}}”";
      noMatches: "No results match “{{text}}”.";
    };
  };
  home: (typeof en)["home"] & {
    personalLine: (typeof en)["home"]["personalLine"] & {
      attention_one: "{{count}} pull request needs your attention";
      attention_other: "{{count}} pull requests need your attention";
      detail: "{{parts}}.";
      partChanged_one: "{{count}} changed since you reviewed it";
      partChanged_other: "{{count}} changed since you reviewed them";
      partNew_one: "{{count}} is new";
      partNew_other: "{{count}} are new";
      partInProgress_one: "{{count}} in progress";
      partInProgress_other: "{{count}} in progress";
    };
    search: (typeof en)["home"]["search"] & {
      results_one: "{{count}} pull request matches “{{text}}”";
      results_other: "{{count}} pull requests match “{{text}}”";
      miss: (typeof en)["home"]["search"]["miss"] & {
        hiddenDetail_one: "{{count}} more matches with the filters off.";
        hiddenDetail_other: "{{count}} more match with the filters off.";
        archivedDetail_one: "{{count}} archived pull request matches.";
        archivedDetail_other: "{{count}} archived pull requests match.";
        inboxDetail_one: "{{count}} pull request outside the archive matches.";
        inboxDetail_other: "{{count}} pull requests outside the archive match.";
        nowhereHeading: "No pull requests match “{{text}}”";
      };
    };
    inbox: (typeof en)["home"]["inbox"] & {
      filters: (typeof en)["home"]["inbox"]["filters"] & {
        moreCount_one: "More filters ({{count}})";
        moreCount_other: "More filters ({{count}})";
      };
      number: "#{{number}}";
      ageMinutes: "{{count}}m ago";
      ageHours: "{{count}}h ago";
      ageDays: "{{count}}d ago";
      held: (typeof en)["home"]["inbox"]["held"] & {
        anyGroup_one: "Needs {{count}} condition";
        anyGroup_other: "Needs one of {{count}} conditions";
        anyGroupExcluded_one: "{{reason}}. {{count}} condition must change.";
        anyGroupExcluded_other: "{{reason}}. One of {{count}} conditions must change.";
        more_one: "{{count}} more";
        more_other: "{{count}} more";
      };
      stackChip: "{{index}} of {{size}}";
      stackChipLabel: "Place in a stack: {{index}} of {{size}}";
      byAuthor: "By {{login}}";
      actions: (typeof en)["home"]["inbox"]["actions"] & {
        archivedIndeterminate: "Archived {{done}} of {{total}}; we could not confirm the rest";
        unarchivedIndeterminate: "Unarchived {{done}} of {{total}}; we could not confirm the rest";
        deletedMany_one: "Deleted {{count}}";
        deletedMany_other: "Deleted {{count}}";
        deletedIndeterminate: "Deleted {{done}} of {{total}}; we could not confirm the rest";
        deletedSome: "Deleted {{done}} of {{total}}; {{failed}} failed";
        archivedMany_one: "Archived {{count}}";
        archivedMany_other: "Archived {{count}}";
        archivedSome: "Archived {{done}} of {{total}}; {{failed}} failed";
        unarchivedMany_one: "Unarchived {{count}}";
        unarchivedMany_other: "Unarchived {{count}}";
        unarchivedSome: "Unarchived {{done}} of {{total}}; {{failed}} failed";
      };
      select: (typeof en)["home"]["inbox"]["select"] & {
        row: "Select {{title}}";
        count_one: "{{count}} selected";
        count_other: "{{count}} selected";
        total_one: "{{count}} brief";
        total_other: "{{count}} briefs";
        showing_one: "Showing {{page}} of {{count}} brief";
        showing_other: "Showing {{page}} of {{count}} briefs";
        archive_one: "Archive {{count}}";
        archive_other: "Archive {{count}}";
        unarchive_one: "Unarchive {{count}}";
        unarchive_other: "Unarchive {{count}}";
        delete_one: "Delete {{count}}";
        delete_other: "Delete {{count}}";
        undeletable_one: "{{count}} cannot be deleted";
        undeletable_other: "{{count}} cannot be deleted";
        matching_one: "Select all {{count}} matching";
        matching_other: "Select all {{count}} matching";
        matchingCapped: "Select the first {{cap}} of {{count}} matching";
        allMatching_one: "All {{count}} matching selected";
        allMatching_other: "All {{count}} matching selected";
        firstMatching: "The first {{cap}} of {{count}} matching selected";
        noneDeletable_one: "None of the {{count}} matching rows can be deleted";
        noneDeletable_other: "None of the {{count}} matching rows can be deleted";
      };
      deleteModal: (typeof en)["home"]["inbox"]["deleteModal"] & {
        heading: "Delete briefs for #{{number}} {{repo}}?";
        headingMany_one: "Delete briefs for {{count}} pull request?";
        headingMany_other: "Delete briefs for {{count}} pull requests?";
      };
      purgeModal: (typeof en)["home"]["inbox"]["purgeModal"] & {
        heading: "Delete the attachment branch of {{repo}}?";
        confirmLabel: "Type {{repo}} to confirm";
      };
    };
    filters: (typeof en)["home"]["filters"] & {
      changed_one: "{{count}} changed";
      changed_other: "{{count}} changed";
      chosen_one: "{{count}} chosen";
      chosen_other: "{{count}} chosen";
      sortValueWithDirection: "{{sort}}, {{direction}}";
    };
    pager: (typeof en)["home"]["pager"] & {
      range: "{{first}} to {{last}} of {{total}}";
      page: "Page {{page}}";
    };
    empty: (typeof en)["home"]["empty"] & {
      allArchivedHeading_one: "{{count}} pull request is archived";
      allArchivedHeading_other: "{{count}} pull requests are archived";
    };
  };
};
