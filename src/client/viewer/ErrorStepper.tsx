import { AnimatedIcon } from '@/components/animated-icon.tsx';

import { plural } from '../plural.ts';
import { useViewer } from './context.ts';
// oxlint-disable-next-line import/no-unassigned-import -- why: the stepper's styles ship with the only component that draws it.
import './error-stepper.css';

const STRINGS = {
  region: 'Errors',
  previous: 'Previous error',
  next: 'Next error',
};

/** Phones: the previous and next error buttons, pinned under the panel where a thumb rests. */
export function ErrorStepper() {
  const { errors, goToNextError, goToPreviousError } = useViewer();
  if (!errors.length) return null;
  return (
    <nav className="error-stepper" aria-label={STRINGS.region} data-testid="error-stepper">
      <span className="error-stepper-count">{plural(errors.length, 'error')}</span>
      <button type="button" className="error-stepper-button" onClick={goToPreviousError} aria-label={STRINGS.previous}>
        <AnimatedIcon name="chevron-left" aria-hidden="true" />
      </button>
      <button type="button" className="error-stepper-button" onClick={goToNextError} aria-label={STRINGS.next}>
        <AnimatedIcon name="chevron-right" aria-hidden="true" />
      </button>
    </nav>
  );
}
