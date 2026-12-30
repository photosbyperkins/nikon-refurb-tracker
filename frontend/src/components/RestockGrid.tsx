import { useEffect, useState, type CSSProperties } from "react";
import { api, messageOf } from "../api/client";
import type { Restock } from "../api/types";
import { formatHours, plural } from "../lib/format";
import {
  ENOUGH_FOR_A_PATTERN,
  findPattern,
  HOURS_PER_BLOCK,
  hourName,
  WEEKDAYS,
  type RestockPattern,
} from "../lib/restocks";
import { useTracker } from "../state/tracker";
import { EmptyState, LoadError } from "./bits";

/** When items come back in stock, by weekday and time of day. */
export function RestockTimes() {
  const { revision } = useTracker();
  const [restocks, setRestocks] = useState<Restock[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    api.restocks().then(
      (response) => {
        if (!current) return;
        setRestocks(response.items);
        setError(null);
      },
      (reason: unknown) => {
        if (current) setError(messageOf(reason));
      },
    );
    return () => {
      current = false;
    };
  }, [revision, attempt]);

  if (!restocks) {
    return error ? (
      <LoadError message={error} onRetry={() => setAttempt((count) => count + 1)} />
    ) : (
      <p className="soft">Loading restocks</p>
    );
  }
  if (restocks.length === 0) {
    return (
      <EmptyState title="No restocks seen yet">
        This fills up as items sell out and come back while the tracker is running.
      </EmptyState>
    );
  }
  const pattern = findPattern(restocks);
  return (
    <>
      <p>{describePattern(restocks.length, pattern)}</p>
      <Grid counts={pattern.counts} />
    </>
  );
}

function describePattern(total: number, { timed, busiest, typicalHours }: RestockPattern): string {
  const parts = [`${plural(total, "restock")} in 90 days.`];
  if (busiest) {
    const from = busiest.block * HOURS_PER_BLOCK;
    parts.push(
      `Most came on ${WEEKDAYS[busiest.weekday]}s, and most between ` +
        `${hourName(from)} and ${hourName(from + HOURS_PER_BLOCK)}.`,
    );
  } else {
    parts.push(`It takes ${ENOUGH_FOR_A_PATTERN} to say which days and times are best.`);
  }
  if (typicalHours !== null) parts.push(`Half were gone within ${formatHours(typicalHours)}.`);
  const unseen = total - timed;
  if (unseen > 0) {
    parts.push(`${plural(unseen, "more", "more")} came back while the tracker was off.`);
  }
  return parts.join(" ");
}

function Grid({ counts }: { counts: number[][] }) {
  const most = Math.max(1, ...counts.flat());
  return (
    <div className="grid-frame">
      <table className="grid">
        <caption className="sr-only">Restocks by weekday and time, in your time zone</caption>
        <thead>
          <tr>
            <td />
            {(counts[0] ?? []).map((_, block) => {
              const from = block * HOURS_PER_BLOCK;
              return (
                <th key={from} scope="col">
                  <span className="sr-only">
                    {hourName(from)} to {hourName(from + HOURS_PER_BLOCK)}
                  </span>
                  <span aria-hidden="true">{`${from % 12 || 12} ${from < 12 ? "AM" : "PM"}`}</span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {counts.map((blocks, weekday) => (
            <tr key={WEEKDAYS[weekday]}>
              <th scope="row">
                <span className="sr-only">{WEEKDAYS[weekday]}</span>
                <span aria-hidden="true">{WEEKDAYS[weekday]?.slice(0, 3)}</span>
              </th>
              {blocks.map((count, block) => (
                <td
                  key={block}
                  data-empty={count === 0 || undefined}
                  style={{ "--share": `${(count / most) * 55}%` } as CSSProperties}
                >
                  {count}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
