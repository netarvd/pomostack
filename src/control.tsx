import {
  Action,
  ActionPanel,
  Detail,
  Icon,
  LaunchProps,
  LaunchType,
  List,
  closeMainWindow,
  launchCommand,
  popToRoot,
} from "@raycast/api";
import { usePromise } from "@raycast/utils";
import {
  completeCurrent,
  durationFor,
  nextPhase,
  reconcile,
  skipPhase,
  startPhase,
  stopTimer,
  togglePause,
} from "./lib/engine";
import { headline } from "./lib/ended";
import { clock, human, timeOfDay } from "./lib/format";
import { celebrate } from "./lib/celebrate";
import { refreshMenuBar } from "./lib/refresh";
import { isPaused, phaseTitle, remaining } from "./lib/timer";
import { EndedInterval, Phase } from "./lib/types";

const PHASE_ICON: Record<Phase, string> = { focus: "🎯", "short-break": "🧘", "long-break": "🚶" };

/**
 * Run an action, refresh the menu bar so its countdown is right immediately,
 * and get out of the way.
 *
 * `confetti` celebrates on the way out. It can only hang off an action, never
 * off rendering: launching Raycast's confetti command dismisses whatever
 * window is open, so firing it under the end-of-cycle prompt would take the
 * prompt with it. Completions celebrate inside the engine instead, since every
 * command can complete a task.
 */
function act(action: () => Promise<unknown>, confetti = false) {
  return async () => {
    await action();
    if (confetti) celebrate();
    await refreshMenuBar();
    await popToRoot();
    await closeMainWindow();
  };
}

/** The three explicit starts, offered everywhere an interval can begin. */
function StartActions({
  except,
  exceptAlso,
  confetti,
}: {
  except?: Phase;
  exceptAlso?: Phase;
  confetti?: boolean;
}) {
  const starts: { phase: Phase; key: "f" | "s" | "l" }[] = [
    { phase: "focus", key: "f" },
    { phase: "short-break", key: "s" },
    { phase: "long-break", key: "l" },
  ];
  return (
    <>
      {starts
        .filter((start) => start.phase !== except && start.phase !== exceptAlso)
        .map((start) => (
          <Action
            key={start.phase}
            title={`Start ${phaseTitle(start.phase)}`}
            icon={PHASE_ICON[start.phase]}
            shortcut={{ modifiers: ["cmd"], key: start.key }}
            onAction={act(() => startPhase(start.phase), confetti)}
          />
        ))}
    </>
  );
}

/**
 * The prompt that stands in for the old extension's completion window. Return
 * takes the next interval, escape closes it and leaves no timer running.
 */
