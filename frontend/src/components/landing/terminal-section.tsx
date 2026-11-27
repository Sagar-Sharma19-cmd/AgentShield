"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { useInView, useReducedMotion } from "motion/react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CODE_SAMPLES, TERMINAL_SCRIPT, type TerminalLine } from "@/lib/landing/welcome";
import { cn } from "@/lib/utils";
import { Accent, CornerLabel, Reveal, SectionTitle, SHELL } from "./landing-ui";

const TYPE_MS = 14;
const RESTART_MS = 5200;

/** Jenkins console replay on the left, integration snippets on the right. */
export function TerminalSection() {
  return (
    <section id="integrate" aria-labelledby="integrate-heading" className="relative scroll-mt-20 py-24 sm:py-32">
      <div className={SHELL}>
        <div className="mb-12 flex flex-col gap-4 sm:mb-16 sm:flex-row sm:items-end sm:justify-between">
          <Reveal className="max-w-2xl">
            <SectionTitle id="integrate-heading">
              The build waits. A human <Accent>decides.</Accent>
            </SectionTitle>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#ECE8E1]/70">
              A real Jenkins stage pushes an image through <code className="font-mono text-[0.92em] text-[#ECE8E1]">agentshield-guard</code>. The push is
              an external request, so it is held for review; once an operator approves it, the guard claims the approval
              once, redeems the decision and only then runs docker.
            </p>
          </Reveal>
          <CornerLabel className="sm:text-right">Gate 07 · Decision</CornerLabel>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <Reveal className="min-w-0">
            <JenkinsTerminal />
          </Reveal>
          <Reveal delay={0.08} className="min-w-0">
            <CodeTabs />
          </Reveal>
        </div>
      </div>
    </section>
  );
}

interface TermState {
  /** Number of TERMINAL_SCRIPT lines fully shown. */
  lines: number;
  /** Characters typed of the command line (line 0). */
  typed: number;
}

function JenkinsTerminal() {
  const reduced = useReducedMotion() ?? false;
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.35 });
  const command = TERMINAL_SCRIPT[0].text;
  const [state, setState] = useState<TermState>({ lines: 0, typed: 0 });
  const done = state.lines >= TERMINAL_SCRIPT.length;

  useEffect(() => {
    if (reduced || !inView) return;
    let timer: ReturnType<typeof setTimeout>;
    if (state.lines === 0) {
      timer = setTimeout(
        () =>
          setState((current) =>
            current.typed >= command.length ? { lines: 1, typed: current.typed } : { ...current, typed: current.typed + 2 },
          ),
        state.typed === 0 ? TERMINAL_SCRIPT[0].delay : TYPE_MS,
      );
    } else if (!done) {
      timer = setTimeout(() => setState((current) => ({ ...current, lines: current.lines + 1 })), TERMINAL_SCRIPT[state.lines].delay);
    } else {
      timer = setTimeout(() => setState({ lines: 0, typed: 0 }), RESTART_MS);
    }
    return () => clearTimeout(timer);
  }, [state, inView, reduced, command.length, done]);

  const shown: TermState = reduced ? { lines: TERMINAL_SCRIPT.length, typed: command.length } : state;
  const waitingLine = !reduced && shown.lines > 0 && !done ? shown.lines - 1 : -1;

  return (
    <div
      ref={ref}
      className="flex h-full flex-col overflow-hidden rounded-2xl border border-[#ECE8E1]/10 bg-[#0B0C13] shadow-[0_30px_80px_-30px_rgba(0,0,0,0.8)]"
    >
      <div className="flex items-center justify-between gap-3 border-b border-[#ECE8E1]/[0.08] px-4 py-2.5">
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="size-2.5 rounded-full bg-[#ECE8E1]/15" />
          <span className="size-2.5 rounded-full bg-[#ECE8E1]/15" />
          <span className="size-2.5 rounded-full bg-[#ECE8E1]/15" />
        </div>
        <p className="truncate font-mono text-[0.6875rem] text-[#ECE8E1]/60">agentshield-ci #42 · Push · demo replay</p>
      </div>
      {/* The full transcript is always in the DOM for screen readers; the replay only reveals it visually. */}
      <pre className="sr-only">{TERMINAL_SCRIPT.map((line) => (line.kind === "command" ? `$ ${line.text}` : line.text)).join("\n")}</pre>
      <div aria-hidden="true" className="grid flex-1 overflow-x-auto p-4 font-mono text-[0.75rem] leading-relaxed sm:text-[0.8125rem]">
        {/* The complete transcript, invisible, reserves the final height so the replay never shifts the layout. */}
        <div className="invisible [grid-area:1/1]">
          <p className="break-all whitespace-pre-wrap">$ {command}</p>
          {TERMINAL_SCRIPT.slice(1).map((line, index) => (
            <TerminalRow key={index} line={line} waiting={!!line.waits} />
          ))}
          <p>$ </p>
        </div>
        <div className="[grid-area:1/1]">
        <p className="break-all whitespace-pre-wrap text-[#ECE8E1]">
          <span className="text-[#ECE8E1]/45">$ </span>
          {command.slice(0, shown.typed)}
          {shown.lines === 0 && !reduced ? <Caret /> : null}
        </p>
        {TERMINAL_SCRIPT.slice(1, shown.lines).map((line, index) => (
          <TerminalRow key={index} line={line} waiting={index + 1 === waitingLine && !!line.waits} />
        ))}
        {done && !reduced ? (
          <p className="text-[#ECE8E1]">
            <span className="text-[#ECE8E1]/45">$ </span>
            <Caret />
          </p>
        ) : null}
        </div>
      </div>
    </div>
  );
}

