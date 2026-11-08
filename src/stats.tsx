import { Action, ActionPanel, Color, Detail, Icon } from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { useState } from "react";
import { dayLabel, human } from "./lib/format";
import { tagColor } from "./lib/palette";
import { report } from "./lib/report";
import { collect, RANGES, rangeFor, UNTAGGED } from "./lib/stats";

/** One shortcut per range, in the order RANGES lists them. */
const RANGE_KEYS = ["1", "2", "3", "4", "5"] as const;

export default function Command() {
  const [rangeId, setRangeId] = useState(RANGES[1].id);
  const { data, isLoading } = usePromise(collect, [rangeId]);
  const stats = data;

  return (
    <Detail
      isLoading={isLoading}
      navigationTitle={`Work Stats · ${rangeFor(rangeId).label}`}
      markdown={stats ? report(stats, rangeId) : ""}
      metadata={
        stats && stats.seconds > 0 ? (
          <Detail.Metadata>
            <Detail.Metadata.Label title="Focused" text={human(stats.seconds)} icon={Icon.Clock} />
            <Detail.Metadata.Label title="Cycles" text={stats.cycles.toString()} icon="🎯" />
            <Detail.Metadata.Label
              title="Completed"
              text={`${stats.completed} ${stats.completed === 1 ? "task" : "tasks"}`}
              icon={Icon.CheckCircle}
            />
            <Detail.Metadata.Separator />
            <Detail.Metadata.Label
              title="Days worked"
              text={`${stats.activeDays} of ${stats.days.length} working days`}
            />
            <Detail.Metadata.Label title="Daily average" text={human(stats.average)} />
            {stats.best && (
              <Detail.Metadata.Label
                title="Best day"
                text={`${dayLabel(stats.best.key, stats.to)} · ${human(stats.best.seconds)}`}
              />
            )}
            {stats.tags.length > 0 && (
              <>
                <Detail.Metadata.Separator />
                <Detail.Metadata.TagList title="Tags">
                  {stats.tags.slice(0, 6).map((slice) => (
                    <Detail.Metadata.TagList.Item
                      key={slice.id}
                      text={slice.id === UNTAGGED ? "no tag" : slice.label}
                      color={slice.id === UNTAGGED ? Color.SecondaryText : tagColor(slice.label)}
                    />
                  ))}
                </Detail.Metadata.TagList>
              </>
            )}
          </Detail.Metadata>
        ) : undefined
      }
      actions={
        <ActionPanel>
          <ActionPanel.Section title="Range">
            {RANGES.map((range, index) => (
              <Action
                key={range.id}
                title={range.label}
                icon={range.id === rangeId ? Icon.CheckCircle : Icon.Circle}
                shortcut={{ modifiers: ["cmd"], key: RANGE_KEYS[index] }}
                onAction={() => setRangeId(range.id)}
              />
            ))}
          </ActionPanel.Section>
          {stats && (
            <Action.CopyToClipboard
              title="Copy Report"
              icon={Icon.Clipboard}
              content={report(stats, rangeId)}
              shortcut={{ modifiers: ["cmd", "shift"], key: "c" }}
            />
          )}
        </ActionPanel>
      }
    />
  );
}
