import { Action, ActionPanel, Icon, List } from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { forgetCompletion, readHistory } from "./lib/history";
import { dayKey, dayLabel, human } from "./lib/format";
import { tagColor } from "./lib/palette";
import { CompletedTask } from "./lib/types";

function group(history: CompletedTask[]): [string, CompletedTask[]][] {
  const days = new Map<string, CompletedTask[]>();
  for (const entry of history) {
    const key = dayKey(entry.completedAt);
    days.set(key, [...(days.get(key) ?? []), entry]);
  }
  return [...days.entries()].sort((a, b) => b[0].localeCompare(a[0]));
}

function daySection(key: string, entries: CompletedTask[]): string {
  const total = entries.reduce((sum, entry) => sum + entry.seconds, 0);
  return `${dayLabel(key)} · ${entries.length} done · ${human(total)}`;
}

export default function Command() {
  const { data, isLoading, revalidate } = usePromise(readHistory);
  const days = group(data ?? []);

  return (
    <List isLoading={isLoading} searchBarPlaceholder="Search completed tasks">
      <List.EmptyView icon={Icon.CheckCircle} title="Nothing completed yet" />
      {days.map(([key, entries]) => (
        <List.Section key={key} title={daySection(key, entries)}>
          {entries.map((entry) => (
            <List.Item
              key={`${entry.taskId}-${entry.completedAt}`}
              icon={Icon.CheckCircle}
              title={entry.title}
              keywords={entry.tags}
              subtitle={new Date(entry.completedAt * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              accessories={[
                ...(entry.tags ?? []).map((tag) => ({ tag: { value: tag, color: tagColor(tag) } })),
                ...(entry.cycles > 0 ? [{ tag: `${entry.cycles} cycles` }] : []),
                { text: human(entry.seconds) },
              ]}
              actions={
                <ActionPanel>
                  <Action.CopyToClipboard
                    title="Copy Title"
                    content={entry.title}
                  />
                  <Action.CopyToClipboard
                    title="Copy Line"
                    content={`${entry.title} — ${human(entry.seconds)} over ${entry.cycles} cycles`}
                  />
                  <Action
                    title="Remove from History"
                    icon={Icon.Trash}
                    style={Action.Style.Destructive}
                    shortcut={{ modifiers: ["ctrl"], key: "x" }}
                    onAction={async () => {
                      await forgetCompletion(entry.taskId);
                      revalidate();
                    }}
                  />
                </ActionPanel>
              }
            />
          ))}
        </List.Section>
      ))}
    </List>
  );
}
