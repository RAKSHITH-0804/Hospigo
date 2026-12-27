import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { staffCopy } from '@/config/staff-copy';

export type Step = string | { label: string; detail?: string; icon?: ReactNode };

/**
 * The steps of a wizard or of a visit. `current` is the zero-based step in progress; a number past the
 * last step marks all of them done. Done and current steps say so in words for screen readers.
 * `vertical` is the rail beside a form: numbered circles, a sub-label, a line between.
 */
export function Stepper({
  steps,
  current,
  label = staffCopy.kit.stepsLabel,
  orientation = 'horizontal',
}: {
  steps: readonly Step[];
  current: number;
  label?: string;
  orientation?: 'horizontal' | 'vertical';
}) {
  return (
    <ol aria-label={label} className="kit-steps" data-orientation={orientation}>
      {steps.map((step, index) => {
        const item = typeof step === 'string' ? { label: step } : step;
        const state = index < current ? 'done' : index === current ? 'current' : 'todo';
        return (
          <li
            key={item.label}
            data-state={state}
            className="kit-step"
            aria-current={state === 'current' ? 'step' : undefined}
          >
            {orientation === 'vertical' ? (
              <>
                <span className="kit-step-mark" aria-hidden="true">
                  {state === 'done' ? <Check /> : (item.icon ?? index + 1)}
                </span>
                <span className="kit-step-text">
                  <span>{item.label}</span>
                  {item.detail ? <small>{item.detail}</small> : null}
                </span>
              </>
            ) : (
              <span>
                {state === 'done' ? <Check aria-hidden="true" className="inline size-3" /> : null}{' '}
                {item.label}
              </span>
            )}
            {state === 'done' ? <span className="sr-only">{staffCopy.kit.stepDone}</span> : null}
          </li>
        );
      })}
    </ol>
  );
}
