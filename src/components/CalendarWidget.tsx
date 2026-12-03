import type { CalendarEvent } from "@lib/calendar";
import dayjs from "dayjs";
import timezone from "dayjs/plugin/timezone";
import utc from "dayjs/plugin/utc";
import { useEffect, useId, useRef, useState } from "react";

dayjs.extend(utc);
dayjs.extend(timezone);

const CALENDAR_TZ = "Europe/Stockholm";
const DATE_FORMAT = "YYYY-MM-DD";

const WEEKDAYS = [
  "Måndag",
  "Tisdag",
  "Onsdag",
  "Torsdag",
  "Fredag",
  "Lördag",
  "Söndag",
];
const MONTHS = [
  "Januari",
  "Februari",
  "Mars",
  "April",
  "Maj",
  "Juni",
  "Juli",
  "Augusti",
  "September",
  "Oktober",
  "November",
  "December",
];

type CalendarProps = {
  events: {
    id: string;
    event: CalendarEvent;
    link: string | null;
  }[];
};

export function getCalendarDays(year: number, month: number): Date[] {
  const firstDate = new Date(Date.UTC(year, month, 1));
  const offset = (firstDate.getUTCDay() + 6) % 7;

  const daysInMonth = dayjs.utc(firstDate).daysInMonth();
  const weeksToDisplay = Math.floor((offset + daysInMonth - 1) / 7) + 1;

  return Array.from({ length: weeksToDisplay * 7 }, (_, index) => {
    return new Date(Date.UTC(year, month, index - offset + 1));
  });
}

type EventItem = { id: string; event: CalendarEvent };

function eventDayKey(date: Date, allDay: boolean): string {
  return allDay
    ? dayjs.utc(date).format(DATE_FORMAT)
    : dayjs(date).tz(CALENDAR_TZ).format(DATE_FORMAT);
}

const dayKey = (date: Date): string => dayjs.utc(date).format(DATE_FORMAT);

type WeekEventSegment = {
  id: string;
  event: CalendarEvent;
  startColumn: number;
  endColumn: number;
  lane: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
};

export function getWeekEventSegments(
  events: EventItem[],
  weekDates: Date[],
): WeekEventSegment[] {
  const weekStart = dayKey(weekDates[0]);
  const weekEnd = dayKey(weekDates[6]);

  // Find events that overlap the displayed week.
  const segments = events.flatMap(({ id, event }) => {
    const firstDay = eventDayKey(event.start, event.allDay);

    // The event's end is exclusive, so subtract one millisecond.
    const lastInstant = new Date(
      Math.max(event.start.getTime(), event.end.getTime() - 1),
    );
    const lastDay = eventDayKey(lastInstant, event.allDay);

    if (firstDay > weekEnd || lastDay < weekStart) {
      return [];
    }

    // Clip the event to the boundaries of this week.
    const startIndex = weekDates.findIndex((date) => dayKey(date) >= firstDay);

    const endIndex = weekDates.findLastIndex((date) => dayKey(date) <= lastDay);

    return [
      {
        id,
        event,
        startColumn: startIndex + 1,
        endColumn: endIndex + 2, // CSS grid end is exclusive.
        lane: 0,
        continuesBefore: firstDay < weekStart,
        continuesAfter: lastDay > weekEnd,
      },
    ];
  });

  // Start earlier events first, prioritizing longer events.
  segments.sort(
    (a, b) => a.startColumn - b.startColumn || b.endColumn - a.endColumn,
  );

  // Track the last occupied column in each event lane.
  const laneEnds: number[] = [];

  for (const segment of segments) {
    // Find the first lane without an overlapping event.
    let lane = laneEnds.findIndex(
      (endColumn) => endColumn <= segment.startColumn,
    );

    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(0);
    }

    segment.lane = lane;
    laneEnds[lane] = segment.endColumn;
  }

  return segments;
}

type CalendarWeekProps = {
  dates: Date[];
  events: EventItem[];
  month: number;
  todayKey: string;
  onSelectEvent: (event: CalendarEvent) => void;
};

function CalendarWeek({
  dates,
  events,
  month,
  todayKey,
  onSelectEvent,
}: CalendarWeekProps) {
  const segments = getWeekEventSegments(events, dates);

  return (
    <div className="relative min-h-16 sm:min-h-26">
      {/* Background: day cells, borders and today's highlight. */}
      <div className="pointer-events-none absolute inset-0 grid grid-cols-7">
        {dates.map((date) => (
          <div
            key={dayKey(date)}
            className={`border border-background-300 ${
              dayKey(date) === todayKey ? "bg-dsek-yellow/20" : ""
            }`}
          />
        ))}
      </div>

      {/* Foreground: date numbers and event bars. */}
      <div className="relative grid grid-cols-7 gap-y-1 pb-1 sm:pb-4">
        {/* First row contains the day numbers. */}
        {dates.map((date) => (
          <div
            key={dayKey(date)}
            className="min-w-0 p-1 text-sm sm:p-2 sm:text-base"
          >
            <span
              className={
                date.getUTCMonth() === month ? "" : "text-foreground-400"
              }
            >
              {date.getUTCDate()}
            </span>
          </div>
        ))}

        {/* Event bars span one or multiple day columns. */}
        {segments.map((segment) => (
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => onSelectEvent(segment.event)}
            key={segment.id}
            style={{
              gridColumn: `${segment.startColumn} / ${segment.endColumn}`,
              gridRow: segment.lane + 2,
            }}
            title={segment.event.title}
            className={[
              "min-w-0 min-h-6 truncate bg-dsek-blue/20 px-1 text-left text-xs hover:cursor-pointer hover:bg-dsek-blue/30 sm:px-2 sm:py-1 sm:text-sm",
              segment.continuesBefore ? "" : "ml-px rounded-l-md sm:ml-2",
              segment.continuesAfter ? "" : "mr-px rounded-r-md sm:mr-2",
            ].join(" ")}
          >
            {segment.event.title}
          </button>
        ))}
      </div>
    </div>
  );
}

