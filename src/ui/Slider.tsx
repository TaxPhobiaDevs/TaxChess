import type { CSSProperties, ReactNode } from 'react';

interface Props {
  label: ReactNode;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Text for the current value, shown next to the label and read by screen readers. */
  format: (value: number) => string;
  onChange: (value: number) => void;
  onRelease?: () => void;
  disabled?: boolean;
}

/** Native range input (keyboard, touch and screen readers for free) with our own track and thumb. */
export function Slider({ label, value, min, max, step = 1, format, onChange, onRelease, disabled }: Props) {
  const fill = (value - min) / (max - min);
  return (
    <label className={`slider ${disabled ? 'is-disabled' : ''}`}>
      <span className="slider-head"><span>{label}</span><output className="tnum">{format(value)}</output></span>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} aria-valuetext={format(value)}
        // The label element names its first field, which is the output.
        aria-label={typeof label === 'string' ? label : undefined}
        style={{ '--fill': fill } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))} onPointerUp={onRelease} />
    </label>
  );
}
