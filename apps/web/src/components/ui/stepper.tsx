import { Check } from 'lucide-react';
import { staffCopy } from '@/config/staff-copy';

/**
 * The steps of a wizard (onboarding). `current` is the zero-based step in progress; a number past the
 * last step marks all of them done. Done and current steps say so in words for screen readers.
 */
export function Stepper({
  steps,
  current,
  label = staffCopy.kit.stepsLabel,
}: {
  steps: readonly string[];
  current: number;
  label?: string;
}) {
  return (
    <ol aria-label={label} className="kit-steps">
      {steps.map((step, index) => {
        const state = index < current ? 'done' : index === current ? 'current' : 'todo';
        return (
          <li
            key={step}
            data-state={state}
            className="kit-step"
            aria-current={state === 'current' ? 'step' : undefined}
          >
            <span>
              {state === 'done' ? <Check aria-hidden="true" className="inline size-3" /> : null}{' '}
              {step}
            </span>
            {state === 'done' ? <span className="sr-only">{staffCopy.kit.stepDone}</span> : null}
          </li>
        );
      })}
    </ol>
  );
}
