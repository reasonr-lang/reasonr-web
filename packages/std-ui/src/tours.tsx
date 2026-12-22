// TourProgress (compiler plan 0059, R4): where the app's tours keep their
// progress, beside the menu. It shows nothing: while it stands, the tours'
// player reads the tours taken and skipped by its query and records each
// one by its command (reasonr-training's Trainee.MyTours and FinishTour).
import { useEffect, useRef } from "react";
import { keepTours, type TourMarks } from "@reasonr/runtime";

type Any = Record<string, any>;

function TourProgress({ progress, done, skipped, finish }: Any) {
  // The props change on every render; the keeper reads the latest.
  const props = useRef({ progress, done, skipped, finish });
  props.current = { progress, done, skipped, finish };
  useEffect(() => keepTours({
    load: async (): Promise<TourMarks> => {
      const p = props.current;
      const v = await p.progress();
      return { done: [...((p.done(v) as string[] | undefined) ?? [])], skipped: [...((p.skipped(v) as string[] | undefined) ?? [])] };
    },
    save: (tour: string, isSkipped: boolean) => props.current.finish(tour, isSkipped) as Promise<boolean>,
  }), []);
  return null;
}

export const tours = { TourProgress };
