import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

type ChoiceProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label: ReactNode;
  hint?: string;
};

function makeChoice(type: 'checkbox' | 'radio') {
  const Choice = forwardRef<HTMLInputElement, ChoiceProps>(function Choice(
    { label, hint, className, disabled, ...props },
    ref,
  ) {
    return (
      <label className={cn('kit-choice', className)} data-disabled={disabled ? 'true' : undefined}>
        <input ref={ref} type={type} disabled={disabled} {...props} />
        <span className="kit-choice-text">
          <span>{label}</span>
          {hint ? <span className="kit-choice-hint">{hint}</span> : null}
        </span>
      </label>
    );
  });
  return Choice;
}

/** A tick box with its label (the whole label is clickable). A real input: keyboard and forms work. */
export const Checkbox = makeChoice('checkbox');
/** A radio button with its label. Give the buttons of one group the same `name`. */
export const Radio = makeChoice('radio');
