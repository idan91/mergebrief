// The house oxlint plugin: every repo convention oxlint has no native rule
// for, as selector rules. `.oxlintrc.json` loads it through `jsPlugins`.
import { commentDensity } from "./rules/comment-density.mjs";
import { commentRun } from "./rules/comment-run.mjs";
import { extensionlessImport } from "./rules/extensionless-import.mjs";
import { facadeNamedAfterFolder } from "./rules/facade-named-after-folder.mjs";
import { noDataAttributeLiteral } from "./rules/no-data-attribute-literal.mjs";
import { noInlinePropsType } from "./rules/no-inline-props-type.mjs";
import { noQueryOptionsReturnType } from "./rules/no-query-options-return-type.mjs";
import { noToggledModuleClass } from "./rules/no-toggled-module-class.mjs";
import { noZodOptional } from "./rules/no-zod-optional.mjs";
import { noBannerComment } from "./rules/no-banner-comment.mjs";
import { noBlankTarget } from "./rules/no-blank-target.mjs";
import { noConditionalSpread } from "./rules/no-conditional-spread.mjs";
import { noEmDash } from "./rules/no-em-dash.mjs";
import { noEnum } from "./rules/no-enum.mjs";
import { noFileNamedAfterFolder } from "./rules/no-file-named-after-folder.mjs";
import { noHandBuiltPlural } from "./rules/no-hand-built-plural.mjs";
import { noProcessEnv } from "./rules/no-process-env.mjs";
import { noRenderFunction } from "./rules/no-render-function.mjs";
import { noRawButton } from "./rules/no-raw-button.mjs";
import { noReExport } from "./rules/no-re-export.mjs";
import { noShoutCaseCopy } from "./rules/no-shout-case-copy.mjs";
import { testTitle } from "./rules/test-title.mjs";
import { typesConstMaps } from "./rules/types-const-maps.mjs";
import { noAliasedMapImport } from "./rules/no-aliased-map-import.mjs";
import { noRetiredTerm } from "./rules/no-retired-term.mjs";
import { noLogErrField } from "./rules/no-log-err-field.mjs";
import { supportFileName } from "./rules/support-file-name.mjs";
import { noLiteralZEnum } from "./rules/no-literal-z-enum.mjs";
import { noOneLetterLocal } from "./rules/no-one-letter-local.mjs";
import { noTopLevelArrow } from "./rules/no-top-level-arrow.mjs";
import { descriptiveTypeParams } from "./rules/descriptive-type-params.mjs";
import { namedReturnType } from "./rules/named-return-type.mjs";
import { noLoadTimeDay } from "./rules/no-load-time-day.mjs";
import { noSecretInLogMessage } from "./rules/no-secret-in-log-message.mjs";

/** @type {import("./types").HousePlugin} */
const plugin = {
  meta: { name: "house" },
  rules: {
    "no-enum": noEnum,
    "extensionless-import": extensionlessImport,
    "no-raw-button": noRawButton,
    "no-blank-target": noBlankTarget,
    "no-conditional-spread": noConditionalSpread,
    "test-title": testTitle,
    "comment-run": commentRun,
    "comment-density": commentDensity,
    "no-banner-comment": noBannerComment,
    "no-em-dash": noEmDash,
    "no-render-function": noRenderFunction,
    "no-process-env": noProcessEnv,
    "no-hand-built-plural": noHandBuiltPlural,
    "types-const-maps": typesConstMaps,
    "no-re-export": noReExport,
    "no-shout-case-copy": noShoutCaseCopy,
    "no-data-attribute-literal": noDataAttributeLiteral,
    "facade-named-after-folder": facadeNamedAfterFolder,
    "no-inline-props-type": noInlinePropsType,
    "no-zod-optional": noZodOptional,
    "no-query-options-return-type": noQueryOptionsReturnType,
    "no-toggled-module-class": noToggledModuleClass,
    "no-file-named-after-folder": noFileNamedAfterFolder,
    "no-aliased-map-import": noAliasedMapImport,
    "no-retired-term": noRetiredTerm,
    "no-log-err-field": noLogErrField,
    "support-file-name": supportFileName,
    "no-literal-z-enum": noLiteralZEnum,
    "no-one-letter-local": noOneLetterLocal,
    "no-top-level-arrow": noTopLevelArrow,
    "descriptive-type-params": descriptiveTypeParams,
    "no-secret-in-log-message": noSecretInLogMessage,
    "no-load-time-day": noLoadTimeDay,
    "named-return-type": namedReturnType,
  },
};

export default plugin;
