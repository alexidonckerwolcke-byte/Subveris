import { FormEvent, useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Database, Send, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest } from "@/lib/queryClient";
import { useCurrency } from "@/lib/currency-context";
import { cn } from "@/lib/utils";
import { useIntelligence, type AssistantAnswer } from "@/lib/intelligence";
import { FeatureHeader, FeatureIcon, FeaturePlanGate } from "@/components/intelligence/feature-ui";
import { announceTourEvent } from "@/lib/tour-events";

const FALLBACK_QUESTIONS = [
  "Which subscriptions do I use the least?",
  "How much could I save this month?",
  "Which subscriptions have increased in price?",
  "What are my most expensive subscriptions relative to usage?",
  "Which subscriptions should I reconsider?",
  "How does my usage compare to last month?",
];

type Turn = { id: number; question: string; answer?: AssistantAnswer; error?: string };

export default function AssistantPage() {
  return (
    <div className="flex-1 overflow-auto">
      <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6 md:p-8">
        <FeatureHeader id="assistant" />
        <FeaturePlanGate
          id="assistant"
          unlocks={[
            "Answers from your own subscriptions, prices and usage",
            "Least used, savings, price increases, month-to-month comparisons",
            "Every answer shows the numbers it is based on",
          ]}
        >
          <AssistantChat />
        </FeaturePlanGate>
      </div>
    </div>
  );
}

function AssistantChat() {
  const { currency } = useCurrency();
  const intelligence = useIntelligence();
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const suggestions = intelligence.data?.suggestedQuestions?.length ? intelligence.data.suggestedQuestions : FALLBACK_QUESTIONS;

  const ask = useMutation({
    mutationFn: async (text: string): Promise<AssistantAnswer> => {
      const response = await apiRequest("POST", "/api/assistant/ask", { question: text, currency });
      return response.json();
    },
  });

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns]);

  const submit = (text: string) => {
    const trimmed = text.trim();
    if (trimmed.length < 3 || ask.isPending) return;
    const id = Date.now();
    setTurns((current) => [...current, { id, question: trimmed }]);
    setQuestion("");
    ask.mutate(trimmed, {
      onSuccess: (answer) => {
        setTurns((current) => current.map((turn) => (turn.id === id ? { ...turn, answer } : turn)));
        announceTourEvent({ type: "assistant-asked" });
      },
      onError: (error) => setTurns((current) => current.map((turn) => (turn.id === id
        ? { ...turn, error: error instanceof Error && error.message ? cleanError(error.message) : "The assistant could not answer right now." }
        : turn))),
    });
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    submit(question);
  };

  return (
    <div className="space-y-4">
      {turns.length === 0 ? (
        <Card className="rounded-2xl border-indigo-200 dark:border-indigo-900">
          <CardContent className="space-y-4 p-5">
            <div className="flex items-start gap-3">
              <FeatureIcon id="assistant" />
              <div>
                <p className="font-semibold">Ask about your own subscriptions</p>
                <p className="text-sm text-muted-foreground">
                  Answers are calculated from your subscriptions, prices and usage — not general advice. Try one of these:
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2" data-tour="assistant-questions">
              {suggestions.slice(0, 8).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => submit(item)}
                  className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-left text-sm text-indigo-900 transition hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-100"
                >
                  {item}
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div className="space-y-4" aria-live="polite" data-tour="assistant-turns">
        {turns.map((turn) => (
          <div key={turn.id} className="space-y-3">
            <div className="flex justify-end">
              <p className="max-w-[85%] rounded-2xl rounded-br-sm bg-indigo-600 px-4 py-2 text-sm text-white">{turn.question}</p>
            </div>
            <div className="flex gap-3">
              <FeatureIcon id="assistant" size="sm" className="mt-1" />
              <div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm border bg-card p-4 shadow-sm">
                {turn.error ? (
                  <p className="text-sm text-rose-600">{turn.error}</p>
                ) : !turn.answer ? (
                  <p className="animate-pulse text-sm text-muted-foreground">Looking at your subscriptions…</p>
                ) : (
                  <AnswerView answer={turn.answer} onAsk={submit} />
                )}
              </div>
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <form onSubmit={onSubmit} className="sticky bottom-0 flex items-end gap-2 rounded-2xl border bg-background/95 p-2 shadow-sm backdrop-blur">
        <Textarea
          value={question}
          onChange={(event) => setQuestion(event.target.value.slice(0, 500))}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit(question);
            }
          }}
          placeholder="e.g. Which subscriptions should I cancel?"
          aria-label="Ask a question about your subscriptions"
          rows={1}
          className="min-h-[44px] resize-none border-0 shadow-none focus-visible:ring-0"
        />
        <Button type="submit" disabled={ask.isPending || question.trim().length < 3} className="bg-indigo-600 text-white hover:bg-indigo-700" aria-label="Ask">
          <Send className="h-4 w-4" aria-hidden="true" />
        </Button>
      </form>
    </div>
  );
}

function cleanError(message: string) {
  // apiRequest already turns the server's {"error": "..."} into the message.
  return message.length > 0 && message.length < 300 ? message : "The assistant could not answer right now. Please try again.";
}

function AnswerView({ answer, onAsk }: { answer: AssistantAnswer; onAsk: (question: string) => void }) {
  return (
    <div className="space-y-3">
      <p className="whitespace-pre-line text-sm leading-6 text-foreground">{answer.answer}</p>
      {answer.highlights.length > 0 ? (
        <dl className="grid gap-2 sm:grid-cols-3">
          {answer.highlights.map((item) => (
            <div key={item.label} className="rounded-xl bg-indigo-50 p-3 dark:bg-indigo-950/40">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">{item.label}</dt>
              <dd className="mt-0.5 font-semibold tabular-nums">{item.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {answer.table && answer.table.rows.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                {answer.table.columns.map((column) => <th key={column} className="px-3 py-2 text-left text-xs font-semibold text-muted-foreground">{column}</th>)}
              </tr>
            </thead>
            <tbody>
              {answer.table.rows.map((row, index) => (
                <tr key={index} className="border-t">
                  {row.map((cell, cellIndex) => <td key={cellIndex} className={cn("px-3 py-2", cellIndex > 0 && "tabular-nums")}>{cell}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <div className="flex items-start gap-2 text-xs text-muted-foreground">
        {answer.source === "ai" ? <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <Database className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
        <div>
          <p>{answer.source === "ai" ? "Written by AI from your Subveris data." : "Calculated from your Subveris data."}</p>
          {answer.dataNotes.map((note) => <p key={note}>{note}</p>)}
        </div>
      </div>
      {answer.followUps.length > 0 ? (
        <div className="flex flex-wrap gap-2 pt-1">
          {answer.followUps.map((followUp) => (
            <button key={followUp} type="button" onClick={() => onAsk(followUp)} className="rounded-full border px-3 py-1 text-xs hover:bg-muted">
              {followUp}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
