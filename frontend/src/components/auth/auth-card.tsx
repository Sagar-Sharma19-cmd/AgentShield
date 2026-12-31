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
    <main id="main" className="flex flex-1 items-center justify-center p-4 py-16">
      {/* SlideUp transforms only this wrapper, which holds no sticky or fixed content. */}
      <SlideUp className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <LogoTile size="lg" />
          <p className="font-heading text-sm font-semibold tracking-[-0.01em]">AgentShield</p>
        </div>
        <Card className="gap-6 py-8">
          <CardHeader className="gap-2 px-8 text-center">
            <h1 className="font-heading text-[1.75rem] leading-tight font-bold tracking-[-0.03em]">{title}</h1>
            <CardDescription className="text-[0.9375rem]">{description}</CardDescription>
          </CardHeader>
          <CardContent className="px-8">{children}</CardContent>
          {footer ? <CardFooter className="flex-col items-start gap-3 border-t border-border/70 bg-transparent px-8 py-4">{footer}</CardFooter> : null}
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
