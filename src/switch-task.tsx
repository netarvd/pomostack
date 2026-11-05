import { Action, ActionPanel, Color, Icon, List, closeMainWindow, showHUD } from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { reconcile, switchTo } from "./lib/engine";
import { openTasks, tasksIn } from "./lib/tasks";
import { refreshMenuBar } from "./lib/refresh";
import { human } from "./lib/format";
import { tagColor } from "./lib/palette";

export default function Command() {
  const { data, isLoading } = usePromise(reconcile);
  const tasks = data ? openTasks(data.tasks) : [];

  return (
    <List isLoading={isLoading} searchBarPlaceholder="Charge the timer to…">
      <List.EmptyView
        icon={Icon.Tray}
        title="No open tasks"
        description="Add one with Add Task, then come back."
      />
      {(["today", "backlog"] as const).map((section) => (
        <List.Section
          key={section}
          title={section === "today" ? "Today" : "Backlog"}
          subtitle={tasksIn(tasks, section).length ? String(tasksIn(tasks, section).length) : undefined}
        >
          {tasksIn(tasks, section).map((task) => {
            const totals = data?.totals.get(task.id);
            const isCurrent = data?.current?.id === task.id;
            return (
              <List.Item
                key={task.id}
                icon={isCurrent ? Icon.Clock : Icon.Circle}
                title={task.title}
                keywords={task.tags}
                accessories={[
                  ...task.tags.map((tag) => ({ tag: { value: tag, color: tagColor(tag) } })),
                  ...(totals && totals.cycles > 0 ? [{ tag: `${totals.cycles} cycles` }] : []),
                  ...(totals && totals.seconds > 0 ? [{ text: human(totals.seconds) }] : []),
                  ...(isCurrent ? [{ tag: { value: "timing", color: Color.Green } }] : []),
                ]}
                actions={
                  <ActionPanel>
                    <Action
                      title="Time This Task"
                      icon={Icon.Clock}
                      onAction={async () => {
                        const message = await switchTo(task.id);
                        await refreshMenuBar();
                        await closeMainWindow();
                        await showHUD(message);
                      }}
                    />
                  </ActionPanel>
                }
              />
            );
          })}
        </List.Section>
      ))}
    </List>
  );
}