function isLink(text: string): boolean {
  return text.startsWith("https://");
}

export default function Calendar({ events }: CalendarProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const dialogTitle = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(
    null,
  );
  const [today, setToday] = useState(() => dayjs().tz(CALENDAR_TZ));

  const [currentMonth, setCurrentMonth] = useState(() =>
    dayjs().tz(CALENDAR_TZ).startOf("month"),
  );

  useEffect(() => {
    if (selectedEvent) {
      dialog.current?.showModal();
      dialogTitle.current?.focus();
    }
  }, [selectedEvent]);

  useEffect(() => {
    const now = dayjs().tz(CALENDAR_TZ);

    if (now.isSame(today, "day")) return;

    setToday(now);

    if (!now.isSame(currentMonth, "month")) {
      setCurrentMonth(now.startOf("month"));
    }
  }, [currentMonth, today]);

  function changeMonth(amount: number) {
    setCurrentMonth((previous) => previous.add(amount, "month"));
  }

  const year = currentMonth.year();
  const month = currentMonth.month();

  const dates = getCalendarDays(year, month);
  const todayKey = today.format(DATE_FORMAT);

  // Divide the calendar into Monday-to-Sunday weeks.
  const weeks = Array.from({ length: dates.length / 7 }, (_, index) =>
    dates.slice(index * 7, index * 7 + 7),
  );

  return (
    <div>
      {/* Month navigation. */}
      <div className="flex flex-wrap items-center justify-between gap-1 text-sm sm:text-base">
        <button
          type="button"
          onClick={() => changeMonth(-1)}
          aria-label="Föregående månad"
          className="min-h-11 hover:cursor-pointer"
        >
          Föregående
        </button>

        <div aria-live="polite" className="text-lg sm:text-2xl">
          {MONTHS[month]} {year}
        </div>

        <button
          type="button"
          onClick={() => changeMonth(1)}
          aria-label="Nästa månad"
          className="min-h-11 hover:cursor-pointer"
        >
          Nästa
        </button>
      </div>

      {/* Weekday headers. */}
      <div className="grid grid-cols-7">
        {WEEKDAYS.map((day) => (
          <div
            key={day}
            className="min-w-0 border border-background-300 p-1 text-sm sm:p-2 sm:text-base"
          >
            <span aria-hidden="true" className="sm:hidden">
              {day[0]}
            </span>
            <span className="sr-only sm:not-sr-only">{day}</span>
          </div>
        ))}
      </div>

      {/* Render each calendar week independently. */}
      {weeks.map((week) => (
        <CalendarWeek
          key={dayKey(week[0])}
          dates={week}
          events={events}
          month={month}
          todayKey={todayKey}
          onSelectEvent={setSelectedEvent}
        />
      ))}
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => setSelectedEvent(null)}
        className="m-auto max-h-[85dvh] w-96 max-w-[calc(100%-2rem)] overflow-y-auto rounded-lg bg-background-50 p-4 text-inherit shadow-lg backdrop:bg-black/50"
      >
        <h2
          id={titleId}
          ref={dialogTitle}
          tabIndex={-1}
          className="wrap-anywhere text-lg font-bold"
        >
          {selectedEvent?.title}
        </h2>
        {selectedEvent?.location && (
          <p className="mt-2 wrap-anywhere">Plats: {selectedEvent.location}</p>
        )}
        {selectedEvent?.description && isLink(selectedEvent.description) ? (
          <a
            href={selectedEvent.description}
            className="mt-2 whitespace-pre-wrap wrap-anywhere underline hover:text-dsek-pink"
          >
            {selectedEvent.description}
          </a>
        ) : (
          selectedEvent?.description && (
            <p className="mt-2 whitespace-pre-wrap wrap-anywhere">
              {selectedEvent.description}
            </p>
          )
        )}
        <form method="dialog" className="mt-4">
          <button
            type="submit"
            className="min-h-11 hover:cursor-pointer rounded bg-background-200 px-4"
          >
            Stäng
          </button>
        </form>
      </dialog>
    </div>
  );
}
