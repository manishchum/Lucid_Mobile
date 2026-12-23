/**
 * Android/iOS report the app as "background" then "active" while a system permission
 * dialog (microphone, camera...) is open. Foreground handlers cannot tell that apart from
 * the user really leaving the app, so each prompt used to trigger a refresh storm:
 * dashboard, tasks, notifications, /auth/me, and both WebSockets torn down and rebuilt.
 *
 * Wrap a permission request in `withSystemPrompt`; app-state handlers call
 * `isSystemPromptActive()` and skip their background/foreground work while it is true.
 */

/** The "active" AppState event arrives a moment after the dialog's promise resolves. */
const SETTLE_MS = 1500;

let openPrompts = 0;
let settleUntil = 0;

export const isSystemPromptActive = (): boolean => openPrompts > 0 || Date.now() < settleUntil;

export async function withSystemPrompt<T>(request: () => Promise<T>): Promise<T> {
  openPrompts++;
  try {
    return await request();
  } finally {
    openPrompts--;
    settleUntil = Date.now() + SETTLE_MS;
  }
}