function TerminalRow({ line, waiting }: { line: TerminalLine; waiting: boolean }) {
  const decision = /\b(REVIEW|APPROVED)\b/.exec(line.text)?.[1];
  return (
    <p
      className={cn(
        "break-words whitespace-pre-wrap",
        line.kind === "guard" && "text-[#ECE8E1]/80",
        line.kind === "output" && "text-[#ECE8E1]/55",
        line.kind === "success" && "font-semibold text-success-text",
      )}
    >
      {decision ? highlight(line.text, decision) : line.text}
      {waiting ? <span className="ml-2 text-warning-text motion-safe:animate-pulse">waiting for an operator…</span> : null}
    </p>
  );
}

/** Colours only the verdict word: REVIEW amber, APPROVED green. */
function highlight(text: string, word: string) {
  const at = text.indexOf(word);
  return (
    <>
      {text.slice(0, at)}
      <span className={word === "REVIEW" ? "text-warning-text" : "text-success-text"}>{word}</span>
      {text.slice(at + word.length)}
    </>
  );
}

function Caret() {
  return <span className="ml-px inline-block h-[1.05em] w-[0.55em] translate-y-[0.15em] bg-[#A78BFA] motion-safe:animate-pulse" />;
}

function CodeTabs() {
  return (
    <Tabs defaultValue={CODE_SAMPLES[0].id} className="h-full gap-0 overflow-hidden rounded-2xl border border-[#ECE8E1]/10 bg-[#0B0C13]">
      <div className="flex items-center justify-between gap-2 border-b border-[#ECE8E1]/[0.08] px-2 py-2">
        <TabsList className="h-9 bg-transparent p-0">
          {CODE_SAMPLES.map((sample) => (
            <TabsTrigger
              key={sample.id}
              value={sample.id}
              className="h-9 cursor-pointer rounded-md px-3 text-xs text-[#ECE8E1]/60 data-[state=active]:bg-[#ECE8E1]/[0.07] data-[state=active]:text-[#ECE8E1] data-[state=active]:shadow-none dark:data-[state=active]:border-transparent dark:data-[state=active]:bg-[#ECE8E1]/[0.07]"
            >
              {sample.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {CODE_SAMPLES.map((sample) => (
        <TabsContent key={sample.id} value={sample.id} className="flex min-h-0 flex-1 flex-col outline-none">
          <div className="flex items-center justify-between gap-2 px-4 pt-3">
            <p className="font-mono text-[0.6875rem] text-[#ECE8E1]/55">{sample.file}</p>
            <CopyCode code={sample.code} label={sample.label} />
          </div>
          <CodeBlock code={sample.code} />
        </TabsContent>
      ))}
    </Tabs>
  );
}

function CodeBlock({ code }: { code: string }) {
  const lines = code.split("\n");
  return (
    <div className="overflow-x-auto px-2 pt-2 pb-4">
      <table className="font-mono text-[0.75rem] leading-relaxed sm:text-[0.8125rem]">
        <tbody>
          {lines.map((line, index) => (
            <tr key={index}>
              <td aria-hidden="true" className="pr-4 pl-2 text-right align-top text-[#ECE8E1]/30 tabular-nums select-none">
                {index + 1}
              </td>
              <td className={cn("pr-4 whitespace-pre", line.trimStart().startsWith("#") ? "text-[#ECE8E1]/50" : "text-[#ECE8E1]/90")}>
                {line || " "}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CopyCode({ code, label }: { code: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard
          ?.writeText(code)
          .then(() => setCopied(true))
          .catch(() => undefined);
      }}
      className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs text-[#ECE8E1]/70 transition-colors hover:bg-[#ECE8E1]/[0.07] hover:text-[#ECE8E1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#A78BFA]"
    >
      {copied ? <Check aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
      <span className="sr-only"> the {label} example</span>
    </button>
  );
}
