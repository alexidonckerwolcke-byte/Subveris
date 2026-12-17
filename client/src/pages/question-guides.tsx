import { useLocation } from "wouter";
import { CancelGuidePage } from "@/components/cancel-guide-layout";
import { QUESTION_GUIDES } from "@/content/question-guides";
import NotFound from "@/pages/not-found";

/** One page component for all subscription question guides; picks the guide by URL. */
export default function QuestionGuidePage() {
  const [location] = useLocation();
  const path = location.replace(/\/+$/, "").toLowerCase();
  const guide = QUESTION_GUIDES.find((item) => item.path === path);
  return guide ? <CancelGuidePage guide={guide} /> : <NotFound />;
}

export function questionGuidePage(path: string) {
  const guide = QUESTION_GUIDES.find((item) => item.path === path);
  if (!guide) throw new Error(`Unknown question guide ${path}`);
  return function QuestionGuide() {
    return <CancelGuidePage guide={guide} />;
  };
}
