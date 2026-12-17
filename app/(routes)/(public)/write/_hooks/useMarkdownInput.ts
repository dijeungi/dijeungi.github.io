"use client";

import { useRef, useState, useEffect, useCallback } from "react";

import { isSafeContentUrl } from "@/app/shared/lib/content";
import { getMarkdownRanges, parseMarkdown, serializeMarkdown, updateImageCaption } from "@/app/shared/lib/markdown";
import { getMarkdownEdit, getMarkdownImageEdit, getMarkdownIndentEdit } from "../_lib/markdown-edits";

import type { KeyboardEvent } from "react";
import type { BlogDocument, MarkdownRange, RichDocument } from "@/app/shared/types/content";
import type { MarkdownEdit, MarkdownFormat, MarkdownInputHandle, MarkdownSnapshot, WriterImage, WriterTool } from "../_types/writer";

const historyLimit = 40;

// 마크다운 원문과 미리보기 본문 및 실행 취소 관리
export function useMarkdownInput(
  getContent: () => RichDocument,
  onChange: (source: string, content: RichDocument | null) => void,
  isBlocked: () => boolean,
  reportError: (message: string) => void,
) {
  const sourceRef = useRef("");
  const errorRef = useRef("");
  const frameRef = useRef(0);
  const confirmTimer = useRef(0);
  const rangesRef = useRef<MarkdownRange[]>([]);
  const selectionRef = useRef({ start: 0, end: 0 });
  const textareaRef = useRef<MarkdownInputHandle>(null);
  const [markdown, setMarkdown] = useState("");
  const [bodyError, setBodyError] = useState("");
  const [activeFormats, setActiveFormats] = useState<MarkdownFormat[]>([]);
  const [confirmedTool, setConfirmedTool] = useState<WriterTool | null>(null);
  const [history, setHistory] = useState<{ past: MarkdownSnapshot[]; future: MarkdownSnapshot[] }>({ past: [], future: [] });
  const historyRef = useRef(history);

  // 선택 영역을 포함하는 서식이 달라진 경우에만 도구 상태 갱신
  const updateSelection = useCallback((start: number, end: number) => {
    selectionRef.current = { start, end };
    const formats = rangesRef.current.filter(range => range.start <= start && end <= range.end).map(range => range.format);
    setActiveFormats(current => current.length === formats.length && current.every((format, index) => format === formats[index]) ? current : formats);
  }, []);

  // 성공한 동작만 잠시 표시하고 다음 동작이나 문서 전환 시 이전 표시 정리
  const confirmTool = useCallback((tool: WriterTool | null) => {
    window.clearTimeout(confirmTimer.current);
    setConfirmedTool(tool);
    if (tool) confirmTimer.current = window.setTimeout(() => setConfirmedTool(null), 700);
  }, []);

  // 입력창의 현재 커서와 원문 스냅샷
  const snapshot = useCallback((): MarkdownSnapshot => ({
    value: sourceRef.current,
    content: getContent(),
    start: textareaRef.current?.selectionStart ?? selectionRef.current.start,
    end: textareaRef.current?.selectionEnd ?? selectionRef.current.end,
  }), [getContent]);

  // 실행 취소와 다시 실행 목록 동기화
  const storeHistory = useCallback((next: typeof history) => {
    historyRef.current = next;
    setHistory(next);
  }, []);

  // 새 입력과 다시 실행에 공통으로 적용하는 실행 취소 기록 한도
  const recordEdit = useCallback((current: MarkdownSnapshot, future: MarkdownSnapshot[] = []) => {
    const past = [...historyRef.current.past, current].slice(-historyLimit);
    storeHistory({ past, future });
  }, [storeHistory]);

  // 원문 해석 결과를 본문 미리보기에 반영
  const applySource = useCallback((value: string, previous: RichDocument) => {
    sourceRef.current = value;
    setMarkdown(value);
    try {
      const ranges: MarkdownRange[] = [];
      const content = parseMarkdown(value, previous, ranges);
      rangesRef.current = ranges;
      errorRef.current = "";
      setBodyError("");
      onChange(value, content);
    } catch {
      rangesRef.current = [];
      const message = "본문을 해석하지 못했습니다. 마크다운 내용을 확인해 주세요.";
      errorRef.current = message;
      setBodyError(message);
      onChange(value, null);
    }
  }, [onChange]);

  // 서식 변경 후 입력창 커서 복원
  const restoreSelection = useCallback((edit: MarkdownEdit) => {
    updateSelection(edit.start, edit.end);
    window.cancelAnimationFrame(frameRef.current);
    frameRef.current = window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(edit.start, edit.end);
    });
  }, [updateSelection]);

  // 도구 실행 전의 선택 영역을 기록하고 변경된 서식과 커서 반영
  const applyEdit = useCallback((current: MarkdownSnapshot, edit: MarkdownEdit, tool: WriterTool | null, previous = current.content) => {
    if (isBlocked() || edit.value === sourceRef.current) return;
    const removing = rangesRef.current.some(range => range.format === tool && range.start <= current.start && current.end <= range.end);
    recordEdit(current);
    applySource(edit.value, previous);
    const applied = rangesRef.current.some(range => range.format === tool && range.start <= edit.start && edit.end <= range.end);
    const changed = tool === "image" || tool === "link" || removing || applied;
    confirmTool(!errorRef.current && changed ? tool : null);
    restoreSelection(edit);
  }, [isBlocked, recordEdit, applySource, confirmTool, restoreSelection]);

  // 저장한 원문 또는 기존 문서로 입력창 초기화
  const setDocument = useCallback((document: BlogDocument) => {
    const source = document.markdown ?? serializeMarkdown(document.content);
    sourceRef.current = source;
    errorRef.current = "";
    rangesRef.current = getMarkdownRanges(source);
    updateSelection(0, 0);
    confirmTool(null);
    window.cancelAnimationFrame(frameRef.current);
    setMarkdown(source);
    setBodyError("");
    storeHistory({ past: [], future: [] });
  }, [storeHistory, updateSelection, confirmTool]);

  // 사용자가 입력한 원문과 커서 기록
  const changeMarkdown = useCallback((value: string) => {
    if (isBlocked() || value === sourceRef.current) return;
    const previous = { value: sourceRef.current, content: getContent(), ...selectionRef.current };
    recordEdit(previous);
    applySource(value, previous.content);
    updateSelection(textareaRef.current?.selectionStart ?? value.length, textareaRef.current?.selectionEnd ?? value.length);
  }, [isBlocked, getContent, recordEdit, applySource, updateSelection]);

  // 이미지 설명 변경을 마크다운 원문과 실행 취소 기록에 반영
  const changeImageCaption = useCallback((index: number, caption: string) => {
    if (isBlocked() || errorRef.current) return;
    const next = updateImageCaption(sourceRef.current, index, caption);
    if (next === null) {
      reportError("이미지 위치를 찾지 못했습니다. 본문의 이미지 문법을 확인해 주세요.");
      return;
    }
    changeMarkdown(next);
  }, [isBlocked, reportError, changeMarkdown]);

  // 네이티브 선택 영역 기록
  const onMarkdownSelect = useCallback(() => {
    updateSelection(textareaRef.current?.selectionStart ?? 0, textareaRef.current?.selectionEnd ?? 0);
  }, [updateSelection]);

  // 도구 모음에서 선택한 마크다운 문법 삽입
  const insertMarkdown = useCallback((format: MarkdownFormat) => {
    if (isBlocked() || textareaRef.current?.imageSelected) return;
    const current = snapshot();
    let href = "";
    if (format === "link") {
      const value = window.prompt("연결할 주소를 입력하세요.", "https://");
      if (value === null) return;
      href = value.trim();
      if (!isSafeContentUrl(href)) {
        reportError("http, https 또는 메일 주소 형식의 링크를 입력해 주세요.");
        return;
      }
    }
    reportError("");
    const active = rangesRef.current.find(range => range.format === format && range.start <= current.start && current.end <= range.end);
    applyEdit(current, getMarkdownEdit(current.value, current.start, current.end, format, href, active), format);
  }, [isBlocked, snapshot, reportError, applyEdit]);

  // 업로드 치수를 보존하면서 본문에 이미지 삽입
  const insertImage = useCallback((image: WriterImage) => {
    if (isBlocked()) return;
    const current = snapshot();
    const { content } = current;
    const previous: RichDocument = { ...content, content: [...content.content, { type: "image", attrs: image }] };
    const start = textareaRef.current?.imageSelected ? current.end : current.start;
    applyEdit(current, getMarkdownImageEdit(current.value, start, current.end, image.src, image.alt), "image", previous);
  }, [isBlocked, snapshot, applyEdit]);

  // 직전 원문 변경 복원
  const undo = useCallback(() => {
    const previous = historyRef.current.past.at(-1);
    if (isBlocked() || !previous) return;
    storeHistory({ past: historyRef.current.past.slice(0, -1), future: [...historyRef.current.future, snapshot()] });
    applySource(previous.value, previous.content);
    confirmTool(errorRef.current ? null : "undo");
    restoreSelection(previous);
  }, [isBlocked, snapshot, storeHistory, applySource, confirmTool, restoreSelection]);

  // 실행 취소한 원문 변경 복원
  const redo = useCallback(() => {
    const next = historyRef.current.future.at(-1);
    if (isBlocked() || !next) return;
    recordEdit(snapshot(), historyRef.current.future.slice(0, -1));
    applySource(next.value, next.content);
    confirmTool(errorRef.current ? null : "redo");
    restoreSelection(next);
  }, [isBlocked, snapshot, recordEdit, applySource, confirmTool, restoreSelection]);

  // 마크다운 입력 단축키 처리
  const onMarkdownKeyDown = useCallback((event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing || isBlocked()) return;
    const key = event.key.toLowerCase();
    if (event.metaKey || event.ctrlKey) {
      if (key === "z") { event.preventDefault(); if (event.shiftKey) redo(); else undo(); }
      else if (key === "y") { event.preventDefault(); redo(); }
      else if (key === "b" || key === "i" || key === "k") {
        event.preventDefault();
        insertMarkdown(key === "b" ? "bold" : key === "i" ? "italic" : "link");
      }
    } else if (event.key === "Tab") {
      event.preventDefault();
      if (textareaRef.current?.imageSelected) return;
      const current = snapshot();
      applyEdit(current, getMarkdownIndentEdit(current.value, current.start, current.end, event.shiftKey), null);
    }
  }, [isBlocked, undo, redo, insertMarkdown, snapshot, applyEdit]);

  // 저장 전에 본문 해석 오류 확인
  const getBodyError = useCallback(() => errorRef.current, []);

  useEffect(() => () => {
    window.cancelAnimationFrame(frameRef.current);
    window.clearTimeout(confirmTimer.current);
  }, []);

  return {
    markdown, textareaRef, bodyError, changeMarkdown, changeImageCaption, insertMarkdown, insertImage,
    undo, redo, canUndo: history.past.length > 0, canRedo: history.future.length > 0,
    activeFormats, confirmedTool,
    onMarkdownKeyDown, onMarkdownSelect, setDocument, getBodyError,
  };
}
