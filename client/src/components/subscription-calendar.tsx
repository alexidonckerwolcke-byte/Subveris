import React, { useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Calendar, ChevronLeft, ChevronRight, Edit2 } from 'lucide-react';
import type { CalendarEvent, Subscription } from '@shared/schema';
import { useCurrency, type Currency } from '@/lib/currency-context';
import { dedupeById, formatDate } from '@/lib/utils';
import {
  accountTodayKey,
  addDaysToKey,
  buildRenewalEvents,
  nextRenewalKeyFor,
} from '@/lib/renewal-calendar';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const UPCOMING_DAYS = 60;

function monthKeyRange(year: number, monthIndex: number) {
  const pad = (value: number) => String(value).padStart(2, '0');
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  return {
    fromKey: `${year}-${pad(monthIndex + 1)}-01`,
    toKey: `${year}-${pad(monthIndex + 1)}-${pad(lastDay)}`,
  };
}

interface SubscriptionCalendarProps {
  subscriptions?: Subscription[];
  /** Extra events (trial ends, custom). Renewals are generated from `subscriptions`. */
  calendarEvents?: CalendarEvent[];
  /** @deprecated The calendar always opens on the current month. */
  initialDate?: string;
  onEventCreate?: (event: Partial<CalendarEvent>) => void;
  onEventDelete?: (eventId: string) => void;
  onRenewalDateChange?: (subscriptionId: string, newDate: string) => void;
  /** Whether the viewer may change this subscription's renewal date (only its owner can). */
  canEditSubscription?: (subscription: Subscription) => boolean;
}

