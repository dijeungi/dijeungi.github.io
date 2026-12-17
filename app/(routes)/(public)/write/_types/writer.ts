import type { RefObject } from "react";
import type { usePostWriter } from "../_hooks/usePostWriter";
import type { BlogDocument, MarkdownRange, RichDocument } from "@/app/shared/types/content";

export type WriterConnection = "loading" | "ready" | "unavailable";

export type WriterIconName = Exclude<WriterTool, "heading1" | "heading2" | "heading3"> | "back" | "check" | "plus" | "edit" | "loading";

export type DraftSummary = Pick<BlogDocument, "id" | "title" | "slug" | "updatedAt"> & { isLocalDraft?: boolean; isPublished?: boolean };

export type WriterImage = Required<NonNullable<BlogDocument["heroImage"]>>;

export type PublishResult = {
  draft: BlogDocument;
  slug: string;
  url: string;
  commit: string;
  pushed: boolean;
};

export type WriterPublication = PublishResult & { wasEditing: boolean };

export type WriterErrorResponse = {
  error?: string;
  code?: string;
  commit?: string;
};

type PostWriterState = ReturnType<typeof usePostWriter>;

export type MarkdownFormat = MarkdownRange["format"] | "link";

export type WriterTool = MarkdownFormat | "image" | "undo" | "redo";

export type MarkdownEdit = { value: string; start: number; end: number };

export type MarkdownSnapshot = MarkdownEdit & { content: RichDocument };

export type WriterConfirmation = {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
};

export type MarkdownInputHandle = Pick<HTMLTextAreaElement, "focus" | "selectionStart" | "selectionEnd" | "setSelectionRange"> & { readonly imageSelected: boolean };

export type MarkdownInputProps = Pick<
  PostWriterState,
  "markdown" | "bodyError" | "textareaRef" | "changeMarkdown" | "changeImageCaption" | "onMarkdownSelect" | "onMarkdownKeyDown"
> & { disabled: boolean; inputRef: RefObject<HTMLDivElement | null> };

export type WriterPreviewProps = Pick<PostWriterState, "draft"> & {
  previewRef: RefObject<HTMLElement | null>;
};

export type WriterDraftListProps = Pick<
  PostWriterState,
  "draft" | "drafts" | "busy" | "saving" | "uploading" | "deletingId" | "loadDraft" | "deleteDraft" | "setDraftsOpen"
>;

export type WriterToolbarProps = Pick<
  PostWriterState,
  "busy" | "saving" | "uploading" | "insertMarkdown" | "uploadInlineImage" | "undo" | "redo" | "canUndo" | "canRedo" | "activeFormats" | "confirmedTool"
>;
