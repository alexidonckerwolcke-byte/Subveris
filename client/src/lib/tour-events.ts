/**
 * Small event bus between the guided tour and the pages it walks through.
 * Pages announce what the user just did; the tour listens and moves on.
 */
export type TourEvent =
  | { type: "subscription-added"; subscriptionId?: string; name?: string }
  | { type: "usage-logged"; subscriptionId: string }
  | { type: "assistant-asked" };

const EVENT_NAME = "subveris:tour-event";
const OPEN_EVENT = "subveris:open-tutorial";

export function announceTourEvent(event: TourEvent) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<TourEvent>(EVENT_NAME, { detail: event }));
}

export function onTourEvent(listener: (event: TourEvent) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<TourEvent>).detail);
  window.addEventListener(EVENT_NAME, handler);
  return () => window.removeEventListener(EVENT_NAME, handler);
}

/** Start the guided tour from anywhere (dashboard, Settings). */
export function openTour() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

export function onOpenTour(listener: () => void): () => void {
  window.addEventListener(OPEN_EVENT, listener);
  return () => window.removeEventListener(OPEN_EVENT, listener);
}
