import { Minus, Plus } from "lucide-react";

interface PipelineNumberControlProps {
  label: string;
  value: number;
  minimum: number;
  maximum: number;
  step?: number;
  hint: string;
  onChange: (value: number) => void;
}

export function PipelineNumberControl({ label, value, minimum, maximum, step = 1, hint, onChange }: PipelineNumberControlProps) {
  const clamp = (next: number) => Math.max(minimum, Math.min(maximum, Math.round(next / step) * step));
  return <div className="pipeline-number-control">
    <span><strong>{label}</strong><small>{hint}</small></span>
    <div>
      <button type="button" aria-label={`Decrease ${label}`} disabled={value <= minimum} onClick={() => onChange(clamp(value - step))}><Minus size={14} /></button>
      <input aria-label={label} type="number" min={minimum} max={maximum} step={step} value={value} onChange={(event) => onChange(clamp(Number(event.target.value)))} />
      <button type="button" aria-label={`Increase ${label}`} disabled={value >= maximum} onClick={() => onChange(clamp(value + step))}><Plus size={14} /></button>
    </div>
  </div>;
}
