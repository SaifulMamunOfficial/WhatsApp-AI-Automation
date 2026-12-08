"use client";

import { useSyncExternalStore } from "react";

// The message staff chose to quote ("reply to"), shared between the bubble's "Reply" button and the
// reply box. One at a time, for one conversation: switching conversations hides it.

export interface ReplyTarget {
  conversationId: string;
  /** Our row id of the quoted message (the server looks up its wamid / mid). */
  messageId: string;
  /** "Customer" / "Us", already translated. */
  who: string;
  /** The quoted text, or the kind of file ("Photo"), already translated. */
  preview: string;
}

/** Fired when a target is picked, so the reply box can take the focus. */
export const REPLY_PICKED_EVENT = "inbox:reply-picked";

let current: ReplyTarget | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function setReplyTarget(target: ReplyTarget | null) {
  current = target;
  emit();
  if (target) window.dispatchEvent(new Event(REPLY_PICKED_EVENT));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The quoted message for this conversation, or null. */
export function useReplyTarget(conversationId: string): ReplyTarget | null {
  const target = useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
  return target && target.conversationId === conversationId ? target : null;
}