function EndOfInterval({ ended }: { ended: EndedInterval }) {
  // Finishing a break is not an achievement, so only a focus cycle celebrates.
  const confetti = ended.phase === "focus";

  const lines = [`# ${PHASE_ICON[ended.phase]} ${headline(ended)}`, ""];
  if (ended.taskTitle) {
    lines.push(`**${ended.taskTitle}** — ${human(ended.taskSeconds ?? 0)} on the clock.`, "");
  }
  lines.push(`Press \`return\` to start your ${phaseTitle(ended.next).toLowerCase()}, or \`esc\` to stop here.`);
  if (ended.longBreakDue) {
    lines.push(
      "",
      `That is ${ended.cyclesDone} focus cycles since your last long break. ` +
        `\`⌘L\` takes one instead.`,
    );
  }

  return (
    <Detail
      navigationTitle={headline(ended)}
      markdown={lines.join("\n")}
      metadata={
        <Detail.Metadata>
          {ended.taskTitle && <Detail.Metadata.Label title="Task" text={ended.taskTitle} icon={Icon.Dot} />}
          {ended.taskSeconds !== undefined && (
            <Detail.Metadata.Label title="Total Time" text={human(ended.taskSeconds)} icon={Icon.Clock} />
          )}
          {ended.taskCycles !== undefined && (
            <Detail.Metadata.Label title="Cycles" text={String(ended.taskCycles)} icon={Icon.Repeat} />
          )}
          <Detail.Metadata.Separator />
          <Detail.Metadata.Label title="Ended" text={timeOfDay(ended.endedAt)} />
          <Detail.Metadata.Label
            title="Next Up"
            text={`${phaseTitle(ended.next)} · ${clock(durationFor(ended.next))}`}
            icon={PHASE_ICON[ended.next]}
          />
        </Detail.Metadata>
      }
      actions={
        <ActionPanel>
          <Action
            title={`Start ${phaseTitle(ended.next)}`}
            icon={PHASE_ICON[ended.next]}
            onAction={act(() => startPhase(ended.next), confetti)}
          />
          {ended.longBreakDue && (
            <Action
              title="Start Long Break"
              icon={PHASE_ICON["long-break"]}
              shortcut={{ modifiers: ["cmd"], key: "l" }}
              onAction={act(() => startPhase("long-break"), confetti)}
            />
          )}
          {ended.taskTitle && (
            <Action
              title="Complete Task"
              icon={Icon.CheckCircle}
              shortcut={{ modifiers: ["cmd"], key: "return" }}
              onAction={act(() => completeCurrent())}
            />
          )}
          <Action
            title="Show Tasks"
            icon={Icon.List}
            shortcut={{ modifiers: ["cmd"], key: "t" }}
            onAction={() => launchCommand({ name: "tasks", type: LaunchType.UserInitiated })}
          />
          <StartActions except={ended.next} exceptAlso={ended.longBreakDue ? "long-break" : undefined} confetti={confetti} />
        </ActionPanel>
      }
    />
  );
}

/** The same controls as the menu bar, for when you would rather type. */
function Controls() {
  const { data, isLoading } = usePromise(reconcile);
  const timer = data?.timer;
  const paused = timer ? isPaused(timer) : false;

  if (!timer) {
    return (
      <List isLoading={isLoading} navigationTitle="Pomostack">
        {(["focus", "short-break", "long-break"] as Phase[]).map((phase) => (
          <List.Item
            key={phase}
            title={phaseTitle(phase)}
            subtitle={clock(durationFor(phase))}
            icon={PHASE_ICON[phase]}
            accessories={phase === "focus" && data?.current ? [{ text: data.current.title }] : undefined}
            actions={
              <ActionPanel>
                <Action title={`Start ${phaseTitle(phase)}`} onAction={act(() => startPhase(phase))} />
              </ActionPanel>
            }
          />
        ))}
      </List>
    );
  }

  const running = `${phaseTitle(timer.phase)} · ${clock(remaining(timer))} left`;
  const items: { title: string; icon: Icon; run: () => Promise<unknown> }[] = [
    // A break is already a pause: it only offers the way out.
    ...(timer.phase === "focus"
      ? [{ title: paused ? "Resume" : "Pause", icon: paused ? Icon.Play : Icon.Pause, run: togglePause }]
      : []),
    { title: `Skip to ${phaseTitle(nextPhase(timer.phase))}`, icon: Icon.Forward, run: skipPhase },
    { title: "Stop", icon: Icon.XMarkCircle, run: stopTimer },
  ];

  return (
    <List isLoading={isLoading} navigationTitle={running}>
      <List.Section title={running} subtitle={data?.current?.title}>
        {items.map((item) => (
          <List.Item
            key={item.title}
            title={item.title}
            icon={item.icon}
            actions={
              <ActionPanel>
                <Action title={item.title} onAction={act(item.run)} />
                <StartActions />
              </ActionPanel>
            }
          />
        ))}
      </List.Section>
    </List>
  );
}

export default function Command(props: LaunchProps<{ launchContext?: { ended?: EndedInterval } }>) {
  const ended = props.launchContext?.ended;
  return ended ? <EndOfInterval ended={ended} /> : <Controls />;
}
