import type { MarkdownRenderer } from "vitepress";

export type CoreRule = Parameters<MarkdownRenderer["core"]["ruler"]["push"]>[1];

export type CoreState = Parameters<CoreRule>[0];
