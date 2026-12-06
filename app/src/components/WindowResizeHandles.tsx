import type { PointerEvent as ReactPointerEvent } from "react";

export type ResizeDirection =
  | "north"
  | "north-east"
  | "east"
  | "south-east"
  | "south"
  | "south-west"
  | "west"
  | "north-west";

const directions: ResizeDirection[] = [
  "north",
  "north-east",
  "east",
  "south-east",
  "south",
  "south-west",
  "west",
  "north-west"
];

export function WindowResizeHandles({
  disabled,
  onResizeStart
}: {
  disabled: boolean;
  onResizeStart: (direction: ResizeDirection, event: ReactPointerEvent<HTMLElement>) => void;
}) {
  if (disabled) return null;
  return (
    <div className="window-resize-handles" aria-hidden="true">
      {directions.map((direction) => (
        <i
          key={direction}
          className={`window-resize-handle ${direction}`}
          onPointerDown={(event) => onResizeStart(direction, event)}
        />
      ))}
    </div>
  );
}
