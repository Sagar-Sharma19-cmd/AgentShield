import { SlideUp } from "@/components/motion/slide-up";
import { LogoTile } from "@/components/shell/logo-mark";
import { Card, CardContent, CardDescription, CardFooter, CardHeader } from "@/components/ui/card";

/** The shared frame of the sign-in and setup pages: AgentShield mark, one h1, a short description. */
export function AuthCard({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <main id="main" className="flex flex-1 items-center justify-center p-4 py-10">
      {/* SlideUp transforms only this wrapper, which holds no sticky or fixed content. */}
      <SlideUp className="w-full max-w-md">
        <Card className="gap-5 py-6 shadow-sm">
          <CardHeader className="gap-3 px-6">
            <div className="flex items-center gap-3">
              <LogoTile size="lg" />
              <div className="leading-tight">
                <p className="font-heading text-sm font-semibold tracking-tight">AgentShield</p>
                <p className="text-xs text-muted-foreground">Runtime security gateway</p>
              </div>
            </div>
            <h1 className="font-heading text-xl leading-snug font-semibold tracking-tight">{title}</h1>
            <CardDescription>{description}</CardDescription>
          </CardHeader>
          <CardContent className="px-6">{children}</CardContent>
          {footer ? <CardFooter className="flex-col items-start gap-3 border-t px-6 py-4">{footer}</CardFooter> : null}
        </Card>
      </SlideUp>
    </main>
  );
}

/** Inline form message. Errors are announced (role=alert); notices are polite (role=status). */
export function FormMessage({ tone, id, children }: { tone: "error" | "notice"; id?: string; children: React.ReactNode }) {
  return (
    <p
      id={id}
      role={tone === "error" ? "alert" : "status"}
      className={
        tone === "error"
          ? "rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger-text"
          : "rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-foreground"
      }
    >
      {children}
    </p>
  );
}
