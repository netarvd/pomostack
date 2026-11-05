import { Color, Icon, Image, LaunchType, MenuBarExtra, launchCommand } from "@raycast/api";
import { usePromise } from "@raycast/utils";
import {
  completeCurrent,
  durationFor,
  nextPhase,
  reconcile,
  skipPhase,
  startPhase,
  stopTimer,
  switchTo,
  togglePause,
} from "./lib/engine";
import { openTasks, tasksIn } from "./lib/tasks";
import { clock, human } from "./lib/format";
import { isPaused, openPause, phaseTitle, progress, remaining } from "./lib/timer";
import { PauseReason, Timer } from "./lib/types";

/** Plain black or white, so the tomato reads as a menu bar glyph. */
const ICON_TINT: Color.Dynamic = { light: "#000000", dark: "#FFFFFF", adjustContrast: false };

/**
 * An outline tomato that drains as the interval runs, in tenths: full at the
 * start, empty at the end, and empty again when nothing is running.
 */
function tomato(timer?: Timer): Image.ImageLike {
  const left = timer ? 100 - Math.floor(progress(timer) / 10) * 10 : 0;
  return { source: `tomato-${left}.png`, tintColor: ICON_TINT };
}

const PAUSE_LABEL: Record<PauseReason, string> = {
  manual: "Paused",
  idle: "Paused — you stepped away",
  locked: "Paused — screen locked",
  away: "Paused — the Mac slept",
};

function showTasks() {
  launchCommand({ name: "tasks", type: LaunchType.UserInitiated });
}

export default function Command() {
  const { data, isLoading, revalidate } = usePromise(reconcile);

  const timer = data?.timer;
  const current = data?.current;
  const tasks = data ? openTasks(data.tasks) : [];
  const paused = timer ? isPaused(timer) : false;
  const pause = timer ? openPause(timer) : undefined;

  const icon = paused ? { source: Icon.Pause, tintColor: Color.SecondaryText } : tomato(timer);
  const title = timer ? clock(remaining(timer)) : undefined;
  const tooltip = timer
    ? `${phaseTitle(timer.phase)}${paused ? " (paused)" : ""}${current ? ` · ${current.title}` : ""}`
    : "Pomostack";

  /** Run an action, then refresh so the next open shows the new state. */
  function act(run: () => Promise<unknown>) {
    return async () => {
      await run();
      revalidate();
    };
  }

  const switchMenu = (
    <MenuBarExtra.Submenu title="Switch Task" icon={Icon.Switch}>
      {tasks.length === 0 ? (
        <MenuBarExtra.Item title="No open tasks" onAction={showTasks} />
      ) : (
        (["today", "backlog"] as const).map((section) => (
          <MenuBarExtra.Section key={section} title={section === "today" ? "Today" : "Backlog"}>
            {tasksIn(tasks, section).map((task) => (
              <MenuBarExtra.Item
                key={task.id}
                title={task.title}
                subtitle={task.tags.map((tag) => `#${tag}`).join(" ") || undefined}
                icon={current?.id === task.id ? Icon.Clock : Icon.Circle}
                onAction={act(() => switchTo(task.id))}
              />
            ))}
          </MenuBarExtra.Section>
        ))
      )}
    </MenuBarExtra.Submenu>
  );

  const totals = current ? data?.totals.get(current.id) : undefined;

  return (
    <MenuBarExtra icon={icon} title={title} tooltip={tooltip} isLoading={isLoading}>
      <MenuBarExtra.Item
        title={current ? current.title : "No open tasks"}
        subtitle={totals && totals.seconds > 0 ? ` ${human(totals.seconds)} total` : undefined}
        icon={current ? Icon.Dot : Icon.Tray}
        onAction={showTasks}
      />
      {paused && pause && <MenuBarExtra.Item title={PAUSE_LABEL[pause.reason]} icon={Icon.Pause} onAction={act(togglePause)} />}

      <MenuBarExtra.Separator />

      {timer ? (
        <>
          {timer.phase === "focus" && current && (
            <MenuBarExtra.Section title="Task">
              <MenuBarExtra.Item
                title="Complete & Continue Cycle"
                icon={Icon.CheckCircle}
                shortcut={{ modifiers: ["cmd"], key: "return" }}
                onAction={act(() => completeCurrent({ endCycle: false }))}
              />
              <MenuBarExtra.Item
                title="Complete & End Cycle Now"
                icon={Icon.Stop}
                shortcut={{ modifiers: ["cmd", "shift"], key: "return" }}
                onAction={act(() => completeCurrent({ endCycle: true }))}
              />
              {switchMenu}
            </MenuBarExtra.Section>
          )}
          <MenuBarExtra.Section title={phaseTitle(timer.phase)}>
            {/* A break is already a pause, so it only offers the way out. */}
            {timer.phase === "focus" && (
              <MenuBarExtra.Item
                title={paused ? "Resume" : "Pause"}
                icon={paused ? Icon.Play : Icon.Pause}
                shortcut={{ modifiers: ["cmd"], key: "p" }}
                onAction={act(togglePause)}
              />
            )}
            <MenuBarExtra.Item
              title={`Skip to ${phaseTitle(nextPhase(timer.phase))}`}
              icon={Icon.Forward}
              shortcut={{ modifiers: ["cmd"], key: "n" }}
              onAction={act(skipPhase)}
            />
            <MenuBarExtra.Item
              title="Stop"
              icon={Icon.XMarkCircle}
              shortcut={{ modifiers: ["cmd"], key: "r" }}
              onAction={act(stopTimer)}
            />
          </MenuBarExtra.Section>
        </>
      ) : (
        <MenuBarExtra.Section title="Start">
          <MenuBarExtra.Item
            title="Focus"
            subtitle={clock(durationFor("focus"))}
            icon="🎯"
            shortcut={{ modifiers: ["cmd"], key: "f" }}
            onAction={act(() => startPhase("focus"))}
          />
          <MenuBarExtra.Item
            title="Short Break"
            subtitle={clock(durationFor("short-break"))}
            icon="🧘"
            shortcut={{ modifiers: ["cmd"], key: "s" }}
            onAction={act(() => startPhase("short-break"))}
          />
          <MenuBarExtra.Item
            title="Long Break"
            subtitle={clock(durationFor("long-break"))}
            icon="🚶"
            shortcut={{ modifiers: ["cmd"], key: "l" }}
            onAction={act(() => startPhase("long-break"))}
          />
          {switchMenu}
        </MenuBarExtra.Section>
      )}

      <MenuBarExtra.Separator />
      <MenuBarExtra.Item
        title="Show Tasks"
        icon={Icon.List}
        shortcut={{ modifiers: ["cmd"], key: "t" }}
        onAction={showTasks}
      />
    </MenuBarExtra>
  );
}
