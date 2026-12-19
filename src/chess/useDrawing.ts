import { useEffect, useState, type RefObject } from 'react';
import type { Api } from '@lichess-org/chessground/api';
import type { Mark, MarkColor } from './BoardMarks';

function colorFor(event: MouseEvent, isArrow: boolean): MarkColor {
  // Shift with the left button only means "draw", so there it does not pick a colour.
  if (event.shiftKey && event.button === 2) return 'green';
  if (event.altKey) return 'blue';
  if (event.ctrlKey || event.metaKey) return isArrow ? 'red' : 'orange';
  return isArrow ? 'orange' : 'red';
}

/** Arrows and squares drawn with the right button (or Shift and the left one). They last until a left click or a new position. */
export function useDrawing(frame: RefObject<HTMLElement | null>, ground: RefObject<Api | null>, fen: string): Mark[] {
  const [marks, setMarks] = useState<Mark[]>([]);
  const [draft, setDraft] = useState<Mark | null>(null);

  useEffect(() => { setMarks([]); }, [fen]);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    let start: { square: string; event: MouseEvent } | null = null;

    const markTo = (event: MouseEvent): Mark | null => {
      const square = ground.current?.getKeyAtDomPos([event.clientX, event.clientY]);
      if (!start || !square) return null;
      const isArrow = square !== start.square;
      return { orig: start.square, dest: isArrow ? square : undefined, color: colorFor(start.event, isArrow) };
    };
    const onDown = (event: MouseEvent) => {
      const api = ground.current;
      if (!api) return;
      const draws = event.button === 2 || (event.button === 0 && event.shiftKey);
      if (!draws) {
        if (event.button === 0) setMarks([]);
        return;
      }
      // During a drag the right button only drops the piece back, which chessground does by itself.
      if (api.state.draggable.current) return;
      const square = api.getKeyAtDomPos([event.clientX, event.clientY]);
      if (!square) return;
      event.preventDefault();
      api.cancelMove();
      start = { square, event };
      setDraft(markTo(event));
    };
    const onMove = (event: MouseEvent) => {
      if (!start) return;
      const next = markTo(event);
      setDraft((current) => (current?.dest === next?.dest && current?.orig === next?.orig ? current : next));
    };
    const onUp = (event: MouseEvent) => {
      if (!start) return;
      const drawn = markTo(event);
      setDraft(null);
      if (drawn) {
        setMarks((current) => {
          const same = current.find((mark) => mark.orig === drawn.orig && mark.dest === drawn.dest);
          const others = current.filter((mark) => mark !== same);
          return same?.color === drawn.color ? others : [...others, drawn];
        });
      }
      // The browser sends contextmenu right after mouseup, so the end of the drawing has to wait for it.
      window.setTimeout(() => { start = null; });
    };
    const onContextMenu = (event: MouseEvent) => {
      if (start || element.contains(event.target as Node)) event.preventDefault();
    };
    element.addEventListener('mousedown', onDown, true);
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    document.addEventListener('contextmenu', onContextMenu, true);
    return () => {
      element.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.removeEventListener('contextmenu', onContextMenu, true);
    };
  }, [frame, ground]);

  return draft ? [...marks, draft] : marks;
}
