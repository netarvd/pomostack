export const sent: { title: string; body: string }[] = [];

export function notify(title: string, body: string): void {
  sent.push({ title, body });
}

export function playChime(): void {
  // silence under test
}

/** One entry per confetti burst the code asked for. */
export const confetti: true[] = [];

export function playConfetti(): void {
  confetti.push(true);
}

export function clearNotifications(): void {
  sent.length = 0;
  confetti.length = 0;
}
