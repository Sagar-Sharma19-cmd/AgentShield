/**
 * Frame of the public sign-in and setup pages: a plain white page (the light tokens, or the dark ones when the
 * operator chose dark), with the card centred. It changes only appearance; the page inside keeps its own markup
 * and handlers.
 */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-svh flex-1 flex-col bg-background">{children}</div>;
}