export function SubscriptionCalendar({
  subscriptions = [],
  calendarEvents = [],
  onEventDelete,
  onRenewalDateChange,
  canEditSubscription,
}: SubscriptionCalendarProps) {
  const { formatAmount } = useCurrency();
  const todayKey = accountTodayKey();
  const [currentDate, setCurrentDate] = useState(() => {
    const [year, month] = todayKey.split('-').map(Number);
    return new Date(year, month - 1, 1);
  });
  const [editingSubscription, setEditingSubscription] = useState<Subscription | null>(null);
  const [newDate, setNewDate] = useState('');

  const subscriptionById = useMemo(
    () => new Map(subscriptions.map((subscription) => [String(subscription.id), subscription])),
    [subscriptions],
  );

  // Stored renewal events are replaced by the generated schedule; keep only
  // other event types, or renewals of subscriptions we cannot see.
  const otherEvents = useMemo(
    () => dedupeById(calendarEvents).filter((event) =>
      event.eventType !== 'renewal' || !event.subscriptionId || !subscriptionById.has(String(event.subscriptionId))
    ).map((event) => ({ ...event, eventDate: String(event.eventDate).slice(0, 10) })),
    [calendarEvents, subscriptionById],
  );

  const year = currentDate.getFullYear();
  const monthIndex = currentDate.getMonth();
  const { fromKey, toKey } = monthKeyRange(year, monthIndex);

  const monthEvents = useMemo(() => {
    const generated = buildRenewalEvents(subscriptions, fromKey, toKey);
    const extra = otherEvents.filter((event) => event.eventDate >= fromKey && event.eventDate <= toKey);
    return [...generated, ...extra];
  }, [subscriptions, otherEvents, fromKey, toKey]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of monthEvents) {
      const list = map.get(event.eventDate) ?? [];
      list.push(event);
      map.set(event.eventDate, list);
    }
    return map;
  }, [monthEvents]);

  const upcomingEvents = useMemo(() => {
    const untilKey = addDaysToKey(todayKey, UPCOMING_DAYS);
    const generated = buildRenewalEvents(subscriptions, todayKey, untilKey);
    const extra = otherEvents.filter((event) => event.eventDate >= todayKey && event.eventDate <= untilKey);
    return [...generated, ...extra]
      .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.title.localeCompare(b.title))
      .slice(0, 5);
  }, [subscriptions, otherEvents, todayKey]);

  const getDaysInMonth = () => new Date(year, monthIndex + 1, 0).getDate();
  const getFirstDayOfMonth = () => new Date(year, monthIndex, 1).getDay();

  const handlePrevMonth = () => setCurrentDate(new Date(year, monthIndex - 1, 1));
  const handleNextMonth = () => setCurrentDate(new Date(year, monthIndex + 1, 1));
  const handleToday = () => {
    const [todayYear, todayMonth] = todayKey.split('-').map(Number);
    setCurrentDate(new Date(todayYear, todayMonth - 1, 1));
  };
  const isViewingCurrentMonth = todayKey.slice(0, 7) === fromKey.slice(0, 7);

  const canEdit = (subscription: Subscription | undefined): subscription is Subscription =>
    Boolean(subscription && onRenewalDateChange && (!canEditSubscription || canEditSubscription(subscription)));

  const handleEditRenewalDate = (event: CalendarEvent) => {
    if (event.eventType !== 'renewal') return;
    const subscription = subscriptionById.get(String(event.subscriptionId));
    if (!canEdit(subscription)) return;
    // The dialog edits the next charge; every later charge follows it.
    setEditingSubscription(subscription);
    setNewDate(nextRenewalKeyFor(subscription, todayKey) ?? event.eventDate);
  };

  const handleSaveRenewalDate = () => {
    if (editingSubscription && onRenewalDateChange && /^\d{4}-\d{2}-\d{2}$/.test(newDate)) {
      onRenewalDateChange(String(editingSubscription.id), newDate);
      setEditingSubscription(null);
      setNewDate('');
    }
  };

  const getEventColor = (eventType: string) => {
    switch (eventType) {
      case 'renewal':
        return 'bg-chart-2/10 text-chart-2';
      case 'trial_end':
        return 'bg-chart-4/10 text-chart-4';
      case 'custom':
        return 'bg-muted/20 text-foreground';
      default:
        return 'bg-muted/20 text-foreground';
    }
  };

  const monthName = currentDate.toLocaleString('default', { month: 'long', year: 'numeric' });
  const daysOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  // Create calendar grid
  const calendarGrid: (CalendarEvent[] | null)[][] = [];
  let week: (CalendarEvent[] | null)[] = [];

  // Add empty cells for days before month starts
  for (let i = 0; i < getFirstDayOfMonth(); i++) {
    week.push(null);
  }

  // Add calendar days
  const daysInMonth = getDaysInMonth();
  for (let day = 1; day <= daysInMonth; day++) {
    // Create date string in YYYY-MM-DD format without timezone issues
    const dateStr = `${fromKey.slice(0, 8)}${String(day).padStart(2, '0')}`;
    const dayEvents = eventsByDay.get(dateStr) ?? [];

    // Push all events for the day (or null if no events)
    week.push(dayEvents.length > 0 ? dayEvents : null);

    if (week.length === 7) {
      calendarGrid.push([...week]);
      week = [];
    }
  }

  // Fill remaining cells
  while (week.length > 0 && week.length < 7) {
    week.push(null);
  }
  if (week.length > 0) {
    calendarGrid.push(week);
  }

  return (
    <Card data-tour="calendar">
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex items-center gap-2">
            <Calendar className="h-5 w-5" />
            Renewal Calendar
          </CardTitle>
          <div className="flex items-center justify-between gap-2 sm:justify-end">
            {!isViewingCurrentMonth && (
              <Button variant="outline" size="sm" onClick={handleToday} className="h-8">
                Today
              </Button>
            )}
            <Button
              aria-label="Previous month"
              variant="outline"
              size="sm"
              onClick={handlePrevMonth}
              className="h-8 w-8 p-0"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="min-w-32 text-center font-medium text-sm sm:min-w-40">{monthName}</span>
            <Button
              aria-label="Next month"
              variant="outline"
              size="sm"
              onClick={handleNextMonth}
              className="h-8 w-8 p-0"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        <div className="space-y-4">
          {/* Calendar Grid */}
          <div className="max-w-full overflow-x-auto rounded-lg border border-border">
            <div className="min-w-[640px] overflow-hidden">
            {/* Day headers */}
            <div className="grid grid-cols-7 gap-0 bg-muted/30">
              {daysOfWeek.map((day) => (
                <div key={day} className="p-2 text-center text-xs font-semibold text-muted-foreground border-r border-b border-border last:border-r-0">
                  {day}
                </div>
              ))}
            </div>

            {/* Calendar days */}
            {calendarGrid.map((week, weekIdx) => (
              <div key={weekIdx} className="grid grid-cols-7 gap-0">
                {week.map((dayEvents, dayIdx) => {
                  const dayOfMonth = weekIdx * 7 + dayIdx - getFirstDayOfMonth() + 1;
                  const isCurrentMonth = dayOfMonth > 0 && dayOfMonth <= daysInMonth;
                  const dayKey = `${fromKey.slice(0, 8)}${String(dayOfMonth).padStart(2, '0')}`;
                  const isToday = isCurrentMonth && dayKey === todayKey;
                  const isPast = isCurrentMonth && dayKey < todayKey;

                  return (
                    <div
                      key={`${weekIdx}-${dayIdx}`}
                      className={`min-h-24 p-2 border-r border-b border-border last:border-r-0 ${
                        isCurrentMonth ? 'bg-background' : 'bg-muted/5'
                      } ${isToday ? 'bg-chart-2/5' : ''}`}
                    >
                      {isCurrentMonth && (
                        <div className="space-y-1">
                          <div className={`text-xs font-semibold ${isToday ? 'text-foreground' : 'text-muted-foreground'}`}> 
                            {dayOfMonth}
                          </div>
                          {dayEvents && dayEvents.length > 0 && (
                            <div className="space-y-1 flex flex-col gap-1">
                              {dayEvents.map((event) => {
                                const eventSubscription = subscriptionById.get(String(event.subscriptionId));
                                const editable = event.eventType === 'renewal' && canEdit(eventSubscription);
                                return (
                                <div
                                  key={event.id}
                                  className={`group ${editable ? 'cursor-pointer' : ''} ${isPast ? 'opacity-60' : ''}`}
                                  title={isPast ? 'Already charged' : undefined}
                                  onClick={editable ? () => handleEditRenewalDate(event) : undefined}
                                >
                                  <Badge className={`block max-w-full whitespace-normal break-words text-left text-xs leading-tight py-0 px-1 ${getEventColor(event.eventType)}`}>
                                    {event.title}
                                  </Badge>
                                  {event.amount ? (
                                    <div className="text-xs text-muted-foreground mt-0.5">
                                      {formatAmount(event.amount, eventSubscription?.currency as Currency)}
                                    </div>
                                  ) : null}
                                  {editable && (
                                    <Button
                                      aria-label={`Change the renewal date of ${eventSubscription?.name ?? 'this subscription'}`}
                                      variant="ghost"
                                      size="sm"
                                      className="h-5 w-5 p-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 mt-0.5"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleEditRenewalDate(event);
                                      }}
                                    >
                                      <Edit2 className="h-3 w-3" />
                                    </Button>
                                  )}
                                </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
            </div>
          </div>

          {/* Events Summary */}
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">Upcoming charges</h3>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {upcomingEvents.length === 0 ? (
                <p className="text-sm text-muted-foreground">No charges in the next {UPCOMING_DAYS} days</p>
              ) : (
                upcomingEvents.map((event) => {
                  const subscription = subscriptionById.get(String(event.subscriptionId));
                  const editable = event.eventType === 'renewal' && canEdit(subscription);
                  return (
                    <div key={event.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded border border-border bg-muted/5 p-2 text-sm">
                      <div className="min-w-0 flex-1">
                        <div className="break-words font-medium text-foreground">{event.title}</div>
                        <div className="break-words text-xs text-muted-foreground">
                          {formatDate(event.eventDate)}
                          {subscription?.name ? <> • <span className="font-semibold text-foreground">{subscription.name}</span></> : null}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {event.amount ? <span className="font-medium text-foreground">{formatAmount(event.amount, subscription?.currency as Currency)}</span> : null}
                        {editable && (
                          <Button
                            aria-label={`Change the renewal date of ${subscription?.name ?? 'this subscription'}`}
                            variant="ghost"
                            size="sm"
                            onClick={() => handleEditRenewalDate(event)}
                            className="h-6 w-6 p-0 text-foreground hover:bg-muted"
                          >
                            <Edit2 className="h-4 w-4" />
                          </Button>
                        )}
                        {onEventDelete && event.eventType !== 'renewal' && (
                          <Button
                            aria-label="Delete event"
                            variant="ghost"
                            size="sm"
                            onClick={() => onEventDelete(event.id)}
                            className="h-6 w-6 p-0"
                          >
                            ×
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </CardContent>

      {/* Edit Renewal Date Dialog */}
      <Dialog open={!!editingSubscription} onOpenChange={(open) => !open && setEditingSubscription(null)}>
        <DialogContent aria-describedby="edit-renewal-desc">
          <DialogHeader>
            <DialogTitle>Change the next renewal date</DialogTitle>
            <DialogDescription id="edit-renewal-desc">
              Next charge of {editingSubscription?.name}. Every later charge follows this date.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="renewal-date">Next renewal date</Label>
              <Input
                id="renewal-date"
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
              />
            </div>
            {editingSubscription && (
              <div className="text-sm text-muted-foreground">
                <p>Amount: {formatAmount(editingSubscription.amount, editingSubscription.currency as Currency)}</p>
                <p>Billing frequency: {editingSubscription.frequency}</p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingSubscription(null)}>
              Cancel
            </Button>
            <Button onClick={handleSaveRenewalDate} disabled={!/^\d{4}-\d{2}-\d{2}$/.test(newDate)}>Save date</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
