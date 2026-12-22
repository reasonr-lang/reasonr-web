// Where the tours keep their progress (compiler plan 0059, R4): the app's
// TourProgress beside the menu gives a keeper — its query and its command,
// the model's (reasonr-training's Trainee.MyTours and FinishTour) — and the
// tours' player reads and records through it; without one the device keeps
// the progress. The player merges both: a tour taken on the device while
// the keeper was away (a training tenant, offline) is recorded when it
// comes back.

/** The tours a person took to their end and skipped. */
export interface TourMarks {
  done: string[];
  skipped: string[];
}

/** A keeper of the tours' progress: the model's query and command. */
export interface TourKeeper {
  load(): Promise<TourMarks>;
  save(tour: string, skipped: boolean): Promise<boolean>;
}

let keeper: TourKeeper | null = null;
const watchers = new Set<() => void>();

/** keepTours makes k the app's keeper while it stands; the result removes it. */
export function keepTours(k: TourKeeper): () => void {
  keeper = k;
  watchers.forEach((w) => w());
  return () => {
    if (keeper !== k) return;
    keeper = null;
    watchers.forEach((w) => w());
  };
}

/** tourKeeper is the app's keeper now; null — the device keeps the progress. */
export function tourKeeper(): TourKeeper | null {
  return keeper;
}

/** onTourKeeper calls w when the keeper comes or goes; the result stops it. */
export function onTourKeeper(w: () => void): () => void {
  watchers.add(w);
  return () => void watchers.delete(w);
}

/**
 * mergeMarks joins the device's progress with the keeper's: a tour taken
 * anywhere is taken, a tour skipped is skipped unless taken. missing are
 * the device's marks the keeper lacks, to record.
 */
export function mergeMarks(device: TourMarks, kept: TourMarks): { marks: TourMarks; missing: { tour: string; skipped: boolean }[] } {
  const done = [...new Set([...kept.done, ...device.done])];
  const skipped = [...new Set([...kept.skipped, ...device.skipped])].filter((t) => !done.includes(t));
  const missing = [
    ...device.done.filter((t) => !kept.done.includes(t)).map((tour) => ({ tour, skipped: false })),
    ...device.skipped.filter((t) => !kept.skipped.includes(t) && !done.includes(t)).map((tour) => ({ tour, skipped: true })),
  ];
  return { marks: { done, skipped }, missing };
}
